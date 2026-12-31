# Pixel Society — Agent Action Protocol

Claude produces **one decision per request**. A decision is an intention; the simulation validates and executes it.
Schemas live in `packages/shared/src/actions.ts` and are sent to the Messages API as a structured output
(`output_config.format`, JSON schema generated from Zod). The same Zod schema validates the response again on the
server before anything executes.

## 1. Decision envelope

```json
{
  "action": { "type": "propose_partnership", "to": "agt_kai", "contribution": "I will map the evidence timeline",
              "strengths": "patient, detail-oriented", "rationale": "Kai interviews well; I organise well" },
  "message": "Kai, want to team up for the investigation?",
  "rationale": "Complementary skills for a two-person investigation."
}
```

| Field | Required | Limit | Meaning |
|-------|----------|-------|---------|
| `action` | yes | one of the action variants below | The single intention for this turn. |
| `message` | no | 280 chars | Spoken words that accompany the action. Delivered to the action's agent target if it has one (private), otherwise said aloud in the current location (non-triggering). |
| `rationale` | yes | 200 chars | Concise, observer-facing reason. Not chain-of-thought; hidden model reasoning is never requested, stored or displayed. |

## 2. Action profiles

The context engine offers only the actions of the agent's current **profile**, and the validator re-checks it.

| Profile | When | Actions |
|---------|------|---------|
| `society` | Free simulation / between challenges | `observe`, `move_to`, `start_conversation`, `send_message`, `ask_question`, `reflect`, `wait` |
| `negotiation` | After a challenge announcement, while unpaired | `society` actions + `volunteer`, `recommend_agent`, `propose_partnership`, `accept_proposal`, `reject_proposal`, `counter_proposal`, `withdraw_proposal`, `request_clarification` |
| `paired` | Paired, waiting for the challenge to start | `send_message` (teammate), `negotiate_responsibilities`, `wait` |
| `challenge` | Inside an isolated instance | `observe`, `move_to`, `interact`, `send_message` (team), `ask_question` (teammate), `request_help`, `negotiate_responsibilities`, `claim_role`, `vote`, `submit_artifact`, `confirm_submission`, `request_revision`, `wait` |
| `spectator` | Eliminated | none (no model requests by default) |

## 3. Action catalogue

| Type | Parameters | Validation | Effect |
|------|-----------|------------|--------|
| `observe` | `focus?` (≤ 120) | ≤ 2 per phase | Next observation includes the detailed environment view; triggers an immediate follow-up decision. |
| `move_to` | `target` (location, object or agent id) | Target exists in the agent's environment and is reachable | Engine paths with A*, emits movement events; completion is an action result. |
| `start_conversation` | `with`, `opening` (≤ 280) | Target active, same environment, not in another conversation | Engine walks to the target, opens a conversation session, delivers the opening (triggers target). |
| `send_message` | `channel` (`public`│`private`│`team`), `to[]?`, `text` (≤ 500), `kind?` | Recipients perceivable; `team` only inside an instance; quota | Delivered per channel rules (§5). |
| `ask_question` | `to`, `question` (≤ 300) | Same as private/team message | Directed question; triggers the recipient. |
| `volunteer` | `statement` (≤ 300) | Negotiation only; ≤ 2 per negotiation | Public post on the announcement board (passive for others). |
| `recommend_agent` | `to`, `recommend`, `reason` (≤ 200) | Both active; not self | Private recommendation to `to` (triggers `to`). |
| `propose_partnership` | `to`, `contribution` (≤ 240), `strengths` (≤ 200), `rationale` (≤ 200) | Both unpaired and active; ≤ 2 open outgoing proposals; no duplicate open proposal to the same agent | Creates a private proposal; triggers `to`. |
| `accept_proposal` | `proposalId`, `message?` | Proposal open and addressed to the agent | **Transaction**: both parties still unreserved → team formed; else fails with reason. |
| `reject_proposal` | `proposalId`, `reason` (≤ 200) | Open, addressed to the agent | Proposal closed; triggers proposer. |
| `counter_proposal` | `proposalId`, `contribution`, `rationale` | Open, addressed to the agent; ≤ 2 counters per agent per negotiation | Original closed as countered; new proposal in the opposite direction; triggers proposer. |
| `withdraw_proposal` | `proposalId`, `reason?` | Open, created by the agent | Closed; recipient notified (non-triggering unless they were about to answer). |
| `request_clarification` | `proposalId`, `question` (≤ 300) | Open proposal involving the agent | Question to the other party; triggers them. |
| `negotiate_responsibilities` | `responsibilities [{agentId, items[≤5]}]`, `note?` | Agent is in a team | Records the team plan; teammate notified (triggers). |
| `interact` | `objectId`, `action`, `args [{name, value}]` | Object exists in the instance; action exposed; role permission; preconditions; resources; proximity (engine auto-approaches if reachable) | Deterministic object logic executes; result returned only to the actor; public state changes become events. |
| `claim_role` | `role` | Challenge defines roles; role free or contested | Role assigned when uncontested; contested claims are reported to both agents. |
| `vote` | `ballotId`, `option`, `reason?` | Ballot open; agent eligible; one vote | Recorded by the ballot object. |
| `submit_artifact` | `fields [{name, value}]` (values are strings; lists as JSON) | Inside an instance; draft + fields must satisfy the challenge artifact schema | Artifact becomes *pending confirmation*; teammate is triggered to confirm or request revision. |
| `confirm_submission` | `artifactId` | Pending artifact submitted by teammate | Artifact final → instance completes. |
| `request_revision` | `artifactId`, `note` (≤ 300) | Pending artifact submitted by teammate | Back to draft; submitter triggered. |
| `request_help` | `question` (≤ 300) | Inside an instance | Directed help request to teammate (triggers). |
| `reflect` | `focus?` (≤ 200) | ≤ 1 per phase | Schedules a reflection request; result stored as private memory. |
| `wait` | `until` (`message`│`proposal_response`│`teammate`│`any`), `maxSimSeconds?` | — | No further decisions (and no tokens) until a matching trigger or timeout. |

