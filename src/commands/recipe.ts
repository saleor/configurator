import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { Command, Option } from "@commander-js/extra-typings";
import { stringify } from "yaml";
import { z } from "zod";

import { baseCommandArgsSchema, confirmAction } from "../cli/command";
import { createConfigurator } from "../cli/configurator";
import { cliConsole, Console } from "../cli/console";
import { OraProgressReporter, startSpinner } from "../cli/progress";
import { getAllStages, ProgressIndicator } from "../core/deployment";
import { executeEnhancedDeployment } from "../core/deployment/enhanced-pipeline";
import {
  type DeploymentResult,
  DeploymentResultFormatter,
  listDeploymentFailures,
} from "../core/deployment/results";
import { countAppliedChanges, type DiffSummary } from "../core/diff";
import { DeployDiffFormatter } from "../core/diff/formatters";
import { SilentProgressReporter } from "../core/progress-reporter";
import { runPreflightValidation } from "../core/validation/preflight";
import { isNonInteractiveEnvironment } from "../lib/ci-mode";
import { ZodValidationError } from "../lib/errors/zod";
import { logger } from "../lib/logger";
import { COMMAND_NAME } from "../meta";
import { AttributeCache } from "../modules/attribute/attribute-cache";
import { RecipeLoadError, RecipeNotFoundError } from "../modules/recipe/errors";
import { loadManifest, loadRecipe } from "../modules/recipe/recipe-repository";
import {
  exportRecipe,
  formatRecipeDetails,
  formatRecipeDetailsJson,
  formatRecipeList,
  formatRecipeListJson,
  listRecipes,
  loadRecipeConfig,
} from "../modules/recipe/recipe-service";
import { recipeCategorySchema } from "../modules/recipe/schema";
import type { DeployCommandArgs } from "./deploy";

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function handleRecipeNotFound(error: RecipeNotFoundError, console: Console): never {
  console.error(error.message);
  try {
    const manifest = loadManifest();

    if (manifest.recipes.length > 0) {
      process.stdout.write("\nAvailable recipes:\n");
      for (const recipe of manifest.recipes) {
        process.stdout.write(`  - ${recipe.name}\n`);
      }
    }
  } catch {
    // Ignore manifest load errors
  }
  process.stdout.write("\nUse 'configurator recipe list' to see all recipes\n");
  process.exit(1);
}

function handleSubcommandError(error: unknown): never {
  cliConsole.error(error);
  process.exit(1);
}

/*
 * ============================================================================
 * List subcommand
 * ============================================================================
 */

const recipeListArgsSchema = z.object({
  category: recipeCategorySchema.optional(),
  json: z.boolean().default(false),
});

async function listHandler(args: z.infer<typeof recipeListArgsSchema>): Promise<void> {
  const console = new Console();
  const recipes = listRecipes({ category: args.category });

  if (args.json) {
    process.stdout.write(`${formatRecipeListJson(recipes)}\n`);
  } else {
    console.header("🍳 Recipe Browser\n");
    process.stdout.write(`${formatRecipeList(recipes)}\n`);
  }
}

/*
 * ============================================================================
 * Show subcommand
 * ============================================================================
 */

const recipeShowArgsSchema = z.object({
  name: z.string(),
  json: z.boolean().default(false),
});

async function showHandler(args: z.infer<typeof recipeShowArgsSchema>): Promise<void> {
  const console = new Console();

  try {
    const recipe = loadRecipe(args.name);

    if (args.json) {
      process.stdout.write(`${formatRecipeDetailsJson(recipe)}\n`);
    } else {
      console.header("🍳 Recipe Preview\n");
      process.stdout.write(`${formatRecipeDetails(recipe)}\n`);
    }
  } catch (error) {
    if (error instanceof RecipeNotFoundError) {
      handleRecipeNotFound(error, console);
    }
    throw error;
  }
}

/*
 * ============================================================================
 * Apply subcommand
 * ============================================================================
 */

