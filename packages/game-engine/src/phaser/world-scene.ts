import { appearanceFromSeed, npcAppearance, seedFromString } from '@pixel/character-assets';
import type { AppearanceDescriptor, Facing } from '@pixel/shared';
import { agentPositionAt, type AgentView, type EnvironmentDefinition, type MessageView, type PropPlacement, type WorldState } from '@pixel/sim-core';
import { TILE_SIZE } from '../art';
import { CHAR_FRAME, CHAR_SCALE, CUTE_DIRECTIONAL, CharacterArt } from './characters';
import {
  LIGHTING,
  animationFor,
  bodyMotion,
  bubbleDurationMs,
  cameraBounds,
  directionFor,
  easeOutBack,
  easeOutCubic,
  fallbackSeedText,
  feetPosition,
  followEase,
  idleVariation,
  isMoving,
  nextZoomStep,
  planSmoothView,
  truncate,
} from './logic';
import { P, type PhaserNs } from './phaser-lib';
import { HD_FACTOR, dotTexture, hdKey, lightTexture, mapKey, paintMapImage, propArt, requestHd, rgbaTexture, type PropLabel } from './textures';

type Sprite = PhaserNs.GameObjects.Sprite;
type Text = PhaserNs.GameObjects.Text;
type Container = PhaserNs.GameObjects.Container;
type Graphics = PhaserNs.GameObjects.Graphics;
type Image = PhaserNs.GameObjects.Image;
type Ellipse = PhaserNs.GameObjects.Ellipse;
type Arc = PhaserNs.GameObjects.Arc;
type GameObject = PhaserNs.GameObjects.GameObject;

/** What the renderer reads: the projected world and the current simulated time. Never triggers model requests. */
export interface WorldSource {
  getState(): WorldState;
  simNow(): number;
}

export interface HoverInfo {
  kind: 'agent' | 'object' | 'npc';
  id: string;
  label: string;
  /** Pointer position in CSS pixels relative to the canvas. */
  x: number;
  y: number;
}

export interface PixelGameOptions {
  parent: HTMLElement;
  store: WorldSource;
  environmentFor(id: string): EnvironmentDefinition | null;
  /** Appearance of an agent's character (e.g. fetched for uploaded characters); null falls back to a seeded look. */
  descriptorFor?(agent: AgentView): Promise<AppearanceDescriptor | null> | AppearanceDescriptor | null;
  onSelectAgent?(agentId: string | null): void;
  onHover?(info: HoverInfo | null): void;
}

const DEPTH = { map: -1e6, above: 1e6, lighting: 1.5e6, lights: 1.6e6, particles: 1.7e6, labels: 2e6, thoughts: 2.5e6, bubbles: 3e6 };
const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif';
const LIGHT_KINDS = new Set(['lamp', 'floor_lamp', 'lamp_post', 'fireplace', 'crystal', 'tv', 'screen', 'terminal', 'desk_computer', 'arcade', 'spotlight', 'coffee_machine', 'portal', 'lab_chamber']);
/** Height above the feet where name labels and bubbles sit (world units). */
const HEAD_TOP = Math.max(30, CHAR_FRAME.footY - 4);

type BubbleTone = 'public' | 'team' | 'private' | 'npc';
const TONES: Record<BubbleTone, { bg: number; edge: number; ink: string }> = {
  public: { bg: 0xfffaf0, edge: 0xd9c9a8, ink: '#2a2540' },
  team: { bg: 0xe9f8e4, edge: 0xa9d39b, ink: '#1f3a22' },
  private: { bg: 0xeee6fb, edge: 0xc2b0e6, ink: '#33285a' },
  npc: { bg: 0xe6f3fb, edge: 0xa7cde6, ink: '#1d3346' },
};

function textStyle(size: number, color: string, resolution: number, bold = false): PhaserNs.Types.GameObjects.Text.TextStyle {
  return { fontFamily: FONT, fontSize: `${size}px`, fontStyle: bold ? 'bold' : 'normal', color, resolution };
}

class Bubble {
  readonly container: Container;
  readonly text: Text;
  readonly bornAt = performance.now();
  readonly expiresAt: number;

  constructor(scene: PhaserNs.Scene, message: string, tone: BubbleTone, resolution: number, durationMs: number) {
    const palette = TONES[tone];
    this.text = scene.add.text(0, 0, message, { ...textStyle(6.5, palette.ink, resolution), wordWrap: { width: 92, useAdvancedWrap: true }, lineSpacing: 0.5 });
    const w = Math.ceil(this.text.width) + 9;
    const h = Math.ceil(this.text.height) + 6;
    const g = scene.add.graphics();
    g.fillStyle(0x000000, 0.18);
    g.fillRoundedRect(-w / 2 + 0.8, -h - 4.2, w, h, 4.5);
    g.fillStyle(palette.edge, 1);
    g.fillRoundedRect(-w / 2 - 0.7, -h - 5.7, w + 1.4, h + 1.4, 5);
    g.fillTriangle(-3.6, -5.2, 3.6, -5.2, 0, 0.6);
    g.fillStyle(palette.bg, 1);
    g.fillRoundedRect(-w / 2, -h - 5, w, h, 4.5);
    g.fillTriangle(-2.6, -5.4, 2.6, -5.4, 0, -0.6);
    this.text.setPosition(-w / 2 + 4.5, -h - 2);
    this.container = scene.add.container(0, 0, [g, this.text]).setDepth(DEPTH.bubbles).setScale(0.6).setAlpha(0);
    this.expiresAt = this.bornAt + durationMs;
  }

  /** Pop in, then fade out. */
  tick(now: number): void {
    const age = now - this.bornAt;
    this.container.setScale(0.6 + 0.4 * easeOutBack(age / 220));
    const fadeIn = Math.min(1, age / 140);
    const fadeOut = Math.min(1, Math.max(0, (this.expiresAt - now) / 380));
    this.container.setAlpha(Math.min(fadeIn, fadeOut));
  }

  destroy(): void {
    this.container.destroy();
  }
}

class Thought {
  readonly container: Container;
  private readonly dots: Arc[];
  private readonly bornAt = performance.now();

