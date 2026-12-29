import { logger } from "../../lib/logger";
import { ServiceErrorWrapper } from "../../lib/utils/error-wrapper";
import { object } from "../../lib/utils/object";
import type { IAttributeCache } from "../attribute/attribute-cache";
import type { PageTypeService } from "../page-type/page-type-service";
import { ModelOperationError, ModelTypeError, ModelValidationError } from "./errors";
import { ModelAttributeResolver, type ReferenceLookup } from "./model-attribute-resolver";
import type { ModelOperations, Page, PageInput } from "./repository";

interface ModelInputConfig {
  title: string;
  slug: string;
  modelType: string; // Reference to page type name (model type)
  content?: string;
  isPublished?: boolean;
  publishedAt?: string;
  attributes?: Record<string, string | number | boolean | string[]>;
}

export class ModelService {
  constructor(
    private repository: ModelOperations,
    private pageTypeService: PageTypeService,
    private attributeCache: IAttributeCache,
    private findReference: ReferenceLookup,
  ) {}

  setAttributeCache(cache: IAttributeCache) {
    this.attributeCache = cache;
  }

  private async getExistingModel(slug: string): Promise<Page | null> {
    return ServiceErrorWrapper.wrapServiceCall("fetch model", "model", slug, async () => {
      logger.debug("Looking up existing model/page", { slug });
      const page = await this.repository.getPageBySlug(slug);

      if (page) {
        logger.debug("Found existing model/page", {
          id: page.id,
          title: page.title,
          slug: page.slug,
        });
      } else {
        logger.debug("Model/page not found", { slug });
      }

      return page;
    });
  }

  private validateModelInput(input: ModelInputConfig): void {
    if (!input.slug?.trim()) {
      throw new ModelValidationError("Model slug is required", "slug");
    }
    if (!input.title?.trim()) {
      throw new ModelValidationError("Model title is required", "title");
    }
    if (!input.modelType?.trim()) {
      throw new ModelValidationError("Model type is required", "modelType");
    }
  }

  private async resolvePageTypeId(typeName: string): Promise<string> {
    try {
      const pageType = await this.pageTypeService.getPageTypeByName(typeName);

      if (!pageType) {
        throw new ModelTypeError(
          `Model type "${typeName}" not found. Please ensure it exists before creating models.`,
          "new",
          typeName,
        );
      }

      return pageType.id;
    } catch (error) {
      if (error instanceof ModelTypeError) {
        throw error;
      }
      throw new ModelTypeError(
        `Failed to resolve model type: ${error instanceof Error ? error.message : String(error)}`,
        "new",
        typeName,
      );
    }
  }

  /** The fields a model is created and updated with; attributes are left out when none resolve. */
  private async mapInputToPageInput(input: ModelInputConfig): Promise<PageInput> {
    const resolver = new ModelAttributeResolver(this.attributeCache, this.findReference);
    const attributes = await resolver.resolveAttributes(input.attributes);

    return object.filterUndefinedValues({
      title: input.title,
      slug: input.slug,
      content: input.content,
      isPublished: input.isPublished,
      publishedAt: input.publishedAt,
      attributes: attributes.length > 0 ? attributes : undefined,
    });
  }

  async createModel(input: ModelInputConfig): Promise<Page> {
    logger.debug("Creating new model/page", { title: input.title, slug: input.slug });

    this.validateModelInput(input);

    return ServiceErrorWrapper.wrapServiceCall("create model", "model", input.slug, async () => {
      const pageTypeId = await this.resolvePageTypeId(input.modelType);
      const page = await this.repository.createPage({
        ...(await this.mapInputToPageInput(input)),
        title: input.title,
        pageType: pageTypeId,
      });

      logger.debug("Successfully created model/page", {
        id: page.id,
        title: page.title,
        slug: page.slug,
      });

      return page;
    });
  }

  async updateModel(id: string, input: ModelInputConfig): Promise<Page> {
    return ServiceErrorWrapper.wrapServiceCall("update model", "model", input.slug, async () => {
      logger.debug("Updating model/page", { id, title: input.title, slug: input.slug });

      const page = await this.repository.updatePage(id, await this.mapInputToPageInput(input));

      logger.debug("Successfully updated model/page", {
        id: page.id,
        title: page.title,
        slug: page.slug,
      });

      return page;
    });
  }

