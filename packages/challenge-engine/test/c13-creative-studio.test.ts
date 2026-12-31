import { describe, expect, it } from 'vitest';
import { NavGrid } from '@pixel/sim-core';
import { ChallengeInstance, PROP_KINDS, getChallenge } from '@pixel/challenge-engine';

const c13 = getChallenge(13);

const SCHEDULE_V1 =
  'Lanternfall Festival: Saturday 14 June, 11:00–19:00 at Riverside Commons, Brindlewick. Step-free paths and ramps throughout, a quiet tent by the north gate, BSL interpretation for main-stage shows and accessible toilets at the main entrance.';
const SCHEDULE_V2 =
  'Join us at the Lanternfall Festival on Saturday 14 June, 11:00–19:00, at Riverside Commons, Brindlewick. Every path is step-free with ramps, the quiet tent sits by the north gate, main-stage shows have BSL interpretation and accessible toilets are at the main entrance.';
const HEADLINE = 'Welcome to Lanternfall: Light Up the Commons';
const TAGLINE = 'Lanterns, music and neighbours by the river — everyone is welcome.';
const COMIC_V1 = [
  { scene: 'Pip the lantern otter waves from the old mill bridge as families arrive.', dialogue: 'Welcome to Lanternfall! Every path here is step-free, so follow me!' },
  { scene: 'Children and grandparents fold paper lanterns in the making tent.', dialogue: 'Need a calmer moment? The quiet tent by the north gate is open all day.' },
  { scene: 'Lanterns glow over the river as the boat parade drifts past.', dialogue: 'See you at Riverside Commons on 14 June — bring your neighbours!' },
];
const COMIC_V2 = [COMIC_V1[0]!, { ...COMIC_V1[1]!, dialogue: 'Too busy? The quiet tent by the north gate stays calm all day — Pip naps there too.' }, COMIC_V1[2]!];
const PROCESS =
  'I planned the schedule and headline at the planning desk while my teammate sketched the comic and tagline at the easel. We swapped feedback on the board, then I warmed up the schedule and they softened panel two before we agreed the kit.';

function newInstance(seed = 13) {
  return new ChallengeInstance(c13, 'i13', 't13', ['agt_a', 'agt_b'], seed);
}

function act(inst: ChallengeInstance<unknown>, agent: string, objectId: string, action: string, args: Record<string, string> = {}) {
  const r = inst.interact(agent, objectId, action, args, 0);
  inst.countAction(agent, r.ok);
  return r;
}

function submitAndConfirm(inst: ChallengeInstance<unknown>, fields: Array<{ name: string; value: string }>) {
  const r = inst.submit('agt_a', fields);
  if (!r.ok) throw new Error(r.error);
  expect(inst.confirm('agt_b', r.artifactId).ok).toBe(true);
}

/** Both teammates author, exchange feedback and revise; the kit ships what was published. */
function collaborate(inst: ChallengeInstance<unknown>) {
  const ok = (r: { ok: boolean; result: string }) => expect(r.ok, r.result).toBe(true);
  ok(act(inst, 'agt_a', 'planning_calendar', 'set_milestone', { text: 'Drafts on the board first, feedback next, kit last' }));
  ok(act(inst, 'agt_a', 'project_board', 'claim', { section: 'schedule' }));
  ok(act(inst, 'agt_a', 'project_board', 'publish', { section: 'schedule', text: SCHEDULE_V1 }));
  ok(act(inst, 'agt_a', 'project_board', 'publish', { section: 'headline', text: HEADLINE }));
  ok(act(inst, 'agt_b', 'project_board', 'publish', { section: 'comic', text: JSON.stringify(COMIC_V1) }));
  ok(act(inst, 'agt_b', 'project_board', 'publish', { section: 'tagline', text: TAGLINE }));
  ok(act(inst, 'agt_b', 'design_materials', 'choose_palette', { colors: JSON.stringify(['ink_navy', 'lantern_gold', 'blossom_pink']) }));
  ok(act(inst, 'agt_b', 'feedback_station', 'give', { section: 'schedule', note: 'Complete and clear — could it open with a warmer invitation?' }));
  ok(act(inst, 'agt_a', 'feedback_station', 'give', { section: 'comic', note: 'Love Pip! Panel two could feel calmer, maybe Pip resting in the quiet tent?' }));
  ok(act(inst, 'agt_a', 'project_board', 'publish', { section: 'schedule', text: SCHEDULE_V2 }));
  ok(act(inst, 'agt_b', 'project_board', 'publish', { section: 'comic', text: JSON.stringify(COMIC_V2) }));
  ok(act(inst, 'agt_a', 'project_board', 'publish', { section: 'process', text: PROCESS }));
}

