import { type ProgressReporter, SilentProgressReporter } from "../progress-reporter";

/**
 * Progress indicator for deployment pipeline
 */
export class ProgressIndicator {
  constructor(private readonly reporter: ProgressReporter = new SilentProgressReporter()) {}

  startSpinner(text: string): () => void {
    this.reporter.start(text);

    return () => this.reporter.succeed();
  }

  complete(text: string): void {
    this.reporter.succeed(text);
  }

  fail(text: string): void {
    this.reporter.fail(text);
  }

  warn(text: string): void {
    this.reporter.warn(text);
  }
}