  async getOrCreateModel(input: ModelInputConfig): Promise<Page> {
    logger.debug("Getting or creating model/page", { title: input.title, slug: input.slug });
    this.validateModelInput(input);

    const existingModel = await this.getExistingModel(input.slug);

    if (existingModel) {
      logger.debug("Updating existing model/page", {
        id: existingModel.id,
        title: input.title,
        slug: input.slug,
      });

      return this.updateModel(existingModel.id, input);
    }

    return this.createModel(input);
  }

  async bootstrapModels(inputs: ModelInputConfig[]): Promise<Page[]> {
    logger.debug("Bootstrapping models/pages", { count: inputs.length });

    // Validate unique slugs
    const slugs = new Set<string>();
    const duplicateSlugs = new Set<string>();

    for (const input of inputs) {
      if (slugs.has(input.slug)) {
        duplicateSlugs.add(input.slug);
      }
      slugs.add(input.slug);
    }

    if (duplicateSlugs.size > 0) {
      throw new ModelValidationError(
        `Duplicate model slugs found: ${Array.from(duplicateSlugs).join(", ")}`,
      );
    }

    const results = await ServiceErrorWrapper.wrapBatch(
      inputs,
      "Bootstrap models",
      (model) => model.slug,
      (input) => this.getOrCreateModel(input),
    );

    if (results.failures.length > 0) {
      const errorMessage = `Failed to bootstrap ${results.failures.length} of ${inputs.length} models`;

      logger.error(errorMessage, {
        failures: results.failures.map((f) => ({
          model: f.item.slug,
          error: f.error.message,
        })),
      });
      throw new ModelOperationError(
        "bootstrap",
        "models",
        results.failures.map((f) => `${f.item.slug}: ${f.error.message}`).join("; "),
      );
    }

    logger.debug("Successfully bootstrapped all models", {
      count: results.successes.length,
    });

    return results.successes.map((s) => s.result);
  }

  /**
   * Bootstrap models sequentially with delays to avoid rate limiting
   * Used for larger deployments where parallel processing causes 429 errors
   */
  async bootstrapModelsSequentially(
    inputs: ModelInputConfig[],
    delayMs: number = 100,
  ): Promise<Page[]> {
    logger.info(`Bootstrapping ${inputs.length} models/pages sequentially with ${delayMs}ms delay`);

    // Validate unique slugs
    const slugs = new Set<string>();
    const duplicateSlugs = new Set<string>();

    for (const input of inputs) {
      if (slugs.has(input.slug)) {
        duplicateSlugs.add(input.slug);
      }
      slugs.add(input.slug);
    }

    if (duplicateSlugs.size > 0) {
      throw new ModelValidationError(
        `Duplicate model slugs found: ${Array.from(duplicateSlugs).join(", ")}`,
      );
    }

    const results: Page[] = [];
    const failures: Array<{ model: string; error: Error }> = [];

    // Process models sequentially with delay
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i];

      try {
        logger.debug(`Processing model ${i + 1}/${inputs.length}: ${input.slug}`);
        const page = await this.getOrCreateModel(input);

        results.push(page);

        // Add delay between operations to avoid rate limiting (except for the last one)
        if (i < inputs.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      } catch (error) {
        failures.push({
          model: input.slug,
          error: error instanceof Error ? error : new Error(String(error)),
        });
        logger.warn(`Failed to process model: ${input.slug}`, { error });
      }
    }

    if (failures.length > 0) {
      const errorMessage = `Failed to bootstrap ${failures.length} of ${inputs.length} models`;

      logger.error(errorMessage, { failures });
      throw new ModelOperationError(
        "bootstrap",
        "models",
        failures.map((f) => `${f.model}: ${f.error.message}`).join("; "),
      );
    }

    logger.info("Successfully bootstrapped all models sequentially", {
      count: results.length,
    });

    return results;
  }

  async getAllModels(): Promise<Page[]> {
    return ServiceErrorWrapper.wrapServiceCall("fetch all models", "models", "all", async () => {
      logger.debug("Fetching all models/pages");
      const pages = await this.repository.getPages();

      logger.debug(`Fetched ${pages.length} models/pages`);

      return pages;
    });
  }

  async getModelBySlug(slug: string): Promise<Page | null> {
    return this.getExistingModel(slug);
  }
}
