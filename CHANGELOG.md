# saleor-configurator

## 3.23.7

### Patch Changes

- b360343: The GitHub Action sets up Node.js 24 by default instead of 20. Set its `node-version` input to use another version. Configurator still supports Node.js 20 and later.
- 7547ede: `deploy` now warns about what it removes from Saleor. The preview and `deploy --plan` list each removal, such as a shipping method, a menu item, a collection's product or a product's media missing from your config, and confirming a deploy that removes something defaults to no. The old warning about removing attribute values is gone: deploy never removed them. Product media differences now show per image instead of as two whole lists.
- 00085fb: Lists your config leaves out are now left alone. `deploy` no longer removes every warehouse and channel from a shipping zone defined without `warehouses` or `channels`, and `diff` and `deploy --plan` no longer report removals for a zone's shipping methods, a warehouse's shipping zones, a collection's products, a menu's items or a product's media when the config omits that list. To remove everything, list it as empty (`[]`).
- 5332335: `recipe apply` now deploys every section of a recipe. It used to skip warehouses and shipping zones, so `click-and-collect`, `custom-shipping` and `multi-region` reported success without creating them. It now runs the same stages as `deploy`, prints the stage results, and exits with code 5 when some of them fail. The preview counts only changes it will apply, and entities that exist only in Saleor no longer count as changes.
- 0cc256f: The New York warehouses in the `click-and-collect` and `multi-region` recipes now include their state (`countryArea: NY`), which Saleor requires for US addresses.
- f15a0b5: `deploy` now links warehouses to the shipping zones listed in their `shippingZones`. Only links listed under a zone's `warehouses` used to be deployed, so links written under the warehouse alone, as in the `click-and-collect` recipe, never reached Saleor and `diff` kept reporting them. A link listed on either side now counts, and `diff` compares the combined list on both sides.

## 3.23.6

### Patch Changes

- 038bcec: `diff`, the `deploy` preview and `introspect` now report each category on its own, including subcategories. Before, changes to subcategories were folded into their top-level category, a renamed subcategory was never detected (deploy reported no changes), and a subcategory missing from the config showed as a change to its parent. A subcategory moved to another parent is reported as a `parent` change on that category; Saleor can't move categories, so deploy leaves it where it is.

  Every change now reads the same in `diff`, the deploy preview, `introspect` and PR comments: the path to the changed value, then what happens there, e.g. `variants.TEE-S.weight: 1 → 2` or `countries: added SE`. Lists such as shipping methods, countries and channel listings are compared item by item. The `introspect` preview now shows values in the right order (file → Saleor); it used to show them reversed.

  In JSON and library output, each change has a new `path` (one segment per key) and `kind` (`changed`, `added` or `removed`). Match on `path`: `field` is now the path joined with dots and, like `description`, is display text, so some values read differently, e.g. `items/Home.url` becomes `items.Home.url` and `countryRates` becomes `countryRates.FI`.

- 1678b58: Fix the GitHub Action (`action/`). It installs the CLI version released with the action's tag, passes the Saleor URL and token through the environment, runs each command once and reads its outputs from `--json-file`, keeps the CLI's exit code, makes `fail-on-diff` work, stops interpolating diff output into the PR comment script, and posts the PR comment when a policy check fails. `ci-mode` has no effect.
- 266abd0: `introspect`, `validate`, `diff` and `deploy` accept `--json-file <path>`, which writes the JSON result to a file in any output mode. CI steps can keep human-readable output and still read the change counts and exit status.
- 62c2718: Categories, warehouses, shipping zones and shipping methods now support public `metadata` as a key → value map. Only keys listed in config are managed: `deploy` adds or overwrites them and leaves other keys on Saleor untouched, and `diff` reports only those keys. `introspect` brings every public key into the config file, including keys written by apps; once in the file, `deploy` writes the file's value back. Use the new `--metadata-include` / `--metadata-exclude` flags to keep integration-owned keys out of the file.
- 549453e: `diff`, the `deploy` preview, `introspect` and PR comments list model type changes under "Model Types"; they used to appear under "Page Types". In JSON output their `entityType` is now `"Model Types"`, and `--entity-type "Model Types"` selects them (`--entity-type "Page Types"` no longer does). Deploy runs the model types stage, not the page types stage, for a model type change.
- bf1a307: `diff`, the `deploy` preview and `introspect` now report attributes added to or removed from page types and model types, e.g. `attributes.Author: added`. Before, attributes listed with `attribute:` were never compared. A page type without an `attributes` list leaves its assigned attributes unmanaged on deploy. An attribute assigned only in Saleor is reported as "only in Saleor", and deploy leaves it assigned, as it does for product and customer types.
- f4d6145: Fix deploy reports blaming the wrong entities. When one product type, warehouse, collection or customer type failed, every other entity processed in the same batch of 10 was also reported as failed, even though it had been saved. Failures are now reported per entity.
- ee9812e: `deploy` now creates new products in fixed batches of 25 (overridable with `SALEOR_PRODUCT_BATCH_SIZE`) instead of sending all new products in a single `productBulkCreate` request. When a batch hits a 504 or network error, `deploy` polls Saleor by slug before resending only missing products once, continues with remaining batches, logs per-batch progress and duration, and notes that re-running `deploy` is safe.
- 645dd43: `deploy` now updates existing product variants and their channel listings in batches via `productVariantBulkUpdate` (using the variants already fetched by `getProductsBySlugs` instead of querying each SKU one by one) and chunks `productVariantBulkCreate` using `SALEOR_PRODUCT_BATCH_SIZE` (default 25).
- adc4dac: `recipe` commands work in the installed CLI again. They failed with "Failed to load recipe manifest" because the bundled CLI looked for its recipes outside the package.
- 932a07b: Fix first-time deploys leaving collections empty and menu items without their page links. Collections and menus are now deployed after products and models, so the products and pages they reference already exist.
- e488924: When a deploy is stopped by a rate limit or network error that persists through retries, the stages that already ran are now shown in the deployment summary and the deployment report is still saved. Remaining stages are listed as not run. The error message and exit code are unchanged.
- aa2bccd: `deploy` now fails a collection or menu that references a product, channel, category, collection or page that doesn't exist, and names the missing references. Before, it logged a warning, skipped the reference and still reported success.

## 3.23.5

### Patch Changes

