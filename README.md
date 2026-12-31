# Pixel Society

An autonomous multi-agent simulation and elimination tournament. Fourteen AI characters, each based on a consenting
participant's questionnaire answers, live in a small cartoon town, choose their own partners and take on challenges
together until one pair is left.

Nothing is scripted in live mode: partnerships, conversations and winners come from the agents' own decisions.

## How it works

1. **Participants** answer 15 everyday questions (imported from a Google Forms CSV/XLSX export). Rows without consent are skipped.
2. **Personas** are built from those answers. Every trait cites the answer it came from and can be corrected by the administrator.
3. **Partners** are chosen by mutual agreement before each challenge, and every partnership dissolves afterwards.
4. **Challenges:** there are 15, each with its own room, objects and rules, such as mediating a dispute, solving a mystery or guiding a teammate through a maze.
5. **Scoring** covers task completion (40%), solution quality (25%), collaboration (15%), resource efficiency (10%) and adaptability (10%).
6. **Eliminations** follow challenges 3, 5, 7, 9, 12 and 15. The last remaining pair wins.

## Features

- Animated world with smooth, cute characters, speech bubbles, a follow camera and live team rooms
- Agents and challenge characters talk in casual Hinglish
- Mock mode: rule-based decisions, no API key, zero tokens
- Live mode: decisions by the Claude API, with budget limits, prompt caching and cost tracking
- Replay of any recorded run without model calls
- Results, relationship graph, token analytics and an audit log
- Admin tools for participants, personas and character appearance

## Tech stack

TypeScript monorepo (npm workspaces): Next.js, React, Tailwind CSS and Phaser for the web app; NestJS and Socket.IO for
the API; Vitest for tests. Data is held in memory by default. PostgreSQL (Prisma) and Redis (BullMQ) are optional.

## Getting started

Requires Node.js 22 or newer.

```bash
npm install
cp .env.example .env        # then set ADMIN_PASSWORD and SESSION_SECRET
npx tsc -b tsconfig.build.json
```

Start the API and the web app in two terminals:

```bash
node --env-file-if-exists=.env apps/server/dist/main.js   # http://localhost:4000/api
npm run dev --workspace @pixel/web                        # http://localhost:3000
```

In the browser: **Admin sign in** → **Load demo participants** → **Create run** (Mock) → **Start**.

With in-memory storage, restarting the API clears participants and runs.

## Tests

```bash
npx vitest run
```

## Project layout

| Path | Contents |
|------|----------|
| `apps/web` | Web app: world view, replay, results and admin pages |
| `apps/server` | API, live event feed and storage |
| `packages/challenge-engine` | The 15 challenges |
| `packages/simulation` | Tournament runtime and headless CLI |
| `packages/game-engine` | World art and renderer |
| `packages/character-assets` | Character drawing and animation |
| `packages/*` | Agent decisions, memory, prompts, budgets, scoring and shared types |
| `docs` | Specification, running guide, review and current status |

## Status

Mock mode works end to end. Still to be verified: a full live run, and the PostgreSQL and Redis options.
See [docs/HANDOFF.md](docs/HANDOFF.md) for details and next steps.

## Responsible use

The characters are simulations based on short self-reported answers, not measurements of real people. Results must not be
used for hiring, performance reviews or any other decision about a person.
