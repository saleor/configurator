---
"@saleor/configurator": patch
---

`diff` and `deploy` no longer report changes for a shipping method's order weight limits or a shipping price's `currency` when the config leaves them out. A price without a currency was compared as USD, and Saleor's default minimum weight of 0 kg counted as a difference, so these zones showed as changed after every deploy. Saleor takes the currency from the channel; a `currency` you do set is still compared.
