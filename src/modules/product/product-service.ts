import type { AttributeValueInput } from "../../lib/graphql/graphql-types";
import { logger } from "../../lib/logger";
import { isTransientError } from "../../lib/utils/error-classification";
import { ServiceErrorWrapper } from "../../lib/utils/error-wrapper";
import { delay } from "../../lib/utils/resilience";
import {
  cachedToResolverAttribute,
  type IAttributeCache,
  type ResolverAttribute,
} from "../attribute/attribute-cache";
import { EntityNotFoundError } from "../config/errors";
import type { ProductInput, ProductMediaInput, ProductVariantInput } from "../config/schema/schema";
import { AttributeResolver } from "./attribute-resolver";
import {
  DEFAULT_TIMEOUT_POLL_DEADLINE_MS,
  DEFAULT_TIMEOUT_POLL_INTERVAL_MS,
  getProductBulkBatchSize,
  isUncertainBulkCreateError,
  type ProductBulkCreateBatchOptions,
  splitIntoBatches,
} from "./bulk-create-batching";
import { ProductBootstrapError, ProductError } from "./errors";
import { extractSourceUrlFromMetadata } from "./media-metadata";
import { canonicalMediaUrl, thumbnailRouteMediaId } from "./media-url";
import type {
  ExistingProductVariantSummary,
  Product,
  ProductMedia,
  ProductMediaCreateInput,
  ProductOperations,
  ProductUpdateInput,
} from "./repository";

type ProductServiceRefs = {
  getPageBySlug?: (slug: string) => Promise<{ id: string } | null>;
  getChannelIdBySlug?: (slug: string) => Promise<string | null>;
  getAttributeByNameFromCache?: (name: string) => ResolverAttribute | null;
  getProductTypeIdByName?: (name: string) => Promise<string | null>;
  getCategoryIdBySlug?: (slug: string) => Promise<string | null>;
};

export class ProductService {
  private attributeResolver: AttributeResolver;

  constructor(
    private repository: ProductOperations,
    refs?: ProductServiceRefs,
  ) {
    this.attributeResolver = new AttributeResolver(repository, refs);
    this.refs = refs;
  }

  private refs?: ProductServiceRefs;

  // Deployment-scoped caches
  private productTypeIdCache: Map<string, string> = new Map(); // key: name lower
  private categoryIdCache: Map<string, string> = new Map(); // key: slug lower

  setAttributeCache(cache: IAttributeCache) {
    this.refs = {
      ...(this.refs || {}),
      getAttributeByNameFromCache: (name: string) => {
        const cached = cache.get("product", name);

        return cached ? cachedToResolverAttribute(cached) : null;
      },
    };
    this.attributeResolver.setRefs(this.refs);
  }

  /**
   * Pre-populate category cache to avoid individual API calls during product processing.
   * This fetches all categories once and caches them by slug.
   */
  primeCategoryCache(categories: Array<{ id: string; slug: string; name?: string | null }>) {
    for (const category of categories) {
      const key = (category.slug || "").toLowerCase();

      if (key) {
        this.categoryIdCache.set(key, category.id);
      }
    }
    logger.debug(`Category cache primed with ${categories.length} categories`);
  }

  /**
   * Wraps a plain text description in EditorJS JSON format.
   * If the description is already valid JSON, it passes through unchanged.
   * If it looks like JSON but is invalid, logs a warning and wraps as plain text.
   *
   * @param description - Raw description string from config
   * @returns EditorJS JSON string, or undefined if empty/whitespace
   */
  private wrapDescriptionAsEditorJS(description: string | undefined): string | undefined {
    if (!description || description.trim() === "") {
      return undefined;
    }

    const raw = description.trim();

    // Check if it looks like JSON (starts and ends with braces)
    if (raw.startsWith("{") && raw.endsWith("}")) {
      try {
        JSON.parse(raw);

        return raw; // Valid JSON, pass through unchanged
      } catch {
        // Looks like JSON but isn't - likely user error like "{Contact us}"
        logger.warn("Description looks like JSON but failed to parse, wrapping as plain text", {
          preview: raw.length > 100 ? `${raw.substring(0, 100)}...` : raw,
        });
        // Fall through to wrap as plain text
      }
    }

    // Wrap plain text in EditorJS format
    return JSON.stringify({
      time: Date.now(),
      blocks: [
        {
          id: `desc-${Date.now()}`,
          data: { text: raw },
          type: "paragraph",
        },
      ],
      version: "2.24.3",
    });
  }

  private async resolveProductTypeReference(productTypeName: string): Promise<string> {
    return ServiceErrorWrapper.wrapServiceCall(
      "resolve product type reference",
      "product type",
      productTypeName,
      async () => {
        const cached = this.productTypeIdCache.get(productTypeName.toLowerCase());

        if (cached) return cached;

        const productType = await this.repository.getProductTypeByName(productTypeName);

        if (!productType) {
          throw new EntityNotFoundError(
            `Product type "${productTypeName}" not found. Make sure it exists in your productTypes configuration.`,
          );
        }
        this.productTypeIdCache.set(productTypeName.toLowerCase(), productType.id);

        return productType.id;
      },
      ProductError,
    );
  }

  async getProductBySlug(slug: string): Promise<Product | null | undefined> {
    return this.repository.getProductBySlug(slug);
  }

  private async resolveCategoryReference(categoryPath: string): Promise<string> {
    return ServiceErrorWrapper.wrapServiceCall(
      "resolve category reference",
      "category",
      categoryPath,
      async () => {
        const cached = this.categoryIdCache.get(categoryPath.toLowerCase());

        if (cached) return cached;

        const category = await this.repository.getCategoryByPath(categoryPath);

        if (!category) {
          const suggestions = this.buildCategorySuggestions(categoryPath);

          throw new EntityNotFoundError(`Category "${categoryPath}" not found. ${suggestions}`);
        }
        this.categoryIdCache.set(categoryPath.toLowerCase(), category.id);

        return category.id;
      },
      ProductError,
    );
  }

