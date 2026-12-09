import {
  AttributeCache,
  type AttributeSection,
} from "../../../../modules/attribute/attribute-cache";
import { AttributeService } from "../../../../modules/attribute/attribute-service";
import type { Attribute, AttributeOperations } from "../../../../modules/attribute/repository";
import type {
  CustomerTypeInput,
  PageTypeInput,
  ProductTypeInput,
  SaleorConfig,
} from "../../../../modules/config/schema/schema";
import { CustomerTypeService } from "../../../../modules/customer-type/customer-type-service";
import type { CustomerTypeOperations } from "../../../../modules/customer-type/repository";
import { PageTypeService } from "../../../../modules/page-type/page-type-service";
import type { PageTypeOperations } from "../../../../modules/page-type/repository";
import { ProductTypeService } from "../../../../modules/product-type/product-type-service";
import type {
  ProductType,
  ProductTypeOperations,
} from "../../../../modules/product-type/repository";
import type { SaleorConfigurator } from "../../../configurator";
import { attributesStage } from "../../stages";
import type { DeploymentContext } from "../../types";
import type { Scenario } from "./outcome";

const unexpected = (method: string) => async () => {
  throw new Error(`The scenario doesn't expect ${method}`);
};

/** One DROPDOWN product attribute in Saleor, changed only through the attribute repository. */
class FakeAttribute {
  values = [
    { id: "v-red", name: "Red" },
    { id: "v-blue", name: "Blue" },
  ];
  private nextId = 0;

  private read(): Attribute {
    return {
      id: "color",
      name: "Color",
      type: "PRODUCT_TYPE",
      inputType: "DROPDOWN",
      entityType: null,
      choices: {
        edges: this.values.map((value) => ({ node: { ...value, value: value.name } })),
      },
    } as Attribute;
  }

  readonly repository: AttributeOperations = {
    getAttributesByNames: async ({ names, type }) =>
      names?.includes("Color") && type === "PRODUCT_TYPE" ? [this.read()] : [],
    updateAttribute: async (_id, input) => {
      const removed = input.removeValues ?? [];

      this.values = [
        ...this.values.filter((value) => !removed.includes(value.id)),
        ...(input.addValues ?? []).map((value) => ({
          id: `v-${this.nextId++}`,
          name: value.name ?? "",
        })),
      ];

      return this.read();
    },
    createAttribute: unexpected("createAttribute"),
    bulkCreateAttributes: unexpected("bulkCreateAttributes"),
    bulkUpdateAttributes: unexpected("bulkUpdateAttributes"),
  };
}

/** The attributes in Saleor that types reference, as the attributes stage caches them. */
const ATTRIBUTES = ["Color", "Size", "Material"];

function attributeCache(section: AttributeSection) {
  const cache = new AttributeCache();

  cache.populate(
    section,
    ATTRIBUTES.map((name) => ({
      id: name,
      name,
      slug: name.toLowerCase(),
      inputType: "DROPDOWN",
      entityType: null,
      choices: [],
    })),
  );

  return cache;
}

/** References resolve through the cache, so the attribute repository is never reached. */
const referenceOnlyAttributes = new AttributeService({
  getAttributesByNames: unexpected("getAttributesByNames"),
  updateAttribute: unexpected("updateAttribute"),
  createAttribute: unexpected("createAttribute"),
  bulkCreateAttributes: unexpected("bulkCreateAttributes"),
  bulkUpdateAttributes: unexpected("bulkUpdateAttributes"),
});

/** A type's assigned attributes in Saleor; ids are attribute names, as in `attributeCache`. */
class FakeAssignments {
  assigned = ["Color", "Size"];

  read() {
    return this.assigned.map((name) => ({ id: name, name }));
  }

  assign(ids: readonly string[]) {
    this.assigned = [...new Set([...this.assigned, ...ids])];
  }
}

/** The config keeps Color, drops Size and adds Material. */
const references = [{ attribute: "Color" }, { attribute: "Material" }];

function outcome(type: FakeAssignments) {
  return {
    droppedSurvived: type.assigned.includes("Size"),
    controlLanded: type.assigned.includes("Material"),
  };
}

export const attributeTypeScenarios = {
  "attribute.values": async () => {
    const attribute = new FakeAttribute();
    const context = {
      config: {
        productAttributes: [
          { name: "Color", inputType: "DROPDOWN", values: [{ name: "Red" }, { name: "Green" }] },
        ],
      } as SaleorConfig,
      configurator: {
        services: { attribute: new AttributeService(attribute.repository) },
      } as unknown as SaleorConfigurator,
      attributeCache: new AttributeCache(),
    } as DeploymentContext;

    await attributesStage.execute(context);

    const names = attribute.values.map((value) => value.name);

    return { droppedSurvived: names.includes("Blue"), controlLanded: names.includes("Green") };
  },
  "productType.attributes": async () => {
    const type = new FakeAssignments();
    const repository: ProductTypeOperations = {
      getProductTypeByName: async () =>
        ({
          id: "book",
          name: "Book",
          productAttributes: type.read(),
          variantAttributes: [],
        }) as ProductType,
      assignAttributesToProductType: async ({ attributes, type: kind }) => {
        if (kind !== "PRODUCT") throw new Error(`The scenario assigns no ${kind} attributes`);
        type.assign(attributes.map((attribute) => attribute.id));

        return { id: "book" } as ProductType;
      },
      createProductType: unexpected("createProductType"),
      updateAttributeAssignments: unexpected("updateAttributeAssignments"),
    };
    const service = new ProductTypeService(repository, referenceOnlyAttributes);

    await service.bootstrapProductType(
      { name: "Book", productAttributes: references } as ProductTypeInput,
      { attributeCache: attributeCache("product") },
    );

    return outcome(type);
  },
  "pageType.attributes": async () => {
    const type = new FakeAssignments();
    const repository: PageTypeOperations = {
      getPageTypeByName: async () => ({ id: "article", name: "Article", attributes: type.read() }),
      assignAttributes: async (_id, ids) => {
        type.assign(ids);

        return { id: "article" };
      },
      getPageType: unexpected("getPageType"),
      createPageType: unexpected("createPageType"),
    };
    const service = new PageTypeService(repository, referenceOnlyAttributes);

    await service.bootstrapPageType({ name: "Article", attributes: references } as PageTypeInput, {
      attributeCache: attributeCache("content"),
    });

    return outcome(type);
  },
  "customerType.attributes": async () => {
    const type = new FakeAssignments();
    const repository: CustomerTypeOperations = {
      getCustomerTypes: async () => [
        { id: "vip", name: "VIP", slug: "vip", isDefault: false, attributes: type.read() },
      ],
      assignAttributes: async (_id, ids) => {
        type.assign(ids);

        return { id: "vip" };
      },
      createCustomerType: unexpected("createCustomerType"),
      updateCustomerType: unexpected("updateCustomerType"),
    };
    const service = new CustomerTypeService(repository);

    await service.bootstrapCustomerTypes(
      [{ name: "VIP", slug: "vip", isDefault: false, attributes: references } as CustomerTypeInput],
      { attributeCache: attributeCache("customer") },
    );

    return outcome(type);
  },
} satisfies Record<string, Scenario>;
