import { describe, expect, it } from "vitest";

import type { SaleorConfig } from "../../../modules/config/schema/schema";
import { channelComparator } from "./channel-comparator";
import { collectionComparator } from "./collection-comparator";
import { menuComparator } from "./menu-comparator";
import { productComparator } from "./product-comparator";
import { shippingZoneComparator } from "./shipping-zone-comparator";
import { shopComparator } from "./shop-comparator";
import { warehouseComparator } from "./warehouse-comparator";

const deployDirection = { skipUnmanagedFields: true } as const;

type Channel = NonNullable<SaleorConfig["channels"]>[number];
type Product = NonNullable<SaleorConfig["products"]>[number];

const handWrittenChannel: Channel = {
  name: "Main",
  slug: "main",
  currencyCode: "USD",
  defaultCountry: "US",
  isActive: true,
};

const introspectedChannel: Channel = {
  ...handWrittenChannel,
  settings: {
    allocationStrategy: "PRIORITIZE_SORTING_ORDER",
    automaticallyConfirmAllNewOrders: true,
    expireOrdersAfter: 60,
    markAsPaidStrategy: "TRANSACTION_FLOW",
  },
  taxConfiguration: { chargeTaxes: true, taxCalculationStrategy: "FLAT_RATES" },
};

const handWrittenProduct: Product = {
  name: "Tee",
  slug: "tee",
  productType: "Shirt",
  category: "shirts",
  channelListings: [{ channel: "main", isPublished: true, visibleInListings: true }],
  variants: [
    {
      name: "Tee M",
      sku: "TEE-M",
      attributes: {},
      channelListings: [{ channel: "main", price: 20 }],
    },
  ],
};

const introspectedProduct: Product = {
  ...handWrittenProduct,
  channelListings: [
    {
      channel: "main",
      isPublished: true,
      visibleInListings: true,
      publishedAt: "2026-11-19T13:22:40.000Z",
    },
  ],
  variants: [
    {
      name: "Tee M",
      sku: "TEE-M",
      attributes: {},
      weight: 0.3,
      trackInventory: false,
      channelListings: [{ channel: "main", price: 20, costPrice: 8 }],
    },
  ],
};

describe("fields the config leaves out (deploy direction)", () => {
  it("ignores channel settings and tax configuration the config omits", () => {
    const results = channelComparator.compare(
      [handWrittenChannel],
      [introspectedChannel],
      deployDirection,
    );

    expect(results).toEqual([]);
  });

  it("still reports a channel setting the config declares", () => {
    const results = channelComparator.compare(
      [{ ...handWrittenChannel, settings: { expireOrdersAfter: 30 } }],
      [introspectedChannel],
      deployDirection,
    );

    expect(results).toHaveLength(1);
    expect(results[0].changes?.map((c) => c.field)).toEqual(["settings.expireOrdersAfter"]);
  });

  it("ignores shop settings the config omits", () => {
    const results = shopComparator.compare(
      { defaultMailSenderName: "Store" },
      {
        defaultMailSenderName: "Store",
        trackInventoryByDefault: true,
        limitQuantityPerCheckout: 50,
      },
      deployDirection,
    );

    expect(results).toEqual([]);
  });

  it("ignores listing dates, variant weight, inventory tracking and cost price the config omits", () => {
    const results = productComparator.compare(
      [handWrittenProduct],
      [introspectedProduct],
      deployDirection,
    );

    expect(results).toEqual([]);
  });

  it("still reports a listing field the config declares", () => {
    const results = productComparator.compare(
      [
        {
          ...handWrittenProduct,
          channelListings: [{ channel: "main", isPublished: false, visibleInListings: true }],
        },
      ],
      [introspectedProduct],
      deployDirection,
    );

    expect(results).toHaveLength(1);
    expect(results[0].changes).toEqual([
      expect.objectContaining({
        path: ["channels", "main", "isPublished"],
        currentValue: true,
        desiredValue: false,
      }),
    ]);
  });

  it("still reports variant inventory tracking the config declares", () => {
    const results = productComparator.compare(
      [
        {
          ...handWrittenProduct,
          variants: [{ ...handWrittenProduct.variants[0], trackInventory: true }],
        },
      ],
      [introspectedProduct],
      deployDirection,
    );

    expect(results).toHaveLength(1);
    expect(results[0].changes?.[0]).toMatchObject({
      field: "variants.TEE-M.trackInventory",
      currentValue: false,
      desiredValue: true,
    });
  });
});

describe("lists the config leaves out (deploy direction)", () => {
  const zone: NonNullable<SaleorConfig["shippingZones"]>[number] = {
    name: "EU",
    default: false,
    countries: ["DE"],
    warehouses: ["main"],
    channels: ["main"],
    shippingMethods: [{ name: "Standard", type: "PRICE" }],
  };
  const warehouse: NonNullable<SaleorConfig["warehouses"]>[number] = {
    name: "Main",
    slug: "main",
    isPrivate: false,
    clickAndCollectOption: "DISABLED",
    address: { streetAddress1: "1 Street", city: "BERLIN", country: "DE" },
    shippingZones: ["EU"],
  };
  const collection: NonNullable<SaleorConfig["collections"]>[number] = {
    name: "Featured",
    slug: "featured",
    products: ["tee"],
  };
  const menu: NonNullable<SaleorConfig["menus"]>[number] = {
    name: "Main",
    slug: "main",
    items: [{ name: "Home", url: "https://example.com/" }],
  };
  const productWithMedia: Product = {
    ...handWrittenProduct,
    media: [{ externalUrl: "https://example.com/tee.png" }],
  };

  const { warehouses: _w, channels: _c, shippingMethods: _m, ...zoneWithoutLists } = zone;
  const { shippingZones: _z, ...warehouseWithoutZones } = warehouse;
  const { products: _p, ...collectionWithoutProducts } = collection;
  const { items: _i, ...menuWithoutItems } = menu;
  const { media: _media, ...productWithoutMedia } = productWithMedia;

  it.each([
    [
      "shipping zone warehouses, channels and methods",
      () => shippingZoneComparator.compare([zoneWithoutLists], [zone], deployDirection),
    ],
    [
      "warehouse shipping zones",
      () => warehouseComparator.compare([warehouseWithoutZones], [warehouse], deployDirection),
    ],
    [
      "collection products",
      () =>
        collectionComparator.compare([collectionWithoutProducts], [collection], deployDirection),
    ],
    ["menu items", () => menuComparator.compare([menuWithoutItems], [menu], deployDirection)],
    [
      "product media",
      () => productComparator.compare([productWithoutMedia], [productWithMedia], deployDirection),
    ],
  ])("ignores %s the config omits", (_name, compare) => {
    expect(compare()).toEqual([]);
  });

  it("still reports members missing from a list the config declares empty", () => {
    const results = collectionComparator.compare(
      [{ ...collection, products: [] }],
      [collection],
      deployDirection,
    );

    expect(results[0].changes?.map((c) => c.field)).toEqual(["products.tee"]);
  });
});

describe("fields the config leaves out (introspect direction)", () => {
  it("keeps comparing every field when the flag is not set", () => {
    const channelResults = channelComparator.compare([introspectedChannel], [handWrittenChannel]);
    const productResults = productComparator.compare([introspectedProduct], [handWrittenProduct]);

    expect(channelResults).toHaveLength(1);
    expect(productResults).toHaveLength(1);
  });
});