  private buildCategorySuggestions(categoryPath: string): string {
    const suggestions = [
      "Make sure it exists in your categories configuration.",
      "Categories must be referenced by their slug (not name).",
    ];

    // Add specific guidance based on the path format
    if (categoryPath.includes("/")) {
      suggestions.push("For nested categories, use the format 'parent-slug/child-slug'.");
    } else {
      suggestions.push(
        "For subcategories, you can reference them directly by slug (e.g., 'juices') or with full path (e.g., 'groceries/juices').",
      );
    }

    suggestions.push("Run introspect command to see available categories.");

    return suggestions.join(" ");
  }

  private async resolveChannelReference(channelSlug: string): Promise<string> {
    return ServiceErrorWrapper.wrapServiceCall(
      "resolve channel reference",
      "channel",
      channelSlug,
      async () => {
        // Prefer injected channel resolver (channel service cache)
        if (this.refs?.getChannelIdBySlug) {
          const id = await this.refs.getChannelIdBySlug(channelSlug);

          if (id) return id;
        }

        const channel = await this.repository.getChannelBySlug(channelSlug);

        if (!channel) {
          throw new EntityNotFoundError(
            `Channel "${channelSlug}" not found. Make sure it exists in your channels configuration.`,
          );
        }

        return channel.id;
      },
      ProductError,
    );
  }

  private async resolveAttributeValues(
    attributes: Record<string, string | string[]> = {},
  ): Promise<AttributeValueInput[]> {
    return this.attributeResolver.resolveAttributes(attributes);
  }

  private normalizeExternalMediaUrl(url: string): string {
    return url.trim();
  }

  /**
   * Identifies the media a URL points at, so the same media matches whichever URL form names
   * it: a Saleor thumbnail route (`/thumbnail/<id>/<size>/`) by host and media ID, a Saleor
   * thumbnail file by its original's URL, any other URL by host and file name.
   */
  private extractMediaFingerprint(url: string): string {
    const normalizedUrl = canonicalMediaUrl(url);

    try {
      const urlObj = new URL(normalizedUrl);
      const domain = urlObj.hostname.toLowerCase();
      const mediaId = thumbnailRouteMediaId(normalizedUrl);

      if (mediaId) return `saleor:${domain}:${mediaId}`;

      // Preserve the file name's case.
      return `external:${domain}:${urlObj.pathname.split("/").pop() || ""}`;
    } catch {
      return `url:${normalizedUrl.toLowerCase()}`;
    }
  }

  /**
   * Every fingerprint an existing media item answers to: the source URL Configurator stored
   * on it, the URL Saleor serves it at, its original file, and its ID on this store.
   */
  private existingMediaFingerprints(media: ProductMedia): Set<string> {
    const urls = [extractSourceUrlFromMetadata(media.metadata), media.url, media.originalUrl]
      .map((url) => url?.trim())
      .filter((url): url is string => Boolean(url));
    const fingerprints = new Set(urls.map((url) => this.extractMediaFingerprint(url)));

    try {
      fingerprints.add(`saleor:${new URL(media.url).hostname.toLowerCase()}:${media.id}`);
    } catch {
      // A relative URL names no store, so the ID can't be matched safely.
    }

    return fingerprints;
  }

  /**
   * Whether the product's media already are the desired ones, whichever URL form the config
   * uses for each, with the same alt text.
   */
  private areMediaArraysEquivalent(
    desired: Array<{ externalUrl: string; alt?: string }>,
    existing: ProductMedia[],
  ): boolean {
    if (desired.length !== existing.length) return false;

    const unmatched = existing.map((media) => ({
      fingerprints: this.existingMediaFingerprints(media),
      alt: media.alt?.trim() || undefined,
    }));

    return desired.every((media) => {
      const fingerprint = this.extractMediaFingerprint(media.externalUrl);
      const alt = media.alt?.trim() || undefined;
      const index = unmatched.findIndex(
        (candidate) => candidate.alt === alt && candidate.fingerprints.has(fingerprint),
      );

      if (index === -1) return false;
      unmatched.splice(index, 1);

      return true;
    });
  }

  private async syncProductMedia(
    product: Product,
    mediaInputs: ProductMediaInput[] = [],
  ): Promise<void> {
    const productReference = product.slug;

    logger.debug("Syncing product media", {
      productReference,
      mediaInputCount: mediaInputs.length,
    });

    // Filter valid media inputs and normalize URLs
    const desiredMedia = mediaInputs
      .filter(
        (media) => typeof media.externalUrl === "string" && media.externalUrl.trim().length > 0,
      )
      .map((media) => ({
        ...media,
        externalUrl: this.normalizeExternalMediaUrl(media.externalUrl),
      }));

    // Deduplicate by URL (keep first occurrence)
    const processedUrls = new Set<string>();
    const uniqueMedia = desiredMedia.filter((media) => {
      if (processedUrls.has(media.externalUrl)) {
        return false;
      }
      processedUrls.add(media.externalUrl);

      return true;
    });

    // Fetch existing media to compare intelligently
    const existingMedia = await ServiceErrorWrapper.wrapServiceCall(
      "fetch existing product media for comparison",
      "product media",
      productReference,
      async () => this.repository.listProductMedia(product.id),
      ProductError,
    );

    // Check if media is functionally equivalent (accounts for Saleor URL transformations)
    const isEquivalent = this.areMediaArraysEquivalent(uniqueMedia, existingMedia);

    if (isEquivalent) {
      logger.debug("Product media is functionally equivalent, skipping update", {
        productReference,
        desiredCount: uniqueMedia.length,
        existingCount: existingMedia.length,
      });

      return; // No changes needed
    }

    logger.debug("Product media differs, performing replacement", {
      productReference,
      desiredCount: uniqueMedia.length,
      existingCount: existingMedia.length,
    });

    // Convert to ProductMediaCreateInput format
    const createMediaInputs: ProductMediaCreateInput[] = uniqueMedia.map((media) => {
      const input: ProductMediaCreateInput = {
        product: product.id,
        mediaUrl: media.externalUrl,
      };

      if (typeof media.alt === "string") {
        input.alt = media.alt;
      }

      return input;
    });

    // Use the new replaceAllProductMedia method to ensure complete replacement
    await ServiceErrorWrapper.wrapServiceCall(
      "replace all product media",
      "product media",
      productReference,
      async () => this.repository.replaceAllProductMedia(product.id, createMediaInputs),
      ProductError,
    );

    logger.debug("Product media sync completed", {
      productReference,
      replacedMediaCount: createMediaInputs.length,
    });
  }

