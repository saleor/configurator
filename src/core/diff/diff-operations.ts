import type { DiffOperation, DiffResult, DiffStatistics, DiffSummary, EntityType } from "./types";

/**
 * Calculates statistics from a diff summary
 * @param summary The diff summary to analyze
 * @returns Statistics about the diff results
 */
export function calculateDiffStatistics(summary: DiffSummary): DiffStatistics {
  const byEntityType = new Map<EntityType, number>();
  const byOperation = new Map<DiffOperation, number>();

  // Count by entity type
  for (const result of summary.results) {
    const current = byEntityType.get(result.entityType) || 0;

    byEntityType.set(result.entityType, current + 1);
  }

  // Count by operation
  byOperation.set("CREATE", summary.creates);
  byOperation.set("UPDATE", summary.updates);
  byOperation.set("DELETE", summary.deletes);

  // Find most common operation
  const mostCommonOperation =
    Array.from(byOperation.entries())
      .filter(([_, count]) => count > 0)
      .sort(([, a], [, b]) => b - a)[0]?.[0] || null;

  return {
    byEntityType,
    byOperation,
    mostCommonOperation,
  };
}

/**
 * Filters diff results by entity type
 * @param summary The diff summary to filter
 * @param entityTypes The entity types to include
 * @returns A new diff summary with filtered results
 */
export function filterDiffByEntityType(
  summary: DiffSummary,
  entityTypes: readonly EntityType[],
): DiffSummary {
  const filteredResults = summary.results.filter((result) =>
    entityTypes.includes(result.entityType),
  );

  return recalculateDiffSummary(filteredResults);
}

/**
 * Filters diff results by operation type
 * @param summary The diff summary to filter
 * @param operations The operations to include
 * @returns A new diff summary with filtered results
 */
export function filterDiffByOperation(
  summary: DiffSummary,
  operations: readonly DiffOperation[],
): DiffSummary {
  const filteredResults = summary.results.filter((result) => operations.includes(result.operation));

  return recalculateDiffSummary(filteredResults);
}

/**
 * Checks if the diff summary indicates any changes
 * @param summary The diff summary to check
 * @returns True if there are changes, false otherwise
 */
export function hasDiffChanges(summary: DiffSummary): boolean {
  return summary.totalChanges > 0;
}

/**
 * Checks if the diff summary indicates only safe operations (no deletes)
 * @param summary The diff summary to check
 * @returns True if only safe operations are present, false otherwise
 */
export function hasSafeDiffChangesOnly(summary: DiffSummary): boolean {
  return summary.deletes === 0;
}

/**
 * Recalculates summary statistics from a filtered set of results
 * @param results The filtered diff results
 * @returns A new diff summary with recalculated statistics
 */
function recalculateDiffSummary(results: readonly DiffResult[]): DiffSummary {
  const creates = results.filter((r) => r.operation === "CREATE").length;
  const updates = results.filter((r) => r.operation === "UPDATE").length;
  const deletes = results.filter((r) => r.operation === "DELETE").length;

  return {
    totalChanges: results.length,
    creates,
    updates,
    deletes,
    results,
  };
}

/**
 * Number of changes deploy applies. Entities only in Saleor (DELETE results) are reported
 * but never removed, so they don't count.
 */
export function countAppliedChanges(summary: Pick<DiffSummary, "creates" | "updates">): number {
  return summary.creates + summary.updates;
}

/** Members deploy deletes from one Saleor entity, grouped by the list they are removed from. */
interface DeployRemoval {
  readonly entityType: EntityType;
  readonly entityName: string;
  /** The list the members leave, e.g. `shippingMethods` or `items.Shop.children`. */
  readonly list: string;
  readonly members: readonly string[];
}

/**
 * What deploy deletes inside entities it updates: members of a list that only Saleor has and
 * that deploy removes (`deployRemoves`), such as shipping methods or menu items.
 */
export function listDeployRemovals(summary: Pick<DiffSummary, "results">): DeployRemoval[] {
  const removals: DeployRemoval[] = [];

  for (const result of summary.results) {
    if (result.operation !== "UPDATE") continue;
    const membersByList = new Map<string, string[]>();

    for (const change of result.changes ?? []) {
      if (change.kind !== "removed" || change.deployRemoves !== true) continue;
      const list = change.path.slice(0, -1).join(".");

      membersByList.set(list, [...(membersByList.get(list) ?? []), String(change.path.at(-1))]);
    }
    for (const [list, members] of membersByList) {
      removals.push({
        entityType: result.entityType,
        entityName: result.entityName,
        list,
        members,
      });
    }
  }

  return removals;
}

/** One line per list, e.g. `Shipping Zones "EU" › shippingMethods: Express, Standard`. */
export function formatDeployRemovals(removals: readonly DeployRemoval[]): string[] {
  return removals.map(
    (removal) =>
      `${removal.entityType} "${removal.entityName}" › ${removal.list}: ${removal.members.join(
        ", ",
      )}`,
  );
}