- 8efd962: Media on newly created products now keep their configured `externalUrl`. On a product's first deploy the source URL wasn't stored, so `introspect` wrote Saleor's thumbnail URL instead and the next `diff` reported the media as changed.
- 22a79b2: The interactive `deploy` preview no longer says entities missing from your config will be deleted. Deploy never removes them: they're now listed as "Only in Saleor", left out of the change count, and no longer trigger the "cannot be undone" confirmation or show as deleted in the summary. JSON output and `--fail-on-delete` are unchanged.
- a7758fe: Log lines printed while a spinner is running, such as warnings during `introspect`, now appear on their own line above the spinner instead of being written into it.
- 14515ee: Fix a broken sentence in the `start` wizard's first-run message.
- a170fd8: `diff` and `deploy` no longer report changes for fields your config leaves out. A channel without `settings` or `taxConfiguration`, shop settings you don't list, and product or variant channel listings without dates, weight or cost price showed as updates on every deploy, and deploy never sent those fields. A field you omit is now unmanaged, as a whole omitted section already was.
- 58f9d1c: `deploy` now applies changes to channels configured without `settings`, such as a new name, default country or active state. Previously these channels were left unchanged while `deploy` reported success.
- 7f15436: `deploy` now renames existing categories. It reported the rename and success, but Saleor kept the old name.
- 2a45c56: Variants have a `trackInventory` field, and `deploy` no longer turns inventory tracking on for every variant it creates or updates. `introspect` writes the store's value. A variant without the field keeps its current setting, and a new one uses the shop's `trackInventoryByDefault`.

## 3.23.4

### Patch Changes

