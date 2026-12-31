# Pixel Society — Data Model

The authoritative Prisma schema lives in `apps/server/prisma/schema.prisma`. This document explains the entities,
their invariants and how they relate. Objective state is stored in structured records; vector retrieval is used
only for semantic memories.

## 1. Entity overview

```mermaid
erDiagram
  ImportBatch ||--o{ Participant : imports
  Participant ||--o{ QuestionnaireResponse : answers
  Participant ||--o{ Persona : "versions"
  Participant ||--o{ PhotoCrop : "assigned crops"
  Photo ||--o{ PhotoCrop : contains
  Participant ||--o{ CharacterAsset : "sprite versions"
  Run ||--o{ RunAgent : includes
  Participant ||--o{ RunAgent : "plays as"
  Run ||--o{ SimEvent : "event log"
  Run ||--o{ Snapshot : "projection snapshots"
  Run ||--o{ TeamMembership : "per-challenge teams"
  Run ||--o{ ModelRequest : "paid + mock requests"
  Run ||--o{ BudgetScope : limits
  BudgetScope ||--o{ BudgetReservation : "holds"
  Run ||--o{ MemoryRecord : "agent memories"
  Run ||--o{ Relationship : "social memory"
  Run ||--o{ Artifact : "task outputs"
  Run ||--o{ Evaluation : scores
  EmbeddingCache }o--|| MemoryRecord : "by content hash"
```

## 2. Participants and questionnaire

| Table | Key fields | Invariants |
|-------|-----------|------------|
| `ImportBatch` | id, filename, format (`csv`/`xlsx`), rowCount, importedCount, skippedNoConsent, errors (JSON), createdAt | Immutable after import. |
| `Participant` | id, alias, consentGiven, consentText, consentAt, status (`imported` → `persona_draft` → `persona_review` → `persona_approved` → `active`; `inactive`; `erased`), photoConsent, createdAt | Only `consentGiven = true` participants are imported as activatable; activation requires an approved persona. Erasure removes responses, photos, personas and assets and tombstones the row. |
| `QuestionnaireResponse` | id, participantId, questionNumber (1–15), questionText, answer, rawRow (JSON, the original spreadsheet row), importBatchId | Original responses are preserved verbatim and never edited. |
| `Persona` | id, participantId, version, status (`draft`/`reviewed`/`approved`), data (JSON, schema `PersonaSchema`), generatedBy (model, promptVersion, mock flag), corrections (JSON diff), approvedBy, approvedAt | Each trait carries `source` (`self_reported` \| `ai_interpretation`) and evidence `{questionNumber, quote}`; quotes must appear verbatim in the referenced answer. A new version is created on every correction. |

`PersonaSchema` (abridged): `alias`, `compactSummary` (300–600 tokens, the reusable persona used in prompts),
`publicCapabilitySummary` (≤ 60 words, the only part other agents may see), `traits[]` across the twelve
dimensions (strengths, personality preferences, problem solving, creativity, leadership, communication, teamwork,
decision making, adaptability, conflict resolution, motivation, collaboration preferences), `workingStyle`,
`disclaimer`.

## 3. Photos and characters

| Table | Key fields | Notes |
|-------|-----------|-------|
| `Photo` | id, kind (`individual`/`group`), storageKey (private storage), mimeType, width, height, uploadedBy, createdAt | Stored outside the public web root; served only to authenticated administrators. |
| `PhotoCrop` | id, photoId, participantId, rect `{x,y,w,h}`, croppedStorageKey, createdAt | Manual crops from group photos assigned to participants. |
| `CharacterAsset` | id, participantId, version, descriptor (JSON `AppearanceDescriptor`), descriptorHash, provider, spriteKey, sheetMeta (JSON), portraitKey, createdAt, active | Generated once per descriptor hash and reused for the whole tournament. Never regenerated during simulation. |

## 4. Runs (experiments) and the event log

