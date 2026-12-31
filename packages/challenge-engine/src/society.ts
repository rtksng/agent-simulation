import { MapBuilder, type EnvironmentDefinition, type PropPlacement, type ZoneDefinition } from '@pixel/sim-core';
import { SOCIETY_ENVIRONMENT_ID } from '@pixel/shared';
import { LEGEND } from './tiles';

/**
 * The central social world (spec §7): workstations, plaza, meeting rooms, cafeteria, library, creative studio,
 * community garden, recreation area, announcement board, tournament hall, challenge portals and spectator lounge.
 */

const W = 56;
const H = 36;

function buildTiles(): string[] {
  const b = new MapBuilder(W, H, ',');
  b.border('h');
  // Outdoor paths: two east-west avenues and a north-south spine.
  b.rect(1, 12, W - 2, 2, '=');
  b.rect(1, 24, W - 2, 2, '=');
  b.rect(26, 1, 3, H - 2, '=');
  // North row of buildings.
  b.room(1, 1, 16, 11, '.', '#', [[8, 11]]); // workstations
  b.room(18, 1, 8, 11, 'r', '#', [[21, 11]]); // meeting room A
  b.room(29, 1, 8, 11, 'r', '#', [[32, 11]]); // meeting room B
  b.room(38, 1, 17, 11, 'c', '#', [[46, 11]]); // library
  // Middle: cafeteria, plaza, creative studio.
  b.room(1, 14, 14, 10, '_', '#', [[7, 14], [14, 18]]); // cafeteria
  b.rect(16, 14, 23, 10, ':'); // plaza paving
  b.rect(16, 14, 23, 1, '='); // plaza north edge path
  b.room(40, 14, 15, 10, '.', '#', [[40, 18], [47, 14]]); // creative studio
  // South: garden, recreation, tournament hall, spectator lounge.
  b.rect(1, 26, 16, 9, ',');
  b.rect(2, 27, 14, 1, 'd');
  b.rect(2, 33, 14, 1, 'd');
  b.rect(18, 26, 13, 9, 'g'); // recreation court
  b.room(32, 26, 14, 9, 'm', '#', [[38, 26]]); // tournament hall
  b.room(47, 26, 8, 9, 'c', '#', [[50, 26]]); // spectator lounge
  return b.rows();
}

const zones: ZoneDefinition[] = [
  { id: 'workstations', label: 'Workstations', rect: { x: 1, y: 1, w: 16, h: 11 }, kind: 'location' },
  { id: 'meeting_room_a', label: 'Meeting Room A', rect: { x: 18, y: 1, w: 8, h: 11 }, kind: 'location' },
  { id: 'meeting_room_b', label: 'Meeting Room B', rect: { x: 29, y: 1, w: 8, h: 11 }, kind: 'location' },
  { id: 'library', label: 'Library', rect: { x: 38, y: 1, w: 17, h: 11 }, kind: 'location' },
  { id: 'cafeteria', label: 'Cafeteria', rect: { x: 1, y: 14, w: 14, h: 10 }, kind: 'location' },
  { id: 'plaza', label: 'Social Plaza', rect: { x: 16, y: 14, w: 23, h: 10 }, kind: 'location' },
  { id: 'announcement_board', label: 'Challenge Board', rect: { x: 23, y: 15, w: 9, h: 2 }, kind: 'location' },
  { id: 'creative_studio', label: 'Creative Studio', rect: { x: 40, y: 14, w: 15, h: 10 }, kind: 'location' },
  { id: 'community_garden', label: 'Community Garden', rect: { x: 1, y: 26, w: 16, h: 9 }, kind: 'location' },
  { id: 'recreation_area', label: 'Recreation Area', rect: { x: 18, y: 26, w: 13, h: 9 }, kind: 'location' },
  { id: 'tournament_hall', label: 'Tournament Hall', rect: { x: 32, y: 26, w: 14, h: 9 }, kind: 'location' },
  { id: 'challenge_portals', label: 'Challenge Portals', rect: { x: 33, y: 31, w: 12, h: 3 }, kind: 'location' },
  { id: 'spectator_lounge', label: 'Spectator Lounge', rect: { x: 47, y: 26, w: 8, h: 9 }, kind: 'location' },
];

