import { describe, expect, it, vi } from "vitest";

import { ConfigurationService } from "../config/config-service";
import type { ConfigurationOperations } from "../config/repository";
import type { CategoryInput } from "../config/schema/schema";
import type { ConfigurationStorage } from "../config/yaml-manager";
import { MetadataService } from "../metadata/metadata-service";
import { CategoryService } from "./category-service";
import type { CategoryOperations } from "./repository";

// Type for category with subcategories (used in configuration)
type CategoryWithSubcategories = CategoryInput & {
  subcategories?: CategoryWithSubcategories[];
};

describe("Category Round-Trip Integrity", () => {
  it("should maintain category hierarchy through deploy and introspect cycle", async () => {
    // Step 1: Start with a nested category configuration
    const initialConfig = {
      categories: [
        {
          name: "Electronics",
          slug: "electronics",
          subcategories: [
            {
              name: "Computers",
              slug: "computers",
              subcategories: [
                {
                  name: "Laptops",
                  slug: "laptops",
                },
                {
                  name: "Desktops",
                  slug: "desktops",
                },
              ],
            },
            {
              name: "Audio",
              slug: "audio",
            },
          ],
        },
        {
          name: "Clothing",
          slug: "clothing",
          subcategories: [
            {
              name: "Mens",
              slug: "mens",
            },
          ],
        },
      ],
    };

    // Step 2: Deploy categories (simulate)
    interface DeployedCategory {
      id: string;
      name: string;
      slug: string;
      level: number;
      parent: { id: string; slug: string } | null;
    }
    const deployedCategories: DeployedCategory[] = [];
    const mockCategoryRepository: CategoryOperations = {
      createCategory: vi.fn().mockImplementation((input, parentId) => {
        const category: DeployedCategory = {
          id: `cat-${deployedCategories.length + 1}`,
          name: input.name,
          slug: input.slug,
          level: parentId ? (deployedCategories.find((c) => c.id === parentId)?.level ?? 0) + 1 : 0,
          parent: parentId
            ? { id: parentId, slug: deployedCategories.find((c) => c.id === parentId)?.slug ?? "" }
            : null,
        };

        deployedCategories.push(category);

        return Promise.resolve(category);
      }),
      updateCategory: vi.fn().mockImplementation((id, input) => {
        const category = deployedCategories.find((c) => c.id === id);

        if (!category) throw new Error(`No category ${id}`);
        category.name = input.name;

        return Promise.resolve(category);
      }),
      getCategoryByName: vi.fn().mockImplementation((name) => {
        return Promise.resolve(deployedCategories.find((c) => c.name === name));
      }),
      getCategoryBySlug: vi.fn().mockImplementation((slug) => {
        return Promise.resolve(deployedCategories.find((c) => c.slug === slug));
      }),
      getAllCategories: vi.fn().mockResolvedValue(deployedCategories),
    };

    const categoryService = new CategoryService(
      mockCategoryRepository,
      new MetadataService({ updateMetadata: vi.fn() }),
    );

    // Deploy the categories
    await categoryService.bootstrapCategories(initialConfig.categories);

    // Step 3: Introspect (simulate fetching from Saleor)
    const mockConfigRepository: ConfigurationOperations = {
      fetchConfig: vi.fn().mockResolvedValue({
        shop: null,
        channels: null,
        productTypes: null,
        pageTypes: null,
        categories: {
          edges: deployedCategories.map((cat) => ({
            node: {
              id: cat.id,
              name: cat.name,
              slug: cat.slug,
              level: cat.level,
              parent: cat.parent,
            },
          })),
        },
        shippingZones: null,
        warehouses: null,
      }),
    };

    const mockStorage: ConfigurationStorage = {
      save: vi.fn(),
      load: vi.fn(),
    };

    const configService = new ConfigurationService(mockConfigRepository, mockStorage);

    // Introspect the configuration
    const introspectedConfig = await configService.retrieve();

    // Step 4: Verify the hierarchy is maintained
    expect(introspectedConfig.categories).toHaveLength(2); // Two root categories

    // Check Electronics hierarchy
    const electronics = introspectedConfig.categories?.find(
      (c): c is CategoryWithSubcategories => c.slug === "electronics",
    );

    expect(electronics).toBeDefined();
    expect(electronics?.subcategories).toHaveLength(2);

    const computers = electronics?.subcategories?.find(
      (c): c is CategoryWithSubcategories => c.slug === "computers",
    );

    expect(computers).toBeDefined();
    expect(computers?.subcategories).toHaveLength(2);
    expect(computers?.subcategories?.map((c: CategoryWithSubcategories) => c.slug)).toContain(
      "laptops",
    );
    expect(computers?.subcategories?.map((c: CategoryWithSubcategories) => c.slug)).toContain(
      "desktops",
    );

    const audio = electronics?.subcategories?.find(
      (c): c is CategoryWithSubcategories => c.slug === "audio",
    );

    expect(audio).toBeDefined();
    expect(audio?.subcategories).toBeUndefined();

    // Check Clothing hierarchy
    const clothing = introspectedConfig.categories?.find(
      (c): c is CategoryWithSubcategories => c.slug === "clothing",
    );

    expect(clothing).toBeDefined();
    expect(clothing?.subcategories).toHaveLength(1);
    expect(clothing?.subcategories?.[0].slug).toBe("mens");

    // Step 5: Verify the structure matches the original
    expect(introspectedConfig.categories).toEqual(initialConfig.categories);
  });

  it("should handle categories deployed in random order", async () => {
    /*
     * When categories are created out of order (child before parent)
     * the system should still build the correct hierarchy on introspection
     */

    const mockConfigRepository: ConfigurationOperations = {
      fetchConfig: vi.fn().mockResolvedValue({
        shop: null,
        channels: null,
        productTypes: null,
        pageTypes: null,
        categories: {
          edges: [
            // Child appears before parent in the list
            {
              node: {
                id: "2",
                name: "Laptops",
                slug: "laptops",
                level: 2,
                parent: { id: "1", slug: "computers" },
              },
            },
            {
              node: {
                id: "1",
                name: "Computers",
                slug: "computers",
                level: 1,
                parent: { id: "0", slug: "electronics" },
              },
            },
            {
              node: {
                id: "0",
                name: "Electronics",
                slug: "electronics",
                level: 0,
                parent: null,
              },
            },
          ],
        },
        shippingZones: null,
        warehouses: null,
      }),
    };

    const mockStorage: ConfigurationStorage = {
      save: vi.fn(),
      load: vi.fn(),
    };

    const configService = new ConfigurationService(mockConfigRepository, mockStorage);
    const config = await configService.retrieve();

    // Should still build correct hierarchy despite out-of-order data
    expect(config.categories).toHaveLength(1);
    expect(config.categories?.[0].slug).toBe("electronics");

    const electronicsCategory = config.categories?.[0] as CategoryWithSubcategories;

    expect(electronicsCategory.subcategories?.[0].slug).toBe("computers");

    const computersCategory = electronicsCategory.subcategories?.[0] as CategoryWithSubcategories;

    expect(computersCategory.subcategories?.[0].slug).toBe("laptops");
  });
});
