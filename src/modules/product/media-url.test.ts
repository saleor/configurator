import { describe, expect, it } from "vitest";

import { canonicalMediaUrl, thumbnailRouteMediaId } from "./media-url";

describe("canonicalMediaUrl", () => {
  it("maps a Saleor thumbnail file to its original file", () => {
    expect(
      canonicalMediaUrl(
        "https://store.saleor.cloud/media/thumbnails/products/mug_1a2b_thumbnail_4096.png",
      ),
    ).toBe("https://store.saleor.cloud/media/products/mug_1a2b.png");
  });

  it("returns other URLs as they are", () => {
    for (const url of [
      "https://store.saleor.cloud/media/products/mug_1a2b.png",
      "https://cdn.example.com/thumbnails/mug_thumbnail_4096.png",
      "https://store.saleor.cloud/thumbnail/UHJvZHVjdE1lZGlhOjE=/4096/",
      "not a url",
    ]) {
      expect(canonicalMediaUrl(url)).toBe(url);
    }
  });
});

describe("thumbnailRouteMediaId", () => {
  it("reads the media ID from a thumbnail route", () => {
    expect(
      thumbnailRouteMediaId("https://s.saleor.cloud/thumbnail/UHJvZHVjdE1lZGlhOjE=/4096/"),
    ).toBe("UHJvZHVjdE1lZGlhOjE=");
    expect(thumbnailRouteMediaId("https://s.saleor.cloud/media/products/mug.png")).toBeUndefined();
  });
});