  constructor(scene: PhaserNs.Scene) {
    const g = scene.add.graphics();
    g.fillStyle(0x000000, 0.15);
    g.fillRoundedRect(-10.2, -15.2, 21, 11, 5.5);
    g.fillStyle(0xf4efff, 1);
    g.fillRoundedRect(-11, -16, 21, 11, 5.5);
    g.fillCircle(-6, -2.5, 2);
    g.fillCircle(-8.5, 0.8, 1.2);
    this.dots = [-5.5, -0.5, 4.5].map((x) => scene.add.circle(x, -10.5, 1.5, 0x6d5fa6));
    this.container = scene.add.container(0, 0, [g, ...this.dots]).setDepth(DEPTH.thoughts).setScale(0.5).setAlpha(0);
  }

  tick(now: number): void {
    const age = now - this.bornAt;
    this.container.setScale(0.5 + 0.5 * easeOutBack(age / 240));
    this.container.setAlpha(Math.min(1, age / 160));
    this.dots.forEach((d, i) => d.setAlpha(0.35 + 0.65 * Math.max(0, Math.sin(now / 220 - i * 0.9))));
  }

  destroy(): void {
    this.container.destroy();
  }
}

interface AgentRecord {
  id: string;
  charKey: string;
  sprite: Sprite;
  shadow: Ellipse;
  label: Text;
  ring: Graphics;
  facing: Facing;
  bubble: Bubble | null;
  thought: Thought | null;
  status: string;
  variation: { startFrame: number; tempo: number; phase: number };
  rx: number;
  ry: number;
  walkPhase: number;
  turnAt: number;
  visibleSince: number | null;
  animKey: string | null;
}

interface NpcRecord {
  npcId: string;
  propId: string;
  charKey: string;
  sprite: Sprite;
  shadow: Ellipse;
  label: Text;
  bubble: Bubble | null;
  variation: { startFrame: number; tempo: number; phase: number };
  x: number;
  y: number;
  visibleSince: number | null;
}

interface PropVisual {
  a: Image;
  b: Image | null;
  keys: string[];
  frameDurationMs: number;
  phase: number;
}

/** A prop whose look follows a challenge's published feature state (gates, switches, checkpoints, exits). */
interface FeatureProp {
  img: Image;
  cx: number;
  cy: number;
  size: number;
  state: string;
  glow: Image | null;
}

const ACTIVE_FEATURE_STATES = new Set(['pressed', 'visited', 'lit', 'on', 'active', 'solved', 'unlocked', 'done']);

interface PropMarker {
  objectId: string;
  marker: Graphics;
  baseY: number;
}

interface Particle {
  img: Image;
  vx: number;
  vy: number;
  phase: number;
}

export class WorldScene extends P.Scene {
  private ready = false;
  private envId: string | null = null;
  private builtEnvId: string | null = null;
  private env: EnvironmentDefinition | null = null;
  private generation = 0;
  private mapW = 0;
  private mapH = 0;
  private envObjects: GameObject[] = [];
  private agents = new Map<string, AgentRecord>();
  private npcs = new Map<string, NpcRecord>();
  private props: PropVisual[] = [];
  private markers: PropMarker[] = [];
  private activeTargets = new Set<string>();
  private targetsSeq = -1;
  private featureProps = new Map<string, FeatureProp>();
  private featuresSeq = -1;
  private glows: Array<{ img: Image; base: number; flicker: boolean }> = [];
  private particles: Particle[] = [];
  private particleKind = 'none';
  private labelTexts: Text[] = [];
  private art!: CharacterArt;
  private descriptorRequested = new Set<string>();
  private lastMsgSeq = 0;
  private npcLines = new Map<string, string | undefined>();
  private zoomSetting = 0;
  private zoomAnim: { from: number; to: number; start: number; dur: number; fromX: number; fromY: number; toX: number; toY: number } | null = null;
  private followId: string | null = null;
  private followTarget: AgentRecord | null = null;
  private selectedId: string | null = null;
  private textResolution = 2;
  private resolutionTimer: PhaserNs.Time.TimerEvent | null = null;
  private cssPerGame = 1;
  private cssPerUnit = 1;
  private dpr = 1;
  private lastFrame = 0;
  private lastSimNow = -1;
  private resizeObserver: ResizeObserver | null = null;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private emptyText: Text | null = null;

  constructor(private readonly opts: PixelGameOptions) {
    super({ key: 'world' });
  }

  // ---- external control -------------------------------------------------------------------------------------------

  setEnvironment(id: string): void {
    this.envId = id;
    if (this.ready) this.buildEnvironment();
  }

  setFollow(id: string | null): void {
    this.followId = id;
    this.selectedId = id ?? this.selectedId;
    if (!id) this.followTarget = null;
  }

  select(id: string | null): void {
    this.selectedId = id;
  }

  setZoomSetting(z: number): void {
    this.zoomSetting = z;
    if (this.ready) this.applyView(z === 0, true);
  }

  // ---- lifecycle --------------------------------------------------------------------------------------------------

