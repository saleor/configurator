import { describe, expect, it } from "vitest";

import {
  attributesComparator,
  collectionComparator,
  type EntityComparator,
  menuComparator,
  productComparator,
  productTypeComparator,
  shippingZoneComparator,
  taxClassComparator,
  warehouseComparator,
} from "./comparators";
import { formatDeployRemovals, listDeployRemovals } from "./diff-operations";
import type { DiffSummary } from "./types";

const deployDirection = { skipUnmanagedFields: true } as const;

/** The removed member a comparator reports when the config drops one entry of a list. */
function removedMember(comparator: EntityComparator, desired: unknown, current: unknown) {
  const [result] = comparator.compare([desired], [current], deployDirection);
  const removed = result?.changes?.filter((change) => change.kind === "removed") ?? [];

  expect(removed).toHaveLength(1);

  return removed[0];
}

const zone = {
  name: "EU",
  default: false,
  countries: ["DE", "PL"],
  warehouses: ["main", "backup"],
  channels: ["eu", "uk"],
  shippingMethods: [
    {
      name: "Standard",
      type: "PRICE",
      channelListings: [
        { channel: "eu", price: 5, currency: "EUR" },
        { channel: "uk", price: 6, currency: "EUR" },
      ],
    },
    { name: "Express", type: "PRICE" },
  ],
};
const product = {
  name: "Tee",
  slug: "tee",
  productType: "Shirt",
  category: "shirts",
  channelListings: [
    { channel: "eu", isPublished: true, visibleInListings: true },
    { channel: "uk", isPublished: true, visibleInListings: true },
  ],
  media: [
    { externalUrl: "https://example.com/a.png" },
    { externalUrl: "https://example.com/b.png" },
  ],
  variants: [
    { name: "M", sku: "TEE-M", attributes: {} },
    { name: "L", sku: "TEE-L", attributes: {} },
  ],
};

/*
 * Each row was checked on a Saleor Cloud sandbox: deploy a config that drops one member, then
 * read what Saleor kept.
 */
describe("which removals deploy applies", () => {
  it.each([
    ["shipping zone countries", shippingZoneComparator, { ...zone, countries: ["PL"] }, zone, true],
    [
      "shipping zone warehouses",
      shippingZoneComparator,
      { ...zone, warehouses: ["main"] },
      zone,
      true,
    ],
    ["shipping zone channels", shippingZoneComparator, { ...zone, channels: ["eu"] }, zone, true],
    [
      "shipping methods",
      shippingZoneComparator,
      { ...zone, shippingMethods: [zone.shippingMethods[0]] },
      zone,
      true,
    ],
    [
      "collection products",
      collectionComparator,
      { name: "Sale", slug: "sale", products: ["tee"] },
      { name: "Sale", slug: "sale", products: ["tee", "hoodie"] },
      true,
    ],
    [
      "menu items",
      menuComparator,
      { name: "Main", slug: "main", items: [{ name: "Home", url: "https://example.com/" }] },
      {
        name: "Main",
        slug: "main",
        items: [
          { name: "Home", url: "https://example.com/" },
          { name: "Sale", url: "https://example.com/sale" },
        ],
      },
      true,
    ],
    ["product media", productComparator, { ...product, media: [product.media[0]] }, product, true],
    [
      "attribute values",
      attributesComparator("Product Attributes"),
      { name: "Color", inputType: "DROPDOWN", values: [{ name: "Red" }] },
      { name: "Color", inputType: "DROPDOWN", values: [{ name: "Red" }, { name: "Blue" }] },
      false,
    ],
    [
      "product type attributes",
      productTypeComparator,
      { name: "Shirt", isShippingRequired: true, productAttributes: [{ attribute: "Color" }] },
      {
        name: "Shirt",
        isShippingRequired: true,
        productAttributes: [{ attribute: "Color" }, { attribute: "Size" }],
      },
      false,
    ],
    [
      "variants",
      productComparator,
      { ...product, variants: [product.variants[0]] },
      product,
      false,
    ],
    [
      "product channel listings",
      productComparator,
      { ...product, channelListings: [product.channelListings[0]] },
      product,
      false,
    ],
    [
      "collection channel listings",
      collectionComparator,
      { name: "Sale", slug: "sale", channelListings: [{ channelSlug: "eu", isPublished: true }] },
      {
        name: "Sale",
        slug: "sale",
        channelListings: [
          { channelSlug: "eu", isPublished: true },
          { channelSlug: "uk", isPublished: true },
        ],
      },
      false,
    ],
    [
      "shipping method channel listings",
      shippingZoneComparator,
      {
        ...zone,
        shippingMethods: [
          {
            ...zone.shippingMethods[0],
            channelListings: [zone.shippingMethods[0].channelListings?.[0]],
          },
          zone.shippingMethods[1],
        ],
      },
      zone,
      false,
    ],
    [
      "warehouse shipping zones",
      warehouseComparator,
      {
        name: "Main",
        slug: "main",
        isPrivate: false,
        clickAndCollectOption: "DISABLED",
        address: { streetAddress1: "1 Street", city: "BERLIN", country: "DE" },
        shippingZones: ["EU"],
      },
      {
        name: "Main",
        slug: "main",
        isPrivate: false,
        clickAndCollectOption: "DISABLED",
        address: { streetAddress1: "1 Street", city: "BERLIN", country: "DE" },
        shippingZones: ["EU", "UK"],
      },
      false,
    ],
    [
      "tax class country rates",
      taxClassComparator,
      { name: "Standard", countryRates: [{ countryCode: "DE", rate: 19 }] },
      {
        name: "Standard",
        countryRates: [
          { countryCode: "DE", rate: 19 },
          { countryCode: "PL", rate: 23 },
        ],
      },
      false,
    ],
  ] as const)("%s: deploy removes = %s", (_name, comparator, desired, current, deployRemoves) => {
    expect(removedMember(comparator, desired, current).deployRemoves).toBe(deployRemoves);
  });
});

describe("listDeployRemovals", () => {
  it("lists only removals deploy applies, grouped by list", () => {
    const results = [
      ...shippingZoneComparator.compare(
        [{ ...zone, warehouses: ["main"], shippingMethods: [], channels: ["eu", "uk"] }],
        [zone],
        deployDirection,
      ),
      ...attributesComparator("Product Attributes").compare(
        [{ name: "Color", inputType: "DROPDOWN", values: [] }],
        [{ name: "Color", inputType: "DROPDOWN", values: [{ name: "Red" }] }],
        deployDirection,
      ),
    ];
    const summary: Pick<DiffSummary, "results"> = { results };

    expect(formatDeployRemovals(listDeployRemovals(summary))).toEqual([
      'Shipping Zones "EU" › warehouses: backup',
      'Shipping Zones "EU" › shippingMethods: Standard, Express',
    ]);
  });
});
