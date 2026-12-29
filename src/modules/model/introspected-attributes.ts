import type { ModelInput } from "../config/schema/schema";

/**
 * Attribute values as introspect wrote them up to 3.23.7: display labels, by attribute slug.
 * Files in that shape are still in use, so an unedited one has to match the store it came from.
 */
type LabelledAttributes = Readonly<Record<string, readonly string[]>>;

/** Kept beside the models read from Saleor, so it never reaches a config file. */
const labelledAttributes = new WeakMap<ModelInput, LabelledAttributes>();

export function rememberLabelledAttributes(model: ModelInput, attributes: LabelledAttributes) {
  labelledAttributes.set(model, attributes);
}

/** Empty for models that weren't read from Saleor. */
export const labelledAttributesOf = (model: ModelInput): LabelledAttributes =>
  labelledAttributes.get(model) ?? {};
