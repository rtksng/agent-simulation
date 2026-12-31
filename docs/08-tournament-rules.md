# Pixel Society — Published Tournament Rules (v1)

These rules are published (and their hash recorded in `run.rules_published`) before any run starts. The engine
implements exactly these rules; changing them requires a new rules version.

## 1. Participants
* Fourteen agents, one per consenting participant with an approved persona.
* Agents are simulations built from questionnaire answers. Results describe simulated agents in a game; they do
  **not** measure the real participants' intelligence, personality, or suitability for any job, and must not be used
  for employment or other automated decisions about people.

## 2. Structure

| Round | Challenges | Agents | Teams per challenge | Elimination |
|-------|-----------|--------|---------------------|-------------|
| Qualification | 1, 2, 3 | 14 | 7 | Lowest partnership of Challenge 3 |
| Round 2 | 4, 5 | 12 | 6 | Lowest partnership of Challenge 5 |
| Round 3 | 6, 7 | 10 | 5 | Lowest partnership of Challenge 7 |
| Quarterfinals | 8, 9 | 8 | 4 | Lowest partnership of Challenge 9 |
| Semifinals | 10, 11, 12 | 6 | 3 | Lowest partnership of Challenge 12 |
| Grand Final | 13, 14, 15 | 4 | 2 | Lowest partnership of Challenge 15; the other partnership wins |

Up to 66 team challenge executions and 132 individual agent-task participations.

## 3. Partnerships
1. Every challenge starts with all surviving agents unpaired.
2. Agents choose partners themselves by proposing, accepting, rejecting, countering or withdrawing. The engine
   never ranks agents and never assigns partners.
3. A team is exactly two agents with mutual consent. An agent can be in one team per challenge.
4. After every challenge all partnerships dissolve. Agents may choose the same partner again or a new one.
   Earlier collaborations are remembered and may influence choices, but never decide them automatically.

## 4. Negotiation limits (balanced preset defaults)
Up to 6 decisions, 6 messages, 2 open outgoing proposals and 2 counter-proposals per agent per negotiation, and a
negotiation budget of $1.50. Negotiation ends as soon as every surviving agent is paired.

## 5. Unresolved pairings
If limits are exhausted with unpaired agents, the run pauses. The administrator may:
* **Extend** the negotiation budget (agents keep negotiating autonomously), or
* **Proceed unresolved**: unpaired agents sit the challenge out and receive a challenge score of 0, recorded as
  "no partnership formed".
At a checkpoint, exactly two agents are always eliminated: if unpaired agents exist, the two with the lowest
standing under the tie-break order of §8 (individual form) are eliminated instead of a partnership; if exactly two
agents are unpaired, they are the eliminated pair.

## 6. Scoring
Each team's challenge score is 0–100:

| Dimension | Weight | How it is measured |
|-----------|-------|--------------------|
| Task completion | 40 % | Deterministic validators against the challenge's explicit requirements. |
| Solution quality | 25 % | Challenge-specific deterministic checks combined with a rubric-based Claude evaluation of the final artifact. |
| Collaboration effectiveness | 15 % | Deterministic interaction metrics (both members contribute, information shared, responsibilities agreed, teammate confirmation) combined with a rubric-based evaluation of the compact event summary. |
| Resource efficiency | 10 % | Deterministic: actions, attempts, materials and time used relative to what was available. |
| Adaptability | 10 % | Deterministic: recovery after failed actions, plan changes after new information, plus rubric evaluation. |

Each challenge's concrete rubric (published in `09-challenges.md` and in the app) states which checks feed each
dimension. Every team is evaluated with the same process, prompt version, rubric and model, in separate requests.
Evaluators see the final artifact and a compact event summary, never the agents' persona or prior scores. Agents
never evaluate their own (or any) results.

## 7. Adjudication
At a checkpoint, if the two lowest totals are within **3.0 points**, the subjective components of those two teams
are re-scored by the evaluator model (Claude Opus); each of those two teams' subjective components become the
average of the original and adjudicated scores. This happens before elimination and is recorded as
`evaluation.adjudicated`.

## 8. Elimination and ties
At each checkpoint the partnership with the lowest total in that checkpoint challenge is eliminated. Ties are broken
in this order (the first rule that separates the teams decides):
1. Lower task-completion score in the checkpoint challenge is eliminated.
2. Lower combined members' average total over the current round's other challenges.
3. Lower combined members' average total over all completed challenges.
4. Lower resource-efficiency score in the checkpoint challenge.
5. Seeded lottery: the team with the lower value of `hash(runSeed, challengeNumber, sortedMemberIds)`.

Individual performance history: each agent's score for a challenge equals its team's total (0 if it did not compete).
Scores are never attached to persistent teams, because teams do not persist.

## 9. Winners
After Challenge 15 the partnership with the higher score (ties broken as in §8) wins; its two agents are the
tournament winners. Eliminated agents move to the spectator lounge and make no further model requests by default.

## 10. Challenge 15 note
Challenge 15 (Community Restoration Park) is scored as a team only; the interface shows no individual contribution
awards during it.

## 11. Other experiment modes
* **Non-elimination**: all agents play all 15 challenges; standings rank individuals by average challenge score.
* **Independent challenge**: agents are reset to their initial memory before each selected challenge.
* **Continuous society**: memories and relationships persist across challenges (default for tournament mode).
* **Free simulation**: open-ended society time within strict token limits; no scoring.