function props(): PropPlacement[] {
  const p: PropPlacement[] = [];
  const add = (prop: PropPlacement) => p.push(prop);
  // Workstations: 14 individual desks (two rows of seven).
  for (let i = 0; i < 14; i++) {
    const row = i < 7 ? 0 : 1;
    const col = i % 7;
    add({ id: `workstation_${i + 1}`, kind: 'desk_computer', x: 2 + col * 2, y: 3 + row * 4, w: 1, h: 1, blocking: true, label: `Desk ${i + 1}`, animation: 'screen' });
  }
  add({ id: 'ws_plant_1', kind: 'tall_plant', x: 15, y: 2, w: 1, h: 1, blocking: true, animation: 'sway' });
  add({ id: 'ws_plant_2', kind: 'plant', x: 2, y: 10, w: 1, h: 1, blocking: true, animation: 'sway' });
  add({ id: 'ws_cooler', kind: 'coffee_machine', x: 15, y: 10, w: 1, h: 1, blocking: true, animation: 'glow' });
  // Meeting rooms.
  for (const [id, x] of [
    ['a', 18],
    ['b', 29],
  ] as const) {
    add({ id: `meeting_table_${id}`, kind: 'table', x: x + 2, y: 4, w: 4, h: 2, blocking: true, label: `Meeting Room ${id.toUpperCase()}` });
    add({ id: `meeting_board_${id}`, kind: 'whiteboard', x: x + 2, y: 1, w: 4, h: 1, blocking: true });
    add({ id: `meeting_plant_${id}`, kind: 'plant', x: x + 1, y: 9, w: 1, h: 1, blocking: true, animation: 'sway' });
  }
  // Library.
  for (let i = 0; i < 6; i++) add({ id: `lib_shelf_${i}`, kind: 'bookshelf', x: 40 + i * 2 + (i >= 3 ? 2 : 0), y: 1, w: 2, h: 1, blocking: true });
  add({ id: 'lib_table_1', kind: 'reading_table', x: 41, y: 5, w: 3, h: 2, blocking: true });
  add({ id: 'lib_table_2', kind: 'reading_table', x: 48, y: 5, w: 3, h: 2, blocking: true });
  add({ id: 'lib_lamp_1', kind: 'floor_lamp', x: 39, y: 9, w: 1, h: 1, blocking: true, animation: 'flicker' });
  add({ id: 'lib_globe', kind: 'globe', x: 53, y: 9, w: 1, h: 1, blocking: true, animation: 'spin' });
  // Cafeteria.
  add({ id: 'cafe_counter', kind: 'counter', x: 2, y: 15, w: 5, h: 1, blocking: true, label: 'Café counter' });
  add({ id: 'cafe_coffee', kind: 'coffee_machine', x: 9, y: 15, w: 1, h: 1, blocking: true, animation: 'glow' });
  for (const [i, x, y] of [
    [1, 3, 18],
    [2, 8, 18],
    [3, 3, 21],
    [4, 8, 21],
  ] as const)
    add({ id: `cafe_table_${i}`, kind: 'round_table', x, y, w: 2, h: 1, blocking: true });
  add({ id: 'cafe_plant', kind: 'tall_plant', x: 12, y: 22, w: 1, h: 1, blocking: true, animation: 'sway' });
  // Plaza.
  add({ id: 'announcement_board', kind: 'notice_board', x: 24, y: 14, w: 7, h: 1, blocking: true, objectId: 'announcement_board', label: 'Challenge Board' });
  add({ id: 'plaza_fountain', kind: 'fountain', x: 26, y: 18, w: 3, h: 3, blocking: true, animation: 'water' });
  add({ id: 'plaza_bench_1', kind: 'bench', x: 19, y: 18, w: 2, h: 1, blocking: true });
  add({ id: 'plaza_bench_2', kind: 'bench', x: 34, y: 18, w: 2, h: 1, blocking: true });
  add({ id: 'plaza_bench_3', kind: 'bench', x: 19, y: 22, w: 2, h: 1, blocking: true });
  add({ id: 'plaza_bench_4', kind: 'bench', x: 34, y: 22, w: 2, h: 1, blocking: true });
  add({ id: 'plaza_tree_1', kind: 'tree', x: 17, y: 16, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above' });
  add({ id: 'plaza_tree_2', kind: 'tree', x: 37, y: 16, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above' });
  add({ id: 'plaza_lamp_1', kind: 'lamp_post', x: 22, y: 20, w: 1, h: 1, blocking: true, animation: 'flicker' });
  add({ id: 'plaza_lamp_2', kind: 'lamp_post', x: 32, y: 20, w: 1, h: 1, blocking: true, animation: 'flicker' });
  // Creative studio.
  add({ id: 'studio_easel_1', kind: 'easel', x: 42, y: 16, w: 1, h: 1, blocking: true });
  add({ id: 'studio_easel_2', kind: 'easel', x: 45, y: 16, w: 1, h: 1, blocking: true });
  add({ id: 'studio_paint', kind: 'paint_table', x: 49, y: 16, w: 3, h: 1, blocking: true });
  add({ id: 'studio_mood', kind: 'mood_board', x: 50, y: 14, w: 4, h: 1, blocking: true });
  add({ id: 'studio_sofa', kind: 'sofa', x: 48, y: 21, w: 3, h: 1, blocking: true });
  add({ id: 'studio_plant', kind: 'tall_plant', x: 53, y: 22, w: 1, h: 1, blocking: true, animation: 'sway' });
  // Community garden.
  for (const [i, x, y] of [
    [1, 2, 29],
    [2, 7, 29],
    [3, 12, 29],
  ] as const)
    add({ id: `garden_bed_${i}`, kind: 'flowerbed', x, y, w: 3, h: 2, blocking: true, animation: 'sway' });
  add({ id: 'garden_tree', kind: 'tree', x: 15, y: 31, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above' });
  add({ id: 'garden_bench', kind: 'bench', x: 6, y: 32, w: 2, h: 1, blocking: true });
  // Recreation.
  add({ id: 'rec_pingpong', kind: 'pingpong_table', x: 20, y: 28, w: 3, h: 2, blocking: true });
  add({ id: 'rec_arcade_1', kind: 'arcade', x: 26, y: 27, w: 1, h: 1, blocking: true, animation: 'screen' });
  add({ id: 'rec_arcade_2', kind: 'arcade', x: 28, y: 27, w: 1, h: 1, blocking: true, animation: 'screen' });
  add({ id: 'rec_beanbag_1', kind: 'beanbag', x: 20, y: 32, w: 1, h: 1, blocking: true });
  add({ id: 'rec_beanbag_2', kind: 'beanbag', x: 23, y: 32, w: 1, h: 1, blocking: true });
  // Tournament hall + portals.
  add({ id: 'hall_scoreboard', kind: 'scoreboard', x: 40, y: 27, w: 5, h: 1, blocking: true, animation: 'screen', label: 'Tournament scoreboard' });
  add({ id: 'hall_banner_1', kind: 'banner', x: 34, y: 27, w: 1, h: 1, blocking: true });
  add({ id: 'hall_banner_2', kind: 'banner', x: 36, y: 27, w: 1, h: 1, blocking: true });
  for (let i = 0; i < 7; i++) add({ id: `portal_${i + 1}`, kind: 'portal', x: 33 + i * 2, y: 32, w: 1, h: 1, blocking: false, animation: 'glow', label: `Portal ${i + 1}` });
  // Spectator lounge.
  add({ id: 'lounge_tv', kind: 'tv', x: 51, y: 27, w: 3, h: 1, blocking: true, animation: 'screen', label: 'Live challenge feed' });
  add({ id: 'lounge_sofa_1', kind: 'sofa', x: 48, y: 30, w: 3, h: 1, blocking: true });
  add({ id: 'lounge_sofa_2', kind: 'sofa', x: 48, y: 32, w: 3, h: 1, blocking: true });
  add({ id: 'lounge_plant', kind: 'tall_plant', x: 53, y: 33, w: 1, h: 1, blocking: true, animation: 'sway' });
  return p;
}

export const SOCIETY_ENVIRONMENT: EnvironmentDefinition = {
  id: SOCIETY_ENVIRONMENT_ID,
  name: 'Pixel Society',
  theme: 'society',
  width: W,
  height: H,
  tiles: buildTiles(),
  legend: LEGEND,
  zones,
  props: props(),
  spawnPoints: [
    { x: 18, y: 17 },
    { x: 20, y: 20 },
    { x: 23, y: 19 },
    { x: 24, y: 22 },
    { x: 30, y: 17 },
    { x: 31, y: 21 },
    { x: 33, y: 16 },
    { x: 36, y: 20 },
    { x: 17, y: 21 },
    { x: 22, y: 17 },
    { x: 30, y: 23 },
    { x: 33, y: 23 },
    { x: 37, y: 22 },
    { x: 25, y: 22 },
  ],
  ambience: { particles: 'leaves', lighting: 'day' },
};

/** Seat in front of each agent's personal desk (agent index 0–13). */
export function workstationSeat(index: number): { x: number; y: number } {
  const i = index % 14;
  const row = i < 7 ? 0 : 1;
  const col = i % 7;
  return { x: 2 + col * 2, y: 4 + row * 4 };
}

export const SPECTATOR_SEATS = [
  { x: 48, y: 29 },
  { x: 49, y: 29 },
  { x: 50, y: 29 },
  { x: 48, y: 31 },
  { x: 49, y: 31 },
  { x: 50, y: 31 },
  { x: 51, y: 29 },
  { x: 51, y: 31 },
  { x: 48, y: 33 },
  { x: 49, y: 33 },
  { x: 50, y: 33 },
  { x: 52, y: 30 },
];