const recipeApplyArgsSchema = baseCommandArgsSchema.extend({
  name: z.string(),
  plan: z.boolean().default(false),
  json: z.boolean().default(false),
});

interface ChangeSummary {
  total: number;
  creates: number;
  updates: number;
  deletes: number;
}

function writeTempConfig(config: Record<string, unknown>): string {
  const tempFile = path.join(os.tmpdir(), `recipe-config-${Date.now()}.yml`);

  try {
    fs.writeFileSync(tempFile, stringify(config, { lineWidth: 120 }), "utf-8");
  } catch (error) {
    throw new RecipeLoadError(
      tempFile,
      `Failed to write temporary config: ${getErrorMessage(error)}`,
    );
  }

  return tempFile;
}

function cleanupTempConfig(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore cleanup errors
  }
}

function toChangeSummary(summary: {
  totalChanges: number;
  creates: number;
  updates: number;
  deletes: number;
}): ChangeSummary {
  return {
    total: summary.totalChanges,
    creates: summary.creates,
    updates: summary.updates,
    deletes: summary.deletes,
  };
}

function writeJsonOutput(data: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
}

function showDiffPreview(recipeName: string, appliedChanges: number, formattedDiff: string): void {
  process.stdout.write(`\n📊 Recipe Apply Preview: ${recipeName}\n`);
  process.stdout.write("╭─────────────────────────────────────────────────────────╮\n");
  process.stdout.write(
    `│ 🔄 ${appliedChanges} ${pluralizeChanges(
      appliedChanges,
    )} will be applied to your Saleor instance │\n`,
  );
  process.stdout.write("╰─────────────────────────────────────────────────────────╯\n\n");
  process.stdout.write(`${formattedDiff}\n`);
}

function pluralizeChanges(count: number): string {
  return count === 1 ? "change" : "changes";
}

type RecipeApplyArgs = z.infer<typeof recipeApplyArgsSchema>;

/** Runs the same deployment stages as `deploy` against the recipe's temporary config. */
async function deployRecipeConfig(
  args: RecipeApplyArgs,
  configurator: ReturnType<typeof createConfigurator>,
  configPath: string,
  summary: DiffSummary,
): Promise<{ result: DeploymentResult; exitCode: number }> {
  const config = await configurator.services.configStorage.load();

  runPreflightValidation(config, configPath);

  const deployArgs: DeployCommandArgs = {
    url: args.url,
    token: args.token,
    config: configPath,
    quiet: args.quiet,
    verbose: false,
    json: args.json,
    plan: false,
    failOnDelete: false,
    skipMedia: false,
    text: !args.json,
  };
  const { result, exitCode, abortError } = await executeEnhancedDeployment(
    getAllStages(),
    {
      configurator,
      args: deployArgs,
      summary,
      startTime: new Date(),
      attributeCache: new AttributeCache(),
      config,
    },
    new ProgressIndicator(args.json ? new SilentProgressReporter() : new OraProgressReporter()),
  );

  if (abortError !== undefined) throw abortError;

  return { result, exitCode };
}

function showDeploymentResult(console: Console, recipeName: string, result: DeploymentResult) {
  const formatted = new DeploymentResultFormatter().format(result);

  switch (result.overallStatus) {
    case "success":
      console.success(formatted);
      console.success(`\n✅ Recipe "${recipeName}" applied successfully!`);
      console.hint(`Run '${COMMAND_NAME} diff' to verify the configuration`);

      return;
    case "partial":
      console.warn(formatted);
      console.warn(`\n⚠️  Recipe "${recipeName}" was only partially applied`);

      return;
    case "failed":
      console.error(formatted);
      console.error(`\nRecipe "${recipeName}" was not applied`);

      return;
  }
}

