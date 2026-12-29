---
"@saleor/configurator": patch
---

Reference attributes now find products created moments earlier. Products were looked up through Saleor's search index, which can lag behind, so the reference was skipped with a warning.