  /**
   * Extracts unique references from product inputs
   * Follows Single Responsibility Principle - only handles extraction logic
   *
   * @param products - Array of product inputs
   * @returns Object containing unique product types, categories, and channels
   */
  private extractUniqueReferences(products: ProductInput[]): {
    productTypes: Set<string>;
    categories: Set<string>;
    channels: Set<string>;
  } {
    const productTypes = new Set<string>();
    const categories = new Set<string>();
    const channels = new Set<string>();

    for (const product of products) {
      productTypes.add(product.productType);

      if (product.category) {
        categories.add(product.category);
      }

      // Extract channels from product listings
      if (product.channelListings) {
        for (const listing of product.channelListings) {
          channels.add(listing.channel);
        }
      }

      // Extract channels from variant listings
      if (product.variants) {
        for (const variant of product.variants) {
          if (variant.channelListings) {
            for (const listing of variant.channelListings) {
              channels.add(listing.channel);
            }
          }
        }
      }
    }

    return { productTypes, categories, channels };
  }

  private async preCacheReferences(
    items: Set<string>,
    entityType: string,
    resolver: (item: string) => Promise<unknown>,
  ): Promise<void> {
    if (items.size === 0) return;

    logger.debug(`Pre-resolving ${items.size} ${entityType}`);

    for (const item of items) {
      try {
        await resolver(item);
      } catch (error) {
        if (isTransientError(error)) {
          throw error;
        }
        logger.warn(
          `Failed to pre-cache ${entityType}: ${item} (will fall back to live resolution, increasing rate-limit exposure)`,
          {
            error: error instanceof Error ? error.message : String(error),
          },
        );
      }
    }
  }

  private async preCacheProductReferences(products: ProductInput[]): Promise<void> {
    logger.debug("Pre-caching references to avoid rate limiting");

    const { productTypes, categories, channels } = this.extractUniqueReferences(products);

    await Promise.all([
      this.preCacheReferences(productTypes, "product types", (pt) =>
        this.resolveProductTypeReference(pt),
      ),
      this.preCacheReferences(categories, "categories", (c) => this.resolveCategoryReference(c)),
      this.preCacheReferences(channels, "channels", (c) => this.resolveChannelReference(c)),
    ]);

    logger.debug("Reference pre-caching completed", {
      productTypesCount: productTypes.size,
      categoriesCount: categories.size,
      channelsCount: channels.size,
    });
  }

  /**
   * Rewrites media URLs of the form `/thumbnail/<id>/<size>/` that name one of the product's
   * media on this store to the URL introspect gives that media now, so a config from an
   * earlier introspect diffs clean. Only products holding such a URL are looked up.
   */
  async resolveThumbnailRouteMedia(products: readonly ProductInput[]): Promise<ProductInput[]> {
    const affected = products.filter(
      (product) => product.media?.some((media) => thumbnailRouteMediaId(media.externalUrl)),
    );

    if (affected.length === 0) return [...products];

    const mediaBySlug = await this.repository.listProductMediaBySlugs(
      affected.map((product) => product.slug),
    );

    return products.map((product) => {
      const existingMedia = mediaBySlug.get(product.slug) ?? [];

      if (!product.media || existingMedia.length === 0) return product;

      return {
        ...product,
        media: product.media.map((media) => {
          const match = existingMedia.find(
            (existing) =>
              existing.id === thumbnailRouteMediaId(media.externalUrl) &&
              sameHost(existing.url, media.externalUrl),
          );
          const introspected = match
            ? extractSourceUrlFromMetadata(match.metadata) ?? match.originalUrl
            : undefined;

          return introspected ? { ...media, externalUrl: introspected } : media;
        }),
      };
    });
  }

  /**
   * Bootstrap multiple products using bulk mutations for improved performance
   *
   * New products are sent in fixed-size `productBulkCreate` batches (default 25,
   * overridable via `SALEOR_PRODUCT_BATCH_SIZE`) to stay under Saleor Cloud's
   * 30-second gateway timeout. If a batch hits a timeout or network error, its
   * slugs are polled before resending anything so products committed in the
   * background are never duplicated.
   *
   * For UPDATES, separate calls are still required (no productBulkUpdate API exists).
   */
  async bootstrapProductsBulk(
    products: ProductInput[],
    options?: { skipMedia?: boolean; batching?: ProductBulkCreateBatchOptions },
  ): Promise<void> {
    logger.info(`Bootstrapping ${products.length} products via nested bulk operations`, {
      skipMedia: options?.skipMedia,
    });

    const { toCreate, toUpdate } = await this.partitionProductsByExistence(products);

    logger.info(`Products to create: ${toCreate.length}, to update: ${toUpdate.length}`);

    const allFailures: Array<{ entity: string; error: Error }> = [];
    const createdProducts = await this.bulkCreateNewProducts(toCreate, allFailures, options);
    const updatedProducts = await this.updateExistingProducts(toUpdate, allFailures);

    await this.syncPostUpdateOperations(toUpdate, updatedProducts, allFailures, options);

    if (allFailures.length > 0) {
      const error = new ProductBootstrapError(
        products.length,
        allFailures,
        succeededProductNames([...createdProducts, ...updatedProducts], allFailures),
      );

      logger.error(error.message, {
        created: createdProducts.length,
        updated: updatedProducts.length,
        failed: allFailures.length,
        failures: allFailures,
      });
      throw error;
    }

    const totalVariants =
      toCreate.reduce((sum, p) => sum + (p.variants?.length || 0), 0) +
      toUpdate.reduce((sum, u) => sum + (u.input.variants?.length || 0), 0);

    logger.info("Successfully bootstrapped all products via nested bulk operations", {
      total: products.length,
      created: createdProducts.length,
      updated: updatedProducts.length,
      variants: totalVariants,
    });
  }

