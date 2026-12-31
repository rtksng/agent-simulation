/**
 * Programmatic tilemap construction (more reliable than hand-aligned ASCII). Produces the `tiles` rows of an
 * EnvironmentDefinition.
 */
export class MapBuilder {
  private grid: string[][];

  constructor(
    readonly width: number,
    readonly height: number,
    fill: string,
  ) {
    this.grid = Array.from({ length: height }, () => Array.from({ length: width }, () => fill));
  }

  set(x: number, y: number, ch: string): this {
    if (x >= 0 && y >= 0 && x < this.width && y < this.height) this.grid[y]![x] = ch;
    return this;
  }

  get(x: number, y: number): string | undefined {
    return this.grid[y]?.[x];
  }

  rect(x: number, y: number, w: number, h: number, ch: string): this {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, ch);
    return this;
  }

  /** Rectangle outline. */
  frame(x: number, y: number, w: number, h: number, ch: string): this {
    for (let xx = x; xx < x + w; xx++) {
      this.set(xx, y, ch);
      this.set(xx, y + h - 1, ch);
    }
    for (let yy = y; yy < y + h; yy++) {
      this.set(x, yy, ch);
      this.set(x + w - 1, yy, ch);
    }
    return this;
  }

  /** Walled room: wall outline with a floor interior and door openings (door tiles get the floor code). */
  room(x: number, y: number, w: number, h: number, floor: string, wall = '#', doors: Array<[number, number]> = []): this {
    this.rect(x, y, w, h, floor);
    this.frame(x, y, w, h, wall);
    for (const [dx, dy] of doors) this.set(dx, dy, floor);
    return this;
  }

  border(ch: string): this {
    return this.frame(0, 0, this.width, this.height, ch);
  }

  hline(x: number, y: number, length: number, ch: string): this {
    return this.rect(x, y, length, 1, ch);
  }

  vline(x: number, y: number, length: number, ch: string): this {
    return this.rect(x, y, 1, length, ch);
  }

  /** Scatter a tile over cells currently equal to `onlyOn`, using a deterministic hash pattern. */
  sprinkle(ch: string, onlyOn: string, every: number, salt = 0): this {
    for (let y = 0; y < this.height; y++)
      for (let x = 0; x < this.width; x++) {
        if (this.grid[y]![x] !== onlyOn) continue;
        const h = ((x * 73856093) ^ (y * 19349663) ^ salt) >>> 0;
        if (h % every === 0) this.grid[y]![x] = ch;
      }
    return this;
  }

  rows(): string[] {
    return this.grid.map((r) => r.join(''));
  }
}
