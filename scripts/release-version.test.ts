import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const changesetDir = new URL("../.changeset/", import.meta.url);

const BUMPS = ["patch", "minor", "major"] as const;

type Bump = (typeof BUMPS)[number];

function pendingBump(): Bump | undefined {
  const bumps = readdirSync(changesetDir)
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .flatMap((file) => {
      const content = readFileSync(new URL(file, changesetDir), "utf8");
      const match = content.match(/"@saleor\/configurator":\s*(patch|minor|major)/);

      return match ? [match[1] as Bump] : [];
    });

  return bumps.sort((a, b) => BUMPS.indexOf(b) - BUMPS.indexOf(a))[0];
}

function nextVersion(version: string, bump: Bump | undefined): string {
  const [major, minor, patch] = version.split(".").map(Number);

  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  if (bump === "patch") return `${major}.${minor}.${patch + 1}`;

  return version;
}

describe("release version", () => {
  it("matches the supported Saleor minor after pending changesets", () => {
    const next = nextVersion(packageJson.version, pendingBump());
    const nextMinor = next.split(".").slice(0, 2).join(".");

    /*
     * Configurator x.y targets Saleor x.y: changes for the current target are patch changesets,
     * and only moving package.json#saleor.schemaVersion to the next Saleor minor is a minor changeset.
     */
    expect(nextMinor).toBe(packageJson.saleor.schemaVersion);
  });
});