  /**
   * Fetches existing products and partitions inputs into create vs update buckets.
   * Also pre-caches references to avoid rate limiting during processing.
   */
  private async partitionProductsByExistence(products: ProductInput[]): Promise<{
    toCreate: ProductInput[];
    toUpdate: Array<{ existing: Product; input: ProductInput }>;
  }> {
    const existingProductsMap = new Map<string, Product>();
    const slugs = products.map((p) => p.slug);

    const existingProducts = await this.repository.getProductsBySlugs(slugs);

    existingProducts.forEach((product) => {
      if (product?.slug) {
        existingProductsMap.set(product.slug, product);
      }
    });

    const toCreate: ProductInput[] = [];
    const toUpdate: Array<{ existing: Product; input: ProductInput }> = [];

    for (const productInput of products) {
      const existing = existingProductsMap.get(productInput.slug);

      if (existing) {
        toUpdate.push({ existing, input: productInput });
      } else {
        toCreate.push(productInput);
      }
    }

    await this.preCacheProductReferences(products);

    return { toCreate, toUpdate };
  }

  /**
   * Bulk creates new products in fixed-size batches with inline channelListings,
   * variants, and media. On a gateway timeout or network error, checks Saleor
   * by slug before resending so products committed in the background are not
   * duplicated.
   */
  private async bulkCreateNewProducts(
    toCreate: ProductInput[],
    allFailures: Array<{ entity: string; error: Error }>,
    options?: { skipMedia?: boolean; batching?: ProductBulkCreateBatchOptions },
  ): Promise<Product[]> {
    if (toCreate.length === 0) return [];

    const batchSize = options?.batching?.batchSize ?? getProductBulkBatchSize();
    const pollIntervalMs = options?.batching?.pollIntervalMs ?? DEFAULT_TIMEOUT_POLL_INTERVAL_MS;
    const pollDeadlineMs = options?.batching?.pollDeadlineMs ?? DEFAULT_TIMEOUT_POLL_DEADLINE_MS;
    const sleep = options?.batching?.sleep ?? delay;
    const now = options?.batching?.now ?? Date.now;

    const batches = splitIntoBatches(toCreate, batchSize);
    const totalBatches = batches.length;

    logger.info(
      `Creating ${toCreate.length} new products in ${totalBatches} ${
        totalBatches === 1 ? "batch" : "batches"
      } of up to ${batchSize}`,
    );

    const createdProducts: Product[] = [];

    for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
      const batch = batches[batchIndex];
      const batchNumber = batchIndex + 1;
      const batchStartMs = now();
      const batchCreatedWithInput: Array<{ input: ProductInput; product: Product }> = [];
      const failuresBefore = allFailures.length;

      logger.info(
        `Creating product batch ${batchNumber}/${totalBatches} (${batch.length} products)`,
      );

      let createInputs: Awaited<ReturnType<ProductService["resolveBulkCreateInputs"]>>;

      try {
        createInputs = await this.resolveBulkCreateInputs(batch, options);
      } catch (error) {
        logger.error(`Failed to prepare product batch ${batchNumber}/${totalBatches}`, { error });
        this.recordBatchFailure(batch, error, allFailures);
        continue;
      }

      try {
        await this.sendBulkCreateBatch(
          batch,
          createInputs,
          createdProducts,
          batchCreatedWithInput,
          allFailures,
        );

        logger.debug("Product bulk create batch completed", {
          batch: batchNumber,
          totalBatches,
          size: batch.length,
          created: batchCreatedWithInput.length,
          failed: allFailures.length - failuresBefore,
          durationMs: now() - batchStartMs,
        });
      } catch (error) {
        if (!isUncertainBulkCreateError(error)) {
          logger.error(`Failed to bulk create product batch ${batchNumber}/${totalBatches}`, {
            error,
          });
          this.recordBatchFailure(batch, error, allFailures);
        } else {
          await this.reconcileTimedOutBatch({
            batch,
            createInputs,
            batchNumber,
            totalBatches,
            batchStartMs,
            initialError: error,
            createdProducts,
            batchCreatedWithInput,
            allFailures,
            pollIntervalMs,
            pollDeadlineMs,
            sleep,
            now,
          });
        }
      }

      if (!options?.skipMedia && batchCreatedWithInput.length > 0) {
        await this.persistCreatedMediaSourceUrls(batchCreatedWithInput, allFailures);
      }
    }

    logger.info(
      `Bulk created ${createdProducts.length} of ${
        toCreate.length
      } new products across ${totalBatches} ${totalBatches === 1 ? "batch" : "batches"}`,
    );

