import { beforeEach, describe, expect, it, vi } from "vitest";

import { ProductError } from "./errors";
import { ProductRepository } from "./repository";

describe("ServiceErrorWrapper Integration - ProductService", () => {
  let mockClient: any;
  let repository: ProductRepository;

  beforeEach(() => {
    mockClient = {
      mutation: vi.fn(),
      query: vi.fn(),
    };

    repository = new ProductRepository(mockClient);
  });

  describe("Repository Error Handling (Raw Errors)", () => {
    it("should throw raw GraphQL errors from repository methods", async () => {
      const graphqlError = new Error("GraphQL network error");

      mockClient.query.mockResolvedValue({
        error: graphqlError,
        data: null,
      });

      await expect(repository.getProductBySlug("test-product")).rejects.toThrow(
        "GraphQL network error",
      );
    });

    it("should not wrap errors in repository layer", async () => {
      const rawError = new Error("Raw repository error");

      mockClient.mutation.mockResolvedValue({
        error: rawError,
        data: null,
      });

      await expect(repository.updateProduct("prod-1", { name: "Updated" })).rejects.toThrow(
        "Raw repository error",
      );
      // Ensure error is not wrapped with ProductError or ServiceErrorWrapper context
      await expect(
        repository.updateProduct("prod-1", { name: "Updated" }),
      ).rejects.not.toBeInstanceOf(ProductError);
    });
  });

  describe("Architecture Compliance", () => {
    it("should not import GraphQL error types in repository", async () => {
      // This is a design test - ensures repository doesn't import GraphQL error handling
      const fs = await import("node:fs");
      const path = await import("node:path");
      const repositoryPath = path.resolve(__dirname, "./repository.ts");
      const repositorySource = fs.readFileSync(repositoryPath, "utf8");

      expect(repositorySource).not.toContain("GraphQLError");
      expect(repositorySource).not.toContain("GraphQLUnknownError");
      expect(repositorySource).not.toContain("fromCombinedError");
      expect(repositorySource).not.toContain("fromGraphQLErrors");
    });

    it("should use ServiceErrorWrapper in service layer", async () => {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const servicePath = path.resolve(__dirname, "./product-service.ts");
      const serviceSource = fs.readFileSync(servicePath, "utf8");

      expect(serviceSource).toContain("ServiceErrorWrapper");
      expect(serviceSource).toContain("wrapServiceCall");
    });
  });
});
