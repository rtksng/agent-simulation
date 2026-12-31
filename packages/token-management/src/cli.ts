#!/usr/bin/env node
/* Prints the tournament cost estimate for each preset: `npm run estimate [-- --preset balanced]`. */
import fs from 'node:fs';
import path from 'node:path';
import type { Preset } from '@pixel/shared';
import { defaultPricingTable, pricingFromJson } from './load';
import { estimateTournament } from './estimator';

function loadPricing() {
  const dir = path.resolve(process.cwd(), 'config', 'pricing');
  try {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    const latest = files[files.length - 1];
    if (latest) return pricingFromJson(JSON.parse(fs.readFileSync(path.join(dir, latest), 'utf8')));
  } catch {
    /* fall back to the bundled snapshot */
  }
  return defaultPricingTable();
}

const args = process.argv.slice(2);
const presetArg = args[args.indexOf('--preset') + 1] as Preset | undefined;
const presets: Preset[] = presetArg && args.includes('--preset') ? [presetArg] : ['economy', 'balanced', 'research'];
const pricing = loadPricing();
const models = {
  fast: process.env.CLAUDE_FAST_MODEL || 'claude-haiku-5-5',
  primary: process.env.CLAUDE_PRIMARY_MODEL || 'claude-sonnet-5-5',
  evaluator: process.env.CLAUDE_EVALUATOR_MODEL || 'claude-opus-5-5',
};

for (const preset of presets) {
  const e = estimateTournament({ preset, pricing, models, includePersonas: true, personaBatch: true });
  console.log(`\n${preset.toUpperCase()} — full tournament (15 challenges, 14 agents)`);
  console.log(`  low $${e.low.toFixed(2)} · expected $${e.expected.toFixed(2)} · high $${e.high.toFixed(2)}`);
  for (const [route, r] of Object.entries(e.byRoute).sort((a, b) => b[1].expectedUsd - a[1].expectedUsd)) {
    console.log(`  ${route.padEnd(24)} ${String(r.calls).padStart(7)} calls  $${r.expectedUsd.toFixed(2)}`);
  }
}
console.log(`\nAssumptions:\n  - ${estimateTournament({ preset: 'balanced', pricing, models }).assumptions.join('\n  - ')}`);
