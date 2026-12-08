import type { CombinedError } from "@urql/core";
import { beforeEach, describe, expect, it, type MockedFunction, vi } from "vitest";

import { GraphQLError } from "../errors/graphql";
import { AttributeNotFoundError } from "../errors/validation-errors";
import { logger } from "../logger";
import { ServiceErrorWrapper } from "./error-wrapper";

// Type for GraphQL error objects in CombinedError
type GraphQLErrorObject = {
  message: string;
  locations?: unknown;
  path?: unknown;
  extensions?: unknown;
};

// Mock dependencies
vi.mock("../errors/graphql");
vi.mock("../logger");

const mockedGraphQLError = GraphQLError as unknown as {
  fromCombinedError: MockedFunction<typeof GraphQLError.fromCombinedError>;
};

const mockedLogger = logger as unknown as {
  debug: MockedFunction<typeof logger.debug>;
  error: MockedFunction<typeof logger.error>;
  warn: MockedFunction<typeof logger.warn>;
};

// Custom test error class
class TestServiceError extends Error {
  constructor(
    message: string,
    public entityIdentifier?: string,
  ) {
    super(message);
    this.name = "TestServiceError";
  }
}

// Mock GraphQLError class
class MockGraphQLError extends Error {
  constructor(
    message: string,
    public code: string,
  ) {
    super(message);
    this.name = "GraphQLError";
  }

  getRecoverySuggestions(): string[] {
    return [];
  }
}

// Mock CombinedError from URQL
const createMockCombinedError = (message: string): CombinedError => {
  const graphQLError: GraphQLErrorObject = { message };

  return {
    name: "CombinedError",
    message,
    graphQLErrors: [graphQLError],
    networkError: undefined,
    response: {},
  } as CombinedError;
};

