/** Compatibility entry for the original Saleor CLI integration. Prefer the package root. */
import { type ConfiguratorOptions, createConfigurator } from "./index";

export type {
  DeploymentResult,
  DiffChange,
  DiffOperation,
  DiffResult,
  DiffSummary,
  ConfiguratorFailure as EngineError,
  ConfiguratorErrorCode as EngineErrorCode,
  ConfiguratorOptions as EngineOptions,
  Json,
  SaleorConfig,
  StageResult,
} from "./index";
export {
  classifyError,
  ConfiguratorError as EngineOperationError,
  serialize,
  SUPPORTED_SALEOR,
  validate,
} from "./index";

export function createEngine(options: ConfiguratorOptions) {
  const configurator = createConfigurator(options);

  return { pull: configurator.introspect, diff: configurator.diff, deploy: configurator.deploy };
}

export type Engine = ReturnType<typeof createEngine>;