| Table | Key fields | Notes |
|-------|-----------|-------|
| `Run` | id, name, mode (`tournament`/`non_elimination`/`independent_challenge`/`continuous_society`/`free_simulation`), preset (`economy`/`balanced`/`research`), simulationMode (`mock`/`live`), executionMode, maxConcurrentInstances, seed, config (JSON, full resolved config incl. model IDs, prompt versions, context budgets, limits, pricing version), status, rulesVersion, rulesHash, createdAt, startedAt, completedAt, winners (JSON) | `config` is frozen at creation; admin interventions are events. |
| `RunAgent` | runId, agentId, participantId, displayName, spriteKey, status (`active`/`eliminated`/`winner`), eliminatedAfterChallenge | One row per agent per run. |
| `SimEvent` | id (uuid), runId, seq, type, simTime, wallTime, actorKind, actorId, visibility (JSON), payload (JSON), causationId, correlationId, schemaVersion | `UNIQUE(runId, seq)`; append-only. |
| `Snapshot` | runId, seq, state (JSON projection), createdAt | Every 500 events and at challenge boundaries. |
| `TeamMembership` | runId, challengeNumber, teamId, agentId, formedViaProposalId, createdAt | `UNIQUE(runId, challengeNumber, agentId)` — the database-level guarantee that an agent joins at most one team per challenge. |
| `Artifact` | id, runId, challengeNumber, instanceId, teamId, data (JSON), submittedBy, confirmedBy, createdAt | Final task outputs. |
| `Evaluation` | id, runId, challengeNumber, teamId, instanceId, dimensions (JSON), total, details (JSON), evaluatorModel, rubricVersion, adjudicated, createdAt | One per team per challenge. Agents never write evaluations. |

## 5. Model requests, usage and budgets

| Table | Key fields | Notes |
|-------|-----------|-------|
| `ModelRequest` | id, idempotencyKey (`UNIQUE`), runId, agentId, teamId, challengeNumber, purpose, route, model, effort, status (`reserved`/`in_flight`/`succeeded`/`failed`/`refused`/`canceled`/`indeterminate`), attempts, promptHash, promptVersion, output (JSON, persisted **before** dependent actions run), stopReason, inputTokens, outputTokens, cacheWriteTokens5m, cacheWriteTokens1h, cacheReadTokens, costUsd, pricingVersion, latencyMs, error, mock, batchId, createdAt, completedAt | Dedup: a repeated idempotency key returns the stored output; no second paid request. |
| `BudgetScope` | key (e.g. `tournament:<runId>`), runId, kind, limitUsd, spentUsd, reservedUsd, updatedAt | Updated only inside transactions with row locks. |
| `BudgetReservation` | id, scopeKeys (JSON), amountUsd, status (`held`/`settled`/`released`), modelRequestId, createdAt, settledAt | |
| `PricingVersion` | id, effectiveDate, source, data (JSON per model), active | Prices are configuration, never code. |
| `BatchJob` | id, anthropicBatchId, purpose, status, requestCount, createdAt, endedAt | Message Batches tracking. |

## 6. Memory

| Table | Key fields | Notes |
|-------|-----------|-------|
| `MemoryRecord` | id, runId, agentId, kind (`episodic`/`semantic`/`reflection`/`commitment`), content (≤ 400 chars), importance (1–10), simTime, challengeNumber, relatedAgentIds, sourceEventIds, contentHash, embedding (bytes, Float32), createdAt | `UNIQUE(runId, agentId, contentHash)` deduplicates. Optional `embedding_vec vector(384)` column + HNSW index added by `prisma/sql/pgvector.sql` when pgvector is enabled. |
| `EmbeddingCache` | contentHash, embedderId, vector (bytes), createdAt | Unchanged content is never embedded twice. |
| `Relationship` | runId, agentId, otherAgentId, data (JSON: counts, shared challenges, sentiment, evidence event ids, notes) | Derived only from recorded events; never invented. |
| Working memory | — | Part of the run projection (per-agent goals, commitments, instance notes, recent actions). |

## 7. Governance

| Table | Key fields |
|-------|-----------|
| `AuditLog` | id, actor, action, target, details (JSON), ip, createdAt — every admin action, export, erasure, budget change, private-message inspection. |
| `Setting` | key, value (JSON) — model settings, presets, defaults. |

## 8. Retention and deletion

* Participant erasure: deletes responses, personas, photos, crops, assets; agent memories that quote the
  participant's questionnaire are removed; event payloads keep only the agent id and display alias (configurable
  redaction pass replaces alias with "Former participant").
* Runs can be deleted as a whole (events, snapshots, memories, evaluations, usage).
