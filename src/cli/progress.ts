import chalk from "chalk";
import ora, { type Ora } from "ora";

import { trackSpinner } from "../lib/terminal-output";

export interface ProgressReporter {
  start(text: string): void;
  update(text: string): void;
  succeed(text?: string): void;
  fail(text?: string): void;
  info(text: string): void;
  warn(text: string): void;
}

/**
 * Starts a spinner that log output knows to write above instead of into.
 */
export function startSpinner(text: string): Ora {
  const spinner = ora({ text, spinner: "dots" }).start();

  trackSpinner(spinner);

  return spinner;
}

/**
 * Silent progress reporter for CI output mode
 * Does nothing - ensures clean parseable output
 */
export class SilentProgressReporter implements ProgressReporter {
  start(_text: string): void {}
  update(_text: string): void {}
  succeed(_text?: string): void {}
  fail(_text?: string): void {}
  info(_text: string): void {}
  warn(_text: string): void {}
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
