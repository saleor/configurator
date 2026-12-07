---
"@saleor/configurator": patch
---

Lists your config leaves out are now left alone. `deploy` no longer removes every warehouse and channel from a shipping zone defined without `warehouses` or `channels`, and `diff` and `deploy --plan` no longer report removals for a zone's shipping methods, a warehouse's shipping zones, a collection's products, a menu's items or a product's media when the config omits that list. To remove everything, list it as empty (`[]`).
