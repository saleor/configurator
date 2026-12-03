/**
 * For each list in the config, whether deploy deletes from Saleor the members only Saleor has.
 * Diff and `deploy --plan` report such members as removed either way; this decides which of
 * those removals deploy actually makes. A list the config leaves out is never touched.
 */
export const DEPLOY_REMOVES = {
  shippingZone: { countries: true, warehouses: true, channels: true, shippingMethods: true },
  // Removing a channel from the zone drops the method's price in it.
  shippingMethod: { channelListings: false },
  collection: { products: true, channelListings: false },
  menu: { items: true },
  product: { media: true, channelListings: false, variants: false },
  variant: { channelListings: false },
  attribute: { values: false },
  productType: { attributes: false },
  // Also model types, which are page types in Saleor.
  pageType: { attributes: false },
  customerType: { attributes: false },
  // Deploy never writes a warehouse's shipping zones; zones list their warehouses instead.
  warehouse: { shippingZones: false },
  taxClass: { countryRates: false },
} as const satisfies Record<string, Record<string, boolean>>;
