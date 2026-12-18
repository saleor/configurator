import { AttributeCache } from "../../../../modules/attribute/attribute-cache";
import type { ProductInput, ProductVariantInput } from "../../../../modules/config/schema/schema";
import { ProductService } from "../../../../modules/product/product-service";
import type {
  Product,
  ProductMedia,
  ProductOperations,
} from "../../../../modules/product/repository";
import type { Scenario } from "./outcome";

const CHANNELS = ["eu", "uk", "us"];
const channelId = (slug: string) => `Channel:${slug}`;
const image = (name: string) => `https://cdn.example.com/${name}.jpg`;

/** A bulk mutation result where every row succeeded; both bulk variant results fit it. */
const succeeded = (count: number) =>
  ({
    count,
    results: Array.from({ length: count }, () => ({ errors: [] })),
    errors: [],
  }) as unknown as Awaited<ReturnType<ProductOperations["bulkUpdateVariants"]>> &
    Awaited<ReturnType<ProductOperations["bulkCreateVariants"]>>;

interface FakeVariant {
  id: string;
  sku: string;
  /** Channel listings by listing id, holding the channel id. */
  listings: Map<string, string>;
}

/** One product in Saleor, changed only through the repository the service calls. */
class FakeProduct {
  private nextId = 0;
  media = [image("front"), image("back")];
  channels = [channelId("eu"), channelId("uk")];
  variants: FakeVariant[] = [
    this.variant("s-1", ["eu", "uk"].map(channelId)),
    this.variant("s-2", [channelId("eu")]),
  ];
  /** Calls the update path should not make; the service swallows some errors, so they are checked after deploy. */
  readonly unexpectedCalls: string[] = [];

  private variant(sku: string, channels: string[]): FakeVariant {
    const listings = new Map(channels.map((channel) => [`listing-${this.nextId++}`, channel]));

    return { id: `variant-${sku}`, sku, listings };
  }

  private read(): Product {
    return {
      id: "product",
      name: "Shirt",
      slug: "shirt",
      variants: this.variants.map((variant) => ({
        id: variant.id,
        sku: variant.sku,
        channelListings: [...variant.listings].map(([id, channel]) => ({
          id,
          channel: { id: channel, slug: channel.replace("Channel:", "") },
        })),
      })),
    } as unknown as Product;
  }

  private listMedia(): ProductMedia[] {
    return this.media.map(
      (url, index) =>
        ({
          id: `media-${index}`,
          url,
          originalUrl: url,
          alt: "",
          type: "IMAGE",
          metadata: [],
        }) as ProductMedia,
    );
  }

  private findVariant(id: string): FakeVariant {
    const variant = this.variants.find((candidate) => candidate.id === id);

    if (!variant) throw new Error(`No variant ${id}`);

    return variant;
  }

  private unexpected<Name extends keyof ProductOperations>(
    names: Name[],
  ): Pick<ProductOperations, Name> {
    const methods = names.map((name) => [
      name,
      async () => {
        this.unexpectedCalls.push(name);
        throw new Error(`The product update path should not call ${name}`);
      },
    ]);

    return Object.fromEntries(methods) as Pick<ProductOperations, Name>;
  }

