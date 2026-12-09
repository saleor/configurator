import { describe, expect, it } from "vitest";

import { parseConfiguration } from "./parse-configuration";

const address = { streetAddress1: "1 Main Street", city: "New York", country: "US" };

const warehouse = (slug: string, shippingZones?: string[]) => ({
  name: slug,
  slug,
  address,
  ...(shippingZones ? { shippingZones } : {}),
});

const zone = (name: string, warehouses?: string[]) => ({
  name,
  countries: ["US"],
  ...(warehouses ? { warehouses } : {}),
});

describe("warehouse and shipping zone links", () => {
  it("adds a link listed under a warehouse to the zone", () => {
    const config = parseConfiguration({
      warehouses: [warehouse("downtown", ["Local Pickup"])],
      shippingZones: [zone("Local Pickup")],
    });

    expect(config.shippingZones?.[0].warehouses).toEqual(["downtown"]);
    expect(config.warehouses?.[0].shippingZones).toEqual(["Local Pickup"]);
  });

  it("adds a link listed under a zone to the warehouse", () => {
    const config = parseConfiguration({
      warehouses: [warehouse("downtown")],
      shippingZones: [zone("Local Pickup", ["downtown"])],
    });

    expect(config.warehouses?.[0].shippingZones).toEqual(["Local Pickup"]);
  });

  it("keeps the union when the two sides list different links", () => {
    const config = parseConfiguration({
      warehouses: [warehouse("downtown", ["Local Pickup"]), warehouse("mall")],
      shippingZones: [zone("Local Pickup", ["mall"]), zone("Courier", ["downtown"])],
    });

    expect(config.warehouses?.[0].shippingZones).toEqual(["Local Pickup", "Courier"]);
    expect(config.warehouses?.[1].shippingZones).toEqual(["Local Pickup"]);
    expect(config.shippingZones?.[0].warehouses).toEqual(["mall", "downtown"]);
    expect(config.shippingZones?.[1].warehouses).toEqual(["downtown"]);
  });

  it("leaves both lists unset when nothing links them", () => {
    const config = parseConfiguration({
      warehouses: [warehouse("downtown")],
      shippingZones: [zone("Local Pickup")],
    });

    expect(config.warehouses?.[0].shippingZones).toBeUndefined();
    expect(config.shippingZones?.[0].warehouses).toBeUndefined();
  });

  it("does not add a section the file leaves out", () => {
    const config = parseConfiguration({ warehouses: [warehouse("downtown", ["Local Pickup"])] });

    expect(config.shippingZones).toBeUndefined();
    expect(config.warehouses?.[0].shippingZones).toEqual(["Local Pickup"]);
  });
});
