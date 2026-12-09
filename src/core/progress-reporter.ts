/**
 * Where the engine reports progress on long operations. Configurator's CLI passes a
 * spinner (src/cli/progress.ts); the library and tests pass the silent one.
 */
export interface ProgressReporter {
  start(text: string): void;
  update(text: string): void;
  succeed(text?: string): void;
  fail(text?: string): void;
  info(text: string): void;
  warn(text: string): void;
}

export class SilentProgressReporter implements ProgressReporter {
  start(_text: string): void {}
  update(_text: string): void {}
  succeed(_text?: string): void {}
  fail(_text?: string): void {}
  info(_text: string): void {}
  warn(_text: string): void {}
}