- 77d7ed7: Product description changes in lists, tables, quotes and code blocks are now detected by `diff` and applied by `deploy`. Previously only paragraph and header text was compared, so these edits were silently skipped. When both sides are EditorJS JSON, changing a block's type (e.g. paragraph to header) is detected too.
- 141949f: The bundled example configurations (`example.yml`, `recipes/`, and the plugin's recipe templates) now pass validation and deploy checks: attributes are declared in `productAttributes`/`contentAttributes` and referenced by name, and fields Saleor doesn't support were removed.
- 7576aee: `introspect` and `diff` now read every category, product type, page type, warehouse, shipping zone, tax class, collection, menu and model. Previously each list stopped at the first 50, so larger stores got an incomplete config file. Collections now list all their products instead of the first 20.
- 583e07a: Fix product diff reporting channel listings and variants in the wrong direction. A listing or variant that exists only in your config is now reported as "will be added" (it used to say "will be removed"), and one that exists only in Saleor is reported as "only in Saleor (deploy does not remove it)". Current and desired values in diff output are no longer swapped for these changes.
- d8cdcdc: `diff` and `deploy` no longer report every remote entity of a section as a deletion when that section is absent from your config. An absent section is now treated as unmanaged; an explicitly empty list (e.g. `channels: []`) still reports remote entities as missing from config. This also stops `--fail-on-delete` from blocking deploys of partial configs and recipes.
- f28a51d: Unknown config keys are now reported instead of silently ignored. `validate`, `diff`, `deploy` and `recipe` print a warning for each key the schema doesn't define, at any level of the file, for example `Unknown key "shop.headrText" is not supported and was ignored`. A key repeated across many entries is reported once with a count. The key is still ignored, so configs that worked before keep working; `validate --json` lists them under `result.warnings`. Unknown keys on channels and channel tax settings now warn too, instead of failing validation.

  `introspect` no longer writes a `slug` on page types; the field was derived from the name and was never read.

## 3.23.3

### Patch Changes

- 8001e3f: Expose Configurator as an in-process library through `createConfigurator` from `@saleor/configurator`. Applications can validate, introspect, diff, and deploy using configuration objects or YAML file paths, with generated TypeScript declarations, typed failures, and silent library operations. The existing CLI remains available.

  Preserve existing addressless warehouses and plain-text attribute values when round-tripping introspected configuration.

- c2e13a2: Fixed several CLI argument-handling bugs:

  - Documented kebab-case flags (`--fail-on-delete`, `--skip-media`, `--report-path`, `--github-comment`, `--output-file`, `--entity-type`, `--dry-run`, `--drift-check`, ...) are now accepted. The camelCase spellings (`--failOnDelete`, ...) keep working.
  - `deploy --verbose` is a plain flag again; before, it expected a value and swallowed the next argument.
  - The main help banner no longer prints on every command run, and command examples no longer appear twice in `--help`.
  - `SALEOR_CONFIG` is now applied when `--config` is not passed. Precedence: `--config` > `SALEOR_CONFIG` > `config.yml`.
  - Flags such as `--plan`, `--include` and `--skip-media` are no longer dropped when the URL or token is entered interactively.
  - `http://` Saleor URLs are now accepted for local instances (`localhost`, `127.0.0.1`, `::1`). All other hosts still require HTTPS.
  - Config paths such as `my..config.yml` are now accepted. Absolute paths in sibling directories (for example `/proj2` when the working directory is `/proj`) are now correctly rejected.
  - `deploy --json` now always prints a JSON envelope: on failures, after a completed deployment, and when cancelled. Nothing else is written to stdout in JSON mode. Exit codes are unchanged.
  - `validate --json` now reports unparseable YAML in the JSON envelope instead of crashing.
  - Error messages and recovery suggestions now name the real command (`pnpm dlx @saleor/configurator`) instead of a non-existent `saleor-configurator` binary, and no longer suggest the unsupported `diff --verbose`.
  - Auto-detected JSON output now suppresses tslog text on stdout, including fatal messages, while collecting logs in the envelope. `--text` retains human-readable logs.
  - Interactive JSON deployment confirmations and warnings go to stderr; confirmation is still required in a real terminal.
  - `introspect --no-backup` disables backups; backups remain enabled by default.
  - `recipe apply` accepts `SALEOR_URL` and `SALEOR_TOKEN`, with explicit flags taking precedence.

- 1d4f06d: Reduce the size of the published CLI and library bundles by removing unused code and redundant exports.
- a2954fa: Fix plugin/schema drift that was causing stale syntax guidance (`attributes`) while CLI validation expected `productAttributes`/`contentAttributes`.

  - Add `schema:sync` and `schema:check` scripts and enforce them in PR CI, release CI, and `prepublishOnly`.
  - Keep Zod schema as the single source of truth and regenerate `schema.json` deterministically.
  - Remove duplicated `plugin/schemas/config.schema.json` snapshot to avoid schema forks.
  - Update plugin validation to use CLI validation first (authoritative), with JSON schema fallback to canonical schema locations.
  - Update plugin docs/templates/skills to stop pointing users to stale top-level `attributes` syntax.
  - Generate JSON schemas for configuration input so CLI and fallback validation accept omitted defaulted fields.

## 3.23.2

### Patch Changes

- 1784baa: Added support for customer types, introduced in Saleor 3.23.

  Two new configuration sections are available:

  - `customerAttributes` — global attributes of Saleor type `CUSTOMER_TYPE`, alongside the existing `productAttributes` and `contentAttributes`.
  - `customerTypes` — customer type definitions, identified by `slug`, with an optional `isDefault` flag and attribute references pointing at `customerAttributes`.

  ```yaml
  customerAttributes:
    - name: Loyalty Tier
      inputType: DROPDOWN
      values:
        - name: Gold
        - name: Silver

  customerTypes:
    - name: Retail
      slug: retail
      isDefault: true
      attributes:
        - attribute: Loyalty Tier
  ```

  Both sections work with `introspect`, `deploy`, `diff` and the `--include`/`--exclude` selectors. Only one customer type may declare `isDefault: true`; more than one is rejected during preflight validation.

  Reading customer types requires the `MANAGE_CUSTOMER_TYPES_AND_ATTRIBUTES` permission. Tokens without it keep working: the section is skipped during introspect with a warning instead of failing the whole run.

- 5c9ead1: Fixed `deploy` rejecting or failing to create a configuration where a product attribute and a content attribute share the same name.

  Saleor enforces attribute uniqueness on slug, not name, so a store can legitimately hold a `PRODUCT_TYPE` and a `PAGE_TYPE` attribute with the same name — for example two attributes both called "Related Products". Introspect writes each into its own section, but preflight validation then refused any name appearing in both `productAttributes` and `contentAttributes`, so deploying an unmodified introspected config failed with:

  ```
  Attribute names must be unique across productAttributes and contentAttributes
  ```

  That rule has been removed. Attribute resolution is scoped by type, so a name shared across sections is not ambiguous. Configurator also no longer sends a name-derived slug when creating attributes. Saleor generates the globally unique slug instead, which prevents two new attributes with the same name from colliding. Duplicate names _within_ a single section are still rejected.

## 3.23.1

### Patch Changes

- 926e390: Make `--include` and `--exclude` consistently scope diff and deploy processing by top-level config section.

  The flags now apply to `diff`, `deploy`, and `introspect` without changing the GraphQL introspection query. Excluded sections are not parsed, compared, or processed independently, and commands reject using include and exclude together.

## 3.23.0

### Major Changes

- d202b3e: Align configurator compatibility with Saleor 3.23.x and adopt Saleor-versioned releases. Configurator 3.23.x targets Saleor 3.23.x, with fixes shipping as configurator patch releases within that support line.

  This release refreshes GraphQL schema/types for Saleor 3.23, removes usage of shop settings removed upstream, adds `shop.useLegacyShippingZoneStockAvailability`, supports `CATEGORY` and `COLLECTION` reference attribute entity types, warns on Saleor minor mismatches, and publishes the supported Saleor minor in generated schema artifacts.

### Minor Changes

- e8ce77e: Improve AI and CI/CD automation with environment variable credentials, non-interactive mode detection, structured JSON output, the `--text` flag, new `validate` and `schema` commands, scoped diff/deploy filters, `deploy --plan --json`, smarter report paths, clearer validation errors, and JSON log collection.

  Also adds portable cross-tool skills and refreshes the Claude Code plugin with JSON-aware workflows, CI/CD guidance, safer pre-deploy validation, and updated agents/commands.

### Patch Changes

- 268eec6: Remove the unused `xlsx` dependency from the package manifest and lockfile.
- 510e909: Deployments now use sandbox-safe API pacing by default, reducing HTTP 429 failures when applying larger configurations to Saleor Cloud sandbox environments. Users deploying to faster unrestricted environments can still tune or disable the request governor with environment variables.

## 1.3.0

### Minor Changes

- d32ae04: Add support for SINGLE_REFERENCE attribute input type across introspect, deploy, and diff operations

### Patch Changes

- 9983129: Update npm in workflows

## 1.2.2

### Patch Changes

- fa4d7f1: Remove redundant registry-url from release workflow setup-node step, as OIDC trusted publishing handles npm authentication

## 1.2.1

### Patch Changes

- 43d188e: Fix npm publish in CI by removing conflicting NPM_TOKEN/NODE_AUTH_TOKEN env vars that override OIDC trusted publishing, and add --provenance flag for supply chain attestation

## 1.2.0

### Minor Changes

- 9b7d9e4: Add Claude Code plugin for AI-powered Saleor configuration

  This plugin enables developers to configure Saleor e-commerce stores using natural language
  conversations with Claude. Features include:

  **Commands (8 total):**

  - `/configurator-workflow` - Complete multi-phase workflow
  - `/configurator-setup` - Interactive store configuration wizard
  - `/configurator-model` - Product modeling wizard with decision frameworks
  - `/configurator-edit` - Menu-driven configuration editing
  - `/configurator-validate` - Schema validation and best practices check
  - `/configurator-review` - Launch config review agent
  - `/configurator-import` - Import from CSV, Excel, or Shopify
  - `/configurator-init` - Initialize config.yml skeleton

  **Agents (5 total):**

  - `config-review` - Analyzes config.yml with confidence scoring
  - `troubleshoot` - Diagnoses deployment failures
  - `discover` - Analyzes existing stores
  - `csv-importer` - Imports tabular data with field mapping
  - `shopify-importer` - Specialized Shopify export import

  **Skills (6 total):**

  - `product-modeling` - Complete domain modeling with decision frameworks
  - `configurator-cli` - CLI commands and flags reference
  - `configurator-schema` - Config.yml structure guide
  - `configurator-recipes` - Pre-built store templates
  - `data-importer` - Import workflows and transformations
  - `saleor-domain` - Entity relationships and GraphQL

  **Hooks:**

  - YAML validation before writes
  - Deployment safety checks (dry-run requirement)
  - CLI result analysis and error handling
  - Task completion quality gate

  **Additional features:**

  - MCP server integration (Context7, Saleor)
  - JSON Schema for config.yml validation
  - User settings template for credentials

- 41f8e49: Add global `productAttributes` and `contentAttributes` sections

  Attributes are now defined once and referenced everywhere. Previously, every product type and page type had to repeat full attribute definitions inline — leading to drift, duplication errors, and verbose configs. Now you declare attributes in top-level `productAttributes`/`contentAttributes` sections and reference them by name.

  - **New config sections**: Define shared attributes once in `productAttributes` (PRODUCT_TYPE) and `contentAttributes` (PAGE_TYPE) sections, then reference by name in product types, page types, and model types
  - **Introspect**: Automatically extracts and deduplicates attributes from the Saleor API into the correct section by type
  - **Deploy**: Attributes stage runs first and populates an in-memory cache (with full choice metadata and entity types). Product types, page types, products, and models all resolve attribute values from cache — zero API calls for attribute lookups during deployment
  - **Validation**: Rejects inline attribute definitions with migration guidance; provides "did you mean?" suggestions for typos against known attribute names
  - **Diff**: Shows attribute changes grouped under "Product Attributes" and "Content Attributes" headers
  - **Stage dependencies**: Products and models now correctly depend on the attributes stage (transitive through their types), ensuring the cache is always populated before resolution
  - **Saleor API fix**: Enforced `choices(first: 100)` limit on all attribute queries to comply with Saleor's connection page size constraint (was 250, causing silent truncation)

- 3dcb52d: Refactor Claude Code plugin to v2.1.0 with streamlined commands and intelligent debugging

  **Commands consolidated from 8 to 6 focused commands:**

  - `/configurator` - Core operations (init, validate, edit, review) in a single entry point
  - `/configurator-fix` - New intelligent debugging with auto-fix and plain language explanations
  - `/recipe` - Quick start with pre-built store recipes (fashion, electronics, food, subscription)
  - `/discover` - Generate config from existing website via chrome-devtools or Saleor introspection
  - `/configurator-model` - Interactive product modeling wizard (unchanged)
  - `/configurator-import` - Data import from CSV, Excel, or Shopify (unchanged)

  **Removed commands:** `/configurator-workflow`, `/configurator-setup`, `/configurator-init`, `/configurator-edit`, `/configurator-validate`, `/configurator-review`

  **Agent changes:**

  - Renamed `discover` agent to `store-analyzer` for clarity
  - Updated agent descriptions and cross-references

  **Skill improvements:**

  - Added cross-references between related skills
  - Improved frontmatter descriptions for better discoverability

  **Other changes:**

  - Removed hooks system (hooks.json, session-context.sh) in favor of simpler approach
  - Added CHANGELOG.md and LICENSE
  - Updated README with new command structure and getting-started workflows

- d0ae747: ### Rate-Limiting Resilience

  Deployments against Saleor Cloud were failing on every run. When Saleor's API responded with "slow down" (rate limit), the configurator treated it as a permanent error instead of waiting and retrying. This caused partial deployments that left stores in an inconsistent state — products created without variants, missing attributes, broken references — requiring manual cleanup.

  **Deployments now complete successfully.** Rate limits are handled automatically with backoff and retry. The same config that previously failed every time now deploys cleanly in all scenarios.

  Before/after on the same config, same Saleor instance:

  - Before: 3/3 deploys failed (exit code 5), 4m30s average, corrupted store state
  - After: 3/3 deploys succeeded (exit code 0), 1m02s average, clean state

  **Faster stage execution** from eliminating error-handling overhead and cascading failures:

  - Categories: 53s → 3.8s
  - Products: 33.5s → 7.6s

  **Request governor** proactively limits request rate to stay under Saleor's limits (configurable via env vars: `GRAPHQL_GOVERNOR_ENABLED`, `GRAPHQL_MAX_CONCURRENCY`, `GRAPHQL_INTERVAL_CAP`, `GRAPHQL_INTERVAL_MS`).

  **Deployment reports now show what happened** when rate limits occur — which operations were throttled, in which stages, and how many retries were needed. Previously this information was lost.

  **Silent data loss fixed.** Attribute resolution failures were silently ignored, causing products to be created with missing attributes and no error reported. These now fail explicitly.

- 11cef9e: Add recipes: pre-built configuration templates for common e-commerce patterns

  New `configurator recipe` command with subcommands:

  - `configurator recipe list [--category <category>]` - Browse available recipes
  - `configurator recipe show <name>` - Preview a recipe's configuration and metadata
  - `configurator recipe apply <name> --url <url> --token <token>` - Apply a recipe to your Saleor instance
  - `configurator recipe export <name> [--output <path>]` - Export a recipe for local customization

  Built-in recipes included:

  - **multi-region** - Configure channels for US, EU, and UK markets with regional warehouses
  - **digital-products** - Product types for digital goods (ebooks, software, subscriptions)
  - **click-and-collect** - Warehouse pickup points with local collection shipping
  - **custom-shipping** - Shipping zones with tiered rates for US, EU, and worldwide

  All commands support `--json` flag for CI/CD automation and scripting.

- 2f97fff: Move deployment reports to managed `.configurator/reports/` directory with auto-pruning

  - Reports now saved to `.configurator/reports/` instead of the project root
  - Auto-prunes to keep only the last 5 reports in the managed directory
  - `--report-path` escape hatch preserved for custom paths (no pruning applied)
  - Cleans up deploy command: removes inline comments, fixes type safety, extracts helper methods

- 25646e5: Add `--skip-media` flag to `diff` and `deploy` commands

  This feature allows users to exclude media fields from comparison and deployment operations when syncing across environments with different media URLs.

  ### New Features:

  - **`--skip-media` flag**: Available on both `diff` and `deploy` commands
  - **Media comparison skipping**: When enabled, media differences are not reported in diff results
  - **Media sync skipping**: When enabled, existing media on target environment is preserved during deployment
  - **CLI feedback**: Clear status messages indicate when media handling is being skipped

  ### Usage:

  ```bash
  # Show diff excluding media differences
  saleor-configurator diff --skip-media

  # Deploy without modifying target media
  saleor-configurator deploy --skip-media
  ```

  ### Technical Improvements:

  - Unified `ComparatorOptions` type using `Pick<DiffOptions, 'skipMedia'>`
  - Removed duplicate `Products` entry from EntityType union
  - Removed redundant `skipMedia` field from `DeploymentContext` (access via `args.skipMedia`)
  - Updated all entity comparators with consistent options signature
  - Added unit tests for skipMedia behavior in ProductComparator

- 5e828ca: Add variant selector attribute configuration to product types

  Users can now specify which variant attributes should be used for variant selection in storefronts (e.g., Size, Color dropdowns) via the `variantSelection` property.

  **New Features:**

  - `variantSelection: true` on variant attributes in YAML config
  - Introspect outputs `variantSelection` for enabled attributes (omits when false for cleaner YAML)
  - Diff shows variant selection changes
  - Validation ensures only supported input types (`DROPDOWN`, `BOOLEAN`, `SWATCH`, `NUMERIC`) can use variant selection
  - Works with both inline and referenced attributes

  **Example:**

  ```yaml
  productTypes:
    - name: T-Shirt
      variantAttributes:
        - name: Size
          inputType: DROPDOWN
          variantSelection: true
          values:
            - name: Small
            - name: Medium
            - name: Large
        - name: Color
          inputType: SWATCH
          variantSelection: true
  ```

### Patch Changes

- 79010d2: Deduplicate product types and page types during introspect

  The Saleor GraphQL API occasionally returns duplicate product type and page type entries in paginated edges. The first occurrence contains real attributes; subsequent duplicates have empty attribute arrays. Previously these all passed through to `config.yml`, causing duplicate entries with missing data.

  Introspect now deduplicates by name, keeping only the first occurrence (which has the real attributes) and logging a warning for each skipped duplicate. Verified against a live Saleor instance that returned 8 duplicate product type edges.

- ae25834: docs: add comprehensive domain modeling documentation

  - Add Domain Modeling section to README with core entities, attributes, and examples
  - Expand example.yml with taxClasses, collections, pageTypes, models, and menus
  - Add Domain Modeling Errors section to TROUBLESHOOTING.md
  - Add Attribute System section to ENTITY_REFERENCE.md with all attribute types

- 336a577: Set up plugin distribution for Claude Code marketplace and directory submission

  - Enrich root `.claude-plugin/marketplace.json` with `$schema`, `metadata` (version, homepage), plugin `category`, and `keywords` for marketplace discovery
  - Fix README install instructions: replace deprecated `/install-plugin` with current `/plugin marketplace add` and `/plugin install` syntax
  - Add "From Official Directory" install section for post-approval directory installs

- 6e080db: Improve skill file quality: enrich trigger keywords in descriptions, standardize description format to "Use when..." style, and fix version bump on product-modeling plugin skill

## 1.1.0

### Minor Changes

- 9ef53d2: Add CI/CD integration with GitHub Actions support

  - CLI flags: `--json`, `--githubComment`, `--plan`, `--failOnDelete`, `--failOnBreaking`
  - GitHub Action for automated workflows
  - Workflow templates for PR preview, deploy, and drift detection

- 7b7c776: Add Claude Code rules, hooks, and structured development workflows

  - Move CLAUDE.md to .claude/ for better organization
  - Add contextual rules that auto-load based on file patterns
  - Add skill evaluation hook for reliable skill activation
  - Add speckit commands for structured feature planning
  - Include demo configurations and templates

### Patch Changes

- ba73c08: Fix bulk product operations not wrapping descriptions as EditorJS JSON

  - Extract `wrapDescriptionAsEditorJS` method to consolidate description handling
  - Fix `bootstrapProductsBulk` create path missing EditorJS wrapping
  - Fix `bootstrapProductsBulk` update path missing EditorJS wrapping
  - Add JSON.parse validation to catch invalid JSON-like strings (e.g., "{Contact us}")
  - Log warning when description looks like JSON but fails to parse
  - Add comprehensive tests for edge cases (empty, whitespace, invalid JSON)

- 46da767: Fix model update failing with "attributeIds" required error

  - Include attributes directly in pageUpdate mutation instead of using separate pageAttributeAssign call
  - Resolves deployment failures when updating models with attribute values

- 97bcf71: Optimize Claude Code skills and add Serena memories for AI-assisted development

  - Add new `adding-entity-types` skill with complete E2E workflow documentation
  - Update all 9 existing skills with improved descriptions and cross-references
  - Add project-specific Serena memories (architecture, patterns, testing)
  - Update Serena workflow tips with Configurator-specific examples

## 1.0.0

### Major Changes

- 057c56a: **Bulk Mutations: 95% Faster Deployments**

  Replaced sequential individual GraphQL mutations with bulk operations to eliminate N+1 query problem. Deployments now complete in 18 seconds instead of 5.7 minutes.

  **Breaking Changes**
  None. All changes are backward compatible.

  **What Changed**

  - **Products**: Use `productBulkCreate` mutation (30 calls → 1 call)
  - **Attributes**: Use `attributeBulkCreate` mutation (50+ calls → 1 call)
  - **Variants**: Use `productVariantBulkCreate` mutation (60+ calls → 1 call)
  - **New utility**: `processInChunks()` for batch processing with configurable delays
  - **Applied chunking**: Product Types, Collections, Warehouses (10 items/batch, 500ms delays)

  **Performance Impact**

  ```
  API Calls:       170+ → 18      (90% reduction)
  Deployment Time: 5.7min → 18sec (95% faster)
  Rate Limit 429s: 50+ → 0        (eliminated)
  Success Rate:    60% → 100%
  ```

  **Bug Fixes**

  - Fixed pagination limit: Changed from 250 to 100 (Saleor max)
  - Fixed attribute resolver method calls
  - Fixed duplicate product references in variant creation

  **For Developers**

  No action required. Existing deployment configurations work as-is. Large deployments (30+ products) will now complete reliably without rate limiting errors.

  See `docs/adr/001-bulk-mutations-optimization.md` for technical details.

### Patch Changes

- c903953: **Bug Fixes for Bulk Mutations Optimization**

  Fixed critical issues discovered during bulk mutations testing:

  - **CXE-1108**: REFERENCE attributes now include `entityType` during introspection. Added validation that throws clear errors when REFERENCE attributes are missing required entityType.
  - **CXE-1194**: Fixed variant creation failing silently. `productVariantBulkCreate` now receives `product: ID!` at mutation level.
  - **CXE-1195**: Added `isAvailableForPurchase` and `availableForPurchaseAt` to product channel listing introspection.
  - **CXE-1196**: Fixed menu URL validation errors. URLs are now properly coerced to strings.
  - **CXE-1197**: Fixed SKU defaulting to variant ID. Empty SKUs now remain empty.
  - **GraphQL Fix**: Removed invalid `path` field from bulk mutation error queries.
  - **Channel Fix**: Reordered operations to update product channel listings before creating variants.

## 0.15.0

### Minor Changes

- 0d2e02d: ### Product media idempotency

  - Persist the original `externalUrl` in Saleor metadata during deploys so repeated runs stop diffing on Saleor-generated thumbnails.
  - Rehydrate that metadata when diffing and bootstrapping, letting the CLI compare against the real source URL.
  - Add `config.yml` support for media arrays round-tripped from Saleor.

  ### Resilience and pagination

  - Harden the product pagination query to mirror the main config selection and validated its shape with a unit test to prevent future regressions.
  - Slow down pagination/choice fetches to avoid Saleor rate limiting.

  ### Using external media

  Add `media` entries under a product to declare external assets:

  ```yaml
  products:
    - name: "New York City Museum"
      slug: "new-york-city-museum"
      # … other fields …
      media:
        - externalUrl: "https://upload.wikimedia.org/wikipedia/commons/9/94/Ashmolean.jpg"
          alt: "Museum exterior"
  ```

  The configurator now keeps this URL consistent across deploys even when Saleor transforms it into a thumbnail.

### Patch Changes

- a35aae8: Fix menu items not linking to categories when created via configurator.

  Menu items specified with category slugs (e.g., `category: "photobooks"`) now properly resolve to category IDs and link correctly in Saleor. Previously, the MenuService was missing required dependencies (CategoryService, CollectionService, ModelService), causing category resolution to be skipped and resulting in `category: null` in the API response.

  This fix ensures menu structures work correctly in storefronts by injecting the necessary services during MenuService initialization.

- ede44b6: Fixed the bug when product media properties didn't surface in the schema & were ignored while parsing the config.

## 0.14.0

### Minor Changes

- 72e807c: **Complete Product Management Support**

  Added full product management capabilities to the Saleor Configurator. You can now manage your entire product catalog through YAML configuration with complete round-trip integrity.

  **Key Features:**

  - Product lifecycle management with variants through YAML configuration
  - Multi-channel pricing and availability configuration for product variants
  - Support for all attribute types (plain text, dropdown, reference) with validation
  - SKU-based idempotency for reliable product variant updates
  - Detailed diff detection showing exact changes to be applied
  - Slug-based product identification for consistent cross-environment behavior

  **Workflow Integration:**

  - `introspect`: Download complete product catalog to YAML files
  - `diff`: Preview exact product changes before deployment
  - `push`: Deploy configurations with automatic create/update detection

  **Example Configuration:**

  ```yaml
  products:
    - name: "The Clean Coder"
      slug: "clean-coder"
      productType: "Book"
      category: "programming"
      variants:
        - name: "Hardcover"
          sku: "CLEAN-CODER-HC"
          price: 39.99
        - name: "Paperback"
          sku: "CLEAN-CODER-PB"
          price: 29.99
      channelListings:
        - channel: "default"
          isPublished: true
          availableForPurchase: "2024-01-01"
  ```

  This completes the "commerce as code" workflow for product management alongside existing support for channels, categories, and product types.

- d1ec7fd: This release focuses on stability, clarity and scale across the whole flow (introspect → diff → deploy). It removes “nothing changed” updates, prevents product‑creation errors, makes previews more useful, and handles large catalogs reliably.

  ## New

  - Safer product creation: the configurator now ensures required attribute values exist before creating products. This prevents occasional product‑creation failures when many products use the same new value.
  - Richer create previews: product Creates now show product type, category, key attributes, and per‑variant channel prices.

  ## Improved

  - Cleaner diffs: product descriptions are compared by visible text only, so diffs show meaningful content changes rather than raw JSON noise.
  - Duplicate protection: if duplicate slugs/names are detected, deploy/diff is blocked with a clear, styled message and guidance on what to fix.

  ## Fixed

  - Phantom updates removed: channel publish dates are normalized so format‑only differences no longer show as updates.
  - Repeated “Create” suggestions eliminated: remote introspection now retrieves all products, not just the first page.

  ## Performance & Scale

  - Large catalogs deploy more predictably with fewer redundant lookups and complete remote introspection.

  ## Notes

  - No breaking changes.
  - If deploy is blocked by duplicates, make the slugs/names unique in config.yml and rerun.

## 0.13.0

### Minor Changes

- 8ea51cd: Added support for Collections, Menus, and Models entity types. These can now be managed through configuration files with full introspect, diff, and deploy functionality. The deployment pipeline was extended from 10 to 14 stages to accommodate the new entity types.

### Patch Changes

- 180e8a2: Update documentation for comprehensive bootstrap guidance

  - **README.md**: Enhanced configuration example showcasing all entity types (taxClasses, collections, models, menus, etc.), improved quickstart flow, and complete entity reference guide
  - **SCHEMA.md**: Added documentation for missing entities (taxClasses, collections, models, menus, modelTypes) with examples and field descriptions
  - **example.yml**: Added strategic comments, section organization, and educational patterns for better bootstrap experience
  - Removed outdated limitations and misleading information
  - Documentation now accurately reflects the tool's evolution into a comprehensive "commerce as code" platform

## 0.12.0

### Minor Changes

- 15b5bf9: Enhanced error handling with actionable recovery suggestions. Errors now display specific fix instructions and relevant CLI commands. Fixed page type reference attributes to require entityType field. Deployment failures show clear success/failure breakdown per entity.

## 0.11.0

### Minor Changes

- f5b85c7: Added support for warehouses and shipping zones configuration. You can now manage warehouse locations, shipping zones, and shipping methods as code, enabling multi-region fulfillment setups and complex shipping rules across your Saleor instances.
- 551c736: Introduce recipe system with 7 production-ready e-commerce templates

  Launch a new recipe system that enables developers to instantly bootstrap Saleor stores for specific business models. Each recipe provides a complete, production-ready configuration that can be deployed with a single command.

  Available recipes:

  - **Marketplace**: Multi-vendor platform with vendor management, commission tracking, and order splitting
  - **Fashion**: Apparel and accessories with size charts, color swatches, and seasonal collections
  - **B2B**: Wholesale operations with volume pricing, payment terms, and approval workflows
  - **Digital Products**: Software, ebooks, and subscriptions with automatic delivery and license management
  - **Multi-Region**: International commerce with multiple currencies, channels, and localized experiences
  - **Click & Collect**: Omnichannel retail with BOPIS, curbside pickup, and store integration
  - **Custom Shipping**: Advanced logistics with complex rules, multi-carrier support, and freight options

  Quick start: `npx @saleor/configurator init --recipe marketplace`

  Each recipe includes comprehensive documentation, customization guides, and industry best practices.

### Patch Changes

- 7bc0629: Added support for product channel listings and fixed entity identification issues

  - Products and variants can now be configured with channel-specific pricing and visibility settings
  - Fixed duplicate detection by using slugs as identifiers for categories, channels, and products instead of names
  - Enables multi-channel commerce with per-channel product availability and pricing

- 5d1cb70: Fixed channel creation for Balkan countries by adding missing currency codes to validation schema

  - Added support for BAM (Bosnia and Herzegovina Convertible Mark), HRK (Croatian Kuna), and RSD (Serbian Dinar)
  - Channels for Croatia, Slovenia, Bosnia and Herzegovina, and Serbia can now be created successfully
  - Issue was caused by overly restrictive currency validation that didn't match Saleor's actual capabilities

- ffb34d2: Fixed recursive subcategory support to handle unlimited hierarchy depths. Previously, introspection would flatten category hierarchies, and deployment only supported single-level nesting. Now categories maintain their full tree structure during introspection, deployment, and diff operations, enabling proper round-trip integrity for complex category hierarchies.

## 0.10.6

### Patch Changes

- 71b757d: Fixed npx installation failures by removing problematic postinstall script that required devDependencies. The postinstall script was trying to run tsx commands that aren't available when installing via npx/pnpm dlx, causing installation to fail. Generated files are now created during the build process and included in the published package.

## 0.10.5

### Patch Changes

- 0aa86bb: Added comprehensive schema documentation with automatic generation. The new SCHEMA.md file provides detailed documentation of all configuration fields, types, and validation rules, automatically generated from the Zod schema using native v4 JSON schema capabilities.
- 5bf86b0: Fixed category slug being skipped during creation

## 0.10.4

### Patch Changes

- ffa236e: Fixed npx compatibility for ESM CLI package. Added ESM wrapper to resolve execution issues when using `npx @saleor/configurator start` command, while maintaining full compatibility with `pnpm dlx` and direct execution.

## 0.10.3

### Patch Changes

- d425e55: Fixed the bin resolution in npx.

## 0.10.2

### Patch Changes

- fa07ca8: Fixed the issue when npm was trying to fetch schema post install.

## 0.10.1

### Patch Changes

- 52a6de4: Bundle CLI with `tsup` for improved reliability and performance.

## 0.10.0

### Minor Changes

- 129083f: Improved user onboarding with enhanced start command. First-time users now get a welcoming introduction explaining what Saleor Configurator is, followed by guided setup. Returning users see a clean action menu. Consolidated all first-time user logic into the start command, making introspect purely functional.

### Patch Changes

- f5b85c7: Fixed entity identification to use slugs instead of names for categories and channels. Entities with the same name but different slugs are now correctly handled as separate entities, resolving duplicate detection issues. Also improved validation method naming from `validateUniqueNames` to `validateUniqueIdentifiers` for clarity.

## 0.9.0

### Minor Changes

- f9d464d: Improved error handling for deploy command with specific exit codes and actionable error messages. Deploy operations now provide clear feedback when errors occur, including network issues (exit code 3), authentication failures (exit code 2), and validation errors (exit code 4). Added --verbose flag for detailed error information useful for debugging.

### Patch Changes

- f5dd91e: Fix introspect command ignoring include/exclude flags

  The introspect command now properly respects `--include` and `--exclude` flags to selectively retrieve configuration sections. Previously, these flags were parsed but ignored, causing the entire configuration to be saved regardless of the specified filters. This fix enables focused configuration management workflows.

- 67322af: Fix inconsistent diff results between commands

  Resolved an issue where diff operations could produce inconsistent results when used across different commands. The DiffService is now properly shared through the service container as a singleton, ensuring consistent configuration comparison behavior throughout the application.

- b745504: Fix page type attribute comparison in diff command

  Page type attributes were being ignored during diff operations due to inverted filtering logic. The comparator was incorrectly removing valid attributes instead of keeping them. This fix ensures page type attribute changes are properly detected and can be deployed.

- f7c4c6b: Fix introspect command creating invalid attribute definitions

  The introspect command now properly generates attribute references for shared attributes. When an attribute is used across multiple product types or page types, it's automatically converted to reference syntax (e.g., `attribute: "Color"`) rather than duplicating the full definition. This prevents duplicate attribute errors during subsequent deployments.

- 38e7ca2: Fix category parent-child relationship detection in diff

  Category comparisons now properly detect changes in nested subcategory structures. The diff command will show parent context for subcategory changes (e.g., 'In "Laptops": Subcategory "Gaming Laptops" added'), making it clear where in the hierarchy changes occurred. Previously, only top-level category changes were detected.

- 1233c85: Fix deployment failures caused by duplicate entities in Saleor

  Deployments no longer fail when Saleor contains duplicate entities (e.g., multiple page types or product types with the same name). The system now deduplicates remote entities automatically while warning about duplicates found. Additionally, improved exact-match logic prevents creating new duplicates during deployment.

- 1f08510: Merge category introspection with attribute normalization

  Combined the category introspection feature (Bug #8) with the attribute reference normalization feature (Bug #4). The configuration service now properly maps categories from remote Saleor instances while also preventing duplicate attribute definition errors during deployment.

- 8bb671e: Fix channel isActive field not being tracked in diff comparison

  The diff command was not detecting changes to the `isActive` field on channels, causing deployment issues when trying to enable or disable channels. This field is now properly tracked and compared.

- 90032b8: Fix duplicate attribute error when redeploying configurations

  Previously, pushing a configuration that contained attributes already present in Saleor (from previous deployments) would fail with a duplicate attribute error. The system now correctly reuses existing attributes instead of attempting to recreate them, making redeployments more reliable.

## 0.8.0

### Minor Changes

- cd9183e: ## New Deploy Command

  ### Breaking Change

  - Renamed `push` to `deploy` for better clarity
  - Simplified flags: removed `--skip-diff` and `--force`, added `--ci` for automation

  ### What's New

  **🚀 Real-time Progress Tracking**
  See exactly what's happening during deployment with visual progress indicators and stage-based execution.

  **📊 Enhanced Diff Preview**
  Always see what will change before deployment with improved formatting and grouped changes by entity type.

  **🛡️ Safety First**

  - Mandatory diff preview prevents surprises
  - Two-tier confirmation (extra warning for deletions)
  - CI mode (`--ci`) for automated deployments

  **📈 Deployment Reports**
  Automatic JSON reports with timing, changes applied, and summary statistics. Use `--report-path` to customize location.

  **🎯 Better Error Messages**
  Context-aware guidance for common issues like network, authentication, or configuration errors.

  ### Usage

  ```bash
  # Interactive deployment
  pnpm dlx @saleor/configurator deploy --url https://store.saleor.cloud/graphql/ --token your-app-token

  # CI/CD deployment
  pnpm dlx @saleor/configurator deploy --url https://store.saleor.cloud/graphql/ --token your-app-token --ci

  # Custom report location
  pnpm dlx @saleor/configurator deploy --url https://store.saleor.cloud/graphql/ --token your-app-token --report-path ./deploy-report.json
  ```

  ### Migration

  - Change `push` → `deploy`
  - Remove `--skip-diff` (diff always shown)
  - Replace `--force` with `--ci`

## 0.7.0

### Minor Changes

- ea1a819: Add `isShippingRequired` field to product type

  Product types now support the `isShippingRequired` boolean field to control whether products of this type require shipping. This defaults to `false` (unshippable by default).

  **Example:**

  ```yaml
  productTypes:
    - name: Book
      isShippingRequired: true
    - name: E-Book
      isShippingRequired: false
  ```

- ea1a819: Improve attribute duplicate handling

  Enhanced attribute handling to prevent duplicate definitions and encourage the use of reference syntax:

  - Added `DuplicateAttributeDefinitionError` for better error messaging when attributes are defined multiple times
  - Check for existing attributes globally before creating new ones
  - Suggest using reference syntax (`attribute: "AttributeName"`) when attributes already exist elsewhere
  - Allow full attribute input once, but encourage references for reuse

  This prevents conflicts and promotes better configuration practices by encouraging attribute reuse through the reference syntax.

### Patch Changes

- 7bfe8d9: Fixed the issue where channelListings are required for a variant.
- eeb25d3: Fixed the issue where the reference attribute syntax didn't work for page types. From now on, you can reference existing attributes in page types the same way as in product types.
- ea1a819: Remove support for description field in products

  The description field has been removed from the product schema as it was not being used by the product service. This simplifies the product configuration and removes unused fields.

## 0.6.0

### Minor Changes

- a42da43: Fixed introspect command diff perspective to correctly show changes from remote to local configuration. Added selective filtering with --include/--exclude options, CI mode for automation, and multiple output formats (table, JSON, YAML). Enhanced user experience with actionable error messages, progress indicators, confirmation prompts with change summaries, and operation timing. Added --backup flag (defaults to true) and --verbose mode.

## 0.5.1

### Patch Changes

- 4b9a651: Improved error messages. Now, Configurator should provide helpful error messages when distinguishing different types of errors (schema validation, GraphQL, configuration logic etc.).
- da7641e: Fixed the error when schema validation didn't see `null` as a correct value for some of the shop settings.

## 0.5.0

### Minor Changes

- 110c477: Extend product type attributes to include variant attributes

  Now, instead of one `attributes` key (which pointed to product attributes), you can define both `productAttributes` and `variantAttributes` in the config.

- 110c477: Added referencing existing attributes by name

  Instead of providing the same attribute input several times, you can now declare it once and reference it by name in the product type input.

  **Example:**

  ```yaml
  productTypes:
    - name: Book
      productAttributes:
        - name: Author
          inputType: PLAIN_TEXT
        - name: Genre
          inputType: DROPDOWN
          values:
            - name: Fiction
            - name: Non-Fiction
            - name: Fantasy
    - name: E-Book
      productAttributes:
        - attribute: Author # Reference an existing attribute by slug
        - attribute: Genre # Reference an existing attribute by slug
        - name: File Format # New attribute
          inputType: DROPDOWN
          values:
            - name: PDF
            - name: EPUB
            - name: MOBI
  ```

### Patch Changes

- bc3be7b: Rename `interactive` command to `start`.

## 0.4.0

### Minor Changes

- e3c6287: ## Refactor Pull into Introspect with Enhanced Interactive CLI

  ### 🔄 Command Rename & Functionality

  - **Renamed** `pull` command to `introspect` for better semantic clarity
  - **Updated** package.json script from `pull` to `introspect`
  - **Enhanced** introspect command with intelligent diff-based workflow

  ### 🎯 Smart Introspection Features

  - **Automatic diff analysis** - Shows changes before overwriting local files
  - **Interactive confirmation prompts** - Asks for user consent when overwriting existing configurations
  - **Intelligent handling of invalid local configs** - Detects and offers to replace malformed configuration files
  - **Backup creation** - Automatically creates timestamped backups before overwriting
  - **Dry-run mode** (`--dry-run`) - Preview changes without making modifications
  - **Force mode** (`--force`) - Skip all confirmations for automated workflows

  ### 🎮 Interactive CLI Experience

  - **New interactive utilities** (`src/lib/utils/interactive.ts`):
    - `confirmPrompt()` - Interactive y/n confirmation with customizable defaults
    - `selectPrompt()` - Multiple choice selection interface
    - `displayDiffSummary()` - Formatted diff summary with change statistics
  - **Enhanced command help system** with detailed examples and environment variable documentation
  - **Improved error handling** with contextual suggestions and troubleshooting tips

  ### 🛠 CLI & Command Improvements

  - **Enhanced argument parsing** with better validation and error messages
  - **Comprehensive help text** showing required/optional arguments with descriptions
  - **Environment variable support** with clear documentation (SALEOR_URL, SALEOR_TOKEN, etc.)
  - **Improved URL validation** with automatic GraphQL endpoint correction
  - **Better error categorization** (network, auth, config, etc.) with specific guidance

## 0.3.0

### Minor Changes

- 6cb96d2: Add `diff` command

  Introduces a comprehensive `diff` command that compares local YAML configuration with remote Saleor instance state, enabling users to preview changes before applying them. This release also includes significant CLI/DX improvements across all commands.

  ## Key Features

  - **Configuration Diff**: Compare local YAML config with remote Saleor state without affecting data
  - **Multiple Output Formats**: Table, summary, and JSON formats for different use cases
  - **Entity-Level Analysis**: Detailed comparison of shops, channels, product types, categories, and attributes
  - **Enhanced CLI Experience**: Improved error handling, help system, and user-friendly messages
  - **Comprehensive Testing**: Full test coverage with reorganized test structure for better maintainability

  ## Usage

  ```bash
  pnpm diff                 # Show differences in table format
  pnpm diff --json          # Machine-readable JSON output
  pnpm diff --config custom.yml  # Compare specific config file
  ```

## 0.2.0

### Minor Changes

- 14fd641: Create vs Update Schema Design

  Introduces minimal create inputs vs full update inputs for "commerce as code" workflow where local configuration serves as the single source of truth.

- 70d934a: Product Creation Support

  Add product creation with variants, SKUs, automatic reference resolution, and idempotent operations

### Patch Changes

- c4ea2e9: Add versioning support with Changesets for tracking breaking changes and generating changelogs
