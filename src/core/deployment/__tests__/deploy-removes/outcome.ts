/**
 * What one deploy left in a fake Saleor. The config drops one member of a list and makes one
 * other change; `controlLanded` proves the deploy ran, so a broken fake can't pass as "keeps".
 */
interface DeployOutcome {
  readonly droppedSurvived: boolean;
  readonly controlLanded: boolean;
}

export type Scenario = () => Promise<DeployOutcome>;