/** Applies the recipe and returns the exit code. Never exits, so the caller can clean up first. */
async function applyRecipe(
  args: RecipeApplyArgs,
  console: Console,
  tempConfig: { path: string | null },
): Promise<number> {
  if (!args.json) console.header("🍳 Recipe Apply\n");
  logger.info("Applying recipe", { name: args.name });

  const spinner = args.json ? null : startSpinner("Loading recipe...");
  const recipe = loadRecipeConfig(args.name);

  spinner?.succeed(`Loaded recipe: ${recipe.metadata.name}`);
  if (!args.json) console.muted(`Recipe requires Saleor ${recipe.metadata.saleorVersion}`);

  tempConfig.path = writeTempConfig(recipe.config);
  const configurator = createConfigurator({ ...args, config: tempConfig.path });

  const diffSpinner = args.json ? null : startSpinner("Analyzing configuration differences...");
  const { summary } = await configurator.diff({ skipMedia: false });

  diffSpinner?.succeed(`Found ${summary.totalChanges} changes`);

  if (summary.totalChanges === 0) {
    if (args.json) {
      writeJsonOutput({
        status: "no_changes",
        recipe: recipe.metadata.name,
        message: "Recipe configuration already matches remote",
      });
    } else {
      console.success("✅ No changes detected - recipe configuration already matches remote");
    }

    return 0;
  }

  const appliedChanges = countAppliedChanges(summary);

  if (!args.json)
    showDiffPreview(
      recipe.metadata.name,
      appliedChanges,
      new DeployDiffFormatter().format(summary),
    );

  if (args.plan) {
    if (args.json) {
      writeJsonOutput({
        status: "plan",
        recipe: recipe.metadata.name,
        changes: toChangeSummary(summary),
        results: summary.results,
      });
    } else {
      console.muted("\n📋 Plan mode: No changes will be applied");
    }

    return 1;
  }

  if (appliedChanges === 0) {
    const message = "No changes to apply - entities only in Saleor are left in place";

    if (args.json) {
      writeJsonOutput({ status: "no_changes", recipe: recipe.metadata.name, message });
    } else {
      console.success(`✅ ${message}`);
    }

    return 0;
  }

  if (!isNonInteractiveEnvironment() && !args.json) {
    const shouldProceed = await confirmAction(
      `Apply recipe "${recipe.metadata.name}" with ${appliedChanges} ${pluralizeChanges(
        appliedChanges,
      )}?`,
      "This will modify your Saleor instance.",
      true,
    );

    if (!shouldProceed) {
      console.cancelled("Recipe apply cancelled by user");

      return 0;
    }
  }

  const { result, exitCode } = await deployRecipeConfig(
    args,
    configurator,
    tempConfig.path,
    summary,
  );

  if (args.json) {
    writeJsonOutput({
      status: result.overallStatus,
      recipe: recipe.metadata.name,
      changes: toChangeSummary(summary),
      errors: listDeploymentFailures(result),
    });
  } else {
    showDeploymentResult(console, recipe.metadata.name, result);
  }

  return exitCode;
}

async function applyHandler(args: RecipeApplyArgs): Promise<void> {
  const console = new Console();

  console.setOptions({ quiet: args.quiet || args.json });
  const tempConfig: { path: string | null } = { path: null };
  let exitCode: number;

  try {
    exitCode = await applyRecipe(args, console, tempConfig);
  } catch (error) {
    logger.error("Recipe apply failed", { error });
    if (args.json) {
      writeJsonOutput({ status: "error", message: getErrorMessage(error) });
    } else {
      console.error(`Recipe apply failed: ${getErrorMessage(error)}`);
    }
    exitCode = 1;
  } finally {
    if (tempConfig.path) cleanupTempConfig(tempConfig.path);
  }

  if (exitCode !== 0) process.exit(exitCode);
}

/*
 * ============================================================================
 * Export subcommand
 * ============================================================================
 */

const recipeExportArgsSchema = z.object({
  name: z.string(),
  output: z.string().optional(),
  json: z.boolean().default(false),
});

