import { describe, expect, it, vi } from "vitest";

import { AttributeCache } from "../../modules/attribute/attribute-cache";
import { getAllStages } from "./stages";
import type { DeploymentContext } from "./types";

const LINK_STAGE = "Linking warehouses to shipping zones";

function context(results: Array<{ entityType: string; operation: string }>) {
  const syncWarehouseShippingZones = vi.fn().mockResolvedValue(undefined);
  const warehouses = [{ name: "Downtown", slug: "downtown", shippingZones: ["Local Pickup"] }];
  const ctx = {
    configurator: { services: { shippingZone: { syncWarehouseShippingZones } } },
    args: {},
    startTime: new Date(),
    summary: { results: results.map((r) => ({ ...r, entityName: "x" })) },
    attributeCache: new AttributeCache(),
    config: { warehouses },
  } as unknown as DeploymentContext;

  return { ctx, syncWarehouseShippingZones, warehouses };
}

describe("warehouse shipping zone links stage", () => {
  const stages = getAllStages();
  const stage = stages.find((s) => s.name === LINK_STAGE);

  it("runs right after shipping zones are deployed", () => {
    const names = stages.map((s) => s.name);

    expect(names.indexOf(LINK_STAGE)).toBe(names.indexOf("Managing shipping zones") + 1);
  });

  it("applies the shipping zones each warehouse lists", async () => {
    const { ctx, syncWarehouseShippingZones, warehouses } = context([
      { entityType: "Warehouses", operation: "UPDATE" },
    ]);

    expect(stage?.skip?.(ctx)).toBe(false);
    await stage?.execute(ctx);

    expect(syncWarehouseShippingZones).toHaveBeenCalledWith(warehouses);
  });

  it("skips when no warehouse is created or updated", () => {
    const { ctx } = context([
      { entityType: "Warehouses", operation: "DELETE" },
      { entityType: "Channels", operation: "UPDATE" },
    ]);

    expect(stage?.skip?.(ctx)).toBe(true);
  });
});
