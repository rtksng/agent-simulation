/** Smooth vector "cute" character renderer (browser-safe; Canvas 2D paths, no pixels). */
export { CUTE_FRAME, drawCuteCharacter, drawCutePortrait, renderCuteAnimation } from './character';
export { CUTE_ANIMATIONS, cutePose } from './pose';
export { cutePalette, type CutePalette, type CuteTone } from './palette';
export type {
  CuteAnimationSpec,
  CuteCtx,
  CuteDirection,
  CuteFrameSpec,
  CuteGradient,
  CutePose,
  CuteView,
  CuteEyes,
  CuteMouth,
} from './types';
