import { describe, expect, it, vi } from "vitest";

import type { ChannelOperations } from "../channel/repository";
import type { WarehouseInput } from "../config/schema/schema";
import { MetadataService } from "../metadata/metadata-service";
import type { WarehouseOperations } from "../warehouse/repository";
import type { ShippingZoneOperations } from "./repository";
import { ShippingZoneService } from "./shipping-zone-service";

const warehouseInput = (slug: string, shippingZones?: string[]): WarehouseInput =>
  ({
    name: slug,
    slug,
    address: { streetAddress1: "1 Main Street", city: "New York", country: "US" },
    shippingZones,
  }) as WarehouseInput;

function setup(currentZones: Record<string, string[]>) {
  const warehouses: WarehouseOperations = {
    getWarehouses: vi.fn().mockResolvedValue(
      Object.entries(currentZones).map(([slug, zoneIds]) => ({
        id: `id-${slug}`,
        slug,
        shippingZones: { edges: zoneIds.map((id) => ({ node: { id, name: id } })) },
      })),
    ),
    getWarehouse: vi.fn(),
    createWarehouse: vi.fn(),
    updateWarehouse: vi.fn(),
    assignShippingZones: vi.fn(),
    unassignShippingZones: vi.fn(),
  };
  const shippingZones = {
    getShippingZones: vi.fn().mockResolvedValue([
      { id: "zone-pickup", name: "Local Pickup", channels: [{ id: "channel-us" }] },
      { id: "zone-courier", name: "Courier", channels: [] },
    ]),
    updateShippingZone: vi.fn().mockResolvedValue({}),
  } as unknown as ShippingZoneOperations;
  const channels = { updateChannel: vi.fn() } as unknown as ChannelOperations;
  const service = new ShippingZoneService(
    shippingZones,
    warehouses,
    channels,
    new MetadataService({ updateMetadata: vi.fn() }),
  );

  return { service, shippingZones, channels };
}

describe("ShippingZoneService.syncWarehouseShippingZones", () => {
  it("adds the warehouse to the zones it lists and removes it from the others", async () => {
    const { service, shippingZones, channels } = setup({ downtown: ["zone-courier"] });

    await service.syncWarehouseShippingZones([warehouseInput("downtown", ["Local Pickup"])]);

    expect(channels.updateChannel).toHaveBeenCalledWith("channel-us", {
      addWarehouses: ["id-downtown"],
    });
    expect(shippingZones.updateShippingZone).toHaveBeenCalledWith("zone-pickup", {
      addWarehouses: ["id-downtown"],
    });
    expect(shippingZones.updateShippingZone).toHaveBeenCalledWith("zone-courier", {
      removeWarehouses: ["id-downtown"],
    });
  });

  it("adds several warehouses to one zone in a single update", async () => {
    const { service, shippingZones } = setup({ downtown: [], mall: [] });

    await service.syncWarehouseShippingZones([
      warehouseInput("downtown", ["Local Pickup"]),
      warehouseInput("mall", ["Local Pickup"]),
    ]);

    expect(shippingZones.updateShippingZone).toHaveBeenCalledOnce();
    expect(shippingZones.updateShippingZone).toHaveBeenCalledWith("zone-pickup", {
      addWarehouses: ["id-downtown", "id-mall"],
    });
  });

  it("leaves a warehouse without a shippingZones list alone", async () => {
    const { service, shippingZones } = setup({ downtown: ["zone-courier"] });

    await service.syncWarehouseShippingZones([warehouseInput("downtown")]);

    expect(shippingZones.updateShippingZone).not.toHaveBeenCalled();
  });

  it("changes nothing when the links already match", async () => {
    const { service, shippingZones } = setup({ downtown: ["zone-pickup"] });

    await service.syncWarehouseShippingZones([warehouseInput("downtown", ["Local Pickup"])]);

    expect(shippingZones.updateShippingZone).not.toHaveBeenCalled();
  });

  it("fails for a zone that does not exist", async () => {
    const { service } = setup({ downtown: [] });

    await expect(
      service.syncWarehouseShippingZones([warehouseInput("downtown", ["Nowhere"])]),
    ).rejects.toThrow(/Nowhere/);
  });
});
