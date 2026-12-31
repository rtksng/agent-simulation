/**
 * @pixel/character-assets — browser-safe public API.
 *
 * NOTE: the Node-only PNG encoder lives in `src/node/png.ts` and is intentionally NOT exported here; Node code
 * imports it as `@pixel/character-assets/dist/node/png`.
 */
export * from './pixel';
export * from './color';
export * from './palettes';
export * from './image-ops';
export * from './composer';
export * from './descriptor-utils';
export * from './portrait';
export { poseFor, viewFor } from './sprites/poses';
export type { Pose, View, ArmPose, LegPose, EyeState, MouthState } from './sprites/types';
export * from './cute';
