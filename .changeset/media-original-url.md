---
"@saleor/configurator": patch
---

`introspect` now exports each product image as the URL of its original file instead of a 4096px thumbnail, so copying a store copies the full image. Configs written by earlier versions keep working: their thumbnail URLs still name the same images, so `diff` shows no change and deploy doesn't re-create them. When Saleor can't download a media URL, for example one on a local store, the failure says so, and an existing product keeps its current media instead of losing them.
