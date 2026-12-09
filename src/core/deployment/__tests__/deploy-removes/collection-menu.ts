import type { ChannelService } from "../../../../modules/channel/channel-service";
import { CollectionService } from "../../../../modules/collection/collection-service";
import type { Collection, CollectionOperations } from "../../../../modules/collection/repository";
import type { CollectionInput, MenuInput } from "../../../../modules/config/schema/schema";
import { MenuService } from "../../../../modules/menu/menu-service";
import type { Menu, MenuItem, MenuOperations } from "../../../../modules/menu/repository";
import type { ProductService } from "../../../../modules/product/product-service";
import type { Scenario } from "./outcome";

const PRODUCTS = ["tee", "hoodie", "cap"];
const CHANNELS = ["eu", "uk", "us"];

const unexpected = (method: string) => async () => {
  throw new Error(`The scenario doesn't expect ${method}`);
};

/** One collection in Saleor, changed only through the repository the service calls. */
class FakeCollection {
  products = ["tee", "hoodie"];
  channels = ["eu", "uk"];

  private read(): Collection {
    return {
      id: "collection",
      name: "Summer",
      slug: "summer",
      products: {
        edges: this.products.map((slug) => ({ node: { id: slug, slug, name: slug } })),
      },
      channelListings: this.channels.map((slug) => ({
        id: `listing-${slug}`,
        isPublished: true,
        publishedAt: null,
        channel: { id: slug, slug, name: slug },
      })),
    } as unknown as Collection;
  }

  readonly repository: CollectionOperations = {
    getCollections: async () => [this.read()],
    getCollectionBySlug: async (slug) => (slug === "summer" ? this.read() : null),
    createCollection: unexpected("createCollection"),
    updateCollection: async () => this.read(),
    assignProducts: async (_id, productIds) => {
      this.products = [...new Set([...this.products, ...productIds])];
    },
    removeProducts: async (_id, productIds) => {
      this.products = this.products.filter((id) => !productIds.includes(id));
    },
    updateChannelListings: async (_id, input) => {
      const removed = (input.removeChannels ?? []) as string[];
      const added = (input.addChannels ?? []).map((listing) => listing.channelId as string);

      this.channels = [
        ...new Set([...this.channels.filter((id) => !removed.includes(id)), ...added]),
      ];
    },
  };
}

async function deployCollection(change: (collection: CollectionInput) => CollectionInput) {
  const collection = new FakeCollection();
  const products = {
    getProductBySlug: async (slug: string) => (PRODUCTS.includes(slug) ? { id: slug, slug } : null),
  } as unknown as ProductService;
  const channels = {
    getChannelBySlug: async (slug: string) => (CHANNELS.includes(slug) ? { id: slug, slug } : null),
  } as unknown as ChannelService;
  const service = new CollectionService(collection.repository, products, channels);

  const config: CollectionInput = {
    name: "Summer",
    slug: "summer",
    products: ["tee", "hoodie"],
    channelListings: [
      { channelSlug: "eu", isPublished: true },
      { channelSlug: "uk", isPublished: true },
    ],
  };

  await service.bootstrapCollections([change(config)]);

  return collection;
}

/** One menu in Saleor. Its items are top level only, as the scenarios don't nest any. */
class FakeMenu {
  items = [
    { id: "item-home", name: "Home", url: "https://example.com/" },
    { id: "item-sale", name: "Sale", url: "https://example.com/sale" },
  ];
  private nextId = 0;

  private read(): Menu {
    return {
      id: "menu",
      name: "Navbar",
      slug: "navbar",
      items: this.items.map((item) => ({ ...item, children: [] })),
    } as unknown as Menu;
  }

  readonly repository: MenuOperations = {
    getMenus: async () => [this.read()],
    getMenuBySlug: async (slug) => (slug === "navbar" ? this.read() : null),
    createMenu: unexpected("createMenu"),
    updateMenu: async () => this.read(),
    createMenuItem: async (input) => {
      const item = { id: `item-${this.nextId++}`, name: input.name, url: input.url ?? "" };

      this.items.push(item);

      return item as unknown as MenuItem;
    },
    updateMenuItem: unexpected("updateMenuItem"),
    deleteMenuItem: async (id) => {
      this.items = this.items.filter((item) => item.id !== id);
    },
  };

  names(): string[] {
    return this.items.map((item) => item.name);
  }
}

async function deployMenu(change: (menu: MenuInput) => MenuInput) {
  const menu = new FakeMenu();
  const service = new MenuService(menu.repository);

  const config: MenuInput = {
    name: "Navbar",
    slug: "navbar",
    items: [
      { name: "Home", url: "https://example.com/" },
      { name: "Sale", url: "https://example.com/sale" },
    ],
  };

  await service.bootstrapMenus([change(config)]);

  return menu;
}

export const collectionMenuScenarios = {
  "collection.products": async () => {
    const collection = await deployCollection((config) => ({
      ...config,
      products: ["tee", "cap"],
    }));

    return {
      droppedSurvived: collection.products.includes("hoodie"),
      controlLanded: collection.products.includes("cap"),
    };
  },
  "collection.channelListings": async () => {
    const collection = await deployCollection((config) => ({
      ...config,
      channelListings: [
        { channelSlug: "eu", isPublished: true },
        { channelSlug: "us", isPublished: true },
      ],
    }));

    return {
      droppedSurvived: collection.channels.includes("uk"),
      controlLanded: collection.channels.includes("us"),
    };
  },
  // Deploy deletes every item and recreates the config's, so only the names left say what stayed.
  "menu.items": async () => {
    const menu = await deployMenu((config) => ({
      ...config,
      items: [
        { name: "Home", url: "https://example.com/" },
        { name: "About", url: "https://example.com/about" },
      ],
    }));

    return {
      droppedSurvived: menu.names().includes("Sale"),
      controlLanded: menu.names().includes("About"),
    };
  },
} satisfies Record<string, Scenario>;