describe("ServiceErrorWrapper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("wrapServiceCall", () => {
    describe("Successful Operations", () => {
      it("should return result from successful operation", async () => {
        const mockResult = { id: "test-id", name: "Test Entity" };
        const mockFn = vi.fn().mockResolvedValue(mockResult);

        const result = await ServiceErrorWrapper.wrapServiceCall(
          "create",
          "Product",
          "test-product",
          mockFn,
        );

        expect(result).toBe(mockResult);
        expect(mockFn).toHaveBeenCalledOnce();
        expect(mockedLogger.debug).toHaveBeenCalledWith("Starting create", {
          entityType: "Product",
          entityIdentifier: "test-product",
        });
        expect(mockedLogger.debug).toHaveBeenCalledWith("Completed create", {
          entityType: "Product",
          entityIdentifier: "test-product",
        });
      });

      it("should handle operation without entity identifier", async () => {
        const mockResult = "success";
        const mockFn = vi.fn().mockResolvedValue(mockResult);

        const result = await ServiceErrorWrapper.wrapServiceCall(
          "validate",
          "Configuration",
          undefined,
          mockFn,
        );

        expect(result).toBe(mockResult);
        expect(mockedLogger.debug).toHaveBeenCalledWith("Starting validate", {
          entityType: "Configuration",
          entityIdentifier: undefined,
        });
        expect(mockedLogger.debug).toHaveBeenCalledWith("Completed validate", {
          entityType: "Configuration",
          entityIdentifier: undefined,
        });
      });
    });

    describe("Error Handling", () => {
      it("should re-throw existing error of expected type", async () => {
        const originalError = new TestServiceError("Specific error", "entity-id");
        const mockFn = vi.fn().mockRejectedValue(originalError);

        await expect(
          ServiceErrorWrapper.wrapServiceCall(
            "update",
            "Product",
            "product-id",
            mockFn,
            TestServiceError,
          ),
        ).rejects.toThrow(originalError);

        expect(mockedLogger.error).toHaveBeenCalledWith("Failed update", {
          entityType: "Product",
          entityIdentifier: "product-id",
          error: "Specific error",
        });
      });

      it("should pass through structured validation errors without wrapping", async () => {
        const structuredError = new AttributeNotFoundError(
          "Colr",
          "productAttributes",
          "productTypes",
          "Apparel",
          ["Color", "Colour"],
        );
        const mockFn = vi.fn().mockRejectedValue(structuredError);

        // Even when ErrorClass is provided, structured validation errors should pass through
        await expect(
          ServiceErrorWrapper.wrapServiceCall(
            "update",
            "product type",
            "T-Shirt",
            mockFn,
            TestServiceError,
          ),
        ).rejects.toThrow(structuredError);

        // Verify the original error is preserved with all its properties
        try {
          await ServiceErrorWrapper.wrapServiceCall(
            "update",
            "product type",
            "T-Shirt",
            mockFn,
            TestServiceError,
          );
        } catch (error) {
          expect(error).toBeInstanceOf(AttributeNotFoundError);
          expect((error as AttributeNotFoundError).similarNames).toEqual(["Color", "Colour"]);
          expect((error as AttributeNotFoundError).getRecoverySuggestions()[0]).toContain(
            "Did you mean",
          );
        }
      });

      it("should handle GraphQL errors with proper context", async () => {
        const combinedError = createMockCombinedError("GraphQL validation error");
        const mockFn = vi.fn().mockRejectedValue(combinedError);
        const wrappedError = new MockGraphQLError("Wrapped GraphQL error", "GRAPHQL_ERROR");

        mockedGraphQLError.fromCombinedError.mockReturnValue(wrappedError as GraphQLError);

        await expect(
          ServiceErrorWrapper.wrapServiceCall("create", "Category", "electronics", mockFn),
        ).rejects.toThrow(wrappedError);

        expect(mockedGraphQLError.fromCombinedError).toHaveBeenCalledWith(
          "Failed to create for Category 'electronics'",
          combinedError,
        );
        expect(mockedLogger.error).toHaveBeenCalledWith("Failed create", {
          entityType: "Category",
          entityIdentifier: "electronics",
          error: "[object Object]",
        });
      });

      it("should wrap error in provided ErrorClass", async () => {
        const originalError = new Error("Original error message");
        const mockFn = vi.fn().mockRejectedValue(originalError);

        await expect(
          ServiceErrorWrapper.wrapServiceCall(
            "delete",
            "Product",
            "product-123",
            mockFn,
            TestServiceError,
          ),
        ).rejects.toThrow(TestServiceError);

        try {
          await ServiceErrorWrapper.wrapServiceCall(
            "delete",
            "Product",
            "product-123",
            mockFn,
            TestServiceError,
          );
        } catch (error) {
          expect(error).toBeInstanceOf(TestServiceError);
          expect((error as TestServiceError).message).toBe(
            "Failed to delete for Product 'product-123': Original error message",
          );
          expect((error as TestServiceError).entityIdentifier).toBe("product-123");
        }
      });

      it("should provide default error wrapping", async () => {
        const originalError = new Error("Something went wrong");
        const mockFn = vi.fn().mockRejectedValue(originalError);

        await expect(
          ServiceErrorWrapper.wrapServiceCall("sync", "Channel", "us-store", mockFn),
        ).rejects.toThrow("Failed to sync for Channel 'us-store': Something went wrong");
      });

      it("should handle non-Error objects", async () => {
        const mockFn = vi.fn().mockRejectedValue("String error");

        await expect(
          ServiceErrorWrapper.wrapServiceCall("process", "Data", "data-id", mockFn),
        ).rejects.toThrow("Failed to process for Data 'data-id': String error");

        expect(mockedLogger.error).toHaveBeenCalledWith("Failed process", {
          entityType: "Data",
          entityIdentifier: "data-id",
          error: "String error",
        });
      });

      it("should format context without entity identifier", async () => {
        const originalError = new Error("Context test");
        const mockFn = vi.fn().mockRejectedValue(originalError);

        await expect(
          ServiceErrorWrapper.wrapServiceCall("validate", "Schema", undefined, mockFn),
        ).rejects.toThrow("Failed to validate for Schema: Context test");
      });
    });

    describe("GraphQL Error Detection", () => {
      it("should correctly identify CombinedError objects", async () => {
        const graphQLError: GraphQLErrorObject = { message: "Field error" };
        const validCombinedError: CombinedError = {
          name: "CombinedError",
          message: "GraphQL error",
          graphQLErrors: [graphQLError],
          networkError: undefined,
          response: {},
        } as CombinedError;

        const mockFn = vi.fn().mockRejectedValue(validCombinedError);
        const wrappedError = new MockGraphQLError("Handled GraphQL error", "GRAPHQL_ERROR");

        mockedGraphQLError.fromCombinedError.mockReturnValue(wrappedError as GraphQLError);

        await expect(
          ServiceErrorWrapper.wrapServiceCall("test", "Entity", "id", mockFn),
        ).rejects.toThrow(wrappedError);

        expect(mockedGraphQLError.fromCombinedError).toHaveBeenCalledTimes(1);
      });

      it("should not treat regular errors as CombinedErrors", async () => {
        const regularError = new Error("Regular error");

        // Add graphQLErrors property but not as array to test type guard
        (regularError as unknown as { graphQLErrors: string }).graphQLErrors = "not an array";

        const mockFn = vi.fn().mockRejectedValue(regularError);

        await expect(
          ServiceErrorWrapper.wrapServiceCall("test", "Entity", "id", mockFn),
        ).rejects.toThrow("Failed to test for Entity 'id': Regular error");

        expect(mockedGraphQLError.fromCombinedError).not.toHaveBeenCalled();
      });

      it("should handle null and undefined errors properly", async () => {
        const nullError = null;
        const mockFn = vi.fn().mockRejectedValue(nullError);

        await expect(
          ServiceErrorWrapper.wrapServiceCall("test", "Entity", "id", mockFn),
        ).rejects.toThrow("Failed to test for Entity 'id': null");

        expect(mockedGraphQLError.fromCombinedError).not.toHaveBeenCalled();
      });

      it("should propagate rate-limit errors without wrapping", async () => {
        const rateLimitError = new Error("Too many requests");
        const mockFn = vi.fn().mockRejectedValue(rateLimitError);

        await expect(
          ServiceErrorWrapper.wrapServiceCall(
            "create",
            "Product",
            "product-id",
            mockFn,
            TestServiceError,
          ),
        ).rejects.toThrow(rateLimitError);

        // Should be the exact same error object, not wrapped
        await ServiceErrorWrapper.wrapServiceCall(
          "create",
          "Product",
          "product-id",
          mockFn,
          TestServiceError,
        ).catch((error) => {
          expect(error).toBe(rateLimitError);
        });
      });

      it("should propagate ECONNREFUSED errors without wrapping", async () => {
        const networkError = new Error("connect ECONNREFUSED 127.0.0.1:8000");
        const mockFn = vi.fn().mockRejectedValue(networkError);

        await expect(
          ServiceErrorWrapper.wrapServiceCall("fetch", "Category", "cat-1", mockFn),
        ).rejects.toThrow(networkError);
      });

      it("should propagate ETIMEDOUT errors without wrapping", async () => {
        const timeoutError = new Error("ETIMEDOUT: Request timeout");
        const mockFn = vi.fn().mockRejectedValue(timeoutError);

        await expect(
          ServiceErrorWrapper.wrapServiceCall(
            "update",
            "Product",
            "product-id",
            mockFn,
            TestServiceError,
          ),
        ).rejects.toThrow(timeoutError);
      });

      it("should preserve cause chain on wrapped errors", async () => {
        const originalError = new Error("Database connection failed");
        const mockFn = vi.fn().mockRejectedValue(originalError);

        try {
          await ServiceErrorWrapper.wrapServiceCall(
            "create",
            "Product",
            "product-id",
            mockFn,
            TestServiceError,
          );
          expect.fail("Should have thrown");
        } catch (error) {
          expect(error).toBeInstanceOf(TestServiceError);
          expect((error as TestServiceError).cause).toBe(originalError);
        }
      });
    });
  });

  describe("wrapBatch", () => {
    const testItems = [
      { id: "1", name: "Item 1" },
      { id: "2", name: "Item 2" },
      { id: "3", name: "Item 3" },
      { id: "4", name: "Item 4" },
    ];

    const getIdentifier = (item: (typeof testItems)[0]) => item.name;

    describe("All Successful Operations", () => {
      it("should process all items successfully", async () => {
        const processFn = vi
          .fn()
          .mockResolvedValueOnce("Result 1")
          .mockResolvedValueOnce("Result 2")
          .mockResolvedValueOnce("Result 3")
          .mockResolvedValueOnce("Result 4");

        const result = await ServiceErrorWrapper.wrapBatch(
          testItems,
          "transform",
          getIdentifier,
          processFn,
        );

        expect(result.successes).toHaveLength(4);
        expect(result.failures).toHaveLength(0);
        expect(result.successes[0]).toEqual({ item: testItems[0], result: "Result 1" });
        expect(result.successes[1]).toEqual({ item: testItems[1], result: "Result 2" });
        expect(processFn).toHaveBeenCalledTimes(4);
        expect(mockedLogger.warn).not.toHaveBeenCalled();
      });
    });

    describe("Mixed Success and Failure", () => {
      it("should handle mixed results correctly", async () => {
        const error2 = new Error("Failed item 2");
        const error4 = new Error("Failed item 4");

        const processFn = vi
          .fn()
          .mockResolvedValueOnce("Success 1")
          .mockRejectedValueOnce(error2)
          .mockResolvedValueOnce("Success 3")
          .mockRejectedValueOnce(error4);

        const result = await ServiceErrorWrapper.wrapBatch(
          testItems,
          "process",
          getIdentifier,
          processFn,
        );

        expect(result.successes).toHaveLength(2);
        expect(result.failures).toHaveLength(2);

        expect(result.successes[0]).toEqual({ item: testItems[0], result: "Success 1" });
        expect(result.successes[1]).toEqual({ item: testItems[2], result: "Success 3" });

        expect(result.failures[0]).toEqual({ item: testItems[1], error: error2 });
        expect(result.failures[1]).toEqual({ item: testItems[3], error: error4 });

        expect(mockedLogger.warn).toHaveBeenCalledWith("process completed with 2 failures", {
          successCount: 2,
          failureCount: 2,
          failedItems: ["Item 2", "Item 4"],
        });
      });
    });

    describe("All Failed Operations", () => {
      it("should handle all failures", async () => {
        const errors = [
          new Error("Error 1"),
          new Error("Error 2"),
          new Error("Error 3"),
          new Error("Error 4"),
        ];

        const processFn = vi
          .fn()
          .mockRejectedValueOnce(errors[0])
          .mockRejectedValueOnce(errors[1])
          .mockRejectedValueOnce(errors[2])
          .mockRejectedValueOnce(errors[3]);

        const result = await ServiceErrorWrapper.wrapBatch(
          testItems,
          "deploy",
          getIdentifier,
          processFn,
        );

        expect(result.successes).toHaveLength(0);
        expect(result.failures).toHaveLength(4);

        testItems.forEach((item, index) => {
          expect(result.failures[index]).toEqual({
            item,
            error: errors[index],
          });
        });

        expect(mockedLogger.warn).toHaveBeenCalledWith("deploy completed with 4 failures", {
          successCount: 0,
          failureCount: 4,
          failedItems: ["Item 1", "Item 2", "Item 3", "Item 4"],
        });
      });
    });

    describe("Error Handling", () => {
      it("should convert non-Error objects to Error instances", async () => {
        const processFn = vi
          .fn()
          .mockResolvedValueOnce("Success")
          .mockRejectedValueOnce("String error")
          .mockRejectedValueOnce(null)
          .mockRejectedValueOnce({ message: "Object error" });

        const result = await ServiceErrorWrapper.wrapBatch(
          testItems,
          "convert",
          getIdentifier,
          processFn,
        );

        expect(result.successes).toHaveLength(1);
        expect(result.failures).toHaveLength(3);

        // Check that all failures have Error instances
        result.failures.forEach(({ error }) => {
          expect(error).toBeInstanceOf(Error);
        });

        expect(result.failures[0].error.message).toBe("String error");
        expect(result.failures[1].error.message).toBe("null");
        expect(result.failures[2].error.message).toBe("[object Object]");
      });

      it("should handle empty items array", async () => {
        const processFn = vi.fn();

        const result = await ServiceErrorWrapper.wrapBatch([], "empty", getIdentifier, processFn);

        expect(result.successes).toHaveLength(0);
        expect(result.failures).toHaveLength(0);
        expect(processFn).not.toHaveBeenCalled();
        expect(mockedLogger.warn).not.toHaveBeenCalled();
      });
    });

    describe("Real-World Scenarios", () => {
      interface Product {
        name: string;
        slug: string;
        productType?: string;
        category?: string;
      }

      const products: Product[] = [
        {
          name: "T-Shirt Basic",
          slug: "t-shirt-basic",
          productType: "Clothing",
          category: "Apparel",
        },
        { name: "Laptop Pro", slug: "laptop-pro", productType: "Electronics" }, // Missing category
        { name: "Book Guide", slug: "", category: "Books" }, // Empty slug
        {
          name: "Phone Case",
          slug: "phone-case",
          productType: "Accessories",
          category: "Electronics",
        },
      ];

      it("should simulate product creation with realistic errors", async () => {
        const processFn = vi
          .fn()
          .mockResolvedValueOnce({ id: "1", name: "T-Shirt Basic" })
          .mockRejectedValueOnce(new Error("Category 'Electronics' not found"))
          .mockRejectedValueOnce(new Error("slug is required"))
          .mockResolvedValueOnce({ id: "4", name: "Phone Case" });

        const result = await ServiceErrorWrapper.wrapBatch(
          products,
          "create product",
          (product) => product.name,
          processFn,
        );

        expect(result.successes).toHaveLength(2);
        expect(result.failures).toHaveLength(2);

        // Verify successful creations
        expect(result.successes[0].item.name).toBe("T-Shirt Basic");
        expect(result.successes[1].item.name).toBe("Phone Case");

        // Verify failures with specific error messages
        expect(result.failures[0].item.name).toBe("Laptop Pro");
        expect(result.failures[0].error.message).toContain("Category 'Electronics' not found");

        expect(result.failures[1].item.name).toBe("Book Guide");
        expect(result.failures[1].error.message).toContain("slug is required");

        expect(mockedLogger.warn).toHaveBeenCalledWith("create product completed with 2 failures", {
          successCount: 2,
          failureCount: 2,
          failedItems: ["Laptop Pro", "Book Guide"],
        });
      });

      it("should propagate transient network errors for retry instead of collecting them (parallel)", async () => {
        const networkError = new Error("ECONNREFUSED: Connection refused");

        const processFn = vi
          .fn()
          .mockResolvedValueOnce({ success: true })
          .mockRejectedValueOnce(networkError)
          .mockResolvedValueOnce({ success: true })
          .mockResolvedValueOnce({ success: true });

        // Transient errors (ECONNREFUSED, ETIMEDOUT) now propagate for retry
        await expect(
          ServiceErrorWrapper.wrapBatch(
            products,
            "sync to remote",
            (product) => product.slug || product.name,
            processFn,
          ),
        ).rejects.toThrow("ECONNREFUSED: Connection refused");
      });

      it("should propagate transient network errors for retry (sequential path)", async () => {
        const networkError = new Error("ETIMEDOUT: Request timeout");
        const items = [{ name: "A" }, { name: "B" }, { name: "C" }];

        const processFn = vi.fn().mockResolvedValueOnce("ok").mockRejectedValueOnce(networkError);

        await expect(
          ServiceErrorWrapper.wrapBatch(items, "sequential sync", (item) => item.name, processFn, {
            sequential: true,
          }),
        ).rejects.toThrow("ETIMEDOUT: Request timeout");

        // Should have stopped processing after the transient error
        expect(processFn).toHaveBeenCalledTimes(2);
      });

      it("should propagate rate-limit errors for retry (parallel path)", async () => {
        const rateLimitError = new Error("Too many requests");
        const items = [{ name: "A" }, { name: "B" }];

        const processFn = vi.fn().mockRejectedValueOnce(rateLimitError).mockResolvedValueOnce("ok");

        await expect(
          ServiceErrorWrapper.wrapBatch(items, "rate-limited sync", (item) => item.name, processFn),
        ).rejects.toThrow("Too many requests");
      });
    });
  });

  describe("Edge Cases and Error Boundaries", () => {
    it("should handle undefined function parameter", async () => {
      const undefinedFn = undefined as unknown as () => Promise<void>;

      await expect(
        ServiceErrorWrapper.wrapServiceCall("test", "Entity", "id", undefinedFn),
      ).rejects.toThrow();
    });

    it("should handle async function that throws synchronously", async () => {
      const syncThrowFn = () => {
        throw new Error("Synchronous error");
      };

      await expect(
        ServiceErrorWrapper.wrapServiceCall("test", "Entity", "id", syncThrowFn),
      ).rejects.toThrow("Failed to test for Entity 'id': Synchronous error");
    });

    it("should handle very long entity names and operation names", async () => {
      const longOperation = "a".repeat(1000);
      const longEntityType = "b".repeat(500);
      const longIdentifier = "c".repeat(500);

      const mockFn = vi.fn().mockRejectedValue(new Error("Test error"));

      await expect(
        ServiceErrorWrapper.wrapServiceCall(longOperation, longEntityType, longIdentifier, mockFn),
      ).rejects.toThrow();

      expect(mockedLogger.error).toHaveBeenCalledWith(`Failed ${longOperation}`, {
        entityType: longEntityType,
        entityIdentifier: longIdentifier,
        error: "Test error",
      });
    });

    it("should handle special characters in entity identifiers", async () => {
      const specialIdentifier = "test@#$%^&*()[]{}|\\:;\"'<>?,./";
      const mockFn = vi.fn().mockResolvedValue("success");

      const result = await ServiceErrorWrapper.wrapServiceCall(
        "process",
        "Entity",
        specialIdentifier,
        mockFn,
      );

      expect(result).toBe("success");
      expect(mockedLogger.debug).toHaveBeenCalledWith("Starting process", {
        entityType: "Entity",
        entityIdentifier: specialIdentifier,
      });
    });
  });
});
