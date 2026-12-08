import { defineConfig, type UserConfig } from "tsdown";

/*
 * Two builds into dist/: the CLI (bin/cli.mjs loads dist/main.js), and the library
 * entries with their type declarations. Dependencies stay external, as in package.json.
 * The build script empties dist/ first, so neither build cleans the other's output.
 */
const shared: UserConfig = {
  clean: false,
  fixedExtension: false,
  format: "esm",
  outDir: "dist",
  platform: "node",
  shims: true,
  target: "node22.18",
};

export default defineConfig([
  { ...shared, dts: false, entry: { main: "src/cli/main.ts" } },
  { ...shared, dts: true, entry: { engine: "src/engine.ts", index: "src/index.ts" } },
]);
