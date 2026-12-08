import type { SaleorConfig } from "./schema/schema";

function union(first: readonly string[] | undefined, second: readonly string[]): string[] {
  return [...new Set([...(first ?? []), ...second])];
}

/**
 * A warehouse's `shippingZones` and a zone's `warehouses` describe one relation, and
 * introspect writes it on both sides. A link listed on either side counts, so both lists
 * end up holding the union and diff and deploy see the same links whichever side a file uses.
 */
export function mergeWarehouseShippingZoneLinks(config: SaleorConfig): SaleorConfig {
  const { warehouses, shippingZones } = config;

  if (!warehouses || !shippingZones) return config;

  const zonesByWarehouse = new Map<string, string[]>();
  const warehousesByZone = new Map<string, string[]>();

  for (const zone of shippingZones) {
    for (const slug of zone.warehouses ?? []) {
      zonesByWarehouse.set(slug, [...(zonesByWarehouse.get(slug) ?? []), zone.name]);
    }
  }
  for (const warehouse of warehouses) {
    for (const name of warehouse.shippingZones ?? []) {
      warehousesByZone.set(name, [...(warehousesByZone.get(name) ?? []), warehouse.slug]);
    }
  }

  return {
    ...config,
    warehouses: warehouses.map((warehouse) => {
      const linked = zonesByWarehouse.get(warehouse.slug) ?? [];

      if (linked.length === 0) return warehouse;

      return { ...warehouse, shippingZones: union(warehouse.shippingZones, linked) };
    }),
    shippingZones: shippingZones.map((zone) => {
      const linked = warehousesByZone.get(zone.name) ?? [];

      if (linked.length === 0) return zone;

      return { ...zone, warehouses: union(zone.warehouses, linked) };
    }),
  };
}
