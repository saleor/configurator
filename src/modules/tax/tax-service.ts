import { logger } from "../../lib/logger";
import { ServiceErrorWrapper } from "../../lib/utils/error-wrapper";
import type { TaxClassInput, TaxConfigurationInput } from "../config/schema/schema";
import { DuplicateTaxClassError, InvalidCountryRateError, TaxClassValidationError } from "./errors";
import type { TaxClass, TaxConfiguration, TaxRepository } from "./repository";

interface TaxClassWithId extends TaxClassInput {
  id?: string;
}

interface TaxServiceDependencies {
  repository: TaxRepository;
}

export class TaxService {
  private repository: TaxRepository;

  constructor({ repository }: TaxServiceDependencies) {
    this.repository = repository;
  }

  async getAllTaxClasses(): Promise<TaxClass[]> {
    return ServiceErrorWrapper.wrapServiceCall(
      "fetch all tax classes",
      "tax classes",
      undefined,
      async () => {
        logger.info("Fetching all tax classes");

        return await this.repository.getAllTaxClasses();
      },
      TaxClassValidationError,
    );
  }

  async getExistingTaxClass(name: string): Promise<TaxClass | undefined> {
    return ServiceErrorWrapper.wrapServiceCall(
      "fetch tax class",
      "tax class",
      name,
      async () => {
        const taxClasses = await this.getAllTaxClasses();

        return taxClasses.find((taxClass) => taxClass.name === name);
      },
      TaxClassValidationError,
    );
  }

  async createTaxClass(input: TaxClassInput): Promise<TaxClass> {
    return ServiceErrorWrapper.wrapServiceCall(
      "create tax class",
      "tax class",
      input.name,
      async () => {
        logger.info(`Creating tax class: ${input.name}`);

        this.validateTaxClass(input);

        const existing = await this.getExistingTaxClass(input.name);

        if (existing) {
          throw new DuplicateTaxClassError(input.name);
        }

        const createInput = {
          name: input.name,
          createCountryRates: input.countryRates?.map((rate) => ({
            countryCode: rate.countryCode,
            rate: rate.rate,
          })),
        };

        return await this.repository.createTaxClass(createInput);
      },
      DuplicateTaxClassError,
    );
  }

  async updateTaxClass(id: string, input: TaxClassInput): Promise<TaxClass> {
    return ServiceErrorWrapper.wrapServiceCall(
      "update tax class",
      "tax class",
      input.name,
      async () => {
        logger.info(`Updating tax class: ${id}`);

        this.validateTaxClass(input);

        const updateInput = {
          name: input.name,
          updateCountryRates: input.countryRates?.map((rate) => ({
            countryCode: rate.countryCode,
            rate: rate.rate,
          })),
        };

        return await this.repository.updateTaxClass(id, updateInput);
      },
      TaxClassValidationError,
    );
  }

  async deleteTaxClass(id: string) {
    logger.info(`Deleting tax class: ${id}`);
    await this.repository.deleteTaxClass(id);
  }

  async getOrCreateTaxClass(input: TaxClassInput): Promise<TaxClassWithId> {
    const existing = await this.getExistingTaxClass(input.name);

    if (existing) {
      logger.info(`Tax class '${input.name}' already exists`);

      return { ...existing, ...input };
    }

    const created = await this.createTaxClass(input);

    return { ...created, ...input };
  }

  async bootstrapTaxClasses(taxClasses: TaxClassInput[]) {
    logger.info(`Bootstrapping ${taxClasses.length} tax classes`);

    const batchResults = await ServiceErrorWrapper.wrapBatch(
      taxClasses,
      "Bootstrap tax classes",
      (taxClass) => taxClass.name,
      (taxClass) => this.bootstrapTaxClass(taxClass),
    );

    if (batchResults.failures.length > 0) {
      const errorMessage = `Failed to bootstrap ${batchResults.failures.length} of ${taxClasses.length} tax classes`;

      logger.error(errorMessage, {
        failures: batchResults.failures.map((f) => ({
          taxClass: f.item.name,
          error: f.error.message,
        })),
      });
      throw new TaxClassValidationError(
        `${errorMessage}: ${batchResults.failures
          .map((f) => `${f.item.name}: ${f.error.message}`)
          .join("; ")}`,
      );
    }

    return batchResults.successes.map((s) => s.result);
  }

