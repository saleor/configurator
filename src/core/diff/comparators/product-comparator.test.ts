import { describe, expect, it } from "vitest";

import { productComparator } from "./product-comparator";

describe("ProductComparator", () => {
  const comparator = productComparator;

  const sampleProduct = {
    name: "Sample Product",
    slug: "sample-product",
    productType: "Clothing",
    category: "Apparel",
    attributes: {
      color: "red",
      size: ["S", "M", "L"],
    },
    variants: [
      {
        name: "Red S",
        sku: "RED-S",
      },
    ],
  };

  describe("compare", () => {
    it("should detect product creation", () => {
      const local = [sampleProduct];
      const remote: typeof local = [];

      const results = comparator.compare(local, remote);

      expect(results).toHaveLength(1);
      expect(results[0]).toEqual({
        operation: "CREATE",
        entityType: "Products",
        entityName: "sample-product",
        desired: sampleProduct,
      });
    });

    it("should detect product deletion", () => {
      const local: (typeof sampleProduct)[] = [];
      const remote = [sampleProduct];

      const results = comparator.compare(local, remote);

      expect(results).toHaveLength(1);
      expect(results[0]).toEqual({
        operation: "DELETE",
        entityType: "Products",
        entityName: "sample-product",
        current: sampleProduct,
      });
    });

    it("should detect product updates", () => {
      const localProduct = {
        ...sampleProduct,
        productType: "Electronics",
      };
      const local = [localProduct];
      const remote = [sampleProduct];

      const results = comparator.compare(local, remote);

      expect(results).toHaveLength(1);
      expect(results[0].operation).toBe("UPDATE");
      expect(results[0].entityType).toBe("Products");
      expect(results[0].entityName).toBe("sample-product");
      expect(results[0].changes).toContainEqual(
        expect.objectContaining({
          field: "productType",
          currentValue: "Clothing",
          desiredValue: "Electronics",
          description: 'productType: "Clothing" → "Electronics"',
        }),
      );
    });

    it("should detect attribute changes", () => {
      const localProduct = {
        ...sampleProduct,
        attributes: {
          color: "blue",
          size: ["M", "L", "XL"],
        },
      };
      const local = [localProduct];
      const remote = [sampleProduct];

      const results = comparator.compare(local, remote);

      expect(results).toHaveLength(1);
      expect(results[0].operation).toBe("UPDATE");
      expect(results[0].changes).toContainEqual(
        expect.objectContaining({
          field: "attributes.color",
          currentValue: "red",
          desiredValue: "blue",
          path: ["attributes", "color"],
          kind: "changed",
        }),
      );
    });

    it("should detect variant changes", () => {
      const localProduct = {
        ...sampleProduct,
        variants: [
          { name: "Red S", sku: "RED-S" },
          { name: "Blue M", sku: "BLUE-M" },
        ],
      };
      const local = [localProduct];
      const remote = [sampleProduct];

      const results = comparator.compare(local, remote);

      expect(results).toHaveLength(1);
      expect(results[0].operation).toBe("UPDATE");
      // The BLUE-M variant exists in local but not in remote, so it will be added
      const blueVariantChange = results[0].changes?.find(
        (change) => change.field === "variants.BLUE-M",
      );

      expect(blueVariantChange).toBeDefined();
      expect(blueVariantChange?.kind).toBe("added");
      expect(blueVariantChange?.description).toBe("variants.BLUE-M: added");
      expect(blueVariantChange?.currentValue).toBeUndefined();
      expect(blueVariantChange?.desiredValue).toEqual({ name: "Blue M", sku: "BLUE-M" });
    });

    it("should report remote-only variants and channel listings as not removed", () => {
      const remoteProduct = {
        ...sampleProduct,
        variants: [...(sampleProduct.variants ?? []), { name: "Old", sku: "OLD-1" }],
        channelListings: [
          { channel: "legacy-channel", isPublished: true, visibleInListings: true },
        ],
      };
      const localProduct = { ...sampleProduct, channelListings: [] };

      const results = comparator.compare([localProduct], [remoteProduct]);

      const variantChange = results[0].changes?.find((c) => c.field === "variants.OLD-1");

      expect(variantChange).toMatchObject({
        currentValue: { name: "Old", sku: "OLD-1" },
        desiredValue: undefined,
        kind: "removed",
        description: "variants.OLD-1: only in Saleor",
      });

      const channelChange = results[0].changes?.find((c) => c.field === "channels.legacy-channel");

      expect(channelChange).toMatchObject({
        currentValue: { channel: "legacy-channel", isPublished: true, visibleInListings: true },
        desiredValue: undefined,
        kind: "removed",
        description: "channels.legacy-channel: only in Saleor",
      });
    });

    it("should return no changes for identical products", () => {
      const local = [sampleProduct];
      const remote = [sampleProduct];

      const results = comparator.compare(local, remote);

      expect(results).toHaveLength(0);
    });

    it("should handle products with no attributes", () => {
      const productWithoutAttributes = {
        name: "Simple Product",
        slug: "simple-product",
        productType: "Simple",
        category: "Basic",
        variants: [],
      };

      const local = [productWithoutAttributes];
      const remote = [productWithoutAttributes];

      const results = comparator.compare(local, remote);

      expect(results).toHaveLength(0);
    });

    it("should ignore attribute array reordering (normalized comparison)", () => {
      const remote = [
        {
          ...sampleProduct,
          attributes: { colors: ["red", "blue", "green"] },
        },
      ];
      const local = [
        {
          ...sampleProduct,
          attributes: { colors: ["green", "red", "blue"] },
        },
      ];

      const results = comparator.compare(local, remote);

      expect(results).toHaveLength(0);
    });

    it("should treat equivalent publishedAt formats as equal", () => {
      // Arrange
      const remote = [
        {
          ...sampleProduct,
          channelListings: [
            {
              channel: "default",
              isPublished: true,
              publishedAt: "2025-09-12T01:57:53.540000+00:00",
              visibleInListings: true,
            },
          ],
        },
      ];
      const local = [
        {
          ...sampleProduct,
          channelListings: [
            {
              channel: "default",
              isPublished: true,
              publishedAt: "2025-09-12T01:57:53.540Z",
              visibleInListings: true,
            },
          ],
        },
      ];

      // Act
      const results = comparator.compare(local, remote);

      // Assert
      expect(results).toHaveLength(0);
    });

    it("compares description by visible text only", () => {
      // Arrange
      const remote = [
        {
          ...sampleProduct,
          // JSON with the same text
          description:
            '{"time":123,"blocks":[{"id":"b1","type":"paragraph","data":{"text":"Hello <b>world</b>!"}}]}',
        },
      ];
      const local = [
        {
          ...sampleProduct,
          description: "Hello world!",
        },
      ];

      // Act
      const results = comparator.compare(local, remote);

      // Assert
      expect(results).toHaveLength(0);
    });

    it("detects description changes inside list blocks", () => {
      const listDescription = (items: string[]) =>
        JSON.stringify({ time: 1, blocks: [{ type: "list", data: { items } }] });
      const remote = [{ ...sampleProduct, description: listDescription(["Fast", "Light"]) }];
      const local = [{ ...sampleProduct, description: listDescription(["Fast", "Heavy"]) }];

      const results = comparator.compare(local, remote);

      expect(results[0].changes).toContainEqual(
        expect.objectContaining({
          field: "description",
          currentValue: "Fast Light",
          desiredValue: "Fast Heavy",
        }),
      );
    });

    it("should detect product media differences", () => {
      const remote = [
        {
          ...sampleProduct,
          media: [
            {
              externalUrl: "https://cdn.example.com/product.jpg",
              alt: "Hero",
            },
          ],
        },
      ];
      const local = [
        {
          ...sampleProduct,
          media: [
            {
              externalUrl: "https://cdn.example.com/product.jpg",
              alt: "Updated alt",
            },
            {
              externalUrl: "https://cdn.example.com/detail.jpg",
            },
          ],
        },
      ];

      const results = comparator.compare(local, remote);

      expect(results).toHaveLength(1);
      expect(results[0].operation).toBe("UPDATE");
      expect(results[0].changes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["media", "https://cdn.example.com/detail.jpg"],
            kind: "added",
          }),
          expect.objectContaining({
            path: ["media", "https://cdn.example.com/product.jpg", "alt"],
            currentValue: "Hero",
            desiredValue: "Updated alt",
          }),
        ]),
      );
    });

    it("matches a thumbnail URL from an earlier introspect to its original file", () => {
      const remote = [
        {
          ...sampleProduct,
          media: [{ externalUrl: "https://store.saleor.cloud/media/products/mug.png" }],
        },
      ];
      const local = [
        {
          ...sampleProduct,
          media: [
            {
              externalUrl:
                "https://store.saleor.cloud/media/thumbnails/products/mug_thumbnail_4096.png",
            },
          ],
        },
      ];

      expect(comparator.compare(local, remote)).toEqual([]);
    });

    describe("skipMedia option", () => {
      it("should NOT report media changes when skipMedia is true", () => {
        const remote = [
          {
            ...sampleProduct,
            media: [
              {
                externalUrl: "https://cdn.example.com/old-image.jpg",
                alt: "Old",
              },
            ],
          },
        ];
        const local = [
          {
            ...sampleProduct,
            media: [
              {
                externalUrl: "https://cdn.example.com/new-image.jpg",
                alt: "New",
              },
            ],
          },
        ];

        const results = comparator.compare(local, remote, { skipMedia: true });

        // No changes should be reported when only media differs
        expect(results).toHaveLength(0);
      });

      it("should report media changes when skipMedia is false", () => {
        const remote = [
          {
            ...sampleProduct,
            media: [
              {
                externalUrl: "https://cdn.example.com/old-image.jpg",
                alt: "Old",
              },
            ],
          },
        ];
        const local = [
          {
            ...sampleProduct,
            media: [
              {
                externalUrl: "https://cdn.example.com/new-image.jpg",
                alt: "New",
              },
            ],
          },
        ];

        const results = comparator.compare(local, remote, { skipMedia: false });

        expect(results).toHaveLength(1);
        expect(results[0].operation).toBe("UPDATE");
        const mediaChange = results[0].changes?.find((change) => change.path[0] === "media");

        expect(mediaChange).toBeDefined();
      });

      it("should report media changes when options is undefined (default behavior)", () => {
        const remote = [
          {
            ...sampleProduct,
            media: [{ externalUrl: "https://cdn.example.com/old.jpg" }],
          },
        ];
        const local = [
          {
            ...sampleProduct,
            media: [{ externalUrl: "https://cdn.example.com/new.jpg" }],
          },
        ];

        // No options passed
        const results = comparator.compare(local, remote);

        expect(results).toHaveLength(1);
        const mediaChange = results[0].changes?.find((change) => change.path[0] === "media");

        expect(mediaChange).toBeDefined();
      });

      it("should still report non-media changes when skipMedia is true", () => {
        const remote = [
          {
            ...sampleProduct,
            productType: "Clothing",
            media: [{ externalUrl: "https://cdn.example.com/old.jpg" }],
          },
        ];
        const local = [
          {
            ...sampleProduct,
            productType: "Electronics",
            media: [{ externalUrl: "https://cdn.example.com/new.jpg" }],
          },
        ];

        const results = comparator.compare(local, remote, { skipMedia: true });

        // Should report productType change but not media change
        expect(results).toHaveLength(1);
        expect(results[0].operation).toBe("UPDATE");
        expect(results[0].changes).toContainEqual(
          expect.objectContaining({ field: "productType" }),
        );
        const mediaChange = results[0].changes?.find((change) => change.path[0] === "media");

        expect(mediaChange).toBeUndefined();
      });
    });
  });
});
