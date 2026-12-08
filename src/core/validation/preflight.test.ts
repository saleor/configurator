import { describe, expect, it } from "vitest";

import type { SaleorConfig } from "../../modules/config/schema/schema";
import { ConfigurationValidationError } from "../errors/configuration-errors";
import {
  runPreflightValidation,
  scanForDuplicateIdentifiers,
  validateAttributeReferences,
  validateNoDuplicateIdentifiers,
  validateSingleDefaultCustomerType,
} from "./preflight";

describe("Duplicate preflight validation", () => {
  it("scans and returns duplicate issues", () => {
    const cfg = {
      channels: [
        { slug: "default", name: "Default", currencyCode: "USD", defaultCountry: "US" },
        { slug: "default", name: "Default 2", currencyCode: "USD", defaultCountry: "US" },
      ],
      products: [
        { name: "A", slug: "p-1", productType: "T", category: "c", variants: [] },
        { name: "B", slug: "p-1", productType: "T", category: "c", variants: [] },
      ],
    } as unknown as SaleorConfig;

    const issues = scanForDuplicateIdentifiers(cfg);

    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ section: "channels", identifier: "default" }),
        expect.objectContaining({ section: "products", identifier: "p-1" }),
      ]),
    );
  });

  it("finds a category slug repeated anywhere in the tree", () => {
    const cfg = {
      categories: [
        { name: "Tyres", slug: "tyres", subcategories: [{ name: "Rims", slug: "rims" }] },
        { name: "Wheels", slug: "wheels", subcategories: [{ name: "Rims", slug: "rims" }] },
      ],
    } as unknown as SaleorConfig;

    expect(scanForDuplicateIdentifiers(cfg)).toEqual([
      expect.objectContaining({ section: "categories", identifier: "rims", count: 2 }),
    ]);
  });

  it("throws a validation error when duplicates exist", () => {
    const cfg = {
      products: [
        { name: "A", slug: "dup", productType: "T", category: "c", variants: [] },
        { name: "B", slug: "dup", productType: "T", category: "c", variants: [] },
      ],
    } as unknown as SaleorConfig;

    expect(() => validateNoDuplicateIdentifiers(cfg, "config.yml")).toThrow(
      /Duplicate entity identifiers found/,
    );
  });
});

describe("attribute names shared across sections", () => {
  /*
   * Saleor enforces uniqueness on slug, not name: a store can hold a
   * PRODUCT_TYPE and a PAGE_TYPE attribute called "Related Products", and
   * introspect emits both. Deploying that config must work.
   */
  const sharedNameConfig = {
    productAttributes: [{ name: "Related Products", inputType: "DROPDOWN" }],
    contentAttributes: [{ name: "Related Products", inputType: "PLAIN_TEXT" }],
    productTypes: [{ name: "T-Shirt", productAttributes: [{ attribute: "Related Products" }] }],
    modelTypes: [{ name: "Blog Post", attributes: [{ attribute: "Related Products" }] }],
  } as unknown as SaleorConfig;

  it("accepts the same attribute name in productAttributes and contentAttributes", () => {
    expect(() => runPreflightValidation(sharedNameConfig, "config.yml")).not.toThrow();
  });

  it("resolves references per section rather than globally", () => {
    expect(() => validateAttributeReferences(sharedNameConfig, "config.yml")).not.toThrow();
  });

  it("still rejects a duplicate name within a single section", () => {
    const cfg = {
      productAttributes: [
        { name: "Color", inputType: "DROPDOWN" },
        { name: "Color", inputType: "PLAIN_TEXT" },
      ],
    } as unknown as SaleorConfig;

    expect(scanForDuplicateIdentifiers(cfg)).toEqual([
      expect.objectContaining({ section: "productAttributes", identifier: "Color" }),
    ]);
    expect(() => runPreflightValidation(cfg, "config.yml")).toThrow(ConfigurationValidationError);
  });
});

