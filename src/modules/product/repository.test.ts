import type { Client } from "@urql/core";
import { describe, expect, it, vi } from "vitest";

import { ProductRepository } from "./repository";

const createMockClient = (): Client =>
  ({
    query: vi.fn(),
    mutation: vi.fn(),
    subscribe: vi.fn(),
  }) as unknown as Client;

const buildProductNode = (slug: string) => ({
  id: `id-${slug}`,
  name: `Product ${slug}`,
  slug,
  productType: { id: "pt-1", name: "Book" },
  category: { id: "cat-1", name: "Fiction", slug: "fiction" },
  media: [],
});

describe("ProductRepository", () => {
  it("chunks slug lookup requests at 100 items", async () => {
    const client = createMockClient();
    const repository = new ProductRepository(client);

    const slugs = Array.from({ length: 101 }, (_, i) => `product-${i + 1}`);
    const firstChunkSlugs = slugs.slice(0, 100);
    const secondChunkSlugs = slugs.slice(100);

    const queryMock = vi.mocked(client.query);

    queryMock
      .mockResolvedValueOnce({
        data: {
          products: {
            edges: firstChunkSlugs.map((slug) => ({ node: buildProductNode(slug) })),
          },
        },
      } as any)
      .mockResolvedValueOnce({
        data: {
          products: {
            edges: secondChunkSlugs.map((slug) => ({ node: buildProductNode(slug) })),
          },
        },
      } as any);

    const products = await repository.getProductsBySlugs(slugs);

    expect(queryMock).toHaveBeenCalledTimes(2);
    expect((queryMock.mock.calls[0][1] as { slugs: string[] }).slugs).toHaveLength(100);
    expect((queryMock.mock.calls[1][1] as { slugs: string[] }).slugs).toHaveLength(1);
    expect(products).toHaveLength(101);
  });

  it("keeps the existing media when Saleor rejects a new media URL", async () => {
    const client = createMockClient();
    const repository = new ProductRepository(client);
    const existing = { id: "media-old", alt: "", type: "IMAGE", url: "u", metadata: [] };

    vi.mocked(client.query).mockResolvedValue({ data: { product: { media: [existing] } } } as any);
    vi.mocked(client.mutation).mockImplementation((async (_query: unknown, variables: any) =>
      variables.input?.mediaUrl === "http://localhost:8000/media/mug.png"
        ? {
            data: {
              productMediaCreate: {
                media: null,
                errors: [{ message: "Failed to fetch media from URL." }],
              },
            },
          }
        : {
            data: {
              productMediaCreate: { media: { ...existing, id: "media-new" }, errors: [] },
              productMediaDelete: { errors: [] },
              updateMetadata: { errors: [] },
            },
          }) as any);

    await expect(
      repository.replaceAllProductMedia("id-mug", [
        { product: "id-mug", mediaUrl: "https://cdn.example.com/tee.png" },
        { product: "id-mug", mediaUrl: "http://localhost:8000/media/mug.png" },
      ]),
    ).rejects.toThrow(
      "kept the product's 1 existing media because Saleor rejected 1 of 2 new ones; http://localhost:8000/media/mug.png: Failed to create product media: Failed to fetch media from URL.",
    );

    const deleted = vi
      .mocked(client.mutation)
      .mock.calls.map(([, variables]) => variables as { id?: string })
      .filter((variables) => variables.id !== undefined && !("input" in variables))
      .map((variables) => variables.id);

    expect(deleted).toEqual(["media-new"]);
  });
});