  readonly repository: ProductOperations = {
    ...this.unexpected([
      "getProductByName",
      "getProductBySlug",
      "getProductVariantBySku",
      "getCategoryByName",
      "getCategoryBySlug",
      "getChannelBySlug",
      "createProductMedia",
      "updateProductMedia",
      "deleteProductMedia",
      "setProductMediaSourceUrl",
      "bulkCreateProducts",
      "listProductMediaBySlugs",
    ]),
    getProductsBySlugs: async (slugs) => (slugs.includes("shirt") ? [this.read()] : []),
    getProductTypeByName: async (name) => ({ id: "product-type", name }),
    getCategoryByPath: async (path) => ({ id: "category", name: path }),
    updateProduct: async () => this.read(),
    updateProductChannelListings: async (_id, input) => {
      const removed = input.removeChannels ?? [];
      const updated = (input.updateChannels ?? []).map((listing) => listing.channelId);

      this.channels = [
        ...new Set([...this.channels.filter((id) => !removed.includes(id)), ...updated]),
      ];

      return this.read();
    },
    bulkUpdateVariants: async (input) => {
      const variants = Array.isArray(input.variants) ? input.variants : [input.variants];

      for (const update of variants) {
        const variant = this.findVariant(update.id);
        const listings = update.channelListings;

        for (const id of listings?.remove ?? []) variant.listings.delete(id);
        for (const { channelListing } of listings?.update ?? []) {
          if (!variant.listings.has(channelListing))
            throw new Error(`No listing ${channelListing}`);
        }
        for (const { channelId } of listings?.create ?? []) {
          variant.listings.set(`listing-${this.nextId++}`, channelId);
        }
      }

      return succeeded(variants.length);
    },
    bulkCreateVariants: async (input) => {
      const variants = Array.isArray(input.variants) ? input.variants : [input.variants];

      for (const created of variants) {
        const channels = (created.channelListings ?? []).map((listing) => listing.channelId);

        this.variants.push(this.variant(created.sku ?? "", channels));
      }

      return succeeded(variants.length);
    },
    listProductMedia: async () => this.listMedia(),
    // Like the real repository: deletes every media item, then creates the given ones.
    replaceAllProductMedia: async (_productId, inputs) => {
      this.media = inputs.map((input) => input.mediaUrl ?? "");

      return this.listMedia();
    },
  };

  /** Channel slugs of the product's listings, or of a variant's listings when given a SKU. */
  listedChannels(sku?: string): string[] {
    const ids = sku
      ? [...(this.variants.find((variant) => variant.sku === sku)?.listings.values() ?? [])]
      : this.channels;

    return ids.map((id) => id.replace("Channel:", ""));
  }

  hasVariant(sku: string): boolean {
    return this.variants.some((variant) => variant.sku === sku);
  }
}

const variantConfig = (sku: string, channels: string[]): ProductVariantInput => ({
  name: sku,
  sku,
  channelListings: channels.map((channel) => ({ channel, price: 10 })),
});

/** Deploys `config` (based on the product's current state) as the products stage does. */
async function deploy(change: (product: ProductInput) => ProductInput) {
  const product = new FakeProduct();
  const service = new ProductService(product.repository, {
    getChannelIdBySlug: async (slug) => (CHANNELS.includes(slug) ? channelId(slug) : null),
  });

  service.setAttributeCache(new AttributeCache());

  const config: ProductInput = {
    name: "Shirt",
    slug: "shirt",
    productType: "Apparel",
    category: "clothing",
    channelListings: [{ channel: "eu" }, { channel: "uk" }],
    media: [{ externalUrl: image("front") }, { externalUrl: image("back") }],
    variants: [variantConfig("s-1", ["eu", "uk"]), variantConfig("s-2", ["eu"])],
  } as ProductInput;

  await service.bootstrapProductsBulk([change(config)], undefined);

  if (product.unexpectedCalls.length > 0) {
    throw new Error(`Unexpected repository calls: ${product.unexpectedCalls.join(", ")}`);
  }

  return product;
}

export const productScenarios = {
  "product.media": async () => {
    const product = await deploy((config) => ({
      ...config,
      media: [{ externalUrl: image("front") }, { externalUrl: image("side") }],
    }));

    return {
      droppedSurvived: product.media.includes(image("back")),
      controlLanded: product.media.includes(image("side")),
    };
  },
  "product.channelListings": async () => {
    const product = await deploy((config) => ({
      ...config,
      channelListings: [{ channel: "eu" }, { channel: "us" }] as ProductInput["channelListings"],
    }));
    const channels = product.listedChannels();

    return { droppedSurvived: channels.includes("uk"), controlLanded: channels.includes("us") };
  },
  "product.variants": async () => {
    const product = await deploy((config) => ({
      ...config,
      variants: [variantConfig("s-1", ["eu", "uk"]), variantConfig("s-3", ["eu"])],
    }));

    return { droppedSurvived: product.hasVariant("s-2"), controlLanded: product.hasVariant("s-3") };
  },
  "variant.channelListings": async () => {
    const product = await deploy((config) => ({
      ...config,
      variants: [variantConfig("s-1", ["eu", "us"]), variantConfig("s-2", ["eu"])],
    }));
    const channels = product.listedChannels("s-1");

    return { droppedSurvived: channels.includes("uk"), controlLanded: channels.includes("us") };
  },
} satisfies Record<string, Scenario>;
