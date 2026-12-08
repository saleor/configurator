---
"@saleor/configurator": patch
---

Breaking: Configurator now needs Node.js 22.18 or later. Node.js 20 and 22.0–22.17 are no longer supported, and installs with `engine-strict` enabled fail on them. The GitHub Action runs on Node.js 24 by default; workflows that set `node-version` below 22.18 need to raise it.
