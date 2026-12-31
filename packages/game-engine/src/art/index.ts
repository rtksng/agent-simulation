/**
 * Procedural pixel-art painters for the Pixel Society world (pure TypeScript, no DOM / Phaser).
 *
 * - `paintTile(kind, theme, variant, neighbors?)` → a seamless 16×16 PixelBuffer (opaque except 'void').
 * - `paintProp(prop, theme)` → frames + pixel offsets for any prop kind (unknown kinds become a labelled crate).
 * - `THEMES` holds the 16 theme palettes; unknown theme names fall back to 'society'.
 *
 * Buffers are RGBA8 (`PixelBuffer.data`), ready to be turned into textures (e.g. `new ImageData(data, w, h)`).
 */
export { TILE_SIZE, TILE_KINDS, paintTile, tileVariantCount, tileVariantAt, tileSignature, tileFlags, type TileNeighbors } from './tiles';
export { THEMES, resolveTheme, type ThemePalette, type WallStyle } from './palette';
export { paintProp, hasPropPainter, defaultPropFootprint, defaultPropAnimation, type PropArt, type PaintPropOptions } from './props';
export type { PropLabel } from './props/kit';
