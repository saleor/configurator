import { describe, expect, it } from "vitest";

import { AttributeCache } from "../attribute/attribute-cache";
import { ModelAttributeResolver } from "./model-attribute-resolver";

describe("ModelAttributeResolver", () => {
  it("resolves dropdown, boolean, and date from cache", async () => {
    const cache = new AttributeCache();

    cache.populate("content", [
      {
        id: "attr-cat",
        name: "Category",
        slug: "category",
        inputType: "DROPDOWN",
        entityType: null,
        choices: [{ id: "cat-news", name: "News", value: "news" }],
      },
      {
        id: "attr-featured",
        name: "Featured",
        slug: "featured",
        inputType: "BOOLEAN",
        entityType: null,
        choices: [],
      },
      {
        id: "attr-date",
        name: "Published",
        slug: "published",
        inputType: "DATE",
        entityType: null,
        choices: [],
      },
    ]);

    const resolver = new ModelAttributeResolver(cache, async () => null);
    const result = await resolver.resolveAttributes({
      Category: "News",
      Featured: "true",
      Published: "2025-01-01",
    });

    expect(result).toContainEqual({ id: "attr-cat", dropdown: { id: "cat-news" } });
    expect(result).toContainEqual(expect.objectContaining({ id: "attr-featured", boolean: true }));
    expect(result).toContainEqual(expect.objectContaining({ id: "attr-date", date: "2025-01-01" }));
  });

  it("throws when attribute is not in cache", async () => {
    const cache = new AttributeCache();

    cache.populate("content", []); // empty

    const resolver = new ModelAttributeResolver(cache, async () => null);

    await expect(resolver.resolveAttributes({ Missing: "value" })).rejects.toThrow(
      /not found in attribute cache/i,
    );
  });

  describe("references", () => {
    const resolverFor = (inputType: "REFERENCE" | "SINGLE_REFERENCE") => {
      const cache = new AttributeCache();

      cache.populate("content", [
        {
          id: "attr-featured",
          name: "Featured",
          slug: "featured",
          inputType,
          entityType: "COLLECTION",
          choices: [],
        },
      ]);

      return new ModelAttributeResolver(cache, async (entityType, identifier) =>
        entityType === "COLLECTION" && identifier !== "missing" ? `id-${identifier}` : null,
      );
    };

    it("resolves a single reference", async () => {
      expect(
        await resolverFor("SINGLE_REFERENCE").resolveAttributes({ Featured: "summer" }),
      ).toEqual([{ id: "attr-featured", reference: "id-summer" }]);
    });

    it("resolves a list of references, without those Saleor does not have", async () => {
      expect(
        await resolverFor("REFERENCE").resolveAttributes({ Featured: ["summer", "missing"] }),
      ).toEqual([{ id: "attr-featured", references: ["id-summer"] }]);
    });

    it("leaves the attribute out when nothing it references exists yet", async () => {
      expect(
        await resolverFor("SINGLE_REFERENCE").resolveAttributes({ Featured: "missing" }),
      ).toEqual([]);
    });

    it("clears the reference when the config empties it", async () => {
      expect(await resolverFor("SINGLE_REFERENCE").resolveAttributes({ Featured: "" })).toEqual([
        { id: "attr-featured", reference: null },
      ]);
    });
  });
});
