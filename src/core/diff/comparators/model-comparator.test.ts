import { describe, expect, it } from "vitest";

import type { ModelInput } from "../../../modules/config/schema/schema";
import { rememberLabelledAttributes } from "../../../modules/model/introspected-attributes";
import { modelComparator } from "./model-comparator";

const model = (fields: Partial<ModelInput> = {}): ModelInput => ({
  title: "Home",
  slug: "home",
  modelType: "Homepage",
  ...fields,
});

const deployed = (config: ModelInput, store: ModelInput) =>
  modelComparator.compare([config], [store], { skipUnmanagedFields: true });

const document = (text: string) =>
  JSON.stringify({ time: 1, blocks: [{ id: "a", type: "paragraph", data: { text } }] });

describe("modelComparator", () => {
  it.each<[string, NonNullable<ModelInput["attributes"]>, NonNullable<ModelInput["attributes"]>]>([
    ["a number and its text", { Columns: 3 }, { Columns: "3" }],
    ["one value and a list of it", { Tags: "new" }, { Tags: ["new"] }],
    ["lists in another order", { Tags: ["a", "b"] }, { Tags: ["b", "a"] }],
    ["an empty text and no value", { Eyebrow: "" }, {}],
    ["plain text and the document deploy makes of it", { Body: "Hi" }, { Body: document("Hi") }],
    ["an attribute the config leaves out", {}, { Heading: "Set in the Dashboard" }],
  ])("sees no change between %s", (_, attributes, stored) => {
    expect(deployed(model({ attributes }), model({ attributes: stored }))).toEqual([]);
  });

  it.each<[string, NonNullable<ModelInput["attributes"]>, NonNullable<ModelInput["attributes"]>]>([
    ["a changed number", { Columns: 3 }, { Columns: 4 }],
    ["a text that is cleared", { Eyebrow: "" }, { Eyebrow: "New" }],
    ["markup in plain text", { Heading: "A <b>sale</b>" }, { Heading: "A sale" }],
    ["changed rich text", { Body: "Bye" }, { Body: document("Hi") }],
  ])("reports %s", (_, attributes, stored) => {
    const [name] = Object.keys(attributes);

    expect(
      deployed(model({ attributes }), model({ attributes: stored })).flatMap(
        (result) => result.changes?.map((change) => change.path) ?? [],
      ),
    ).toEqual([["attributes", name]]);
  });

  it("ignores the publication date Saleor sets when the config has none", () => {
    expect(
      deployed(
        model({ isPublished: true }),
        model({ isPublished: true, publishedAt: "2026-12-29T10:00:00+00:00" }),
      ),
    ).toEqual([]);
  });

  describe("a config introspected by 3.23.7 or older", () => {
    const stored = model({ attributes: { Heading: "Hi", "Is new": true } });

    rememberLabelledAttributes(stored, {
      heading: ["Hi"],
      eyebrow: ["page-1_3"],
      "is-new": ["Is new: Yes"],
    });

    it("matches the store it came from", () => {
      expect(
        deployed(
          model({
            attributes: { heading: ["Hi"], eyebrow: ["page-1_3"], "is-new": ["Is new: Yes"] },
          }),
          stored,
        ),
      ).toEqual([]);
    });

    it("reports a value edited since", () => {
      expect(
        deployed(model({ attributes: { heading: ["Bye"], "is-new": ["Is new: Yes"] } }), stored),
      ).toMatchObject([{ changes: [{ path: ["attributes", "heading"] }] }]);
    });
  });
});
