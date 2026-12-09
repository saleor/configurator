import type { ChannelOperations } from "../../../../modules/channel/repository";
import type { ShippingZoneInput } from "../../../../modules/config/schema/schema";
import { MetadataService } from "../../../../modules/metadata/metadata-service";
import type {
  ShippingMethod,
  ShippingZone,
  ShippingZoneOperations,
} from "../../../../modules/shipping-zone/repository";
import { ShippingZoneService } from "../../../../modules/shipping-zone/shipping-zone-service";
import type { WarehouseOperations } from "../../../../modules/warehouse/repository";
import type { Scenario } from "./outcome";

const WAREHOUSES = ["main", "backup", "new"];
const CHANNELS = ["eu", "uk", "us"];

interface FakeMethod {
  id: string;
  name: string;
  channels: string[];
}

/** One shipping zone in Saleor, changed only through the repository the service calls. */
class FakeZone {
  countries = ["DE", "PL"];
  warehouses = ["main", "backup"];
  channels = ["eu", "uk"];
  methods: FakeMethod[] = [
    { id: "m-standard", name: "Standard", channels: ["eu", "uk"] },
    { id: "m-express", name: "Express", channels: [] },
  ];
  private nextId = 0;

  private read(): ShippingZone {
    return {
      id: "zone",
      name: "EU",
      default: false,
      countries: this.countries.map((code) => ({ code, country: code })),
      warehouses: this.warehouses.map((slug) => ({ id: slug, slug, name: slug })),
      channels: this.channels.map((slug) => ({ id: slug, slug, name: slug })),
      shippingMethods: this.methods.map((method) => ({
        id: method.id,
        name: method.name,
        type: "PRICE",
        channelListings: method.channels.map((slug) => ({
          channel: { id: slug, slug },
          price: { amount: 5, currency: "EUR" },
        })),
        metadata: [],
      })),
      metadata: [],
    } as unknown as ShippingZone;
  }

  private method(id: string): FakeMethod {
    const method = this.methods.find((candidate) => candidate.id === id);

    if (!method) throw new Error(`No shipping method ${id}`);

    return method;
  }

  readonly repository: ShippingZoneOperations = {
    getShippingZones: async () => [this.read()],
    getShippingZone: async () => this.read(),
    createShippingZone: async () => {
      throw new Error("The scenario updates an existing zone");
    },
    updateShippingZone: async (_id, input) => {
      if (input.countries) this.countries = [...input.countries];
      const without = (list: string[], ids?: readonly string[] | null) =>
        list.filter((id) => !ids?.includes(id));

      this.warehouses = [
        ...without(this.warehouses, input.removeWarehouses),
        ...(input.addWarehouses ?? []),
      ];
      this.channels = [
        ...without(this.channels, input.removeChannels),
        ...(input.addChannels ?? []),
      ];

      return this.read();
    },
    createShippingMethod: async (input) => {
      const method = { id: `m-${this.nextId++}`, name: input.name ?? "", channels: [] };

      this.methods.push(method);

      return { id: method.id, name: method.name } as ShippingMethod;
    },
    updateShippingMethod: async (id) => ({ id }) as ShippingMethod,
    deleteShippingMethod: async (id) => {
      this.methods = this.methods.filter((method) => method.id !== id);
    },
    updateShippingMethodChannelListing: async (id, input) => {
      const method = this.method(id);
      const removed = input.removeChannels ?? [];
      const added = (input.addChannels ?? []).map((listing) => listing.channelId);

      method.channels = [
        ...new Set([...method.channels.filter((slug) => !removed.includes(slug)), ...added]),
      ];

      return { id } as ShippingMethod;
    },
  };

  /** Shipping methods by name with the channels they have a price in. */
  methodChannels(name: string): string[] | undefined {
    return this.methods.find((method) => method.name === name)?.channels;
  }
}

/** Deploys `config` (based on the zone's current state) and returns what Saleor kept. */
async function deploy(change: (zone: ShippingZoneInput) => ShippingZoneInput) {
  const zone = new FakeZone();
  const warehouses = {
    getWarehouses: async () => WAREHOUSES.map((slug) => ({ id: slug, slug, name: slug })),
  } as unknown as WarehouseOperations;
  const channels = {
    getChannels: async () => CHANNELS.map((slug) => ({ id: slug, slug, name: slug })),
    updateChannel: async () => ({}),
  } as unknown as ChannelOperations;
  const service = new ShippingZoneService(
    zone.repository,
    warehouses,
    channels,
    new MetadataService({ updateMetadata: async () => {} }),
  );

  const config: ShippingZoneInput = {
    name: "EU",
    countries: ["DE", "PL"],
    warehouses: ["main", "backup"],
    channels: ["eu", "uk"],
    shippingMethods: [
      {
        name: "Standard",
        type: "PRICE",
        channelListings: [
          { channel: "eu", price: 5 },
          { channel: "uk", price: 5 },
        ],
      },
      { name: "Express", type: "PRICE" },
    ],
  } as ShippingZoneInput;

  await service.bootstrapShippingZones([change(config)]);

  return zone;
}

export const shippingZoneScenarios = {
  "shippingZone.countries": async () => {
    const zone = await deploy((config) => ({ ...config, countries: ["DE", "SE"] }));

    return {
      droppedSurvived: zone.countries.includes("PL"),
      controlLanded: zone.countries.includes("SE"),
    };
  },
  "shippingZone.warehouses": async () => {
    const zone = await deploy((config) => ({ ...config, warehouses: ["main", "new"] }));

    return {
      droppedSurvived: zone.warehouses.includes("backup"),
      controlLanded: zone.warehouses.includes("new"),
    };
  },
  "shippingZone.channels": async () => {
    const zone = await deploy((config) => ({ ...config, channels: ["eu", "us"] }));

    return {
      droppedSurvived: zone.channels.includes("uk"),
      controlLanded: zone.channels.includes("us"),
    };
  },
  "shippingZone.shippingMethods": async () => {
    const zone = await deploy((config) => ({
      ...config,
      shippingMethods: [
        config.shippingMethods?.[0],
        { name: "Pickup", type: "PRICE" },
      ] as ShippingZoneInput["shippingMethods"],
    }));

    return {
      droppedSurvived: zone.methodChannels("Express") !== undefined,
      controlLanded: zone.methodChannels("Pickup") !== undefined,
    };
  },
  "shippingMethod.channelListings": async () => {
    const zone = await deploy((config) => ({
      ...config,
      shippingMethods: [
        {
          name: "Standard",
          type: "PRICE",
          channelListings: [
            { channel: "eu", price: 5 },
            { channel: "us", price: 5 },
          ],
        },
        { name: "Express", type: "PRICE" },
      ] as ShippingZoneInput["shippingMethods"],
    }));
    const standard = zone.methodChannels("Standard") ?? [];

    return { droppedSurvived: standard.includes("uk"), controlLanded: standard.includes("us") };
  },
} satisfies Record<string, Scenario>;