describe("validateAttributeReferences", () => {
  it("passes when productType refs match productAttributes", () => {
    const cfg = {
      productAttributes: [{ name: "Color", inputType: "DROPDOWN" }],
      productTypes: [
        {
          name: "Apparel",
          productAttributes: [{ attribute: "Color" }],
          variantAttributes: [],
        },
      ],
    } as unknown as SaleorConfig;

    expect(() => validateAttributeReferences(cfg, "config.yml")).not.toThrow();
  });

  it("throws when productType refs non-existent attribute", () => {
    const cfg = {
      productAttributes: [{ name: "Color", inputType: "DROPDOWN" }],
      productTypes: [
        {
          name: "Apparel",
          productAttributes: [{ attribute: "Size" }],
          variantAttributes: [],
        },
      ],
    } as unknown as SaleorConfig;

    expect(() => validateAttributeReferences(cfg, "config.yml")).toThrow(
      /Unresolved attribute references/,
    );
  });

  it("throws when pageType refs attribute not in contentAttributes", () => {
    const cfg = {
      contentAttributes: [{ name: "Author", inputType: "PLAIN_TEXT" }],
      pageTypes: [
        {
          name: "Blog",
          attributes: [{ attribute: "MissingAttr" }],
        },
      ],
    } as unknown as SaleorConfig;

    expect(() => validateAttributeReferences(cfg, "config.yml")).toThrow(
      /Unresolved attribute references/,
    );
  });

  it("passes when no refs and no global sections (no-op)", () => {
    const cfg = {
      productTypes: [{ name: "Simple", productAttributes: [], variantAttributes: [] }],
    } as unknown as SaleorConfig;

    expect(() => validateAttributeReferences(cfg, "config.yml")).not.toThrow();
  });

  it("throws when no global sections but refs exist (Task 1.2 fix)", () => {
    const cfg = {
      productTypes: [
        {
          name: "Apparel",
          productAttributes: [{ attribute: "Color" }],
          variantAttributes: [],
        },
      ],
    } as unknown as SaleorConfig;

    expect(() => validateAttributeReferences(cfg, "config.yml")).toThrow(
      /Unresolved attribute references/,
    );
  });

  it("throws when modelType refs attribute not in contentAttributes", () => {
    const cfg = {
      contentAttributes: [],
      modelTypes: [
        {
          name: "FAQ",
          attributes: [{ attribute: "Question" }],
        },
      ],
    } as unknown as SaleorConfig;

    expect(() => validateAttributeReferences(cfg, "config.yml")).toThrow(
      /Unresolved attribute references/,
    );
  });

  it("suggests similar attribute name when reference has a typo", () => {
    const cfg = {
      productAttributes: [
        { name: "Publisher", inputType: "PLAIN_TEXT" },
        { name: "Genre", inputType: "DROPDOWN" },
      ],
      productTypes: [
        {
          name: "Books",
          productAttributes: [{ attribute: "Publsher" }],
          variantAttributes: [],
        },
      ],
    } as unknown as SaleorConfig;

    try {
      validateAttributeReferences(cfg, "config.yml");
      expect.unreachable("Should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigurationValidationError);
      const validationError = error as ConfigurationValidationError;
      const messages = validationError.validationErrors.map((e) => e.message);

      expect(messages.some((m) => m.includes('Did you mean "Publisher"?'))).toBe(true);
    }
  });

  it("does not suggest when no similar names exist", () => {
    const cfg = {
      productAttributes: [{ name: "Color", inputType: "DROPDOWN" }],
      productTypes: [
        {
          name: "Apparel",
          productAttributes: [{ attribute: "zzz_unknown_zzz" }],
          variantAttributes: [],
        },
      ],
    } as unknown as SaleorConfig;

    try {
      validateAttributeReferences(cfg, "config.yml");
      expect.unreachable("Should have thrown");
    } catch (error) {
      const validationError = error as ConfigurationValidationError;
      const messages = validationError.validationErrors.map((e) => e.message);

      expect(messages.some((m) => m.includes("Did you mean"))).toBe(false);
    }
  });

  it("suggests similar content attribute name for pageType typos", () => {
    const cfg = {
      contentAttributes: [{ name: "Author", inputType: "PLAIN_TEXT" }],
      pageTypes: [
        {
          name: "Blog",
          attributes: [{ attribute: "Authr" }],
        },
      ],
    } as unknown as SaleorConfig;

    try {
      validateAttributeReferences(cfg, "config.yml");
      expect.unreachable("Should have thrown");
    } catch (error) {
      const validationError = error as ConfigurationValidationError;
      const messages = validationError.validationErrors.map((e) => e.message);

      expect(messages.some((m) => m.includes('Did you mean "Author"?'))).toBe(true);
    }
  });
});

describe("runPreflightValidation", () => {
  it("does not throw when config is valid", () => {
    const cfg = {
      productAttributes: [{ name: "Color", inputType: "DROPDOWN" }],
      contentAttributes: [{ name: "Author", inputType: "PLAIN_TEXT" }],
      productTypes: [
        {
          name: "Apparel",
          productAttributes: [{ attribute: "Color" }],
          variantAttributes: [],
        },
      ],
    } as unknown as SaleorConfig;

    expect(() => runPreflightValidation(cfg, "config.yml")).not.toThrow();
  });

  it("throws single error directly when only one validation fails", () => {
    const cfg = {
      productAttributes: [
        { name: "Color", inputType: "DROPDOWN" },
        { name: "Color", inputType: "PLAIN_TEXT" },
      ],
    } as unknown as SaleorConfig;

    expect(() => runPreflightValidation(cfg, "config.yml")).toThrow(
      /Duplicate entity identifiers found/,
    );
  });

  it("throws combined error when multiple validations fail", () => {
    const cfg = {
      productAttributes: [
        { name: "Color", inputType: "DROPDOWN" },
        { name: "Color", inputType: "DROPDOWN" },
      ],
      contentAttributes: [{ name: "Color", inputType: "PLAIN_TEXT" }],
      productTypes: [
        {
          name: "Apparel",
          productAttributes: [{ attribute: "Missing" }],
          variantAttributes: [],
        },
      ],
    } as unknown as SaleorConfig;

    expect(() => runPreflightValidation(cfg, "config.yml")).toThrow(
      /Multiple validation errors found/,
    );
  });
});

describe("customer types preflight validation", () => {
  it("accepts exactly one default customer type", () => {
    const cfg = {
      customerTypes: [
        { name: "Retail", slug: "retail", isDefault: true },
        { name: "Wholesale", slug: "wholesale", isDefault: false },
      ],
    } as unknown as SaleorConfig;

    expect(() => validateSingleDefaultCustomerType(cfg, "config.yml")).not.toThrow();
  });

  it("rejects more than one default customer type", () => {
    const cfg = {
      customerTypes: [
        { name: "Retail", slug: "retail", isDefault: true },
        { name: "Wholesale", slug: "wholesale", isDefault: true },
      ],
    } as unknown as SaleorConfig;

    expect(() => validateSingleDefaultCustomerType(cfg, "config.yml")).toThrow(
      ConfigurationValidationError,
    );
  });

  it("reports duplicate customer type slugs", () => {
    const cfg = {
      customerTypes: [
        { name: "Retail", slug: "retail" },
        { name: "Retail copy", slug: "retail" },
      ],
    } as unknown as SaleorConfig;

    expect(scanForDuplicateIdentifiers(cfg)).toEqual([
      expect.objectContaining({ section: "customerTypes", identifier: "retail" }),
    ]);
  });

  it("rejects references to attributes missing from customerAttributes", () => {
    const cfg = {
      customerAttributes: [{ name: "Loyalty Tier", inputType: "PLAIN_TEXT" }],
      customerTypes: [{ name: "Retail", slug: "retail", attributes: [{ attribute: "Unknown" }] }],
    } as unknown as SaleorConfig;

    expect(() => validateAttributeReferences(cfg, "config.yml")).toThrow(
      ConfigurationValidationError,
    );
  });

  it("accepts references that exist in customerAttributes", () => {
    const cfg = {
      customerAttributes: [{ name: "Loyalty Tier", inputType: "PLAIN_TEXT" }],
      customerTypes: [
        { name: "Retail", slug: "retail", attributes: [{ attribute: "Loyalty Tier" }] },
      ],
    } as unknown as SaleorConfig;

    expect(() => validateAttributeReferences(cfg, "config.yml")).not.toThrow();
  });
});
