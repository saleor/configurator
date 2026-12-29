import type { Client } from "@urql/core";

import { logger } from "../lib/logger";
import { AttributeCache } from "../modules/attribute/attribute-cache";
import { AttributeService } from "../modules/attribute/attribute-service";
import { AttributeRepository } from "../modules/attribute/repository";
import { CategoryService } from "../modules/category/category-service";
import { CategoryRepository } from "../modules/category/repository";
import { ChannelService } from "../modules/channel/channel-service";
import { ChannelRepository } from "../modules/channel/repository";
import { CollectionService } from "../modules/collection/collection-service";
import { CollectionRepository } from "../modules/collection/repository";
import { ConfigurationService } from "../modules/config/config-service";
import { ConfigurationRepository } from "../modules/config/repository";
import {
  type ConfigurationStorage,
  YamlConfigurationManager,
} from "../modules/config/yaml-manager";
import { CustomerTypeService } from "../modules/customer-type/customer-type-service";
import { CustomerTypeRepository } from "../modules/customer-type/repository";
import { MenuService } from "../modules/menu/menu-service";
import { MenuRepository } from "../modules/menu/repository";
import { MetadataService } from "../modules/metadata/metadata-service";
import { MetadataRepository } from "../modules/metadata/repository";
import { ModelService } from "../modules/model/model-service";
import { ModelRepository } from "../modules/model/repository";
import { PageTypeService } from "../modules/page-type/page-type-service";
import { PageTypeRepository } from "../modules/page-type/repository";
import { ProductService } from "../modules/product/product-service";
import { ProductRepository } from "../modules/product/repository";
import { ProductTypeService } from "../modules/product-type/product-type-service";
import { ProductTypeRepository } from "../modules/product-type/repository";
import { ShippingZoneRepository } from "../modules/shipping-zone/repository";
import { ShippingZoneService } from "../modules/shipping-zone/shipping-zone-service";
import { ShopRepository } from "../modules/shop/repository";
import { ShopService } from "../modules/shop/shop-service";
import { TaxRepository } from "../modules/tax/repository";
import { TaxService } from "../modules/tax/tax-service";
import { WarehouseRepository } from "../modules/warehouse/repository";
import { WarehouseService } from "../modules/warehouse/warehouse-service";
import { DiffService } from "./diff";

export interface ServiceContainer {
  readonly attribute: AttributeService;
  readonly channel: ChannelService;
  readonly pageType: PageTypeService;
  readonly customerType: CustomerTypeService;
  readonly productType: ProductTypeService;
  readonly shop: ShopService;
  readonly configuration: ConfigurationService;
  readonly configStorage: ConfigurationStorage;
  readonly category: CategoryService;
  readonly product: ProductService;
  readonly warehouse: WarehouseService;
  readonly shippingZone: ShippingZoneService;
  readonly tax: TaxService;
  readonly collection: CollectionService;
  readonly menu: MenuService;
  readonly model: ModelService;
  readonly diffService: DiffService;
}

export class ServiceComposer {
  static compose(client: Client, source?: string | ConfigurationStorage): ServiceContainer {
    logger.debug("Creating repositories");
    const repositories = {
      attribute: new AttributeRepository(client),
      channel: new ChannelRepository(client),
      pageType: new PageTypeRepository(client),
      customerType: new CustomerTypeRepository(client),
      productType: new ProductTypeRepository(client),
      shop: new ShopRepository(client),
      configuration: new ConfigurationRepository(client),
      category: new CategoryRepository(client),
      product: new ProductRepository(client),
      warehouse: new WarehouseRepository(client),
      shippingZone: new ShippingZoneRepository(client),
      tax: new TaxRepository(client),
      collection: new CollectionRepository(client),
      menu: new MenuRepository(client),
      model: new ModelRepository(client),
      metadata: new MetadataRepository(client),
    } as const;

    logger.debug("Creating services");
    const attributeService = new AttributeService(repositories.attribute);
    const metadataService = new MetadataService(repositories.metadata);
    const configStorage =
      typeof source === "object" ? source : new YamlConfigurationManager(source);
    const configurationService = new ConfigurationService(
      repositories.configuration,
      configStorage,
    );

    // Build shared services first so we can reuse cache-enabled instances
    const channelService = new ChannelService(repositories.channel);
    const productService = new ProductService(repositories.product, {
      getPageBySlug: async (slug: string) => {
        const page = await repositories.model.getPageBySlug(slug);

        return page ? { id: page.id } : null;
      },
      // Use ChannelService cache-aware resolver
      getChannelIdBySlug: async (slug: string) => {
        return await channelService.getChannelIdBySlugCached(slug);
      },
    });
    const pageTypeService = new PageTypeService(repositories.pageType, attributeService);

    // Create services that MenuService depends on
    const categoryService = new CategoryService(repositories.category, metadataService);
    const attributeCache = new AttributeCache();
    // Entities a model's reference attributes point to, by the identifier introspect writes.
    const findReferenced: Partial<
      Record<string, (identifier: string) => Promise<{ id: string } | null | undefined>>
    > = {
      CATEGORY: (slug) => repositories.category.getCategoryBySlug(slug),
      COLLECTION: (slug) => repositories.collection.getCollectionBySlug(slug),
      PAGE: (slug) => repositories.model.getPageBySlug(slug),
      PRODUCT: (name) => repositories.product.getProductByName(name),
      PRODUCT_VARIANT: (sku) => repositories.product.getProductVariantBySku(sku),
    };
    const modelService = new ModelService(
      repositories.model,
      pageTypeService,
      attributeCache,
      async (entityType, identifier) => {
        const find = entityType === null ? undefined : findReferenced[entityType];

        return (await find?.(identifier))?.id ?? null;
      },
    );
    const collectionService = new CollectionService(
      repositories.collection,
      productService,
      channelService,
    );

    // Create service container first (without diffService to avoid circular dependency)
    const services = {
      attribute: attributeService,
      channel: channelService,
      pageType: pageTypeService,
      customerType: new CustomerTypeService(repositories.customerType),
      productType: new ProductTypeService(repositories.productType, attributeService),
      shop: new ShopService(repositories.shop),
      configuration: configurationService,
      configStorage,
      category: categoryService,
      product: productService,
      warehouse: new WarehouseService(repositories.warehouse, metadataService),
      shippingZone: new ShippingZoneService(
        repositories.shippingZone,
        repositories.warehouse,
        repositories.channel,
        metadataService,
      ),
      tax: new TaxService({
        repository: repositories.tax,
      }),
      collection: collectionService,
      menu: new MenuService(repositories.menu, categoryService, collectionService, modelService),
      model: modelService,
    } as Omit<ServiceContainer, "diffService">;

    // Create diff service with the services container
    const diffService = new DiffService(services as ServiceContainer);

    return {
      ...services,
      diffService,
    };
  }
}
