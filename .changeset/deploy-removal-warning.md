---
"@saleor/configurator": patch
---

`deploy` now warns about what it removes from Saleor. The preview and `deploy --plan` list each removal, such as a shipping method, a menu item, a collection's product or a product's media missing from your config, and confirming a deploy that removes something defaults to no. The old warning about removing attribute values is gone: deploy never removed them. Product media differences now show per image instead of as two whole lists.
