import { logger } from "../lib/logger";
import type { SaleorConfig } from "../modules/config/schema/schema";
import type { MetadataKeyFilter } from "../modules/metadata/metadata";
import { formatDiff } from "./diff";
import type { DiffOptions, ParsedSelectiveOptions } from "./diff/types";
import { type ProgressReporter, SilentProgressReporter } from "./progress-reporter";
import type { ServiceContainer } from "./service-container";

export class SaleorConfigurator {
  constructor(
    public readonly services: ServiceContainer,
    private readonly progress: ProgressReporter = new SilentProgressReporter(),
  ) {}

  /**
   * Get the service container for advanced usage
   * @internal
   */
  get serviceContainer(): ServiceContainer {
    return this.services;
  }

  async introspect(
    selectiveOptions?: ParsedSelectiveOptions,
    metadataKeyFilter?: MetadataKeyFilter,
  ): Promise<SaleorConfig> {
    this.progress.start("Retrieving configuration from Saleor");
    try {
      const config = await this.services.configuration.retrieve(
        selectiveOptions,
        metadataKeyFilter,
      );

      this.progress.succeed("Configuration retrieved successfully");

      return config;
    } catch (error) {
      this.progress.fail("Failed to retrieve configuration");
      logger.error("Failed to retrieve configuration", { error });
      throw error;
    }
  }

  async diff(options?: DiffOptions) {
    this.progress.start("Comparing local and remote configurations");
    try {
      // Use the shared diff service instance from service container to ensure consistency
      const summary = await this.services.diffService.compare(options);

      this.progress.succeed("Configuration comparison completed");

      const output = formatDiff(summary);

      return {
        summary,
        output,
      };
    } catch (error) {
      this.progress.fail("Failed to compare configurations");
      logger.error("Failed to diff configurations", { error });
      throw error;
    }
  }
}
