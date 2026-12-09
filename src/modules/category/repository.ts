import type { Client } from "@urql/core";
import { graphql, type ResultOf, type VariablesOf } from "gql.tada";

import { GraphQLError } from "../../lib/errors/graphql";
import { logger } from "../../lib/logger";
import { isRateLimitError } from "../../lib/utils/error-classification";

const createCategoryMutation = graphql(`
  mutation CreateCategory($input: CategoryInput!, $parent: ID) {
    categoryCreate(input: $input, parent: $parent) {
      category {
        id
        name
        slug
        level
        metadata {
          key
          value
        }
        parent {
          id
          slug
        }
      }
      errors {
        field
        message
      }
    }
  }
`);

export type CategoryInput = VariablesOf<typeof createCategoryMutation>["input"];

const updateCategoryMutation = graphql(`
  mutation UpdateCategory($id: ID!, $input: CategoryInput!) {
    categoryUpdate(id: $id, input: $input) {
      category {
        id
        name
        slug
        level
        metadata {
          key
          value
        }
        parent {
          id
          slug
        }
      }
      errors {
        field
        message
      }
    }
  }
`);

const getCategoryByNameQuery = graphql(`
  query GetCategoryByName($name: String!) {
    categories(filter: { search: $name }, first: 100) {
      edges {
        node {
          id
          name
          slug
          level
          metadata {
            key
            value
          }
          parent {
            id
            slug
          }
        }
      }
    }
  }
`);

const getCategoryBySlugQuery = graphql(`
  query GetCategoryBySlug($slug: String!) {
    category(slug: $slug) {
      id
      name
      slug
      level
      metadata {
        key
        value
      }
      parent {
        id
        slug
      }
    }
  }
`);

const getAllCategoriesQuery = graphql(`
  query GetAllCategories($after: String) {
    categories(first: 100, after: $after) {
      edges {
        node {
          id
          name
          slug
          level
          metadata {
            key
            value
          }
          parent {
            id
            slug
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`);

export type Category = NonNullable<
  NonNullable<ResultOf<typeof getCategoryByNameQuery>["categories"]>["edges"]
>[number]["node"];

export interface CategoryOperations {
  createCategory(input: CategoryInput, parentId?: string): Promise<Category>;
  updateCategory(id: string, input: CategoryInput): Promise<Category>;
  getCategoryByName(name: string): Promise<Category | null | undefined>;
  getCategoryBySlug(slug: string): Promise<Category | null | undefined>;
  getAllCategories(): Promise<Category[]>;
}

export class CategoryRepository implements CategoryOperations {
  private allCategoriesCache: Category[] | null = null;
  private allCategoriesCacheComplete = false;
  private categoryBySlugCache = new Map<string, Category>();

  constructor(private client: Client) {}

  /**
   * Add a newly created category to the cache instead of invalidating.
   * This avoids expensive re-fetches after each create operation.
   */
  private addToCache(category: Category): void {
    this.categoryBySlugCache.set(category.slug, category);
    if (this.allCategoriesCache) {
      this.allCategoriesCache.push(category);
    }
  }

  private replaceInCache(category: Category): void {
    this.categoryBySlugCache.set(category.slug, category);
    if (this.allCategoriesCache) {
      this.allCategoriesCache = this.allCategoriesCache.map((cached) =>
        cached.id === category.id ? category : cached,
      );
    }
  }

  private populateSlugCache(categories: Category[]): void {
    for (const cat of categories) {
      this.categoryBySlugCache.set(cat.slug, cat);
    }
  }

  private throwIfRateLimited(error: unknown, operation: string): void {
    if (isRateLimitError(error)) {
      throw new Error(
        `${operation}: Rate limited by API (Too Many Requests). Please wait before retrying.`,
      );
    }
  }

  private assertCategoryReturned(
    category: Category | null | undefined,
    categoryName: string,
  ): asserts category is Category {
    if (!category) {
      throw new GraphQLError(`Failed to create category ${categoryName}: empty response`);
    }
  }

  async createCategory(input: CategoryInput, parentId?: string): Promise<Category> {
    logger.debug("Creating category", {
      name: input.name,
      parentId,
    });

    const result = await this.client.mutation(createCategoryMutation, {
      input,
      parent: parentId,
    });

    if (result.error) {
      this.throwIfRateLimited(result.error, `Failed to create category ${input.name}`);
      throw GraphQLError.fromCombinedError(`Failed to create category ${input.name}`, result.error);
    }

    const mutationResult = result.data?.categoryCreate;
    const dataErrors = mutationResult?.errors ?? [];

    if (dataErrors.length > 0) {
      throw GraphQLError.fromDataErrors(`Failed to create category ${input.name}`, dataErrors);
    }

    this.assertCategoryReturned(mutationResult?.category, input.name ?? "unknown");

    const createdCategory = mutationResult.category;

    logger.info("Category created", {
      category: createdCategory,
    });

    // Add to cache incrementally instead of invalidating
    this.addToCache(createdCategory);

    return createdCategory;
  }

