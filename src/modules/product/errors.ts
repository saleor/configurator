import { BaseError } from "../../lib/errors/shared";

/**
 * Base error class for product-related errors
 */
export class ProductError extends BaseError {
  constructor(message: string, entityIdentifierOrCode?: string, recoverySuggestions?: string[]) {
    // Support both patterns: (message, entityIdentifier) and (message, code, recoverySuggestions)
    if (recoverySuggestions !== undefined) {
      // Full BaseError pattern: (message, code, recoverySuggestions)
      super(message, entityIdentifierOrCode || "PRODUCT_ERROR", recoverySuggestions);
    } else {
      // ServiceErrorWrapper pattern: (message, entityIdentifier)
      super(message, "PRODUCT_ERROR");
    }
  }
}

/**
 * Some products of a deploy failed. Each failure names the product and what Saleor rejected;
 * `successes` are the products created or updated without a failure.
 */
export class ProductBootstrapError extends ProductError {
  constructor(
    total: number,
    readonly failures: ReadonlyArray<{ entity: string; error: Error }>,
    readonly successes: readonly string[],
  ) {
    super(
      `Failed to bootstrap ${failures.length} of ${total} products: ${failures
        .map(({ entity, error }) => `${entity}: ${error.message}`)
        .join(
          "; ",
        )}. Deploy again once fixed; products already created are updated, not duplicated.`,
    );
  }
}