  create(): void {
    this.art = new CharacterArt(this);
    lightTexture(this);
    dotTexture(this);
    this.input.on('pointerdown', (p: PhaserNs.Input.Pointer) => {
      this.drag = { x: p.x, y: p.y, moved: false };
    });
    this.input.on('pointermove', (p: PhaserNs.Input.Pointer) => {
      if (!this.drag || !p.isDown) return;
      if (Math.abs(p.x - this.drag.x) + Math.abs(p.y - this.drag.y) > 5) this.drag.moved = true;
      if (this.drag.moved && !this.followTarget) {
        const cam = this.cameras.main;
        cam.scrollX -= (p.x - p.prevPosition.x) / cam.zoom;
        cam.scrollY -= (p.y - p.prevPosition.y) / cam.zoom;
        this.zoomAnim = null;
      }
    });
    this.input.on('pointerup', (_p: PhaserNs.Input.Pointer, over: GameObject[]) => {
      if (this.drag && !this.drag.moved && over.length === 0) {
        this.selectedId = null;
        this.opts.onSelectAgent?.(null);
      }
      this.drag = null;
    });
    this.input.on('wheel', (_p: PhaserNs.Input.Pointer, _o: GameObject[], _dx: number, dy: number) => {
      const next = nextZoomStep(this.cssPerUnit, dy < 0);
      if (Math.abs(next - this.cssPerUnit) > 0.01) {
        this.zoomSetting = next;
        this.applyView(false, true);
      }
    });
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.applyView(false, false));
      this.resizeObserver.observe(this.opts.parent);
    }
    this.events.once('destroy', () => this.resizeObserver?.disconnect());
    try {
      // A soft vignette for depth (WebGL only).
      this.cameras.main.postFX?.addVignette(0.5, 0.5, 0.95, 0.18);
    } catch {
      /* not available on the canvas renderer */
    }
    this.applyView(true, false);

    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    const loads = fonts ? Promise.all([fonts.load(`bold 8px ${FONT}`), fonts.load(`8px ${FONT}`)]).catch(() => undefined) : Promise.resolve();
    void loads.then(() => {
      this.ready = true;
      if (this.envId) this.buildEnvironment();
    });
  }

  override update(): void {
    if (!this.ready || !this.env) return;
    const state = this.opts.store.getState();
    const simNow = this.opts.store.simNow();
    const now = performance.now();
    const dt = this.lastFrame ? Math.min(100, now - this.lastFrame) : 16;
    this.lastFrame = now;
    if ((window.devicePixelRatio || 1) !== this.dpr) this.applyView(false, false);
    const frozen = simNow === this.lastSimNow;
    this.lastSimNow = simNow;
    this.art.process(5);
    this.stepZoom(now);
    this.syncAgents(state, simNow, now, dt, frozen);
    this.syncNpcs(state, now);
    this.showNewMessages(state);
    this.animateProps(now, state);
    if (state.lastSeq !== this.featuresSeq) this.applyFeatures(state);
    this.animateLights(now);
    this.animateParticles(now, dt);
    this.followCamera(dt);
  }

  // ---- environment ------------------------------------------------------------------------------------------------

  private clearEnvironment(): void {
    this.generation++;
    for (const o of this.envObjects) o.destroy();
    this.envObjects = [];
    for (const a of this.agents.values()) this.destroyAgent(a);
    this.agents.clear();
    for (const n of this.npcs.values()) {
      n.bubble?.destroy();
      n.sprite.destroy();
      n.shadow.destroy();
      n.label.destroy();
    }
    this.npcs.clear();
    this.props = [];
    this.featureProps.clear();
    this.featuresSeq = -1;
    this.markers = [];
    this.glows = [];
    this.particles = [];
    this.labelTexts = [];
    this.targetsSeq = -1;
    this.followTarget = null;
    this.emptyText?.destroy();
    this.emptyText = null;
  }

  private buildEnvironment(): void {
    if (!this.envId) return;
    const env = this.opts.environmentFor(this.envId);
    if (env && this.builtEnvId === this.envId && this.env === env) return;
    this.clearEnvironment();
    this.env = env;
    this.builtEnvId = this.envId;
    const gen = this.generation;
    if (!env) {
      this.mapW = 320;
      this.mapH = 180;
      this.emptyText = this.add.text(160, 90, 'Waiting for the world…', textStyle(10, '#e8d5a9', 3)).setOrigin(0.5);
      this.applyView(true, false);
      return;
    }
    this.mapW = env.width * TILE_SIZE;
    this.mapH = env.height * TILE_SIZE;

    // Floor and walls: show the painted map at once, then cross-fade to the smoothed HD version.
    const key = mapKey(env);
    const hk = hdKey(key);
    if (this.textures.exists(hk)) {
      this.envObjects.push(this.add.image(0, 0, hk).setOrigin(0, 0).setScale(1 / HD_FACTOR).setDepth(DEPTH.map));
    } else {
      const img = paintMapImage(env);
      const base = this.add.image(0, 0, rgbaTexture(this, key, img, false)).setOrigin(0, 0).setDepth(DEPTH.map);
      this.envObjects.push(base);
      void requestHd(this, key, img).then((k) => {
        if (gen !== this.generation) return;
        const hd = this.add.image(0, 0, k).setOrigin(0, 0).setScale(1 / HD_FACTOR).setDepth(DEPTH.map + 1).setAlpha(0);
        this.envObjects.push(hd);
        this.tweens.add({ targets: hd, alpha: 1, duration: 320, ease: 'Sine.easeOut', onComplete: () => base.setVisible(false) });
      });
    }

    for (const prop of env.props) {
      if (prop.kind === 'npc') this.addNpc(prop);
      else this.addProp(prop, env.theme, gen);
    }
    this.addLighting(env);
    this.addParticles(env);

    // Do not replay old speech when entering an environment.
    const state = this.opts.store.getState();
    this.lastMsgSeq = state.messages.length ? state.messages[state.messages.length - 1]!.seq : 0;
    this.npcLines.clear();
    const inst = state.instances[env.id];
    if (inst) for (const [id, s] of Object.entries(inst.npcs)) this.npcLines.set(id, s.line);
    this.applyView(true, false);
  }

  private addProp(prop: PropPlacement, theme: string, gen: number): void {
    const art = propArt(this, prop, theme);
    if (art.keys.length === 0) return;
    const x = prop.x * TILE_SIZE + art.offsetX;
    const y = prop.y * TILE_SIZE + art.offsetY;
    const bottom = (prop.y + prop.h) * TILE_SIZE;
    const depth = prop.layer === 'above' ? DEPTH.above + bottom : bottom;
    const a = this.add.image(x, y, art.keys[0]!).setOrigin(0, 0).setDepth(depth);
    const b = art.keys.length > 1 ? this.add.image(x, y, art.keys[1]!).setOrigin(0, 0).setDepth(depth + 0.01).setAlpha(0) : null;
    this.envObjects.push(a);
    if (b) this.envObjects.push(b);
    const visual: PropVisual = { a, b, keys: art.keys, frameDurationMs: Math.max(80, art.frameDurationMs), phase: (prop.x * 7 + prop.y * 13) * 97 };
    if (b) this.props.push(visual);
    this.featureProps.set(prop.id, { img: a, cx: prop.x * TILE_SIZE + (prop.w * TILE_SIZE) / 2, cy: prop.y * TILE_SIZE + (prop.h * TILE_SIZE) / 2, size: Math.max(prop.w, prop.h), state: '', glow: null });
    // Swap every frame to its smoothed HD version when ready.
    void Promise.all(art.images.map((img, i) => requestHd(this, art.keys[i]!, img))).then((hdKeys) => {
      if (gen !== this.generation) return;
      visual.keys = hdKeys;
      a.setTexture(hdKeys[0]!).setScale(1 / HD_FACTOR);
      b?.setTexture(hdKeys[1] ?? hdKeys[0]!).setScale(1 / HD_FACTOR);
    });
    for (const l of art.labels) this.addPropLabel(l, x, y, depth + 0.02);
    if (prop.objectId) {
      a.setInteractive({ useHandCursor: false, pixelPerfect: false });
      const hover = (p: PhaserNs.Input.Pointer) => this.opts.onHover?.({ kind: 'object', id: prop.objectId!, label: prop.label ?? prop.kind, x: p.x * this.cssPerGame, y: p.y * this.cssPerGame });
      a.on('pointerover', hover);
      a.on('pointermove', hover);
      a.on('pointerout', () => this.opts.onHover?.(null));
      const marker = this.add.graphics().setDepth(DEPTH.labels);
      marker.fillStyle(0x000000, 0.2).fillTriangle(-3.6, 0.4, 3.6, 0.4, 0, 5.6);
      marker.fillStyle(0xf2b544, 1).fillTriangle(-3.2, -0.6, 3.2, -0.6, 0, 4.4);
      marker.fillStyle(0xffe08a, 1).fillTriangle(-1.6, -0.6, 0.4, -0.6, -0.6, 1.6);
      const baseY = y - 8;
      marker.setPosition(prop.x * TILE_SIZE + (prop.w * TILE_SIZE) / 2, baseY).setVisible(false);
      this.envObjects.push(marker);
      this.markers.push({ objectId: prop.objectId, marker, baseY });
    }
    const glows = prop.animation === 'glow' || prop.animation === 'flicker' || prop.animation === 'screen' || LIGHT_KINDS.has(prop.kind);
    if (glows) {
      const lx = prop.x * TILE_SIZE + (prop.w * TILE_SIZE) / 2;
      const ly = prop.y * TILE_SIZE + Math.min(prop.h * TILE_SIZE, 12) / 2;
      const scale = Math.max(0.8, Math.min(2.4, (prop.w + prop.h) / 2.5));
      const light = this.add.image(lx, ly, 'fx:light').setBlendMode(P.BlendModes.ADD).setScale(scale).setDepth(DEPTH.lights);
      this.envObjects.push(light);
      this.glows.push({ img: light, base: 0, flicker: prop.animation === 'flicker' || prop.kind === 'fireplace' });
    }
  }

  /** Text painted on signs, boards and screens, drawn with a normal font instead of baked pixels. */
  private addPropLabel(l: PropLabel, x: number, y: number, depth: number): void {
    if (!l.text.trim()) return;
    const size = Math.max(3, Math.min(12, l.height * 0.92));
    const t = this.add.text(0, 0, l.text, textStyle(size, l.color, this.textResolution, true));
    const ox = l.align === 'left' ? 0 : l.align === 'right' ? 1 : 0.5;
    const px = x + l.x + (l.align === 'left' ? 0 : l.align === 'right' ? l.width : l.width / 2);
    t.setOrigin(ox, 0.5).setPosition(px, y + l.y + l.height / 2).setDepth(depth);
    if (t.width > l.width && l.width > 0) t.setScale(l.width / t.width);
    this.envObjects.push(t);
    this.labelTexts.push(t);
  }

  private addNpc(prop: PropPlacement): void {
    const name = prop.label ?? prop.id.replace(/^npc_/, '');
    const charKey = `npc:${name}:${prop.tint ?? ''}`;
    if (!this.art.hasDescriptor(charKey)) this.art.setDescriptor(charKey, npcAppearance(name, prop.tint));
    const feet = feetPosition({ x: prop.x, y: prop.y });
    const sprite = this.add.sprite(feet.x, feet.y, '__DEFAULT').setOrigin(CHAR_FRAME.footX / CHAR_FRAME.width, CHAR_FRAME.footY / CHAR_FRAME.height).setVisible(false).setDepth(feet.y);
    sprite.setInteractive({ hitArea: this.hitArea(), hitAreaCallback: P.Geom.Rectangle.Contains, useHandCursor: false });
    const npcId = prop.objectId ?? prop.id.replace(/^npc_/, '');
    sprite.on('pointerover', (p: PhaserNs.Input.Pointer) => this.opts.onHover?.({ kind: 'npc', id: npcId, label: name, x: p.x * this.cssPerGame, y: p.y * this.cssPerGame }));
    sprite.on('pointerout', () => this.opts.onHover?.(null));
    const shadow = this.add.ellipse(feet.x, feet.y - 0.5, 15, 4.6, 0x140f20, 0.26).setDepth(feet.y - 0.6).setVisible(false);
    const label = this.add
      .text(feet.x, feet.y - HEAD_TOP, name, { ...textStyle(6.5, '#cfe8ff', this.textResolution, true), stroke: '#141020', strokeThickness: 1.8 })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH.labels);
    this.envObjects.push(sprite, shadow, label);
    this.npcs.set(npcId, { npcId, propId: prop.id, charKey, sprite, shadow, label, bubble: null, variation: idleVariation(prop.id), x: feet.x, y: feet.y, visibleSince: null });
  }

  private addLighting(env: EnvironmentDefinition): void {
    const lighting = LIGHTING[env.ambience?.lighting ?? 'day'];
    const strength = lighting ? 0.36 : 0.14;
    for (const l of this.glows) {
      l.base = strength;
      l.img.setAlpha(strength);
    }
    if (!lighting) return;
    const overlay = this.add
      .rectangle(this.mapW / 2, this.mapH / 2, this.mapW, this.mapH, lighting.color, lighting.alpha)
      .setBlendMode(P.BlendModes.MULTIPLY)
      .setDepth(DEPTH.lighting);
    this.envObjects.push(overlay);
  }

  private addParticles(env: EnvironmentDefinition): void {
    const kind = env.ambience?.particles ?? 'none';
    this.particleKind = kind;
    if (kind === 'none') return;
    const count = Math.min(42, Math.max(10, Math.round((env.width * env.height) / 50)));
    const seed = { v: env.width * 31 + env.height * 17 };
    const rnd = () => {
      seed.v = (seed.v * 1664525 + 1013904223) >>> 0;
      return seed.v / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const x = rnd() * this.mapW;
      const y = rnd() * this.mapH;
      let img: Image;
      if (kind === 'fireflies') {
        img = this.add.image(x, y, 'fx:light').setScale(0.12).setTint(0xd8ff8a).setBlendMode(P.BlendModes.ADD);
      } else {
        const color = kind === 'leaves' ? (rnd() < 0.5 ? 0xe39a4f : 0x9cc66a) : kind === 'sparkles' ? 0xfff3b0 : kind === 'snow' ? 0xffffff : 0xfff2d6;
        img = this.add.image(x, y, 'fx:dot').setTint(color).setScale(kind === 'dust' ? 0.12 : kind === 'leaves' ? 0.24 : 0.18);
        if (kind === 'sparkles') img.setBlendMode(P.BlendModes.ADD);
      }
      img.setDepth(DEPTH.particles).setAlpha(kind === 'dust' ? 0.4 : 0.85);
      const vx = kind === 'leaves' ? 4 + rnd() * 6 : (rnd() - 0.5) * (kind === 'fireflies' ? 8 : 3);
      const vy = kind === 'leaves' ? 7 + rnd() * 6 : kind === 'snow' ? 9 + rnd() * 8 : (rnd() - 0.5) * (kind === 'fireflies' ? 8 : 2);
      this.envObjects.push(img);
      this.particles.push({ img, vx, vy, phase: rnd() * Math.PI * 2 });
    }
  }

  // ---- camera -----------------------------------------------------------------------------------------------------

  /** Size the drawing buffer to the screen (high-DPI aware) and set the camera zoom, optionally with a smooth zoom. */
  private applyView(recenter: boolean, animate: boolean): void {
    const parent = this.opts.parent;
    const cssW = parent.clientWidth || 800;
    const cssH = parent.clientHeight || 600;
    this.dpr = window.devicePixelRatio || 1;
    const plan = planSmoothView(cssW, cssH, this.dpr, this.mapW || 320, this.mapH || 180, this.zoomSetting);
    const scale = this.scale;
    if (scale.width !== plan.backingW || scale.height !== plan.backingH) {
      scale.zoom = plan.cssScale;
      scale.resize(plan.backingW, plan.backingH);
    }
    const canvas = this.game.canvas;
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    canvas.style.imageRendering = 'auto';
    scale.updateBounds();
    scale.displayScale.set(plan.backingW / cssW, plan.backingH / cssH);
    this.cssPerGame = plan.cssScale;
    this.cssPerUnit = plan.cssPerUnit;
    const cam = this.cameras.main;
    cam.setSize(plan.backingW, plan.backingH);
    const cx = cam.scrollX + cam.width / 2;
    const cy = cam.scrollY + cam.height / 2;
    if (animate && Math.abs(cam.zoom - plan.cameraZoom) > 1e-3) {
      const toX = recenter && !this.followTarget ? this.mapW / 2 : cx;
      const toY = recenter && !this.followTarget ? this.mapH / 2 : cy;
      this.zoomAnim = { from: cam.zoom, to: plan.cameraZoom, start: performance.now(), dur: 280, fromX: cx, fromY: cy, toX, toY };
    } else {
      this.zoomAnim = null;
      this.setCameraZoom(plan.cameraZoom);
      if (recenter && !this.followTarget) cam.centerOn(this.mapW / 2, this.mapH / 2);
    }
    this.scheduleTextResolution(plan.cameraZoom);
  }

  private setCameraZoom(z: number): void {
    const cam = this.cameras.main;
    cam.setZoom(z);
    const b = cameraBounds(this.scale.width, this.scale.height, z, this.mapW, this.mapH);
    cam.setBounds(b.x, b.y, b.w, b.h);
  }

  private stepZoom(now: number): void {
    const a = this.zoomAnim;
    if (!a) return;
    const k = easeOutCubic((now - a.start) / a.dur);
    this.setCameraZoom(a.from + (a.to - a.from) * k);
    if (!this.followTarget) this.cameras.main.centerOn(a.fromX + (a.toX - a.fromX) * k, a.fromY + (a.toY - a.fromY) * k);
    if (k >= 1) this.zoomAnim = null;
  }

  /** Ease the camera toward the followed agent. */
  private followCamera(dt: number): void {
    const t = this.followTarget;
    if (!t) return;
    const cam = this.cameras.main;
    const tx = t.rx - cam.width / 2;
    // Centre on the middle of the character so the name tag and bubbles stay in view.
    const ty = t.ry - HEAD_TOP * 0.6 - cam.height / 2;
    const e = followEase(dt, 6);
    cam.scrollX = Math.abs(tx - cam.scrollX) > cam.width ? tx : cam.scrollX + (tx - cam.scrollX) * e;
    cam.scrollY = Math.abs(ty - cam.scrollY) > cam.height ? ty : cam.scrollY + (ty - cam.scrollY) * e;
  }

  private scheduleTextResolution(zoom: number): void {
    const next = Math.min(4, Math.max(1, Math.ceil(zoom - 0.05)));
    if (next === this.textResolution) return;
    this.resolutionTimer?.remove(false);
    this.resolutionTimer = this.time.delayedCall(320, () => {
      this.textResolution = next;
      const texts: Text[] = [...this.labelTexts];
      for (const a of this.agents.values()) {
        texts.push(a.label);
        if (a.bubble) texts.push(a.bubble.text);
      }
      for (const n of this.npcs.values()) {
        texts.push(n.label);
        if (n.bubble) texts.push(n.bubble.text);
      }
      for (const t of texts) t.setResolution(next);
    });
  }

  // ---- characters -------------------------------------------------------------------------------------------------

  private hitArea(): PhaserNs.Geom.Rectangle {
    return new P.Geom.Rectangle((CHAR_FRAME.footX - 9) * CHAR_SCALE, (CHAR_FRAME.footY - HEAD_TOP) * CHAR_SCALE, 18 * CHAR_SCALE, HEAD_TOP * CHAR_SCALE);
  }

  private charKeyFor(agent: AgentView): string {
    return /^chr_[a-z0-9]+$/.test(agent.spriteKey) ? agent.spriteKey : `seed:${fallbackSeedText(agent)}`;
  }

  /** Make sure the character's appearance is known (uploaded characters are fetched once; others are seeded). */
  private ensureDescriptor(agent: AgentView, charKey: string): void {
    if (this.art.hasDescriptor(charKey) || this.descriptorRequested.has(charKey)) return;
    this.descriptorRequested.add(charKey);
    const seeded = () => appearanceFromSeed(seedFromString(fallbackSeedText(agent)));
    let result: Promise<AppearanceDescriptor | null> | AppearanceDescriptor | null = null;
    try {
      result = this.opts.descriptorFor?.(agent) ?? null;
    } catch {
      result = null;
    }
    void Promise.resolve(result)
      .catch(() => null)
      .then((d) => this.art.setDescriptor(charKey, d ?? seeded()));
  }

  private createAgent(agent: AgentView, simNow: number): AgentRecord {
    const start = feetPosition(agentPositionAt(agent, simNow));
    const sprite = this.add.sprite(start.x, start.y, '__DEFAULT').setOrigin(CHAR_FRAME.footX / CHAR_FRAME.width, CHAR_FRAME.footY / CHAR_FRAME.height).setVisible(false);
    sprite.setInteractive({ hitArea: this.hitArea(), hitAreaCallback: P.Geom.Rectangle.Contains, useHandCursor: true });
    sprite.on('pointerup', () => {
      if (this.drag?.moved) return;
      this.selectedId = agent.agentId;
      this.opts.onSelectAgent?.(agent.agentId);
    });
    sprite.on('pointerover', (p: PhaserNs.Input.Pointer) => this.opts.onHover?.({ kind: 'agent', id: agent.agentId, label: agent.displayName, x: p.x * this.cssPerGame, y: p.y * this.cssPerGame }));
    sprite.on('pointerout', () => this.opts.onHover?.(null));
    const shadow = this.add.ellipse(start.x, start.y, 15, 4.6, 0x140f20, 0.26).setVisible(false);
    const label = this.add
      .text(start.x, start.y - HEAD_TOP, agent.displayName, { ...textStyle(6.5, '#fff8ea', this.textResolution, true), stroke: '#141020', strokeThickness: 1.8 })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH.labels);
    const ring = this.add.graphics();
    ring.lineStyle(1.3, 0xf2b544, 1).strokeEllipse(0, 0, 20, 7.5);
    ring.setVisible(false);
    return {
      id: agent.agentId,
      charKey: this.charKeyFor(agent),
      sprite,
      shadow,
      label,
      ring,
      facing: agent.facing,
      bubble: null,
      thought: null,
      status: '',
      variation: idleVariation(agent.agentId),
      rx: start.x,
      ry: start.y,
      walkPhase: 0,
      turnAt: -1e9,
      visibleSince: null,
      animKey: null,
    };
  }

  private destroyAgent(rec: AgentRecord): void {
    if (this.followTarget === rec) this.followTarget = null;
    rec.sprite.destroy();
    rec.shadow.destroy();
    rec.label.destroy();
    rec.ring.destroy();
    rec.bubble?.destroy();
    rec.thought?.destroy();
  }

  /** Play an animation when its frames are ready (falls back to idle while a new animation is drawn). */
  private playFor(sprite: Sprite, charKey: string, anim: string, facing: Facing, startFrame: number, current: string | null): string | null {
    let use = anim;
    if (!this.art.ready(charKey, use, facing)) {
      // While a new animation or direction is drawn, keep the current one, else idle facing the same way.
      if (current && this.anims.exists(current)) return current;
      use = 'idle';
      if (!this.art.ready(charKey, use, facing)) return current;
    }
    const key = this.art.animKey(charKey, use, facing);
    if (current === key || !this.anims.exists(key)) return current;
    sprite.play({ key, startFrame: startFrame % Math.max(1, this.art.frameCount(use)) });
    return key;
  }

  private syncAgents(state: WorldState, simNow: number, now: number, dt: number, frozen: boolean): void {
    const envId = this.env!.id;
    const walkTempo = Math.max(1, Math.min(2.5, state.speed || 1));
    for (const [id, rec] of this.agents) {
      const a = state.agents[id];
      if (!a || a.environmentId !== envId) {
        this.destroyAgent(rec);
        this.agents.delete(id);
      }
    }
    for (const a of Object.values(state.agents)) {
      if (a.environmentId !== envId) continue;
      let rec = this.agents.get(a.agentId);
      if (!rec) {
        rec = this.createAgent(a, simNow);
        this.agents.set(a.agentId, rec);
      }
      this.ensureDescriptor(a, rec.charKey);

      // Smooth position: ease toward the simulated path so starts, stops and corners feel natural.
      const target = feetPosition(agentPositionAt(a, simNow));
      const dx = target.x - rec.rx;
      const dy = target.y - rec.ry;
      const d2 = dx * dx + dy * dy;
      if (d2 > 48 * 48) {
        rec.rx = target.x;
        rec.ry = target.y;
      } else {
        const e = followEase(dt, 16);
        rec.rx += dx * e;
        rec.ry += dy * e;
      }
      const pathMoving = isMoving(a, simNow);
      const moving = pathMoving || d2 > 0.12;
      let facing: Facing = a.facing;
      if (pathMoving) {
        const cur = agentPositionAt(a, simNow);
        const ahead = agentPositionAt(a, simNow + 120);
        facing = directionFor(ahead.x - cur.x, ahead.y - cur.y, rec.facing);
      } else if (d2 > 0.12) {
        facing = directionFor(dx, dy, rec.facing);
      }
      if (facing !== rec.facing) {
        rec.facing = facing;
        rec.turnAt = now;
      }

      const { anim } = animationFor(a, moving, rec.facing, CUTE_DIRECTIONAL);
      const running = anim === 'run';
      const played = this.playFor(rec.sprite, rec.charKey, anim, rec.facing, moving ? 0 : rec.variation.startFrame, rec.animKey);
      if (played !== rec.animKey) {
        rec.animKey = played;
        if (played && rec.visibleSince === null) {
          rec.visibleSince = now;
          rec.sprite.setVisible(true);
          rec.shadow.setVisible(true);
        }
      }
      if (rec.animKey) {
        rec.sprite.anims.timeScale = moving ? walkTempo : rec.variation.tempo;
        if (moving && frozen) rec.sprite.anims.pause();
        else if (rec.sprite.anims.isPaused) rec.sprite.anims.resume();
        // Warm up the walking cycle so the first steps never fall back to idle.
        if (!moving) this.art.ready(rec.charKey, 'walk', rec.facing);
      }

      // Procedural life: bounce and squash while walking, breathing while standing, a little squash when turning.
      if (moving && !frozen) rec.walkPhase += (dt / this.art.cycleMs(running ? 'run' : 'walk')) * walkTempo;
      const m = bodyMotion({ moving, running, walkPhase: rec.walkPhase, t: now, phase: rec.variation.phase });
      const turn = 1 - 0.12 * (1 - easeOutCubic((now - rec.turnAt) / 190));
      const fade = rec.visibleSince === null ? 0 : easeOutCubic((now - rec.visibleSince) / 300);
      const base = 1 / CHAR_SCALE;
      rec.sprite
        .setPosition(rec.rx, rec.ry + m.dy)
        .setScale(base * m.sx * turn, base * m.sy)
        .setDepth(rec.ry)
        .setAlpha((a.status === 'eliminated' ? 0.7 : 1) * fade);
      rec.shadow
        .setPosition(rec.rx, rec.ry - 0.4)
        .setScale(1 + m.dy * 0.06, 1 + m.dy * 0.06)
        .setDepth(rec.ry - 0.6)
        .setAlpha(fade);
      const headY = rec.ry - HEAD_TOP + m.dy * 0.6;
      rec.label.setPosition(rec.rx, headY - 1).setAlpha(Math.max(0.4, fade));
      if (rec.status !== a.status) {
        rec.status = a.status;
        rec.label.setColor(a.status === 'eliminated' ? '#b3acc6' : a.status === 'winner' ? '#ffd166' : '#fff8ea');
        rec.label.setText(a.status === 'winner' ? `★ ${a.displayName}` : a.displayName);
      }
      const selected = this.selectedId === a.agentId;
      rec.ring.setVisible(selected).setPosition(rec.rx, rec.ry - 0.4).setDepth(rec.ry - 0.5);
      if (selected) rec.ring.setAlpha(0.6 + 0.4 * Math.sin(now / 240));

      const deciding = a.decision?.state === 'deciding';
      if (deciding && !rec.thought) rec.thought = new Thought(this);
      if (!deciding && rec.thought) {
        rec.thought.destroy();
        rec.thought = null;
      }
      if (rec.thought) {
        rec.thought.tick(now);
        rec.thought.container.setPosition(rec.rx + 11, headY + 3 + Math.sin(now / 420) * 0.8);
      }
      if (rec.bubble) {
        if (now > rec.bubble.expiresAt) {
          rec.bubble.destroy();
          rec.bubble = null;
        } else {
          rec.bubble.tick(now);
          rec.bubble.container.setPosition(rec.rx, headY - 8).setDepth(DEPTH.bubbles + rec.ry);
        }
      }
    }
    const target = this.followId ? this.agents.get(this.followId) ?? null : null;
    this.followTarget = target && target.visibleSince !== null ? target : null;
  }

  private syncNpcs(state: WorldState, now: number): void {
    for (const n of this.npcs.values()) {
      const played = this.playFor(n.sprite, n.charKey, 'idle', 'down', n.variation.startFrame, n.sprite.anims.currentAnim?.key ?? null);
      if (played && n.visibleSince === null) {
        n.visibleSince = now;
        n.sprite.setVisible(true);
        n.shadow.setVisible(true);
        n.sprite.anims.timeScale = n.variation.tempo;
      }
      const fade = n.visibleSince === null ? 0 : easeOutCubic((now - n.visibleSince) / 300);
      const m = bodyMotion({ moving: false, running: false, walkPhase: 0, t: now, phase: n.variation.phase });
      n.sprite.setScale(m.sx / CHAR_SCALE, m.sy / CHAR_SCALE).setAlpha(fade);
      n.shadow.setAlpha(fade);
      if (n.bubble) {
        if (now > n.bubble.expiresAt) {
          n.bubble.destroy();
          n.bubble = null;
        } else {
          n.bubble.tick(now);
          n.bubble.container.setPosition(n.x, n.y - HEAD_TOP - 8);
        }
      }
    }
    const inst = state.instances[this.env!.id];
    if (!inst) return;
    for (const [npcId, s] of Object.entries(inst.npcs)) {
      const prev = this.npcLines.get(npcId);
      this.npcLines.set(npcId, s.line);
      if (!s.line || s.line === prev) continue;
      const rec = this.npcs.get(npcId) ?? [...this.npcs.values()].find((n) => n.propId === `npc_${npcId}`);
      if (!rec) continue;
      rec.bubble?.destroy();
      const text = truncate(s.line, 90);
      rec.bubble = new Bubble(this, text, 'npc', this.textResolution, bubbleDurationMs(text));
      rec.bubble.container.setPosition(rec.x, rec.y - HEAD_TOP - 8);
    }
  }

  private showNewMessages(state: WorldState): void {
    if (state.lastSeq < this.lastMsgSeq) this.lastMsgSeq = state.lastSeq; // replay seeked backwards
    const msgs = state.messages;
    const fresh: MessageView[] = [];
    for (let i = msgs.length - 1; i >= 0 && msgs[i]!.seq > this.lastMsgSeq; i--) fresh.push(msgs[i]!);
    if (fresh.length === 0) return;
    this.lastMsgSeq = msgs[msgs.length - 1]!.seq;
    const shown = new Set<string>();
    for (const m of fresh) {
      if (m.environmentId !== this.env!.id || m.channel === 'announcement' || shown.has(m.from)) continue;
      const rec = this.agents.get(m.from);
      if (!rec) continue;
      shown.add(m.from);
      const hidden = !m.text || m.text === '[private]';
      const text = hidden ? '(speaking privately)' : truncate(m.text, 110);
      const tone: BubbleTone = m.channel === 'private' ? 'private' : m.channel === 'team' ? 'team' : 'public';
      rec.bubble?.destroy();
      rec.bubble = new Bubble(this, text, tone, this.textResolution, bubbleDurationMs(text));
      rec.bubble.container.setPosition(rec.rx, rec.ry - HEAD_TOP - 8);
    }
  }

  // ---- ambient animation ------------------------------------------------------------------------------------------

  private animateProps(now: number, state: WorldState): void {
    // Animated props cross-fade between consecutive frames, so sways and flickers look continuous.
    for (const p of this.props) {
      const n = p.keys.length;
      const t = (now + p.phase) / p.frameDurationMs;
      const i = Math.floor(t) % n;
      const frac = t - Math.floor(t);
      const ka = p.keys[i]!;
      const kb = p.keys[(i + 1) % n]!;
      if (p.a.texture.key !== ka) p.a.setTexture(ka);
      if (p.b) {
        if (p.b.texture.key !== kb) p.b.setTexture(kb);
        p.b.setAlpha(frac * frac * (3 - 2 * frac));
      }
    }
    if (this.markers.length) {
      if (state.lastSeq !== this.targetsSeq) {
        this.targetsSeq = state.lastSeq;
        this.activeTargets.clear();
        for (const a of Object.values(state.agents)) {
          if (a.environmentId === this.env!.id && a.activity.targetId) this.activeTargets.add(a.activity.targetId);
        }
      }
      const bob = Math.sin(now / 200) * 1.4;
      for (const m of this.markers) {
        const on = this.activeTargets.has(m.objectId);
        m.marker.setVisible(on);
        if (on) m.marker.setY(m.baseY + bob);
      }
    }
  }

  /**
   * Challenges may publish `features` (prop id → state) in an object's public state. Opened gates fade away;
   * pressed, visited or lit features glow, with a small sparkle when they change.
   */
  private applyFeatures(state: WorldState): void {
    this.featuresSeq = state.lastSeq;
    const inst = state.instances[this.env!.id];
    if (!inst || this.featureProps.size === 0) return;
    for (const obj of Object.values(inst.objects)) {
      const features = (obj as { features?: unknown }).features;
      if (!features || typeof features !== 'object') continue;
      for (const [propId, value] of Object.entries(features as Record<string, unknown>)) {
        const fp = this.featureProps.get(propId);
        if (!fp || typeof value !== 'string' || fp.state === value) continue;
        const first = fp.state === '';
        fp.state = value;
        const open = value === 'open';
        const active = ACTIVE_FEATURE_STATES.has(value);
        this.tweens.add({ targets: fp.img, alpha: open ? 0.2 : 1, duration: first ? 0 : 480, ease: 'Sine.easeInOut' });
        if (active && !fp.glow) {
          fp.glow = this.add.image(fp.cx, fp.cy, 'fx:light').setBlendMode(P.BlendModes.ADD).setDepth(DEPTH.lights).setScale(0.9 + fp.size * 0.35).setAlpha(0);
          this.envObjects.push(fp.glow);
        }
        if (fp.glow) this.tweens.add({ targets: fp.glow, alpha: active ? 0.55 : 0, duration: first ? 0 : 520, ease: 'Sine.easeOut' });
        if (!first && (active || open)) this.sparkle(fp.cx, fp.cy);
      }
    }
  }

  /** A short burst of soft sparkles (feedback for a state change). */
  private sparkle(x: number, y: number): void {
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2;
      const dot = this.add.image(x, y, 'fx:dot').setTint(0xfff1b8).setBlendMode(P.BlendModes.ADD).setScale(0.22).setDepth(DEPTH.particles);
      this.envObjects.push(dot);
      this.tweens.add({
        targets: dot,
        x: x + Math.cos(angle) * 11,
        y: y + Math.sin(angle) * 8 - 4,
        alpha: 0,
        scale: 0.08,
        duration: 650,
        ease: 'Cubic.easeOut',
        onComplete: () => dot.destroy(),
      });
    }
  }

  private animateLights(now: number): void {
    for (const l of this.glows) {
      if (!l.flicker) continue;
      const f = 0.86 + 0.09 * Math.sin(now / 110 + l.img.x) + 0.05 * Math.sin(now / 47 + l.img.y);
      l.img.setAlpha(l.base * f);
    }
  }

  private animateParticles(now: number, dtMs: number): void {
    if (this.particles.length === 0) return;
    const dt = dtMs / 1000;
    const kind = this.particleKind;
    for (const p of this.particles) {
      const sway = kind === 'leaves' || kind === 'snow' ? Math.sin(now / 600 + p.phase) * 6 : 0;
      let x = p.img.x + (p.vx + sway) * dt;
      let y = p.img.y + p.vy * dt;
      if (kind === 'fireflies') {
        p.vx += (Math.sin(now / 900 + p.phase) - p.vx * 0.05) * dt * 4;
        p.vy += (Math.cos(now / 1100 + p.phase * 1.7) - p.vy * 0.05) * dt * 4;
      }
      if (x < -4) x = this.mapW + 4;
      if (x > this.mapW + 4) x = -4;
      if (y < -4) y = this.mapH + 4;
      if (y > this.mapH + 4) y = -4;
      p.img.setPosition(x, y);
      if (kind === 'leaves') p.img.setRotation(Math.sin(now / 500 + p.phase) * 0.8);
      if (kind === 'sparkles' || kind === 'fireflies') p.img.setAlpha(0.25 + 0.65 * Math.max(0, Math.sin(now / 500 + p.phase)));
    }
  }
}
