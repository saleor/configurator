import { SaleorConfigurator } from "../core/configurator";
import type { ProgressReporter } from "../core/progress-reporter";
import { ServiceComposer } from "../core/service-container";
import { createClient } from "../lib/graphql/client";
import type { BaseCommandArgs } from "./command";
import { cliConsole } from "./console";

// Reads cliConsole.progress on each call, so a command that silences it later stays quiet.
const consoleProgress: ProgressReporter = {
  start: (text) => cliConsole.progress.start(text),
  update: (text) => cliConsole.progress.update(text),
  succeed: (text) => cliConsole.progress.succeed(text),
  fail: (text) => cliConsole.progress.fail(text),
  info: (text) => cliConsole.progress.info(text),
  warn: (text) => cliConsole.progress.warn(text),
};

/**
 * The configurator Configurator's commands use: the store from their arguments, the
 * configuration file they name, and progress shown in the terminal.
 */
export function createConfigurator(baseArgs: BaseCommandArgs) {
  const { url, token, config: configPath } = baseArgs;

  const client = createClient(token, url);
  const services = ServiceComposer.compose(client, configPath);

  return new SaleorConfigurator(services, consoleProgress);
}
