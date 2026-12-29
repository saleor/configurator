import path from "node:path";

import { beforeAll, describe, expect, inject, it } from "vitest";

import { type DeployResult, type Envelope, saleorCli } from "./lib/cli";
import { installCli } from "./lib/package";
import {
  readConfig,
  readSaleor,
  runPrefix,
  seedSlice,
  seedStore,
  workspace,
  writeConfig,
} from "./lib/store";

const PREFIX = runPrefix("models");

/** The last release whose introspect wrote attribute values as labels, by attribute slug. */
const LABELS_RELEASE = "@saleor/configurator@3.23.7";

const name = (attribute: string) => `${PREFIX} ${attribute}`;

interface ModelRead {
  page: {
    isPublished: boolean;
    heading: { plainText: string } | null;
    limit: { numeric: number } | null;
    dismissible: { boolean: boolean } | null;
    body: { richText: { blocks: { data: { text: string } }[] } } | null;
    layout: { choice: { name: string } } | null;
    featured: { collection: { slug: string } | null } | null;
    products: { products: { name: string }[] } | null;
  };
}

const READ_MODEL = `
  query($slug: String!, $heading: String!, $limit: String!, $dismissible: String!, $body: String!, $layout: String!, $featured: String!, $products: String!) {
    page(slug: $slug) {
      isPublished
      heading: assignedAttribute(slug: $heading) { ... on AssignedPlainTextAttribute { plainText: value } }
      limit: assignedAttribute(slug: $limit) { ... on AssignedNumericAttribute { numeric: value } }
      dismissible: assignedAttribute(slug: $dismissible) { ... on AssignedBooleanAttribute { boolean: value } }
      body: assignedAttribute(slug: $body) { ... on AssignedTextAttribute { richText: value } }
      layout: assignedAttribute(slug: $layout) { ... on AssignedSingleChoiceAttribute { choice: value { name } } }
      featured: assignedAttribute(slug: $featured) { ... on AssignedSingleCollectionReferenceAttribute { collection: value { slug } } }
      products: assignedAttribute(slug: $products) { ... on AssignedMultiProductReferenceAttribute { products: value { name } } }
    }
  }
`;

const slugOf = (attribute: string) => name(attribute).toLowerCase().replaceAll(" ", "-");

const readModel = async () =>
  (
    await readSaleor<ModelRead>(READ_MODEL, {
      slug: `${PREFIX}-home`,
      heading: slugOf("Heading"),
      limit: slugOf("Limit"),
      dismissible: slugOf("Dismissible"),
      body: slugOf("Body"),
      layout: slugOf("Layout"),
      featured: slugOf("Featured"),
      products: slugOf("Products"),
    })
  ).page;

