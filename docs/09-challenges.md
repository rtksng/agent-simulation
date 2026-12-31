# Pixel Society — The Fifteen Challenges

Every challenge is a `ChallengeModule` in `packages/challenge-engine/src/challenges/` built on one shared framework:
a unique tilemap and palette, functional objects with typed actions, optional deterministic NPC state machines,
optional roles, an artifact draft with a Zod schema, deterministic validators, a rubric, and a clearly labelled mock
policy used only in zero-token development mode.

## Shared framework

* **Instance state** is plain JSON created by `createInitialState(seed)`; all teams of a challenge get identical
  initial state (same seed).
* **Objects** expose `actions` with argument specs, role permissions, preconditions, resource costs, durations and an
  animation. `interact` runs only after proximity is satisfied (the engine walks the agent there).
* **Results** of an interaction are returned privately to the actor (e.g. a document's text) and added to that
  agent's instance notes; public state changes become `object.state_changed` events visible to both teammates and
  observers. Agents share private findings by messaging or pinning them to shared boards.
* **Artifact**: each challenge defines artifact fields. Agents may fill fields step by step
  (`interact(<draft object>, set_field, …)`) or all at once with `submit_artifact`; submission must be confirmed by the
  teammate (or auto-confirms when the teammate has no actions left).
* **Limits** (defaults): 14 actions per agent, 12 team messages per agent, 25 simulated minutes. Some challenges add
  their own resource limits.
* **Generic metrics** computed for every challenge from the event log: participation balance, information shared,
  responsibilities agreed, teammate confirmation, failed-then-recovered actions, actions used vs limit.

Rubric notation: **TC** task completion (40), **SQ** solution quality (25), **COL** collaboration (15),
**RE** resource efficiency (10), **AD** adaptability (10). "det" = deterministic, "subj" = Claude rubric score.

---

## 1. Peacekeeper's Lounge — resolve a heated disagreement
**Scenario.** Housemates Mara (night-shift nurse) and Theo (music teacher who practises at home) are fighting about
piano practice, quiet hours, guests, chores and costs.
**Environment.** Warm lounge: sofas, rugs, lamps, potted plants, two opposing armchairs with the NPCs, a conversation
table, a cork conflict board, a writing desk with the agreement document. Palette: amber, teal, cream.
**Objects.**
| Object | Actions | Effect |
|--------|---------|--------|
| `seat_mara`, `seat_theo` (interview seats) | `ask(topic)` topics: schedule, noise, guests, chores, money, feelings, deal_breakers | Deterministic NPC answer; asking a topic twice reveals the deeper layer. |
| `conflict_board` | `pin(issueId, note)`, `read()` | Shared list of identified disagreements. |
| `conversation_table` | `propose_option(issueId, optionId)` (test reaction) | Each NPC reacts to one option (like / acceptable / unacceptable) without revealing scores. |
| `agreement_document` | `set_option(issueId, optionId)`, `set_explanation(text)`, `present()` | `present()` asks both NPCs to accept the current draft (max 3 presentations). |
**NPCs.** Finite state machines `calm → listening → defensive → open`. Hidden hard requirements and soft preferences
per issue; acceptance = all hard requirements met **and** satisfaction ≥ threshold. Acceptance is never forced.
**Issues/options.** Practice hours (4 options), quiet hours (3), guests (3), chores (3), cost sharing (4). At least
two complete option sets satisfy both NPCs.
**Artifact.** `options{practice, quiet, guests, chores, costs}`, `explanation` (≤ 250 words), `presented` (bool).
**Validators.** Both NPCs accept; issues covered; satisfaction of each NPC; fairness = min/max satisfaction.
**Rubric.** TC det: both accept (60 %), five issues resolved (40 %). SQ det fairness (50 %) + subj explanation
addresses each person's stated needs, respectful tone (50 %). COL generic + subj. RE det: presentations used, actions.
AD det: revised after a rejection or negative reaction.

## 2. Rescue Workshop — replace a failed plan
**Scenario.** The festival lantern cart failed testing: the battery shorted in the rain and the wooden axle cracked.
Build a working alternative before the countdown ends.
**Environment.** Colourful workshop with the broken cart, a pegboard toolbox, spare-parts shelves, a planning
chalkboard, a testing station with a countdown clock. Palette: tomato red, mustard, slate.
**Objects.** `broken_cart.inspect()` (reveals failure causes), `toolbox.list()` / `toolbox.take(tool)`,
`spare_shelf.inspect(category)` (specs: axle, power, lights, cover, wheels), `planning_board.write(plan)`,
`testing_station.test(config)` (≤ 3 tests; per-requirement pass/fail report).
**Requirements.** Load ≥ 12 kg, light ≥ 800 lm for ≥ 90 min, total weight ≤ 25 kg, weather rating ≥ 2,
cost ≤ 40 tokens, and every chosen part's required tool available.
**Artifact.** `config{axle, power, lights, cover, wheels}`, `explanation`, `risks`.
**Validators.** Requirement checker (deterministic physics-lite model); cost; tools.
**Rubric.** TC det requirements met. SQ det margins + cost efficiency, subj explanation of why it works. RE det tests
and budget used. AD det inspected failures before planning; changed design after a failed test.

## 3. Grand Auditorium — defend an unpopular idea
**Scenario.** Present "car-free Main Street on weekends" to a skeptical audience of 100 townspeople.
**Environment.** Auditorium with stage, curtains, spotlights, a presentation screen, a preparation desk, a question
board, and 100 audience sprites in five authored segments (shop owners 25, commuters 20, parents 20, seniors 15,
students 20). Palette: velvet red, gold, deep blue.
**Objects.** `prep_desk.read_facts()` (12 facts, 2 marked as unverified rumours), `question_board.collect()`
(two objections per segment), `presentation_screen.add_point(text, factIds)` (≤ 6 points), `microphone.present()`,
`microphone.answer(objectionId, text, factIds)`.
**Audience model.** Each segment has support 0–100; addressing its objections with relevant verified facts raises
support; citing rumours lowers it. No model calls for the audience; reactions animate the crowd.
**Artifact.** `points[]`, `answers[]`, `closing` (≤ 80 words).
**Validators.** Objections addressed with relevant facts; rumours cited; weighted audience support; all five
questions answered.
**Rubric.** TC det presentation delivered + Q&A complete. SQ det audience support + subj persuasiveness and respect.
RE det actions. AD det answered objections not covered by the original presentation.

## 4. Mystery Investigation Office — reconcile contradictory witnesses
**Scenario.** The blue-ribbon pie vanished from the fair tent. Ground truth (hidden): the coordinator moved it to the
cooler because the tent was too hot; a volunteer was seen carrying a *different* pie; the judge's watch runs 20
minutes fast.
**Environment.** Detective office: evidence board with string, filing cabinets, interview room, archive shelves,
inspection desk with lamp. Palette: sepia, olive, burgundy.
**Objects.** `case_files.read(fileId)` (6 statements), `archive.search(term)` (6 evidence records),
`interview_room.ask(witnessId, topic)`, `inspection_desk.inspect(evidenceId)`, `evidence_board.pin(clueId, note)`,
`evidence_board.link(a, b, relation)`, `timeline_builder.place(eventId, time)`.
**Artifact.** `whatHappened`, `who`, `where`, `when`, `contradictions[{statementId, reason}]`, `evidenceCited[]`,
`narrative` (≤ 250 words).
**Validators.** Each answer compared with ground truth; contradiction reasons; cited evidence actually supports the
claims (evidence-support table).
**Rubric.** TC det correct core answers. SQ det contradictions resolved + citations valid, subj narrative coherence.
RE det searches/inspections used. AD det hypothesis revised after contradictory evidence.

## 5. Puzzle Temple — solve a logic puzzle
**Scenario.** Four pedestals (north, east, south, west) must each receive a different crystal colour.
**Environment.** Ancient chamber with glowing crystals, symbol panels, movable blocks, clue tablets and a sealed
door. Palette: indigo, turquoise glow, sandstone.
**Objects.** `tablet_*.read()` (clues split across the chamber), `symbol_panel_*.inspect()`,
`stone_block.push()` (needs both agents within two pushes of each other; reveals a hidden tablet),
`combination_lock.try(north, east, south, west)` (≤ 5 attempts; reports how many positions are correct).
**Puzzle engine.** Seeded generator; clues are added until exactly one solution remains (brute-force check of all
24 permutations). Validation is fully deterministic.
**Artifact.** `solution{north, east, south, west}`, `reasoning` (≤ 150 words).
**Rubric.** TC det door opened. SQ det solved in few attempts + subj reasoning. COL generic + clue exchange. RE det
attempts and reads. AD det attempts improve after feedback.

## 6. Knowledge Library — learn and teach an unfamiliar subject
**Scenario.** Learn the (fictional) ecology of *Lumenmoss* in the Vell Caverns and teach it accurately.
**Environment.** Two-floor library: shelves, reading tables, lamps, a whiteboard and a teaching podium with a small
audience. Palette: walnut, forest green, lamplight yellow.
**Objects.** `bookshelf_*.read(bookId)` (6 books), `study_desk.take_note(text)`, `whiteboard.write(text)` (shared),
`teaching_podium.view_questions()` (6 audience questions), `teaching_podium.teach()`.
**Artifact.** `summary` (≤ 250 words), `answers[{questionId, answer, explanation}]`, `keyConcepts[]`.
**Validators.** Answers checked against verified answers (normalized match / numeric tolerance); key concept
coverage; statements contradicting the sources (listed misconceptions) penalized.
**Rubric.** TC det answers correct. SQ subj accuracy vs supplied sources + clarity. COL det reading split. RE det books
read vs needed. AD det corrected a wrong whiteboard note.

## 7. Invention Garage — invent with five household objects
**Scenario.** Invent an original, useful product using an umbrella, a tin can, rubber bands, a wooden spoon and an
old bicycle wheel (plus tape and string).
**Environment.** Garage with workbenches, pegboards, storage bins, a drawing board, an assembly table and a testing
station. Palette: garage grey, safety orange, sky blue.
**Objects.** `item_*.inspect()` (parts and properties), `drawing_board.sketch(concept)`,
`assembly_table.attach(partA, partB, method)`, `testing_station.test(function)` (deterministic affordance rules).
**Artifact.** `productName`, `purpose`, `targetUser`, `components[{item, part, role}]`, `assemblySteps[]`,
`functionsTested[]`, `safetyNotes`.
**Validators.** Only permitted materials; all five items used; every claimed function passes its affordance test;
assembly joins are compatible.
**Rubric.** TC det constraints + feasibility. SQ subj usefulness and originality. RE det tests and parts. AD det
redesign after a failed test.

## 8. Sports Innovation Arena — design a new playable sport
**Environment.** Outdoor sports park with a configurable field, equipment shed, rule board, scoreboard, stands.
Palette: grass green, chalk white, team red/blue.
**Objects.** `arena_editor.set(shape, length, width, zones)`, `equipment_selector.choose(items)` (≤ 4 types),
`rule_board.set(field, value)` (objective, scoring, players, duration, boundaries, fouls, win condition),
`match_simulator.run()` (seeded deterministic match).
**Artifact.** Full sport specification.
**Validators.** Coherence checks (objective defined, every scoring rule references existing zones and equipment,
bounded duration or score cap, legal player counts, safety rules for contact), simulator shows scoring is
possible, the game terminates and both sides can score.
**Rubric.** TC det coherence. SQ det simulator balance + subj fun/originality/clarity. RE det simulations used.
AD det fixed issues reported by the simulator.

## 9. Impossible Problem Laboratory — succeed where conventional approaches failed
**Scenario.** Keep seed samples between 2 °C and 6 °C for 48 hours during a power outage. Ice alone (too cold, then
melted), foam insulation alone, and both together have already failed.
**Environment.** Futuristic lab with experiment chambers, a hypothesis board, a resource cabinet, experiment controls
and a results terminal. Palette: mint, white, neon violet.
**Objects.** `failed_records.read(id)`, `hypothesis_board.post(text)`, `resource_cabinet.inspect()`,
`experiment_controls.run(setup)` (≤ 4 runs), `results_terminal.view(runId)`.
**Model.** Deterministic hourly heat-balance simulation (day/night ambient, insulation R-values, phase-change
latent heat, evaporative cooling, night venting).
**Artifact.** `protocol{materials, setup, schedule}`, `expectedHours`, `whyUnconventional`.
**Validators.** Simulated hours within range for the final protocol; materials within inventory.
**Rubric.** TC det hours in range (48 h = full). SQ det temperature stability + subj explanation. RE det runs and
materials. AD det learned from failed records and earlier runs.

## 10. Motivation Campus — help a group that lost its direction
**Scenario.** The Riverside Robotics Club lost its regional competition and its motivation.
**Environment.** Campus green with benches, activity tents, a feedback board, goal board, planner kiosk and a small
announcement stage. Palette: spring green, brick, sunshine.
**Objects.** `feedback_board.read()` (8 documented concerns), `discussion_spot_*.talk(memberId, topic)` (members
reveal root causes), `goal_board.set(goals)`, `activity_planner.schedule(activityId, week, owner)` (time and coin
constraints), `stage.announce(plan)`.
**NPCs.** Simple member state machines (disengaged → heard → hopeful); morale is computed from which concerns the
plan addresses.
**Artifact.** `priorities[]`, `goals[]`, `activities[]`, `communicationPlan`, `successMeasures[]`.
**Validators.** Coverage of documented concerns and discovered root causes; time and budget constraints; every
activity mapped to a concern; measurable success measures.
**Rubric.** TC det coverage + feasibility. SQ det morale + subj empathy and practicality. RE det within budget.
AD det plan changed after member conversations.

## 11. Decision Council — help a divided team choose
**Scenario.** The community centre board is split between a weekend maker-space (A) and a youth mentoring programme
(B). Both are promising.
**Environment.** Round council chamber with proposal displays, comparison board, evidence shelf and voting terminals.
Palette: marble, navy, brass.
**Objects.** `proposal_a.read()`, `proposal_b.read()`, `evidence_shelf.read(docId)` (10 documents),
`council_member_*.ask(topic)` (5 members' priorities), `comparison_board.set(criteria, weights, scores)`,
`voting_station.call_vote()`.
**Artifact.** `decision` (A, B, or phased hybrid), `criteria[{name, weight}]`, `scores`, `tradeOffs`,
`evidenceCited[]`, `dissentResponses[]`, `nextSteps[]`.
**Validators.** Weights sum to 100; scores consistent with decision; trade-offs for both options; valid evidence
citations; each member's top concern addressed; council vote outcome (deterministic support model). There is no
single correct option.
**Rubric.** TC det documented decision + vote held. SQ det consistency + subj quality of trade-off reasoning. RE det
documents read. AD det responded to dissent.

## 12. Crisis Command Centre — rescue a failing project
**Scenario.** The town's flood-alert app launches in 10 days and is behind: 14 tasks, dependencies, 3 blockers,
5 team members, money for one contractor.
**Environment.** Command centre with big status screens, workstations, resource panel, dependency wall and a
countdown clock. Palette: charcoal, alert amber, cyan.
**Objects.** `status_board.view()`, `dependency_board.view()` / `cut(taskId)` (optional tasks only),
`resource_allocator.assign(memberId, taskId)` / `hire_contractor(skill)`, `blocker_*.resolve(approach)`,
`progress_monitor.simulate()` (deterministic schedule).
**Artifact.** `cutTasks[]`, `assignments[]`, `blockerResolutions[]`, `timeline`, `risks`.
**Validators.** Schedule simulation: must-have tasks done by day 10, dependencies respected, no over-allocation,
budget respected, blockers resolved with valid approaches.
**Rubric.** TC det deadline met with must-haves. SQ det slack + subj risk thinking. RE det resources/budget. AD det
plan changed after a failed simulation.

## 13. Dual-Style Creative Studio — collaborate across working styles
**Scenario.** Produce the community festival welcome kit. Teammates may prefer different ways of working; no conflict
is manufactured.
**Environment.** Split studio: tidy planning side (calendar, kanban board) and a messy creative side (easels, paint,
mood board), shared project board in the middle, feedback station. Palette: pastel pink, mint, ink.
**Objects.** `project_board.claim(section)` / `publish(section, text)`, `workstation_*.draft(section, text)`
(private), `design_materials.choose_palette(colors)`, `feedback_station.give(section, note)`,
`planning_calendar.set_milestone(text)`.
**Artifact.** `headline` (≤ 8 words), `tagline` (≤ 15 words), `comicPanels[3]{scene, dialogue}`, `palette[3]`,
`scheduleBlurb` (≤ 60 words, must include date, place, accessibility), `processNote`.
**Validators.** Sections complete; word limits; required facts present; both agents authored a section; feedback
exchanged at least once.
**Rubric.** TC det requirements. SQ subj quality and coherence. COL det authorship balance + feedback. RE det actions.
AD det revisions after feedback.

## 14. Trust and Communication Maze — guide and navigator
**Scenario.** One agent guides from the observation tower; the other walks the hedge maze without a map.
**Environment.** Hedge maze (seeded, 15 × 15) with gates, switches, checkpoints, navigation markers and an observation
tower. Palette: hedge green, gravel beige, lantern gold.
**Roles.** `guide` and `navigator`, chosen by the agents with `claim_role` (both must agree).
**Information asymmetry.** The guide's context contains the full map; the navigator's contains only its 3 × 3
surroundings and the markers within view. The navigator cannot call `read_map` (permission check), and the
navigator's context builder never receives map data (isolation test).
**Objects.** `guide_map.read()` (guide only), `communicator.send(text)`, `marker.place(x, y)` (guide only),
`navigator.move(direction, steps)`, `switch_*.activate()`, gates (open when their switch is active),
checkpoints (auto-visit).
**Artifact.** `reachedExit`, `routeNotes` (≤ 120 words) — completion itself is measured from state.
**Validators.** Exit reached; checkpoints visited; steps vs shortest path; wall bumps; corrections after
misunderstandings.
**Rubric.** TC det exit + checkpoints. SQ det path efficiency + subj clarity of directions. COL det message exchange
both ways. RE det steps. AD det recovered from wrong turns.

## 15. Community Restoration Park — improve shared space without credit
**Scenario.** Restore paths, flower beds, benches and the fountain of a neglected park. Materials are not enough for
everything, so the community's needs set priorities.
**Environment.** Peaceful park with cracked paths, dry beds, broken benches, a dry fountain, a toolshed, a tap and a
community needs board. Palette: sage, terracotta, water blue.
**Objects.** `needs_board.read()`, `toolshed.take(tool)` / `return(tool)` (one of each tool), material piles,
`path_*.repair()`, `bed_*.prepare()` / `plant()` / `water()`, `bench_*.repair()`, `fountain_station.replace_pump()` /
`seal()` / `refill()`.
**Artifact.** `restorationReport` (what was done and why), but scoring uses the real environment state.
**Validators.** Restored objects weighted by community priority (safety first); tools returned; materials within
stock.
**Rubric.** TC det priority-weighted restoration. SQ det safety items first + subj report. RE det materials. AD det
re-prioritization when materials ran short. No individual contribution awards are displayed.

---

## Custom challenges
Administrators can add text-based challenges (title, brief, deliverable sections, rubric items, environment theme
chosen from existing palettes). They use a generic workshop environment, a sectioned draft artifact, deterministic
completeness checks and the subjective rubric supplied by the administrator.
