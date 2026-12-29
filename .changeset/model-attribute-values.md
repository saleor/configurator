---
"@saleor/configurator": patch
---

`deploy` can now create models with attribute values. It used a mutation Saleor doesn't have, so the first deploy of such a model failed and left it empty. Values are now sent with the model itself.

Models also compare correctly after a deploy, instead of showing as changed every time. `introspect` writes attribute values keyed by attribute name, as `deploy` reads them, with numbers, booleans and single values as such; it used to write lists keyed by attribute slug, which `deploy` rejects. Files in the old shape still match the store as long as those values aren't edited; introspect again before changing them. Attributes a config leaves out are left alone.

Reference attributes on models are supported: name a page, collection or category by slug, a product by name, or a variant by SKU. Models deploy before products and collections, so a reference to one created by the same deploy is set by the next deploy.
