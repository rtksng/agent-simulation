import { fnv1a, mean, type DimensionScores } from '@pixel/shared';

/** Published elimination and tie-break rules (docs/08-tournament-rules.md §5, §8, §9). */

export interface TeamResult {
  teamId: string;
  members: [string, string];
  total: number;
  dimensions: DimensionScores;
}

export interface HistoryEntry {
  challengeNumber: number;
  total: number;
}

export interface EliminationInput {
  challengeNumber: number;
  runSeed: number;
  results: TeamResult[];
  unpaired: string[];
  /** Individual performance history of completed challenges (excluding the checkpoint itself is handled here). */
  history: (agentId: string) => HistoryEntry[];
  /** Challenge numbers of the current round. */
  roundChallenges: number[];
}

export interface EliminationDecision {
  agentIds: string[];
  teamId: string | null;
  total: number;
  tieBreak?: { rule: string; detail: string };
}

export function rankTeams(results: TeamResult[]): Array<{ teamId: string; members: string[]; total: number; rank: number }> {
  const sorted = [...results].sort((a, b) => b.total - a.total || a.teamId.localeCompare(b.teamId));
  let rank = 0;
  let prev: number | null = null;
  return sorted.map((r, i) => {
    if (prev === null || r.total !== prev) rank = i + 1;
    prev = r.total;
    return { teamId: r.teamId, members: r.members, total: Math.round(r.total * 100) / 100, rank };
  });
}

function individualAverage(history: HistoryEntry[], include: (c: number) => boolean): number {
  const xs = history.filter((h) => include(h.challengeNumber)).map((h) => h.total);
  return xs.length ? mean(xs) : 0;
}

function lottery(seed: number, challengeNumber: number, ids: string[]): number {
  return fnv1a(`${seed}|${challengeNumber}|${[...ids].sort().join(',')}`);
}

type Candidate = { ids: string[]; teamId: string | null; total: number; taskCompletion: number; resourceEfficiency: number };

/** Returns <0 if a should be eliminated before b (a is "lower"). */
function compareForElimination(a: Candidate, b: Candidate, input: EliminationInput): { cmp: number; rule: string; detail: string } {
  const eps = 1e-9;
  if (Math.abs(a.total - b.total) > eps) return { cmp: a.total - b.total, rule: 'total', detail: `${a.total.toFixed(2)} vs ${b.total.toFixed(2)}` };
  if (Math.abs(a.taskCompletion - b.taskCompletion) > eps)
    return { cmp: a.taskCompletion - b.taskCompletion, rule: 'task_completion', detail: `task completion ${a.taskCompletion} vs ${b.taskCompletion}` };
  const roundOthers = (c: number) => input.roundChallenges.includes(c) && c !== input.challengeNumber;
  const ra = mean(a.ids.map((id) => individualAverage(input.history(id), roundOthers)));
  const rb = mean(b.ids.map((id) => individualAverage(input.history(id), roundOthers)));
  if (Math.abs(ra - rb) > eps) return { cmp: ra - rb, rule: 'round_average', detail: `round average ${ra.toFixed(2)} vs ${rb.toFixed(2)}` };
  const all = (c: number) => c !== input.challengeNumber;
  const aa = mean(a.ids.map((id) => individualAverage(input.history(id), all)));
  const ab = mean(b.ids.map((id) => individualAverage(input.history(id), all)));
  if (Math.abs(aa - ab) > eps) return { cmp: aa - ab, rule: 'overall_average', detail: `overall average ${aa.toFixed(2)} vs ${ab.toFixed(2)}` };
  if (Math.abs(a.resourceEfficiency - b.resourceEfficiency) > eps)
    return { cmp: a.resourceEfficiency - b.resourceEfficiency, rule: 'resource_efficiency', detail: `resource efficiency ${a.resourceEfficiency} vs ${b.resourceEfficiency}` };
  const la = lottery(input.runSeed, input.challengeNumber, a.ids);
  const lb = lottery(input.runSeed, input.challengeNumber, b.ids);
  return { cmp: la - lb, rule: 'seeded_lottery', detail: `seeded lottery ${la} vs ${lb}` };
}

/** Decide who is eliminated at a checkpoint (always exactly two agents). */
export function selectElimination(input: EliminationInput): EliminationDecision {
  const unpaired = [...new Set(input.unpaired)];
  if (unpaired.length === 2) return { agentIds: unpaired.sort(), teamId: null, total: 0, tieBreak: { rule: 'no_partnership', detail: 'Both agents did not form a partnership' } };
  if (unpaired.length > 2) {
    // Rank individuals (score 0 each) by the individual form of the tie-break order.
    const individuals: Candidate[] = unpaired.map((id) => ({ ids: [id], teamId: null, total: 0, taskCompletion: 0, resourceEfficiency: 0 }));
    individuals.sort((a, b) => compareForElimination(a, b, input).cmp);
    return {
      agentIds: [individuals[0]!.ids[0]!, individuals[1]!.ids[0]!].sort(),
      teamId: null,
      total: 0,
      tieBreak: { rule: 'no_partnership_individual', detail: 'Lowest individual standing among agents without a partnership' },
    };
  }
  if (input.results.length === 0) throw new Error('No team results to eliminate from');
  const candidates: Candidate[] = input.results.map((r) => ({
    ids: [...r.members],
    teamId: r.teamId,
    total: r.total,
    taskCompletion: r.dimensions.taskCompletion,
    resourceEfficiency: r.dimensions.resourceEfficiency,
  }));
  let lowest = candidates[0]!;
  let decidingRule: { rule: string; detail: string } | undefined;
  for (const c of candidates.slice(1)) {
    const cmp = compareForElimination(c, lowest, input);
    if (cmp.cmp < 0) lowest = c;
  }
  // Report the tie-break if another team had the same total.
  const tied = candidates.filter((c) => c !== lowest && Math.abs(c.total - lowest.total) < 1e-9);
  if (tied.length) {
    const cmp = compareForElimination(lowest, tied[0]!, input);
    decidingRule = { rule: cmp.rule, detail: cmp.detail };
  }
  return { agentIds: [...lowest.ids].sort(), teamId: lowest.teamId, total: lowest.total, tieBreak: decidingRule };
}

/** Winners after the final checkpoint: the remaining partnership (or top-ranked team if no elimination applies). */
export function selectWinners(results: TeamResult[], eliminated: EliminationDecision | null): string[] {
  const remaining = results.filter((r) => !eliminated || r.teamId !== eliminated.teamId);
  const top = [...remaining].sort((a, b) => b.total - a.total)[0];
  return top ? [...top.members].sort() : [];
}
