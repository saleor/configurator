/** Stable data contracts for the in-process engine. */
/** JSON-shaped data, as config.yml holds. */
export type Json =
  | null
  | number
  | boolean
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };

/** A parsed config.yml. Its shape is Configurator's schema (schema.json). */
export type SaleorConfig = { readonly [key: string]: Json };

export type DiffOperation = "CREATE" | "UPDATE" | "DELETE";

/**
 * `changed`: the value differs on both sides. `added`: only the side being written has it (the
 * config on deploy). `removed`: only the other side has it.
 */
export type DiffChangeKind = "changed" | "added" | "removed";

export interface DiffChange {
  /** `path` joined with dots. */
  readonly field: string;
  /** Path from the entity to the changed value, e.g. `["variants", "TEE-S", "weight"]`. */
  readonly path: readonly string[];
  readonly kind: DiffChangeKind;
  readonly currentValue: Json | undefined;
  readonly desiredValue: Json | undefined;
  readonly description?: string;
}

export interface DiffResult {
  readonly operation: DiffOperation;
  readonly entityType: string;
  readonly entityName: string;
  readonly changes?: readonly DiffChange[];
}

export interface DiffSummary {
  readonly totalChanges: number;
  readonly creates: number;
  readonly updates: number;
  readonly deletes: number;
  readonly results: readonly DiffResult[];
}

/** One entity of a stage that reports per entity, e.g. a product and what Saleor rejected. */
export interface EntityResult {
  readonly name: string;
  readonly success: boolean;
  readonly error?: string;
}

export interface StageResult {
  readonly name: string;
  readonly status: string;
  readonly duration?: number;
  readonly successCount: number;
  readonly error?: string;
  readonly entities?: readonly EntityResult[];
}

export interface DeploymentResult {
  readonly overallStatus: "success" | "partial" | "failed";
  readonly totalDuration: number;
  readonly stages: readonly StageResult[];
  readonly summary: {
    readonly totalEntities: number;
    readonly successfulEntities: number;
    readonly failedEntities: number;
    readonly skippedStages: number;
    readonly completedStages: number;
    readonly failedStages: number;
  };
}
