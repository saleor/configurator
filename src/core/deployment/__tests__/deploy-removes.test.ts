import { describe, expect, it } from "vitest";

import { DEPLOY_REMOVES } from "../../diff/deploy-removes";
import { attributeTypeScenarios } from "./deploy-removes/attribute-types";
import { collectionMenuScenarios } from "./deploy-removes/collection-menu";
import type { Scenario } from "./deploy-removes/outcome";
import { productScenarios } from "./deploy-removes/product";
import { shippingZoneScenarios } from "./deploy-removes/shipping-zone";
import { warehouseTaxScenarios } from "./deploy-removes/warehouse-tax";

type Rules = typeof DEPLOY_REMOVES;
type Rule = { [Entity in keyof Rules]: `${Entity}.${keyof Rules[Entity] & string}` }[keyof Rules];

/**
 * One scenario per rule in DEPLOY_REMOVES: the real service deploys a config that drops one
 * member of the list, against a fake Saleor. Diff and `deploy --plan` report what the table
 * says; this checks the services do the same.
 */
const scenarios: Record<Rule, Scenario> = {
  ...shippingZoneScenarios,
  ...collectionMenuScenarios,
  ...productScenarios,
  ...attributeTypeScenarios,
  ...warehouseTaxScenarios,
};

const rules = Object.entries(DEPLOY_REMOVES).flatMap(([entity, lists]) =>
  Object.entries(lists).map(
    ([list, deployRemoves]) => [`${entity}.${list}`, deployRemoves] as const,
  ),
);

describe("DEPLOY_REMOVES matches what deploy does", () => {
  it.each(rules)("%s: deploy removes = %s", async (rule, deployRemoves) => {
    const scenario = scenarios[rule as Rule];

    expect(scenario, `no scenario for ${rule}`).toBeDefined();

    const outcome = await scenario();

    expect(outcome.controlLanded).toBe(true);
    expect(outcome.droppedSurvived).toBe(!deployRemoves);
  });
});