    return createdProducts;
  }

  private async resolveBulkCreateInputs(batch: ProductInput[], options?: { skipMedia?: boolean }) {
    return Promise.all(
      batch.map(async (productInput) => {
        const productTypeId = await this.resolveProductTypeReference(productInput.productType);
        const categoryId = productInput.category
          ? await this.resolveCategoryReference(productInput.category)
          : undefined;
        const attributes = productInput.attributes
          ? await this.resolveAttributeValues(productInput.attributes)
          : [];

        const channelListings = productInput.channelListings
          ? await this.resolveProductChannelListingsForBulk(productInput.channelListings)
          : undefined;

        const variants = productInput.variants
          ? await this.resolveVariantsForBulk(productInput.variants)
          : undefined;

        const media =
          !options?.skipMedia && productInput.media
            ? productInput.media.map((m) => ({ mediaUrl: m.externalUrl, alt: m.alt }))
            : undefined;

        return {
          name: productInput.name,
          slug: productInput.slug,
          description: this.wrapDescriptionAsEditorJS(productInput.description),
          productType: productTypeId,
          category: categoryId,
          attributes,
          channelListings,
          variants,
          media,
        };
      }),
    );
  }

  private async sendBulkCreateBatch(
    batch: ProductInput[],
    createInputs: Awaited<ReturnType<ProductService["resolveBulkCreateInputs"]>>,
    createdProducts: Product[],
    batchCreatedWithInput: Array<{ input: ProductInput; product: Product }>,
    allFailures: Array<{ entity: string; error: Error }>,
  ): Promise<void> {
    const createResult = await this.repository.bulkCreateProducts({
      products: createInputs,
      errorPolicy: "IGNORE_FAILED",
    });

    if (createResult.results) {
      createResult.results.forEach(({ product, errors }, index) => {
        if (errors && errors.length > 0) {
          /*
           * With IGNORE_FAILED, Saleor still creates the product when only part of its input
           * fails, e.g. a media URL it cannot fetch. The failure names that part.
           */
          if (product) createdProducts.push(product);
          allFailures.push({
            entity: batch[index].name,
            error: new Error(describeBulkCreateErrors(batch[index], errors, Boolean(product))),
          });
          logger.warn(`Failed to create product: ${batch[index].name}`, { errors });
        } else if (product) {
          createdProducts.push(product);
          batchCreatedWithInput.push({ input: batch[index], product });
        }
      });
    }

    if (createResult.errors && createResult.errors.length > 0) {
      logger.warn("Global errors during bulk product creation", {
        errors: createResult.errors,
      });
      allFailures.push({
        entity: "bulk product creation (global)",
        error: new Error(
          createResult.errors.map((e) => `${e.path || ""}: ${e.message}`).join(", "),
        ),
      });
    }
  }

  private async reconcileTimedOutBatch(params: {
    batch: ProductInput[];
    createInputs: Awaited<ReturnType<ProductService["resolveBulkCreateInputs"]>>;
    batchNumber: number;
    totalBatches: number;
    batchStartMs: number;
    initialError: unknown;
    createdProducts: Product[];
    batchCreatedWithInput: Array<{ input: ProductInput; product: Product }>;
    allFailures: Array<{ entity: string; error: Error }>;
    pollIntervalMs: number;
    pollDeadlineMs: number;
    sleep: (ms: number) => Promise<void>;
    now: () => number;
  }): Promise<void> {
    const {
      batch,
      createInputs,
      batchNumber,
      totalBatches,
      batchStartMs,
      initialError,
      createdProducts,
      batchCreatedWithInput,
      allFailures,
      pollIntervalMs,
      pollDeadlineMs,
      sleep,
      now,
    } = params;

    logger.warn(
      `Product batch ${batchNumber}/${totalBatches} hit a timeout or network error; checking Saleor before resending`,
      {
        batch: batchNumber,
        totalBatches,
        size: batch.length,
        error: initialError instanceof Error ? initialError.message : String(initialError),
      },
    );

    const { verified, foundBySlug } = await this.pollBatchProductsAfterTimeout(
      batch.map((p) => p.slug),
      batchNumber,
      totalBatches,
      { pollIntervalMs, pollDeadlineMs, sleep, now },
    );

    if (!verified) {
      logger.error(
        `Could not verify product batch ${batchNumber}/${totalBatches} after timeout; skipping resend to avoid duplicates`,
        { error: initialError },
      );
      this.recordBatchFailure(batch, initialError, allFailures);

      return;
    }

    const missingProducts: ProductInput[] = [];
    const missingInputs: typeof createInputs = [];

    for (let i = 0; i < batch.length; i++) {
      const input = batch[i];
      const existing = foundBySlug.get(input.slug);

      if (existing) {
        createdProducts.push(existing);
        batchCreatedWithInput.push({ input, product: existing });
      } else {
        missingProducts.push(input);
        missingInputs.push(createInputs[i]);
      }
    }

    if (missingProducts.length === 0) {
      logger.info(
        `Product batch ${batchNumber}/${totalBatches} confirmed created on Saleor after timeout`,
        {
          batch: batchNumber,
          totalBatches,
          confirmed: batch.length,
          durationMs: now() - batchStartMs,
        },
      );

      return;
    }

    logger.warn(
      `Resending ${missingProducts.length} missing product(s) from batch ${batchNumber}/${totalBatches}`,
      {
        batch: batchNumber,
        totalBatches,
        confirmed: batch.length - missingProducts.length,
        resending: missingProducts.length,
      },
    );

    try {
      await this.sendBulkCreateBatch(
        missingProducts,
        missingInputs,
        createdProducts,
        batchCreatedWithInput,
        allFailures,
      );
      logger.debug("Product bulk create batch resend completed", {
        batch: batchNumber,
        totalBatches,
        resent: missingProducts.length,
        durationMs: now() - batchStartMs,
      });
    } catch (resendError) {
      logger.error(`Resend of product batch ${batchNumber}/${totalBatches} failed`, {
        error: resendError,
      });
      this.recordBatchFailure(missingProducts, resendError, allFailures);
    }
  }

  private async pollBatchProductsAfterTimeout(
    slugs: string[],
    batchNumber: number,
    totalBatches: number,
    timing: {
      pollIntervalMs: number;
      pollDeadlineMs: number;
      sleep: (ms: number) => Promise<void>;
      now: () => number;
    },
  ): Promise<{ verified: boolean; foundBySlug: Map<string, Product> }> {
    const { pollIntervalMs, pollDeadlineMs, sleep, now } = timing;
    const deadlineAt = now() + pollDeadlineMs;
    const foundBySlug = new Map<string, Product>();
    let verified = false;

    const queryOnce = async (): Promise<boolean> => {
      try {
        const existing = await this.repository.getProductsBySlugs(slugs);

        verified = true;
        for (const product of existing) {
          if (product?.slug) {
            foundBySlug.set(product.slug, product);
          }
        }

        /*
         * productBulkCreate commits in a single DB transaction, so once any
         * product from this batch is visible the transaction has committed.
         */
        return foundBySlug.size > 0;
      } catch (lookupError) {
        logger.debug("Slug check after bulk create timeout failed; will retry until deadline", {
          batch: batchNumber,
          totalBatches,
          error: lookupError instanceof Error ? lookupError.message : String(lookupError),
        });

        return false;
      }
    };

    if (await queryOnce()) {
      return { verified, foundBySlug };
    }

    while (now() < deadlineAt) {
      const waitMs = Math.min(pollIntervalMs, deadlineAt - now());

      if (waitMs <= 0) {
        break;
      }
      await sleep(waitMs);
      if (await queryOnce()) {
        break;
      }
    }

    return { verified, foundBySlug };
  }

  private recordBatchFailure(
    batch: ProductInput[],
    error: unknown,
    allFailures: Array<{ entity: string; error: Error }>,
  ): void {
    const errorObj = error instanceof Error ? error : new Error(String(error));

    for (const p of batch) {
      allFailures.push({
        entity: p.name,
        error: errorObj,
      });
    }
  }

  /**
   * Stores each created media item's configured source URL, as syncProductMedia does for
   * existing products. productBulkCreate can't set media metadata, and without the URL
   * introspect returns Saleor's thumbnail instead of the configured `externalUrl`.
   * Saleor returns a product's media in the order they were sent.
   */
  private async persistCreatedMediaSourceUrls(
    created: ReadonlyArray<{ input: ProductInput; product: Product }>,
    allFailures: Array<{ entity: string; error: Error }>,
  ): Promise<void> {
    for (const { input, product } of created) {
      const sourceUrls = (input.media ?? []).map((media) => media.externalUrl);

      if (sourceUrls.length === 0) continue;

      const createdMedia = product.media ?? [];

      if (createdMedia.length !== sourceUrls.length) {
        allFailures.push({
          entity: input.name,
          error: new Error(
            `Saleor created ${createdMedia.length} of ${sourceUrls.length} media items, so their source URLs were not stored`,
          ),
        });
        continue;
      }

      try {
        for (const [index, media] of createdMedia.entries()) {
          await this.repository.setProductMediaSourceUrl(media.id, sourceUrls[index]);
        }
      } catch (error) {
        if (isTransientError(error)) throw error;
        allFailures.push({
          entity: input.name,
          error: error instanceof Error ? error : new Error(String(error)),
        });
      }
    }
  }

  /**
   * Updates existing products individually (no productBulkUpdate API in Saleor).
   */
  private async updateExistingProducts(
    toUpdate: Array<{ existing: Product; input: ProductInput }>,
    allFailures: Array<{ entity: string; error: Error }>,
  ): Promise<Product[]> {
    const updatedProducts: Product[] = [];

    for (const { existing, input } of toUpdate) {
      try {
        const categoryId = input.category
          ? await this.resolveCategoryReference(input.category)
          : undefined;
        const attributes = input.attributes
          ? await this.resolveAttributeValues(input.attributes)
          : [];

        const updateInput: ProductUpdateInput = {
          name: input.name,
          slug: input.slug,
          description: this.wrapDescriptionAsEditorJS(input.description),
          category: categoryId,
          attributes,
        };

        const updated = await this.repository.updateProduct(existing.id, updateInput);

        updatedProducts.push(updated);
      } catch (error) {
        if (isTransientError(error)) {
          throw error;
        }
        allFailures.push({
          entity: input.name,
          error: error instanceof Error ? error : new Error(String(error)),
        });
        logger.warn(`Failed to update product: ${input.name}`, { error });
      }
    }

    return updatedProducts;
  }

  /**
   * Syncs channel listings, variants, and media for updated products.
   * These require separate API calls since they can't be updated inline.
   */
  private async syncPostUpdateOperations(
    toUpdate: Array<{ existing: Product; input: ProductInput }>,
    updatedProducts: Product[],
    allFailures: Array<{ entity: string; error: Error }>,
    options?: { skipMedia?: boolean; batching?: ProductBulkCreateBatchOptions },
  ): Promise<void> {
    if (toUpdate.length === 0) return;

    const updateProductInputs = toUpdate.map((u) => u.input);

    await this.syncUpdatedProductChannelListings(updateProductInputs, updatedProducts, allFailures);
    await this.syncUpdatedProductVariants(toUpdate, updatedProducts, allFailures, options);

    if (!options?.skipMedia) {
      await this.syncUpdatedProductMedia(updateProductInputs, updatedProducts, allFailures);
    }
  }

  /**
   * Syncs channel listings for updated products.
   */
  private async syncUpdatedProductChannelListings(
    productInputs: ProductInput[],
    updatedProducts: Product[],
    allFailures: Array<{ entity: string; error: Error }>,
  ): Promise<void> {
    const results = await Promise.allSettled(
      productInputs.map(async (productInput) => {
        const product = updatedProducts.find((p) => p.slug === productInput.slug);

        if (!product) return;

        if (productInput.channelListings && productInput.channelListings.length > 0) {
          try {
            const channelInputs = await this.resolveProductChannelListingsForBulk(
              productInput.channelListings,
            );

            await this.repository.updateProductChannelListings(product.id, {
              updateChannels: channelInputs,
            });
          } catch (error) {
            if (isTransientError(error)) {
              throw error;
            }
            logger.warn(`Failed to update channel listings for product ${productInput.name}`, {
              error,
            });
            allFailures.push({
              entity: productInput.name,
              error: new Error(
                `Updated, but its channel listings were not: ${errorMessage(error)}`,
              ),
            });
          }
        }
      }),
    );

    const transientFailure = results.find(
      (r) => r.status === "rejected" && isTransientError(r.reason),
    );

    if (transientFailure && transientFailure.status === "rejected") {
      throw transientFailure.reason;
    }
  }

  /**
   * Resolves an existing variant and its channel listings for `productVariantBulkUpdate`.
   */
  private async resolveVariantForBulkUpdate(
    existingVariant: ExistingProductVariantSummary,
    variantInput: ProductVariantInput,
  ) {
    const variantAttributes = variantInput.attributes
      ? await this.resolveAttributeValues(variantInput.attributes)
      : [];

    let channelListings:
      | {
          create?: Array<{
            channelId: string;
            price: number | undefined;
            costPrice?: number;
          }>;
          update?: Array<{
            channelListing: string;
            price?: number;
            costPrice?: number;
          }>;
        }
      | undefined;

    if (variantInput.channelListings && variantInput.channelListings.length > 0) {
      const existingByChannelId = new Map<string, string>();

      for (const cl of existingVariant.channelListings ?? []) {
        if (cl?.id && cl.channel?.id) {
          existingByChannelId.set(cl.channel.id, cl.id);
        }
      }

      const toCreate: Array<{
        channelId: string;
        price: number | undefined;
        costPrice?: number;
      }> = [];
      const toUpdate: Array<{
        channelListing: string;
        price?: number;
        costPrice?: number;
      }> = [];

      for (const listing of variantInput.channelListings) {
        const channelId = await this.resolveChannelReference(listing.channel);
        const existingListingId = existingByChannelId.get(channelId);

        if (existingListingId) {
          toUpdate.push({
            channelListing: existingListingId,
            price: listing.price,
            costPrice: listing.costPrice,
          });
        } else {
          toCreate.push({
            channelId,
            price: listing.price,
            costPrice: listing.costPrice,
          });
        }
      }

      channelListings = {
        ...(toCreate.length > 0 ? { create: toCreate } : {}),
        ...(toUpdate.length > 0 ? { update: toUpdate } : {}),
      };
    }

    return {
      id: existingVariant.id,
      name: variantInput.name,
      sku: variantInput.sku,
      trackInventory: variantInput.trackInventory,
      weight: variantInput.weight,
      attributes: variantAttributes,
      ...(channelListings ? { channelListings } : {}),
    };
  }

  /**
   * Creates/updates variants for existing products using bulk mutations in fixed
   * batches. Uses the variants already fetched by `getProductsBySlugs` when
   * available so SKU lookups do not issue per-variant queries.
   */
  private async syncUpdatedProductVariants(
    toUpdate: Array<{ existing: Product; input: ProductInput }>,
    updatedProducts: Product[],
    allFailures: Array<{ entity: string; error: Error }>,
    options?: { batching?: ProductBulkCreateBatchOptions },
  ): Promise<void> {
    const productsWithVariants: Array<{
      productId: string;
      existing: Product;
      productInput: ProductInput;
      variants: ProductVariantInput[];
    }> = [];

    for (const { existing, input: productInput } of toUpdate) {
      const product = updatedProducts.find((p) => p.slug === productInput.slug);

      if (product?.id && productInput.variants && productInput.variants.length > 0) {
        productsWithVariants.push({
          productId: product.id,
          existing,
          productInput,
          variants: productInput.variants,
        });
      }
    }

    if (productsWithVariants.length === 0) return;

    const totalVariants = productsWithVariants.reduce((sum, p) => sum + p.variants.length, 0);
    const batchSize = options?.batching?.batchSize ?? getProductBulkBatchSize();

    logger.info(
      `Syncing ${totalVariants} variants for existing products in batches of up to ${batchSize}`,
    );

    for (const { productId, existing, productInput, variants } of productsWithVariants) {
      const variantsToUpdate: Array<{
        existingVariant: ExistingProductVariantSummary;
        productInput: ProductInput;
        variantInput: ProductVariantInput;
      }> = [];
      const variantsToCreate: Array<{
        productInput: ProductInput;
        variantInput: ProductVariantInput;
      }> = [];

      const preloadedVariantsBySku = Array.isArray(existing.variants)
        ? new Map(
            existing.variants
              .filter((v): v is ExistingProductVariantSummary & { sku: string } => Boolean(v?.sku))
              .map((v) => [v.sku, v]),
          )
        : null;

      for (const variantInput of variants) {
        try {
          const existingVariant = preloadedVariantsBySku
            ? preloadedVariantsBySku.get(variantInput.sku) ?? null
            : await this.repository.getProductVariantBySku(variantInput.sku);

          if (existingVariant) {
            variantsToUpdate.push({ existingVariant, productInput, variantInput });
          } else {
            variantsToCreate.push({ productInput, variantInput });
          }
        } catch (error) {
          if (isTransientError(error)) {
            throw error;
          }
          allFailures.push({
            entity: `${productInput.name} - ${variantInput.sku}`,
            error: error instanceof Error ? error : new Error(String(error)),
          });
          logger.warn(
            `Failed to look up existing variant ${variantInput.sku} for product ${productInput.name}`,
            { error },
          );
        }
      }

      for (const chunk of splitIntoBatches(variantsToUpdate, batchSize)) {
        try {
          const variantInputs = await Promise.all(
            chunk.map(({ existingVariant, variantInput }) =>
              this.resolveVariantForBulkUpdate(existingVariant, variantInput),
            ),
          );

          const updateResult = await this.repository.bulkUpdateVariants({
            product: productId,
            variants: variantInputs,
            errorPolicy: "IGNORE_FAILED",
          });

          if (updateResult.results) {
            updateResult.results.forEach(({ errors }, index) => {
              if (errors && errors.length > 0) {
                const variant = chunk[index];

                allFailures.push({
                  entity: `${variant.productInput.name} - ${variant.variantInput.sku}`,
                  error: new Error(errors.map((e) => `${e.path || ""}: ${e.message}`).join(", ")),
                });
                logger.warn(
                  `Failed to update variant ${variant.variantInput.sku} for product ${variant.productInput.name}`,
                  { errors },
                );
              }
            });
          }

          if (updateResult.errors && updateResult.errors.length > 0) {
            logger.warn(`Global errors during bulk variant update for product ${productId}`, {
              errors: updateResult.errors,
            });
            allFailures.push({
              entity: `bulk variant update (${productInput.name})`,
              error: new Error(
                updateResult.errors.map((e) => `${e.path || ""}: ${e.message}`).join(", "),
              ),
            });
          }
        } catch (error) {
          if (isTransientError(error)) {
            throw error;
          }
          logger.error(`Failed to bulk update variants for product ${productId}`, { error });
          for (const v of chunk) {
            allFailures.push({
              entity: `${v.productInput.name} - ${v.variantInput.sku}`,
              error: error instanceof Error ? error : new Error(String(error)),
            });
          }
        }
      }

      for (const chunk of splitIntoBatches(variantsToCreate, batchSize)) {
        try {
          const variantInputs = await this.resolveVariantsForBulk(chunk.map((v) => v.variantInput));

          const variantResult = await this.repository.bulkCreateVariants({
            product: productId,
            variants: variantInputs,
            errorPolicy: "IGNORE_FAILED",
          });

          if (variantResult.results) {
            variantResult.results.forEach(({ errors }, index) => {
              if (errors && errors.length > 0) {
                const variant = chunk[index];

                allFailures.push({
                  entity: `${variant.productInput.name} - ${variant.variantInput.sku}`,
                  error: new Error(errors.map((e) => `${e.path || ""}: ${e.message}`).join(", ")),
                });
                logger.warn(
                  `Failed to create variant ${variant.variantInput.sku} for product ${variant.productInput.name}`,
                  { errors },
                );
              }
            });
          }
        } catch (error) {
          if (isTransientError(error)) {
            throw error;
          }
          logger.error(`Failed to bulk create variants for product ${productId}`, { error });
          for (const v of chunk) {
            allFailures.push({
              entity: `${v.productInput.name} - ${v.variantInput.sku}`,
              error: error instanceof Error ? error : new Error(String(error)),
            });
          }
        }
      }
    }
  }

  /**
   * Syncs media for updated products.
   */
  private async syncUpdatedProductMedia(
    productInputs: ProductInput[],
    updatedProducts: Product[],
    allFailures: Array<{ entity: string; error: Error }>,
  ): Promise<void> {
    const results = await Promise.allSettled(
      productInputs.map(async (productInput) => {
        const product = updatedProducts.find((p) => p.slug === productInput.slug);

        if (!product) return;

        if (productInput.media !== undefined) {
          try {
            await this.syncProductMedia(product, productInput.media);
          } catch (error) {
            if (isTransientError(error)) {
              throw error;
            }
            logger.warn(`Failed to sync media for product ${productInput.name}`, { error });
            allFailures.push({
              entity: productInput.name,
              error: new Error(
                `Updated, but its media were not: ${errorMessage(error)}. ${MEDIA_DOWNLOAD_HINT}`,
              ),
            });
          }
        }
      }),
    );

    const transientFailure = results.find(
      (r) => r.status === "rejected" && isTransientError(r.reason),
    );

    if (transientFailure && transientFailure.status === "rejected") {
      throw transientFailure.reason;
    }
  }

  /**
   * Resolves product channel listings to API format for bulk operations.
   */
  private async resolveProductChannelListingsForBulk(
    channelListings: NonNullable<ProductInput["channelListings"]>,
  ) {
    return Promise.all(
      channelListings.map(async (listing) => ({
        channelId: await this.resolveChannelReference(listing.channel),
        isPublished: listing.isPublished,
        publishedAt: listing.publishedAt,
        visibleInListings: listing.visibleInListings,
        isAvailableForPurchase: listing.isAvailableForPurchase,
        availableForPurchaseAt: listing.availableForPurchaseAt,
      })),
    );
  }

  /**
   * Resolves variant inputs with their attributes and channel listings for bulk operations.
   */
  private async resolveVariantsForBulk(variants: ProductVariantInput[]) {
    return Promise.all(
      variants.map(async (variantInput) => {
        const variantAttributes = variantInput.attributes
          ? await this.resolveAttributeValues(variantInput.attributes)
          : [];

        const channelListings = variantInput.channelListings
          ? await Promise.all(
              variantInput.channelListings.map(async (listing) => ({
                channelId: await this.resolveChannelReference(listing.channel),
                price: listing.price,
                costPrice: listing.costPrice,
              })),
            )
          : undefined;

        return {
          name: variantInput.name,
          sku: variantInput.sku,
          trackInventory: variantInput.trackInventory,
          weight: variantInput.weight,
          attributes: variantAttributes,
          channelListings,
        };
      }),
    );
  }
}