  private async bootstrapTaxClass(input: TaxClassInput): Promise<TaxClassWithId> {
    const existing = await this.getExistingTaxClass(input.name);

    if (!existing) {
      logger.info(`Creating new tax class: ${input.name}`);
      const created = await this.createTaxClass(input);

      return { ...created, ...input };
    }

    logger.info(`Updating existing tax class: ${input.name}`);

    const needsUpdate = this.taxClassNeedsUpdate(existing, input);

    if (needsUpdate) {
      const updated = await this.updateTaxClass(existing.id, input);

      return { ...updated, ...input };
    }

    logger.info(`Tax class '${input.name}' is up to date`);

    return { ...existing, ...input };
  }

  async getAllTaxConfigurations(): Promise<TaxConfiguration[]> {
    return ServiceErrorWrapper.wrapServiceCall(
      "fetch all tax configurations",
      "tax configurations",
      undefined,
      async () => {
        logger.info("Fetching all tax configurations");

        return await this.repository.getAllTaxConfigurations();
      },
      TaxClassValidationError,
    );
  }

  async updateChannelTaxConfiguration(
    channelId: string,
    input: TaxConfigurationInput,
  ): Promise<TaxConfiguration> {
    return ServiceErrorWrapper.wrapServiceCall(
      "update channel tax configuration",
      "tax configuration",
      channelId,
      async () => {
        logger.info(`Updating tax configuration for channel: ${channelId}`);

        const configurations = await this.getAllTaxConfigurations();
        const config = configurations.find((c) => c.channelId === channelId);

        if (!config) {
          throw new TaxClassValidationError(`Tax configuration for channel ${channelId} not found`);
        }

        return await this.repository.updateTaxConfiguration(config.id, input);
      },
      TaxClassValidationError,
    );
  }

  async syncCountryRates(taxClass: TaxClassWithId) {
    if (!taxClass.countryRates || !taxClass.id) {
      return;
    }

    logger.info(`Syncing country rates for tax class: ${taxClass.name}`);

    for (const countryRate of taxClass.countryRates) {
      await this.repository.updateTaxCountryConfiguration(countryRate.countryCode, [
        {
          taxClassId: taxClass.id,
          rate: countryRate.rate,
        },
      ]);
    }
  }

  private validateTaxClass(input: TaxClassInput) {
    if (!input.name.trim()) {
      throw new TaxClassValidationError("Tax class name cannot be empty");
    }

    if (input.countryRates) {
      const countryCodesSeen = new Set<string>();

      for (const rate of input.countryRates) {
        if (countryCodesSeen.has(rate.countryCode)) {
          throw new TaxClassValidationError(
            `Duplicate country code '${rate.countryCode}' in tax class '${input.name}'`,
          );
        }
        countryCodesSeen.add(rate.countryCode);

        if (rate.rate < 0 || rate.rate > 100) {
          throw new InvalidCountryRateError(rate.countryCode, rate.rate);
        }
      }
    }
  }

  private taxClassNeedsUpdate(
    existing: { name: string; countryRates?: Array<{ countryCode: string; rate: number }> },
    input: TaxClassInput,
  ): boolean {
    if (existing.name !== input.name) {
      return true;
    }

    if (!input.countryRates && !existing.countryRates) {
      return false;
    }

    if (!input.countryRates || !existing.countryRates) {
      return true;
    }

    if (input.countryRates.length !== existing.countryRates.length) {
      return true;
    }

    const existingRatesMap = new Map(
      existing.countryRates.map((rate) => [rate.countryCode, rate.rate]),
    );

    for (const inputRate of input.countryRates) {
      const existingRate = existingRatesMap.get(inputRate.countryCode);

      if (existingRate === undefined || existingRate !== inputRate.rate) {
        return true;
      }
    }

    return false;
  }

  validateUniqueIdentifiers(taxClasses: TaxClassInput[]) {
    const namesSeen = new Set<string>();
    const duplicates: string[] = [];

    for (const taxClass of taxClasses) {
      if (namesSeen.has(taxClass.name)) {
        duplicates.push(taxClass.name);
      } else {
        namesSeen.add(taxClass.name);
      }
    }

    if (duplicates.length > 0) {
      throw new TaxClassValidationError(
        `Duplicate tax class names found: ${duplicates.join(", ")}`,
      );
    }
  }
}