  async updateCategory(id: string, input: CategoryInput): Promise<Category> {
    logger.debug("Updating category", { id, name: input.name });

    const result = await this.client.mutation(updateCategoryMutation, { id, input });

    if (result.error) {
      this.throwIfRateLimited(result.error, `Failed to update category ${input.name}`);
      throw GraphQLError.fromCombinedError(`Failed to update category ${input.name}`, result.error);
    }

    const mutationResult = result.data?.categoryUpdate;
    const dataErrors = mutationResult?.errors ?? [];

    if (dataErrors.length > 0) {
      throw GraphQLError.fromDataErrors(`Failed to update category ${input.name}`, dataErrors);
    }

    const updatedCategory = mutationResult?.category;

    if (!updatedCategory) {
      throw new GraphQLError(`Failed to update category ${input.name}: empty response`);
    }

    logger.info("Category updated", { category: updatedCategory });
    this.replaceInCache(updatedCategory);

    return updatedCategory;
  }

  async getCategoryByName(name: string): Promise<Category | null | undefined> {
    const result = await this.client.query(getCategoryByNameQuery, {
      name,
    });

    if (result.error) {
      this.throwIfRateLimited(result.error, `Failed to get category by name ${name}`);
      throw GraphQLError.fromCombinedError(`Failed to get category by name ${name}`, result.error);
    }

    const exactMatch = result.data?.categories?.edges?.find((edge) => edge.node?.name === name);

    if (exactMatch?.node) return exactMatch.node;

    const all = await this.getAllCategories();

    return all.find((c) => c.name === name);
  }

  async getCategoryBySlug(slug: string): Promise<Category | null | undefined> {
    const cached = this.categoryBySlugCache.get(slug);

    if (cached) {
      logger.debug("Category found in cache", { slug });

      return cached;
    }

    /*
     * If cache is primed with all categories, the item definitely doesn't exist
     * No need to make an API call - this is the key optimization
     */
    if (this.allCategoriesCacheComplete) {
      logger.debug("Category not found in primed cache", { slug });

      return null;
    }

    const result = await this.client.query(getCategoryBySlugQuery, {
      slug,
    });

    if (result.error) {
      this.throwIfRateLimited(result.error, `Failed to get category by slug ${slug}`);
      throw GraphQLError.fromCombinedError(`Failed to get category by slug ${slug}`, result.error);
    }

    const direct = result.data?.category ?? null;

    if (direct) {
      this.categoryBySlugCache.set(slug, direct);

      return direct;
    }

    const all = await this.getAllCategories();

    return all.find((c) => c.slug === slug);
  }

  async getAllCategories(): Promise<Category[]> {
    if (this.allCategoriesCache && this.allCategoriesCacheComplete) {
      logger.debug("Returning cached categories", {
        count: this.allCategoriesCache.length,
      });

      return this.allCategoriesCache;
    }

    logger.debug("Fetching all categories from API (paginated)");

    const categories: Category[] = [];
    let after: string | null = null;

    while (true) {
      const result: Awaited<ReturnType<Client["query"]>> = await this.client.query(
        getAllCategoriesQuery,
        { after },
      );

      if (result.error) {
        this.throwIfRateLimited(result.error, "Failed to fetch all categories");
        throw GraphQLError.fromCombinedError("Failed to fetch all categories", result.error);
      }

      const data = result.data as ResultOf<typeof getAllCategoriesQuery> | undefined;
      const edges = data?.categories?.edges ?? [];
      const pageCategories = edges
        .map((edge) => edge.node)
        .filter((node): node is Category => node !== null);

      categories.push(...pageCategories);

      const pageInfo = data?.categories?.pageInfo;

      if (!pageInfo?.hasNextPage || !pageInfo.endCursor) {
        break;
      }
      after = pageInfo.endCursor;
    }

    this.allCategoriesCache = categories;
    this.allCategoriesCacheComplete = true;
    this.populateSlugCache(categories);

    logger.debug("Retrieved and cached categories", {
      count: categories.length,
    });

    return categories;
  }
}
