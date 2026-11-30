---
"@saleor/configurator": patch
---

`recipe apply` now deploys every section of a recipe. It used to skip warehouses and shipping zones, so `click-and-collect`, `custom-shipping` and `multi-region` reported success without creating them. It now runs the same stages as `deploy`, prints the stage results, and exits with code 5 when some of them fail. The preview counts only changes it will apply, and entities that exist only in Saleor no longer count as changes.