describe("deploying a model with attributes", () => {
  const [product] = seedSlice(PREFIX).products;
  const newCollection = { name: name("New"), slug: `${PREFIX}-new`, products: [product.slug] };

  let dir: string;
  let modelPath: string;
  let first: Envelope<DeployResult>;
  let afterFirst: ModelRead["page"];

  beforeAll(async () => {
    dir = workspace("models");
    const { seedPath } = seedStore(dir, PREFIX);
    // Introspect lists every type under both `pageTypes` and `modelTypes`; this file uses the latter.
    const { pageTypes: _pageTypes, ...config } = readConfig(seedPath);
    const attributes = [
      { name: name("Heading"), inputType: "PLAIN_TEXT" },
      { name: name("Eyebrow"), inputType: "PLAIN_TEXT" },
      { name: name("Limit"), inputType: "NUMERIC" },
      { name: name("Dismissible"), inputType: "BOOLEAN" },
      { name: name("Body"), inputType: "RICH_TEXT" },
      {
        name: name("Layout"),
        inputType: "DROPDOWN",
        values: [{ name: "Wide" }, { name: "Narrow" }],
      },
      { name: name("Featured"), inputType: "SINGLE_REFERENCE", entityType: "COLLECTION" },
      { name: name("Products"), inputType: "REFERENCE", entityType: "PRODUCT" },
    ];

    const section = (key: string) => (config[key] as unknown[] | undefined) ?? [];

    modelPath = path.join(dir, "models.yml");
    writeConfig(modelPath, {
      ...config,
      collections: [...section("collections"), newCollection],
      contentAttributes: [...section("contentAttributes"), ...attributes],
      modelTypes: [
        ...section("modelTypes"),
        {
          name: name("Homepage"),
          attributes: attributes.map((attribute) => ({ attribute: attribute.name })),
        },
      ],
      models: [
        ...section("models"),
        {
          title: name("Home"),
          slug: `${PREFIX}-home`,
          modelType: name("Homepage"),
          isPublished: true,
          attributes: {
            [name("Heading")]: "Discover our collection",
            [name("Eyebrow")]: "",
            [name("Limit")]: 8,
            [name("Dismissible")]: true,
            [name("Body")]: "Tell shoppers who you are.",
            [name("Layout")]: "Wide",
            [name("Featured")]: newCollection.slug,
            [name("Products")]: [product.name],
          },
        },
      ],
    });
    first = saleorCli(inject("saleor"), dir).deploy(modelPath);
    afterFirst = await readModel();
  });

  it("creates the model with its attribute values", () => {
    expect(first.exitCode).toBe(0);
    expect(afterFirst).toMatchObject({
      isPublished: true,
      heading: { plainText: "Discover our collection" },
      limit: { numeric: 8 },
      dismissible: { boolean: true },
      body: { richText: { blocks: [{ data: { text: "Tell shoppers who you are." } }] } },
      layout: { choice: { name: "Wide" } },
      products: { products: [{ name: product.name }] },
    });
  });

  it("leaves a reference to a collection created by the same deploy for the next one", () => {
    expect(afterFirst.featured?.collection ?? null).toBeNull();
  });

  describe("deploying the same config again", () => {
    beforeAll(() => {
      saleorCli(inject("saleor"), dir).deploy(modelPath);
    });

    it("sets the reference to the new collection", async () => {
      expect((await readModel()).featured).toEqual({ collection: { slug: newCollection.slug } });
    });

    it("reports no changes when deployed a third time", () => {
      const third = saleorCli(inject("saleor"), dir).deploy(modelPath);

      expect(third.exitCode).toBe(0);
      expect(third.result.status).toBe("no-changes");
    });

    it("diffs an introspected file against the store with no changes", () => {
      const introspected = path.join(dir, "introspected.yml");

      saleorCli(inject("saleor"), dir).introspect(introspected);

      const models = readConfig(introspected).models as {
        slug: string;
        attributes: Record<string, unknown>;
      }[];

      expect(models.find((model) => model.slug === `${PREFIX}-home`)?.attributes).toMatchObject({
        [name("Heading")]: "Discover our collection",
        [name("Limit")]: 8,
        [name("Dismissible")]: true,
        [name("Layout")]: "Wide",
        [name("Featured")]: newCollection.slug,
        [name("Products")]: [product.name],
      });
      expect(saleorCli(inject("saleor"), dir).diff(introspected).result.summary.totalChanges).toBe(
        0,
      );
    });

    it("diffs a file 3.23.7 introspected against the store with no changes", () => {
      const labelled = path.join(dir, "labelled.yml");
      const releaseBin = installCli(path.join(dir, "release"), LABELS_RELEASE);

      saleorCli(inject("saleor"), dir, releaseBin).introspect(labelled);

      const models = readConfig(labelled).models as {
        slug: string;
        attributes: Record<string, unknown>;
      }[];

      expect(models.find((model) => model.slug === `${PREFIX}-home`)?.attributes).toHaveProperty(
        slugOf("Heading"),
      );
      expect(saleorCli(inject("saleor"), dir).diff(labelled).result.summary.totalChanges).toBe(0);
    });
  });
});
