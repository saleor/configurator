import chalk from "chalk";
import ora, { type Ora } from "ora";

import type { ProgressReporter } from "../core/progress-reporter";
import { trackSpinner } from "../lib/terminal-output";

/**
 * Starts a spinner that log output knows to write above instead of into.
 */
export function startSpinner(text: string): Ora {
  const spinner = ora({ text, spinner: "dots" }).start();

  trackSpinner(spinner);

  return spinner;
}

/**
 * Progress reporter using ora spinner
 */
export class OraProgressReporter implements ProgressReporter {
  private spinner: Ora | null = null;

  start(text: string): void {
    this.spinner = startSpinner(text);
  }

  update(text: string): void {
    if (this.spinner) {
      this.spinner.text = text;
    }
  }

  succeed(text?: string): void {
    if (this.spinner) {
      this.spinner.succeed(text);
      this.spinner = null;
    }
  }

  fail(text?: string): void {
    if (this.spinner) {
      this.spinner.fail(text);
      this.spinner = null;
    }
  }

  info(text: string): void {
    if (this.spinner) {
      this.spinner.info(text);
      this.spinner = null;
    } else {
      console.log(chalk.blue("ℹ"), text);
    }
  }

  warn(text: string): void {
    if (this.spinner) {
      this.spinner.warn(text);
      this.spinner = null;
    } else {
      console.log(chalk.yellow("⚠"), text);
    }
  }
}
