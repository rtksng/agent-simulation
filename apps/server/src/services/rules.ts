import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { RULES_VERSION } from '@pixel/shared';

/** The published rules (docs/08-tournament-rules.md) and their hash, recorded with every run. */
function loadRules(): { markdown: string; hash: string } {
  const file = path.resolve(__dirname, '..', '..', '..', '..', 'docs', '08-tournament-rules.md');
  try {
    const markdown = fs.readFileSync(file, 'utf8');
    return { markdown, hash: createHash('sha256').update(markdown).digest('hex').slice(0, 16) };
  } catch {
    return { markdown: `# Tournament rules ${RULES_VERSION}\n\nSee docs/08-tournament-rules.md.`, hash: 'unavailable' };
  }
}

const loaded = loadRules();
export const RULES_MARKDOWN = loaded.markdown;
export const RULES_HASH = loaded.hash;