async function exportHandler(args: z.infer<typeof recipeExportArgsSchema>): Promise<void> {
  const console = new Console();

  try {
    const { path: outputPath, recipe } = exportRecipe(args.name, args.output);

    if (args.json) {
      process.stdout.write(
        JSON.stringify({ status: "success", recipe: recipe.metadata.name, outputPath }, null, 2) +
          "\n",
      );
    } else {
      console.header("🍳 Recipe Export\n");
      console.success(`Exported recipe "${recipe.metadata.name}" to ${outputPath}`);
      process.stdout.write("\n");
      console.hint("Next steps:");
      process.stdout.write(`  1. Edit ${outputPath} to customize the configuration\n`);
      process.stdout.write(`  2. Apply the customized recipe:\n`);
      process.stdout.write(
        `     ${COMMAND_NAME} recipe apply ${outputPath} --url <URL> --token <TOKEN>\n`,
      );
    }
  } catch (error) {
    if (error instanceof RecipeNotFoundError) {
      handleRecipeNotFound(error, console);
    }
    throw error;
  }
}

/*
 * ============================================================================
 * Command builder
 * ============================================================================
 */

export function createRecipeCommand() {
  const cmd = new Command("recipe").description(
    "Manage configuration recipes for your Saleor instance",
  );

  cmd.addCommand(
    new Command("list")
      .description("List available configuration recipes")
      .option("--category <category>", "Filter recipes by category")
      .option("--json", "Output as JSON")
      .action(async (options) => {
        try {
          const result = recipeListArgsSchema.safeParse(options);

          if (!result.success)
            throw ZodValidationError.fromZodError(result.error, "Invalid arguments");
          await listHandler(result.data);
        } catch (error) {
          handleSubcommandError(error);
        }
      }),
  );

  cmd.addCommand(
    new Command("show")
      .description("Preview a recipe's configuration")
      .argument("<name>", "Recipe name")
      .option("--json", "Output as JSON")
      .action(async (name, options) => {
        try {
          const result = recipeShowArgsSchema.safeParse({ name, ...options });

          if (!result.success)
            throw ZodValidationError.fromZodError(result.error, "Invalid arguments");
          await showHandler(result.data);
        } catch (error) {
          handleSubcommandError(error);
        }
      }),
  );

  cmd.addCommand(
    new Command("apply")
      .description("Apply a recipe configuration to your Saleor instance")
      .argument("<name>", "Recipe name or path")
      .addOption(
        new Option("--url <url>", "Saleor instance URL").env("SALEOR_URL").makeOptionMandatory(),
      )
      .addOption(
        new Option("--token <token>", "Saleor API token").env("SALEOR_TOKEN").makeOptionMandatory(),
      )
      .option("--quiet", "Suppress output")
      .option("--plan", "Show plan without applying")
      .option("--json", "Output as JSON")
      .action(async (name, options) => {
        try {
          const result = recipeApplyArgsSchema.safeParse({ name, ...options });

          if (!result.success)
            throw ZodValidationError.fromZodError(result.error, "Invalid arguments");
          await applyHandler(result.data);
        } catch (error) {
          handleSubcommandError(error);
        }
      }),
  );

  cmd.addCommand(
    new Command("export")
      .description("Export a recipe to a local file for customization")
      .argument("<name>", "Recipe name")
      .option("--output <output>", "Output file path")
      .option("--json", "Output as JSON")
      .action(async (name, options) => {
        try {
          const result = recipeExportArgsSchema.safeParse({ name, ...options });

          if (!result.success)
            throw ZodValidationError.fromZodError(result.error, "Invalid arguments");
          await exportHandler(result.data);
        } catch (error) {
          handleSubcommandError(error);
        }
      }),
  );

  cmd.addHelpText(
    "after",
    `
Examples:
  ${COMMAND_NAME} recipe list                              # List all available recipes
  ${COMMAND_NAME} recipe list --category multi-region      # Filter by category
  ${COMMAND_NAME} recipe show multi-region                 # Preview a recipe
  ${COMMAND_NAME} recipe apply multi-region --url <URL> --token <TOKEN>  # Apply a recipe
  ${COMMAND_NAME} recipe export multi-region               # Export for customization
`,
  );

  return cmd;
}
