---
"@saleor/configurator": patch
---

`deploy` now links warehouses to the shipping zones listed in their `shippingZones`. Only links listed under a zone's `warehouses` used to be deployed, so links written under the warehouse alone, as in the `click-and-collect` recipe, never reached Saleor and `diff` kept reporting them. A link listed on either side now counts, and `diff` compares the combined list on both sides.