/**
 * Saleor downloads each media URL itself, so a URL only the machine running Configurator can
 * reach, such as a local store's, can't be copied.
 */
const MEDIA_DOWNLOAD_HINT =
  "Saleor downloads media from their URL, so the store must be able to reach it: host the file where it can, leave the product's media out of the config, or deploy with --skip-media.";

function sameHost(a: string, b: string): boolean {
  try {
    return new URL(a).host.toLowerCase() === new URL(b).host.toLowerCase();
  } catch {
    return false;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Saleor's row errors for one product of a bulk create, naming the part of the input that
 * failed and, for media, the URL Saleor could not use.
 */
function describeBulkCreateErrors(
  input: ProductInput,
  errors: ReadonlyArray<{ path?: string | null; message?: string | null }>,
  created: boolean,
): string {
  const details = errors
    .map((error) => {
      const mediaIndex = /^media\.(\d+)/.exec(error.path ?? "")?.[1];
      const url =
        mediaIndex === undefined ? undefined : input.media?.[Number(mediaIndex)]?.externalUrl;

      return `${error.path || "product"}: ${error.message ?? "rejected"}${url ? ` (${url})` : ""}`;
    })
    .join("; ");

  const hint = errors.some((error) => error.path?.startsWith("media."))
    ? ` ${MEDIA_DOWNLOAD_HINT}`
    : "";

  return created
    ? `Created, but Saleor rejected part of it: ${details}${hint}`
    : `Not created: ${details}${hint}`;
}

/** Products created or updated with no failure recorded against them or their variants. */
function succeededProductNames(
  products: readonly Product[],
  failures: ReadonlyArray<{ entity: string }>,
): string[] {
  const failed = (name: string) =>
    failures.some(({ entity }) => entity === name || entity.startsWith(`${name} - `));

  return [...new Set(products.map((product) => product.name))].filter((name) => !failed(name));
}
