import type {
  CountryCode,
  TaxClassInput,
  WarehouseInput,
} from "../../../../modules/config/schema/schema";
import { MetadataService } from "../../../../modules/metadata/metadata-service";
import type { TaxClass, TaxRepository } from "../../../../modules/tax/repository";
import { TaxService } from "../../../../modules/tax/tax-service";
import type { Warehouse, WarehouseOperations } from "../../../../modules/warehouse/repository";
import { WarehouseService } from "../../../../modules/warehouse/warehouse-service";
import type { Scenario } from "./outcome";

const unexpected = (method: string) => async () => {
  throw new Error(`The scenario doesn't expect ${method}`);
};

/** One warehouse in Saleor, changed only through the repository the service calls. */
class FakeWarehouse {
  name = "Main";
  shippingZones = ["EU", "UK"];

  private read(): Warehouse {
    return {
      id: "warehouse",
      name: this.name,
      slug: "main",
      email: "",
      isPrivate: false,
      clickAndCollectOption: "DISABLED",
      companyName: "",
      address: {
        streetAddress1: "Main St 1",
        streetAddress2: "",
        city: "Berlin",
        cityArea: "",
        postalCode: "10115",
        country: { code: "DE", country: "Germany" },
        countryArea: "",
        companyName: "",
        phone: "",
      },
      metadata: [],
      shippingZones: {
        edges: this.shippingZones.map((name) => ({ node: { id: name, name } })),
      },
    } as unknown as Warehouse;
  }

  readonly repository: WarehouseOperations = {
    getWarehouses: async () => [this.read()],
    getWarehouse: async () => this.read(),
    createWarehouse: unexpected("createWarehouse"),
    updateWarehouse: async (_id, input) => {
      if (input.name) this.name = input.name;

      return this.read();
    },
    assignShippingZones: async (_id, ids) => {
      this.shippingZones = [...new Set([...this.shippingZones, ...ids])];

      return this.read();
    },
    unassignShippingZones: async (_id, ids) => {
      this.shippingZones = this.shippingZones.filter((id) => !ids.includes(id));

      return this.read();
    },
  };
}

async function deployWarehouse(change: (warehouse: WarehouseInput) => WarehouseInput) {
  const warehouse = new FakeWarehouse();
  const service = new WarehouseService(
    warehouse.repository,
    new MetadataService({ updateMetadata: async () => {} }),
  );

  const config: WarehouseInput = {
    name: "Main",
    slug: "main",
    isPrivate: false,
    clickAndCollectOption: "DISABLED",
    address: {
      streetAddress1: "Main St 1",
      city: "Berlin",
      postalCode: "10115",
      country: "DE",
    },
    shippingZones: ["EU", "UK"],
  };

  await service.bootstrapWarehouses([change(config)]);

  return warehouse;
}

/** One tax class in Saleor, changed only through the repository the service calls. */
class FakeTaxClass {
  rates = new Map<CountryCode, number>([
    ["DE", 19],
    ["PL", 23],
  ]);

  private read(): TaxClass {
    return {
      id: "tax-class",
      name: "Standard",
      countryRates: [...this.rates].map(([countryCode, rate]) => ({ countryCode, rate })),
    };
  }

  readonly repository = {
    getAllTaxClasses: async () => [this.read()],
    createTaxClass: unexpected("createTaxClass"),
    updateTaxClass: async (
      _id: string,
      input: Parameters<TaxRepository["updateTaxClass"]>[1],
    ): Promise<TaxClass> => {
      for (const { countryCode, rate } of input.updateCountryRates ?? []) {
        if (rate == null) this.rates.delete(countryCode);
        else this.rates.set(countryCode, rate);
      }
      for (const countryCode of input.removeCountryRates ?? []) this.rates.delete(countryCode);

      return this.read();
    },
    deleteTaxClass: unexpected("deleteTaxClass"),
    getAllTaxConfigurations: unexpected("getAllTaxConfigurations"),
    updateTaxConfiguration: unexpected("updateTaxConfiguration"),
    updateTaxCountryConfiguration: unexpected("updateTaxCountryConfiguration"),
  } as unknown as TaxRepository;
}

async function deployTaxClass(change: (taxClass: TaxClassInput) => TaxClassInput) {
  const taxClass = new FakeTaxClass();
  const service = new TaxService({ repository: taxClass.repository });

  const config: TaxClassInput = {
    name: "Standard",
    countryRates: [
      { countryCode: "DE", rate: 19 },
      { countryCode: "PL", rate: 23 },
    ],
  };

  await service.bootstrapTaxClasses([change(config)]);

  return taxClass;
}

export const warehouseTaxScenarios = {
  // Deploy never writes a warehouse's shipping zones, so the control is a field it does write.
  "warehouse.shippingZones": async () => {
    const warehouse = await deployWarehouse((config) => ({
      ...config,
      name: "Main Renamed",
      shippingZones: ["EU"],
    }));

    return {
      droppedSurvived: warehouse.shippingZones.includes("UK"),
      controlLanded: warehouse.name === "Main Renamed",
    };
  },
  "taxClass.countryRates": async () => {
    const taxClass = await deployTaxClass((config) => ({
      ...config,
      countryRates: [
        { countryCode: "DE", rate: 19 },
        { countryCode: "SE", rate: 25 },
      ],
    }));

    return {
      droppedSurvived: taxClass.rates.has("PL"),
      controlLanded: taxClass.rates.get("SE") === 25,
    };
  },
} satisfies Record<string, Scenario>;
