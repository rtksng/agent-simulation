import type { TileLegendEntry } from '@pixel/sim-core';

/** Common tile codes used by every environment (renderers paint them with the environment's theme palette). */
export const LEGEND: Record<string, TileLegendEntry> = {
  '#': { kind: 'wall', walkable: false },
  '.': { kind: 'floor_wood', walkable: true },
  _: { kind: 'floor_tile', walkable: true },
  ':': { kind: 'floor_stone', walkable: true },
  m: { kind: 'floor_metal', walkable: true },
  c: { kind: 'carpet', walkable: true },
  r: { kind: 'rug', walkable: true },
  ',': { kind: 'grass', walkable: true },
  '=': { kind: 'path', walkable: true },
  d: { kind: 'dirt', walkable: true },
  s: { kind: 'sand', walkable: true },
  g: { kind: 'gravel', walkable: true },
  p: { kind: 'stage', walkable: true },
  b: { kind: 'bridge', walkable: true },
  '~': { kind: 'water', walkable: false },
  h: { kind: 'hedge', walkable: false },
  '*': { kind: 'flowers', walkable: false },
  ' ': { kind: 'void', walkable: false },
};

/**
 * Prop kinds the renderer knows how to paint. Challenge environments should use these; unknown kinds fall back to a
 * generic labelled crate.
 */
export const PROP_KINDS = [
  // furniture & decor
  'sofa', 'armchair', 'chair', 'table', 'round_table', 'desk', 'desk_computer', 'bookshelf', 'cabinet', 'filing_cabinet',
  'counter', 'bench', 'plant', 'tall_plant', 'tree', 'bush', 'flowerbed', 'lamp', 'floor_lamp', 'lamp_post', 'window',
  'painting', 'clock', 'fireplace', 'whiteboard', 'corkboard', 'chalkboard', 'screen', 'tv', 'computer', 'terminal',
  'machine', 'crate', 'barrel', 'toolbox', 'workbench', 'shelf', 'pegboard', 'easel', 'paint_table', 'mood_board',
  'kanban', 'calendar', 'podium', 'microphone', 'curtain', 'spotlight', 'audience_seat', 'crystal', 'pedestal', 'tablet',
  'symbol_panel', 'stone_block', 'sealed_door', 'lock', 'fountain', 'statue', 'portal', 'scoreboard', 'banner', 'arcade',
  'pingpong_table', 'beanbag', 'coffee_machine', 'vending_machine', 'cooler', 'notice_board', 'sign', 'npc', 'document',
  // challenge-specific
  'cart_broken', 'parts_shelf', 'test_station', 'countdown_clock', 'evidence_board', 'case_files', 'lab_chamber',
  'lab_bench', 'resource_cabinet', 'hedge_gate', 'switch', 'tower', 'checkpoint', 'marker', 'shed', 'material_pile',
  'tap', 'path_crack', 'broken_bench', 'dry_fountain', 'field_lines', 'goal', 'cone', 'stands', 'equipment_rack',
  'household_item', 'status_board', 'dependency_wall', 'resource_panel', 'voting_terminal', 'proposal_display',
  'council_table', 'feedback_board', 'goal_board', 'planner_kiosk', 'activity_tent', 'reading_table', 'study_desk',
  'globe', 'stage_steps',
] as const;
export type PropKind = (typeof PROP_KINDS)[number];