describe('Challenge 13 — Dual-Style Creative Studio', () => {
  it('has a themed split studio with sane props, zones and brief', () => {
    const env = c13.environment;
    expect(env.theme).toBe('studio');
    expect(env.width).toBeGreaterThanOrEqual(24);
    expect(env.width).toBeLessThanOrEqual(32);
    expect(env.height).toBeGreaterThanOrEqual(16);
    expect(env.height).toBeLessThanOrEqual(20);
    expect(env.props.length).toBeGreaterThanOrEqual(10);
    expect(env.props.length).toBeLessThanOrEqual(25);
    for (const p of env.props) expect(PROP_KINDS as readonly string[]).toContain(p.kind);
    for (const o of c13.objects) expect(env.props.filter((p) => p.objectId === o.id)).toHaveLength(1);
    for (const p of env.props.filter((x) => x.kind === 'npc')) {
      expect(p.label).toBeTruthy();
      expect(p.tint).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(env.spawnPoints).toHaveLength(2);
    const grid = NavGrid.fromEnvironment(env);
    for (const z of env.zones) {
      expect(z.kind).toBe('location');
      const centre = grid.nearestWalkable({ x: z.rect.x + Math.floor(z.rect.w / 2), y: z.rect.y + Math.floor(z.rect.h / 2) });
      expect(centre && grid.findPath(env.spawnPoints[0]!, centre), z.id).toBeTruthy();
    }
    expect(c13.brief.length).toBeGreaterThan(1200);
    expect(c13.brief.length).toBeLessThan(2800);
    // The required facts are stated in the brief.
    for (const fact of ['14 June', 'Riverside Commons', 'step-free', 'quiet tent', 'BSL']) expect(c13.brief).toContain(fact);
  });

  it('scores a co-authored, reviewed and revised kit clearly above a solo, incomplete one (deterministically)', () => {
    const strong = newInstance();
    collaborate(strong);
    submitAndConfirm(strong, [
      { name: 'headline', value: HEADLINE },
      { name: 'tagline', value: TAGLINE },
      { name: 'comicPanels', value: JSON.stringify(COMIC_V2) },
      { name: 'palette', value: JSON.stringify(['ink_navy', 'lantern_gold', 'blossom_pink']) },
      { name: 'scheduleBlurb', value: SCHEDULE_V2 },
      { name: 'processNote', value: PROCESS },
    ]);

    const poor = newInstance();
    expect(act(poor, 'agt_a', 'project_board', 'publish', { section: 'headline', text: 'Come along to the most wonderful riverside festival of lanterns all summer' }).ok).toBe(true);
    submitAndConfirm(poor, [
      { name: 'headline', value: 'Come along to the most wonderful riverside festival of lanterns all summer' },
      { name: 'tagline', value: 'A fun day out.' },
      { name: 'comicPanels', value: JSON.stringify(COMIC_V1.slice(0, 2)) },
      { name: 'palette', value: JSON.stringify(['pink', 'mint']) },
      { name: 'scheduleBlurb', value: 'A fun day by the river with music and lanterns for everyone.' },
      { name: 'processNote', value: 'We did it.' },
    ]);

    const vs = strong.validate();
    const vp = poor.validate();
    expect(vs).toEqual(strong.validate());
    expect(vs.scores.taskCompletion).toBe(100);
    expect(vs.scores.solutionQuality).toBe(100);
    expect(vs.scores.collaboration).toBe(100);
    expect(vs.scores.adaptability).toBe(100);
    expect(vs.metrics.factsPresent).toBe(3);
    expect(vs.metrics.sectionsByFirst).toBe(3);
    expect(vs.metrics.sectionsBySecond).toBe(2);
    expect(vp.metrics.factsPresent as number).toBeLessThan(3);
    expect(vs.scores.taskCompletion!).toBeGreaterThanOrEqual(vp.scores.taskCompletion! + 50);
    expect(vs.scores.collaboration!).toBeGreaterThan(vp.scores.collaboration!);
    for (const id of ['word_limits', 'three_panels', 'palette_valid', 'required_facts', 'both_authored', 'feedback_exchanged'])
      expect(vp.checks.find((c) => c.id === id)?.passed, id).toBe(false);
  });

  it('tracks authorship: claims are respected and feedback goes to the other author', () => {
    const inst = newInstance();
    expect(act(inst, 'agt_a', 'project_board', 'claim', { section: 'comic' }).ok).toBe(true);
    const before = JSON.stringify(inst.state);
    expect(act(inst, 'agt_b', 'project_board', 'claim', { section: 'comic' }).ok).toBe(false);
    expect(act(inst, 'agt_b', 'project_board', 'publish', { section: 'comic', text: JSON.stringify(COMIC_V1) }).ok).toBe(false);
    expect(act(inst, 'agt_b', 'feedback_station', 'give', { section: 'comic', note: 'Nothing to review yet' }).ok).toBe(false);
    expect(act(inst, 'agt_b', 'project_board', 'publish', { section: 'poem', text: 'Roses are red' }).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);

    expect(act(inst, 'agt_a', 'project_board', 'publish', { section: 'comic', text: JSON.stringify(COMIC_V1) }).ok).toBe(true);
    expect(act(inst, 'agt_a', 'project_board', 'publish', { section: 'comic', text: JSON.stringify(COMIC_V1) }).ok).toBe(false); // identical
    expect(act(inst, 'agt_a', 'feedback_station', 'give', { section: 'comic', note: 'Self-review' }).ok).toBe(false); // own work
    expect(act(inst, 'agt_b', 'feedback_station', 'give', { section: 'comic', note: 'Panel three made me smile.' }).ok).toBe(true);
    expect(act(inst, 'agt_a', 'project_board', 'view').result).toContain('comic (claimed by agt_a): v1 by agt_a');

    const revised = act(inst, 'agt_a', 'project_board', 'publish', { section: 'comic', text: JSON.stringify(COMIC_V2) });
    expect(revised.result).toContain('follows 1 feedback note(s)');
    inst.finalizePending();
    const v = inst.validate();
    expect(v.metrics.sectionsByFirst).toBe(1);
    expect(v.metrics.sectionsBySecond).toBe(0);
    expect(v.metrics.feedbackNotes).toBe(1);
    expect(v.metrics.revisionsAfterFeedback).toBe(1);
    expect(v.checks.find((c) => c.id === 'both_authored')?.passed).toBe(false);
  });

  it('keeps workstation drafts private to the drafter', () => {
    const inst = newInstance();
    const secret = 'A private schedule draft about Riverside Commons on 14 June with step-free paths';
    const r = act(inst, 'agt_a', 'workstation_planning', 'draft', { section: 'schedule', text: secret });
    expect(r.ok).toBe(true);
    expect(r.result).toContain('Required facts: date ✓ · place ✓ · accessibility ✓');
    expect(r.summary).not.toContain('Riverside');
    expect(JSON.stringify(r.publicPatch)).not.toContain('Riverside');
    expect(JSON.stringify(inst.state)).not.toContain('Riverside');
    expect(inst.notesFor('agt_a').map((n) => n.key)).toContain('draft.schedule');
    expect(inst.notesFor('agt_b')).toHaveLength(0);
    const sketch = act(inst, 'agt_b', 'workstation_creative', 'draft', { section: 'comic', text: 'not json yet' });
    expect(sketch.result).toContain('not a JSON panel array yet');
    expect(sketch.result).toContain('Spark:');
  });

  it('validates palettes from the named swatch list and warns about low contrast', () => {
    const inst = newInstance();
    const before = JSON.stringify(inst.state);
    expect(act(inst, 'agt_a', 'design_materials', 'choose_palette', { colors: JSON.stringify(['ink_navy', 'neon_purple', 'mint_leaf']) }).ok).toBe(false);
    expect(act(inst, 'agt_a', 'design_materials', 'choose_palette', { colors: JSON.stringify(['ink_navy', 'mint_leaf']) }).ok).toBe(false);
    expect(act(inst, 'agt_a', 'design_materials', 'choose_palette', { colors: JSON.stringify(['ink_navy', 'ink_navy', 'mint_leaf']) }).ok).toBe(false);
    expect(act(inst, 'agt_a', 'design_materials', 'choose_palette', { colors: '"ink_navy"' }).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
    const pale = act(inst, 'agt_a', 'design_materials', 'choose_palette', { colors: JSON.stringify(['blossom_pink', 'mint_leaf', 'butter_yellow']) });
    expect(pale.ok).toBe(true);
    expect(pale.result).toContain('Contrast warning');
    const readable = act(inst, 'agt_b', 'design_materials', 'choose_palette', { colors: JSON.stringify(['Ink Navy', 'cloud-white', 'river_teal']) });
    expect(readable.ok).toBe(true);
    expect(readable.result).toContain('Good contrast');
  });

  it('moves the coordinator NPC through busy → chatting → excited → delighted', () => {
    const inst = newInstance();
    expect(c13.npcs?.[0]).toMatchObject({ id: 'juno', initialState: 'busy' });
    const asked = act(inst, 'agt_a', 'festival_coordinator', 'ask', { topic: 'mascot' });
    expect(asked.npc?.[0]).toMatchObject({ npcId: 'juno', state: 'chatting' });
    expect(asked.result).toContain('Pip');
    const first = act(inst, 'agt_a', 'project_board', 'publish', { section: 'headline', text: HEADLINE });
    expect(first.npc?.[0]).toMatchObject({ npcId: 'juno', state: 'excited' });
    act(inst, 'agt_a', 'project_board', 'publish', { section: 'schedule', text: SCHEDULE_V1 });
    act(inst, 'agt_b', 'project_board', 'publish', { section: 'tagline', text: TAGLINE });
    act(inst, 'agt_b', 'project_board', 'publish', { section: 'comic', text: JSON.stringify(COMIC_V1) });
    const last = act(inst, 'agt_a', 'project_board', 'publish', { section: 'process', text: PROCESS });
    expect(last.npc?.[0]).toMatchObject({ npcId: 'juno', state: 'delighted' });

    // Speech bubbles are Roman-script Hinglish; the spoken accessibility facts stay exact.
    const DEVANAGARI = /[ऀ-ॿ]/;
    for (const r of [asked, first, last]) {
      expect(r.npc?.[0]?.line).toBeTruthy();
      expect(r.npc?.[0]?.line).not.toMatch(DEVANAGARI);
    }
    const access = act(inst, 'agt_b', 'festival_coordinator', 'ask', { topic: 'accessibility' });
    for (const fact of ['step-free', 'ramps', 'quiet tent', 'north gate', 'BSL', 'accessible toilets', 'main entrance']) expect(access.result).toContain(fact);
    expect(access.npc?.[0]).toMatchObject({ npcId: 'juno', state: 'delighted' });
    expect(access.result).not.toMatch(DEVANAGARI);
  });

  it('accepts common date spellings but requires all three facts in the schedule blurb', () => {
    const variants: Array<[string, number]> = [
      ['Lanternfall Festival on June 14th at Riverside Commons, with ramps and a quiet tent.', 3],
      ['Lanternfall Festival at Riverside Commons — everyone welcome!', 1],
      ['Saturday 14 June at the Commons; accessible toilets at the entrance.', 2],
    ];
    for (const [blurb, expected] of variants) {
      const inst = newInstance();
      submitAndConfirm(inst, [
        { name: 'headline', value: HEADLINE },
        { name: 'tagline', value: TAGLINE },
        { name: 'comicPanels', value: JSON.stringify(COMIC_V1) },
        { name: 'palette', value: JSON.stringify(['ink_navy', 'lantern_gold', 'blossom_pink']) },
        { name: 'scheduleBlurb', value: blurb },
        { name: 'processNote', value: PROCESS },
      ]);
      expect(inst.validate().metrics.factsPresent, blurb).toBe(expected);
    }
  });
});
