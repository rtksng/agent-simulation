import { PricingTable, PricingFileSchema, type PricingFile } from './pricing';
import defaultPricing from './default-pricing.json';

/**
 * The pricing snapshot shipped with the code mirrors `config/pricing/anthropic-2026-11.json`. Deployments load the
 * newest file from `config/pricing/` (or the database) at runtime; this default exists so tests and the browser-free CLI
 * have prices without file access.
 */
export function defaultPricingTable(): PricingTable {
  return new PricingTable(PricingFileSchema.parse(defaultPricing) as PricingFile);
}

export function pricingFromJson(json: unknown): PricingTable {
  return new PricingTable(PricingFileSchema.parse(json) as PricingFile);
}
