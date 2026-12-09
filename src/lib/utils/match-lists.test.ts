import { describe, expect, it } from "vitest";

import { matchLists } from "./match-lists";

const byName = (item: { name: string }) => item.name;

describe("matchLists", () => {
  it("pairs config members with Saleor's in config order and lists the rest as removed", () => {
    const result = matchLists(
      [{ name: "b" }, { name: "c" }],
      [
        { name: "a", id: 1 },
        { name: "b", id: 2 },
      ],
      byName,
      byName,
    );

    expect(result.desired).toEqual([
      { desired: { name: "b" }, current: { name: "b", id: 2 } },
      { desired: { name: "c" }, current: undefined },
    ]);
    expect(result.removed).toEqual([{ name: "a", id: 1 }]);
  });

  it("leaves a list the config omits alone", () => {
    expect(matchLists(undefined, ["a", "b"], (id) => id)).toEqual({ desired: [], removed: [] });
  });

  it("removes everything for an empty list", () => {
    expect(matchLists([], ["a", "b"], (id) => id).removed).toEqual(["a", "b"]);
  });

  it("removes every Saleor member of a key the config doesn't list", () => {
    const current = [
      { name: "a", id: 1 },
      { name: "a", id: 2 },
    ];

    expect(matchLists([], current, byName, byName).removed).toEqual(current);
    expect(matchLists([{ name: "a" }], current, byName, byName).desired[0]?.current?.id).toBe(2);
  });
});
