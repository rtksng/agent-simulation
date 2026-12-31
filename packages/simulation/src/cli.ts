#!/usr/bin/env node
/**
 * Headless mock tournament (zero Claude tokens): `npm run sim:mock -- [--challenges 1,2,3] [--seed 42]
 * [--mode tournament|non_elimination|independent_challenge|continuous_society] [--out events.json]`
 */
import fs from 'node:fs';
import type { RunMode, SimulationEvent } from '@pixel/shared';
import { createMockRuntime } from './demo';
import { InMemoryEventStore } from './stores';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const challenges = arg('challenges')?.split(',').map((s) => Number(s.trim())).filter((n) => n >= 1 && n <= 15);
  const seed = arg('seed') ? Number(arg('seed')) : 42;
  const mode = (arg('mode') ?? 'tournament') as RunMode;
  const out = arg('out');
  const runId = `run_cli_${seed}`;
  const store = new InMemoryEventStore();
  const started = Date.now();
  const rt = await createMockRuntime({ runId, config: { name: 'CLI mock tournament', seed, mode, challengeOrder: challenges }, deps: { eventStore: store } });
  const name = (id: string) => rt.state.agents[id]?.displayName ?? id;
  rt.subscribe((events: SimulationEvent[]) => {
    for (const e of events) {
      switch (e.type) {
        case 'challenge.announced': {
          const p = e.payload as { challengeNumber: number; title: string; roundName: string; survivingAgentIds: string[]; checkpoint: boolean };
          console.log(`\n▶ Challenge ${p.challengeNumber}: ${p.title} — ${p.roundName}, ${p.survivingAgentIds.length} agents${p.checkpoint ? ' (elimination checkpoint)' : ''}`);
          break;
        }
        case 'team.formed': {
          const p = e.payload as { members: [string, string] };
          console.log(`   team: ${name(p.members[0])} + ${name(p.members[1])}`);
          break;
        }
        case 'challenge.results': {
          const p = e.payload as { ranking: Array<{ members: string[]; total: number; rank: number }> };
          for (const r of p.ranking) console.log(`   #${r.rank} ${r.members.map(name).join(' + ')} — ${r.total.toFixed(1)}`);
          break;
        }
        case 'elimination.applied': {
          const p = e.payload as { agentIds: string[]; tieBreak?: { rule: string } };
          console.log(`   ✖ eliminated: ${p.agentIds.map(name).join(' & ')}${p.tieBreak ? ` (tie-break: ${p.tieBreak.rule})` : ''}`);
          break;
        }
        case 'negotiation.stalled':
          console.log('   ! negotiation stalled (unpaired agents) — proceeding unresolved for this headless run');
          break;
        case 'run.completed': {
          const p = e.payload as { winnerAgentIds: string[] };
          console.log(`\n🏆 Winners: ${p.winnerAgentIds.map(name).join(' & ') || '(no elimination mode)'}`);
          break;
        }
      }
    }
  });
  rt.start();
  for (let guard = 0; guard < 20 && rt.state.status !== 'completed'; guard++) {
    await rt.runUntil(() => rt.state.status !== 'running');
    if (rt.state.status === 'paused' && rt.state.pauseReason === 'negotiation_stalled') rt.proceedUnresolved();
    else if (rt.state.status !== 'running') break;
  }
  await rt.flush();
  const requests = await rt.gateway.store.list({ runId });
  const events = store.all(runId);
  console.log(`\n${events.length} events · ${requests.length} model requests (mock, $0.00) · ${((Date.now() - started) / 1000).toFixed(1)} s`);
  if (out) {
    fs.writeFileSync(out, JSON.stringify(events));
    console.log(`Event log written to ${out} (replayable without any model calls).`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
