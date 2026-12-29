import type { ModelInput } from "../../../modules/config/schema/schema";
import { labelledAttributesOf } from "../../../modules/model/introspected-attributes";
import { descriptionsEqual, normalizeDescription } from "./editorjs-description";
import { entityComparator } from "./entity-comparator";

/**
 * Attribute values as text, in a stable order: YAML may hold 75, "75" or ["75"] for the same
 * value, and an empty string is how a config clears one.
 */
function attributeTexts(value: unknown): readonly string[] {
  return (Array.isArray(value) ? value : [value])
    .filter((item) => item !== null && item !== undefined && item !== "")
    .map(String)
    .sort();
}

const isRichText = (text: string) => normalizeDescription(text)?.blocks !== undefined;

/** Rich text is compared by what it shows, since deploy wraps plain text into a document. */
const sameText = (a: string, b: string) =>
  a === b || ((isRichText(a) || isRichText(b)) && descriptionsEqual(a, b));

function sameAttributeValue(desired: unknown, current: unknown): boolean {
  const [a, b] = [attributeTexts(desired), attributeTexts(current)];

  return a.length === b.length && a.every((text, index) => sameText(text, b[index]));
}

/** Compares models (Saleor pages) by slug. */
export const modelComparator = entityComparator<ModelInput>({
  entityType: "Models",

  identify(model) {
    if (!model.slug) {
      throw new Error("Model/Page must have a valid slug");
    }

    return model.slug;
  },

  compareFields(changes, desired, current) {
    changes.value("title", desired.title, current.title);
    changes.managedValue("content", desired.content || undefined, current.content || undefined);
    changes.managedValue("isPublished", desired.isPublished, current.isPublished);
    // Saleor dates a model when it is published, whether or not the config does.
    changes.managedValue(
      "publishedAt",
      desired.publishedAt || undefined,
      current.publishedAt || undefined,
    );

    const desiredType = desired.modelType;
    const currentType = current.modelType;

    if (desiredType !== currentType) {
      changes.record(["modelType"], { current: currentType || null, desired: desiredType || null });
    }

    const desiredAttributes = desired.attributes ?? {};
    const currentAttributes = current.attributes ?? {};
    const labelled = labelledAttributesOf(current);
    const keys = new Set([...Object.keys(desiredAttributes), ...Object.keys(currentAttributes)]);

    for (const key of keys) {
      if (key in labelled && sameAttributeValue(desiredAttributes[key], labelled[key])) continue;

      changes.at("attributes").managedValue(key, desiredAttributes[key], currentAttributes[key], {
        equals: sameAttributeValue,
      });
    }
  },
});
