---
"@saleor/configurator": patch
---

A failed product deploy now says why. Each failed product is listed in the deployment report with Saleor's error and the part it rejected, for example `Created, but Saleor rejected part of it: media.0.mediaUrl: Failed to fetch media from URL. (<url>)`, so you can tell a product that was created without its media from one that was not created. Media and channel listings that fail to sync for an existing product are now reported as failures instead of a successful deploy with the media missing. Library hosts can read these per-product results from each stage's `entities`.
