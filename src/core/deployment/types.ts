import type { AttributeCache } from "../../modules/attribute/attribute-cache";
import type { SaleorConfig } from "../../modules/config/schema/schema";
import type { SaleorConfigurator } from "../configurator";
import type { DiffSummary } from "../diff";

/**
 * The deploy options the stages read. Configurator's deploy command passes its own
 * arguments, which include them.
 */
interface DeploymentArgs {
  readonly skipMedia?: boolean;
}

export interface DeploymentContext {
  readonly configurator: SaleorConfigurator;
  readonly args: DeploymentArgs;
  readonly summary: DiffSummary;
  readonly startTime: Date;
  readonly attributeCache: AttributeCache;
  readonly config?: SaleorConfig;
  // Note: skipMedia is accessed via args.skipMedia to avoid duplication
}

export interface DeploymentStage {
  readonly name: string;
  execute(context: DeploymentContext): Promise<void>;
  skip?(context: DeploymentContext): boolean;
}

/**
 * Resilience metrics tracked per deployment stage
 */
export interface OperationResilienceMetrics {
  readonly rateLimitHits: number;
  readonly retryAttempts: number;
  readonly graphqlErrors: number;
  readonly networkErrors: number;
}

export interface StageResilienceMetrics extends OperationResilienceMetrics {
  readonly operations?: Readonly<Record<string, OperationResilienceMetrics>>;
}

export interface DeploymentMetrics {
  readonly duration: number;
  readonly startTime: Date;
  readonly endTime: Date;
  readonly stageDurations: ReadonlyMap<string, number>;
  readonly entityCounts: ReadonlyMap<string, EntityCount>;
  readonly stageResilience: ReadonlyMap<string, StageResilienceMetrics>;
  readonly totalRateLimitHits: number;
  readonly totalRetries: number;
  readonly totalGraphQLErrors: number;
  readonly totalNetworkErrors: number;
  readonly operationResilience: ReadonlyMap<string, OperationResilienceMetrics>;
}

export interface EntityCount {
  readonly created: number;
  readonly updated: number;
  readonly deleted: number;
}