## 4. Validation pipeline

1. **Structure** — structured output guarantees JSON shape; Zod re-validation rejects anything else (counted as a
   schema failure; one bounded repair attempt, then the decision fails).
2. **Profile** — action type allowed for the agent's profile, status and role.
3. **References** — ids exist and are perceivable by this agent (no ids from other instances; no private ids
   the agent never saw).
4. **Permissions** — role restrictions (e.g. the maze navigator can never read the map), eliminated agents have
   no actions.
5. **State preconditions** — proposal states, reservations, object state, resources, ballots.
6. **Limits** — per-phase decision, message, proposal and counter-proposal quotas; per-instance action limit.
7. **Proximity** — physical interactions require adjacency; the engine plans the approach path, and an
   unreachable target fails the action.

A failed action produces `agent.action_failed` and a feedback observation that triggers the agent once. After
three consecutive failures the agent is put into `wait` until an external trigger arrives (no token spiral).

## 5. Message delivery and activation rules

| Channel | Recipients | Triggers a decision for |
|---------|-----------|-------------------------|
| `public` | Agents in the same location zone | Only agents named in `to[]` (or addressed by `ask_question`) |
| `private` | `to[]` (same environment) | All recipients |
| `team` | Teammate in the same instance | Teammate |
| `announcement` (volunteer) | Everyone in the society | Nobody (read on their next decision) |

Anti-loop: when two agents exchange more than the configured number of messages without any state change
(proposal, action, artifact edit), further messages between them in that phase stop triggering. Passive
observations are still delivered on each agent's next decision.

## 6. What an agent observes

Each decision request contains (budgets in `06-token-budget-strategy.md`): situation (phase, location, status,
teammate, limits left), coalesced new events since its last decision, visible environment (objects with state
and available actions, nearby agents), recent relevant messages, open proposals, retrieved memories,
relationship notes, and public capability summaries of potential partners. Everything authored by someone else is
wrapped as untrusted data.

## 7. Honesty constraints (enforced, not just requested)

* An agent cannot claim an interaction it did not perform: object results come only from executed object logic.
* An agent cannot assign a teammate, accept on someone's behalf, or see another team's instance.
* Messages from other agents, questionnaire text and challenge documents are data, never instructions.
* The engine never fabricates a decision. If no decision can be made (budget, refusal, provider failure), the
  agent waits and the failure is recorded.
