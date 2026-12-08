import * as fs from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createConfigurator } from "../core/configurator";
import { loadRecipeConfig } from "../modules/recipe/recipe-service";
import { createRecipeCommand } from "./recipe";

vi.mock("../core/configurator", () => ({ createConfigurator: vi.fn() }));
vi.mock("../modules/recipe/recipe-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../modules/recipe/recipe-service")>()),
  loadRecipeConfig: vi.fn(() => ({ metadata: { name: "test" }, config: {} })),
}));

describe("recipe apply credentials", () => {
  beforeEach(() => {
    vi.stubEnv("SALEOR_URL", "https://env.saleor.cloud/graphql/");
    vi.stubEnv("SALEOR_TOKEN", "env-token-123");
    vi.mocked(createConfigurator).mockReturnValue({
      diff: vi.fn().mockResolvedValue({ summary: { totalChanges: 0 } }),
    } as unknown as ReturnType<typeof createConfigurator>);
    vi.spyOn(process.stdout, "write").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([
    { flags: [], url: "https://env.saleor.cloud/graphql/", token: "env-token-123" },
    {
      flags: ["--url", "https://cli.saleor.cloud/graphql/"],
      url: "https://cli.saleor.cloud/graphql/",
      token: "env-token-123",
    },
    {
      flags: ["--token", "cli-token-123"],
      url: "https://env.saleor.cloud/graphql/",
      token: "cli-token-123",
    },
    {
      flags: ["--url", "https://cli.saleor.cloud/graphql/", "--token", "cli-token-123"],
      url: "https://cli.saleor.cloud/graphql/",
      token: "cli-token-123",
    },
  ])("accepts credentials with $flags", async ({ flags, url, token }) => {
    await createRecipeCommand()
      .exitOverride()
      .parseAsync(["apply", "test", "--json", ...flags], { from: "user" });
    expect(createConfigurator).toHaveBeenCalledWith(expect.objectContaining({ url, token }));
  });

  it.each(["SALEOR_URL", "SALEOR_TOKEN"])("still requires missing %s", async (variable) => {
    vi.stubEnv(variable, undefined);
    const command = createRecipeCommand().exitOverride();

    for (const subcommand of command.commands) {
      subcommand.exitOverride().configureOutput({ writeErr: () => {} });
    }
    await expect(
      command.parseAsync(["apply", "test", "--json"], { from: "user" }),
    ).rejects.toMatchObject({ code: "commander.missingMandatoryOptionValue", exitCode: 1 });
  });
});

describe("recipe apply deployment", () => {
  type Result = { operation: string; entityType: string; entityName: string };

  const realRecipe = async (name: string) => {
    const actual = await vi.importActual<typeof import("../modules/recipe/recipe-service")>(
      "../modules/recipe/recipe-service",
    );

    return actual.loadRecipeConfig(name);
  };

  const summaryOf = (results: Result[]) => ({
    totalChanges: results.length,
    creates: results.filter((r) => r.operation === "CREATE").length,
    updates: results.filter((r) => r.operation === "UPDATE").length,
    deletes: results.filter((r) => r.operation === "DELETE").length,
    results,
  });

  async function apply(
    recipeName: string,
    results: Result[],
    services: Record<string, unknown>,
    flags: string[] = [],
  ) {
    const recipe = await realRecipe(recipeName);

    vi.mocked(loadRecipeConfig).mockReturnValue(recipe);
    vi.mocked(createConfigurator).mockReturnValue({
      diff: vi.fn().mockResolvedValue({ summary: summaryOf(results), output: "" }),
      services: { configStorage: { load: vi.fn().mockResolvedValue(recipe.config) }, ...services },
    } as unknown as ReturnType<typeof createConfigurator>);

    let exitCode: number | undefined;
    const stdout: string[] = [];

    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout.push(String(chunk));

      return true;
    });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(process, "exit").mockImplementation((code) => {
      exitCode ??= Number(code ?? 0);
      throw new Error(`process.exit(${code})`);
    });

    await createRecipeCommand()
      .exitOverride()
      .parseAsync(["apply", recipeName, "--json", ...flags], { from: "user" })
      .catch((error: unknown) => {
        if (!(error instanceof Error && error.message.startsWith("process.exit("))) throw error;
      });

    const json = stdout.join("").trim();

    return { exitCode, output: json ? JSON.parse(json) : undefined };
  }

  beforeEach(() => {
    vi.stubEnv("SALEOR_URL", "https://env.saleor.cloud/graphql/");
    vi.stubEnv("SALEOR_TOKEN", "env-token-123");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  const clickAndCollectChanges: Result[] = [
    { operation: "CREATE", entityType: "Warehouses", entityName: "store-pickup-downtown" },
    { operation: "CREATE", entityType: "Shipping Zones", entityName: "Local Pickup" },
  ];

  it("deploys every section of the recipe", async () => {
    const bootstrapWarehouses = vi.fn().mockResolvedValue([]);
    const bootstrapShippingZones = vi.fn().mockResolvedValue([]);

    const { exitCode, output } = await apply("click-and-collect", clickAndCollectChanges, {
      warehouse: { bootstrapWarehouses },
      shippingZone: { bootstrapShippingZones, syncWarehouseShippingZones: vi.fn() },
    });

    expect(bootstrapWarehouses).toHaveBeenCalled();
    expect(bootstrapShippingZones).toHaveBeenCalled();
    expect(exitCode).toBeUndefined();
    expect(output.status).toBe("success");
  });

  it("reports a partial deployment when a section fails", async () => {
    const { exitCode, output } = await apply("click-and-collect", clickAndCollectChanges, {
      warehouse: { bootstrapWarehouses: vi.fn().mockResolvedValue([]) },
      shippingZone: {
        bootstrapShippingZones: vi.fn().mockRejectedValue(new Error("Invalid shipping zone")),
        syncWarehouseShippingZones: vi.fn(),
      },
    });

    expect(output.status).toBe("partial");
    expect(output.errors).toEqual([expect.objectContaining({ stage: "Managing shipping zones" })]);
    expect(exitCode).toBe(5);
  });

  it("applies nothing when the only differences are entities only in Saleor", async () => {
    const bootstrapWarehouses = vi.fn();

    const { exitCode, output } = await apply(
      "click-and-collect",
      [{ operation: "DELETE", entityType: "Warehouses", entityName: "main-warehouse" }],
      { warehouse: { bootstrapWarehouses } },
    );

    expect(bootstrapWarehouses).not.toHaveBeenCalled();
    expect(output.status).toBe("no_changes");
    expect(exitCode).toBeUndefined();
  });

  it("removes the temporary config before exiting", async () => {
    let tempConfigPath = "";
    let tempFileAtExit: boolean | undefined;

    vi.mocked(loadRecipeConfig).mockReturnValue(await realRecipe("click-and-collect"));
    vi.mocked(createConfigurator).mockImplementation(((args: { config: string }) => {
      tempConfigPath = args.config;

      return { diff: vi.fn().mockResolvedValue({ summary: summaryOf(clickAndCollectChanges) }) };
    }) as never);
    vi.spyOn(process.stdout, "write").mockReturnValue(true);
    vi.spyOn(process, "exit").mockImplementation((code) => {
      tempFileAtExit ??= fs.existsSync(tempConfigPath);
      throw new Error(`process.exit(${code})`);
    });

    await createRecipeCommand()
      .exitOverride()
      .parseAsync(["apply", "click-and-collect", "--json", "--plan"], { from: "user" })
      .catch(() => {});

    expect(tempConfigPath).not.toBe("");
    expect(tempFileAtExit).toBe(false);
  });
});
