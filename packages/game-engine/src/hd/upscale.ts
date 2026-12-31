/**
 * HD upscaler: an edge-aware magnifier of the xBR family that turns the procedural pixel art into smooth, "HD" art.
 *
 * - Two passes of an xBR 2× kernel give 4×; factor 3 area-averages that 4× image down to 3× while it streams out
 *   (the 4× image is never stored); factor 2 is a single pass.
 * - Diagonal and curved edges come out smooth, flat areas stay exactly flat, isolated speckles and checkerboard
 *   dithering melt into even tones.
 * - All blending happens on premultiplied colour (16-bit fixed point), so transparent edges get no dark fringes and
 *   fully transparent pixels never leak their RGB.
 * - Integer maths plus +, −, ×, ÷ only (no Math.pow/exp/sqrt) — deterministic across JS engines.
 *
 * `createHdUpscaler` is self-contained (no imports, no module-level references) so that its source can run inside a
 * Web Worker: see `hdWorkerSource()`. An upscaler keeps its scratch buffers between calls. The work is split into
 * small per-row functions created once per upscaler, which keeps every hot loop friendly to JIT compilers.
 */

export function createHdUpscaler(): {
  upscale(width: number, height: number, data: Uint8ClampedArray, factor: 2 | 3 | 4): { width: number; height: number; data: Uint8ClampedArray };
} {
  /** Colour distance under which two pixels count as "the same colour" for the xBR secondary rules. */
  const T = 40;
  /** 1 / 257: 16-bit → 8-bit. */
  const INV257 = 0.0038910505836575876;

  // ---- scratch state (grown on demand, reused by every call) ----------------------------------------------------
  let poolN = 0;
  let K = new Int32Array(0); // colour key per pixel (exact-ish equality)
  let F = new Int16Array(0); // Y, U, V, A per pixel (interleaved)
  let DG = new Uint16Array(0); // distances to the up-right / down-right neighbours (interleaved)
  let P2 = new Uint16Array(0); // 2× intermediate image
  const S = new Int32Array(16); // 2×2 output block of the current pixel (TL, TR, BL, BR) × RGBA
  // current pass
  let cw = 0;
  let ch = 0;
  let CP: Uint16Array = new Uint16Array(0);
  let top = new Uint16Array(0);
  let bottom = new Uint16Array(0);
  // 32-bit views (two 16-bit channels per element) for whole-pixel copies
  let CP32: Uint32Array = new Uint32Array(0);
  let top32 = new Uint32Array(0);
  let bottom32 = new Uint32Array(0);
  // current output (factor 3 downsampler)
  let OUT = new Uint8ClampedArray(0);
  let OW = 0;
  let q0 = new Int32Array(0);
  let q1 = new Int32Array(0);
  let q2 = new Int32Array(0);
  let q3 = new Int32Array(0);

  function ensurePool(n: number): void {
    if (n <= poolN) return;
    poolN = n;
    K = new Int32Array(n);
    F = new Int16Array(n * 4);
    DG = new Uint16Array(n * 2);
  }

  /** Straight 8-bit RGBA → premultiplied 16-bit RGBA (alpha 0..65535). */
  function premultiply(n: number, src: Uint8ClampedArray): Uint16Array {
    const P = new Uint16Array(n * 4);
    for (let j = 0; j < n * 4; j += 4) {
      const a = src[j + 3]!;
      if (a === 0) continue;
      if (a === 255) {
        P[j] = src[j]! * 257;
        P[j + 1] = src[j + 1]! * 257;
        P[j + 2] = src[j + 2]! * 257;
        P[j + 3] = 65535;
        continue;
      }
      const a16 = a * 257;
      P[j] = Math.round((src[j]! * a16) / 255);
      P[j + 1] = Math.round((src[j + 1]! * a16) / 255);
      P[j + 2] = Math.round((src[j + 2]! * a16) / 255);
      P[j + 3] = a16;
    }
    return P;
  }

  /** Premultiplied 16-bit → straight 8-bit at out[o..o+3]. */
  function put(out: Uint8ClampedArray, o: number, r: number, g: number, b: number, a: number): void {
    if (a >= 65535) {
      out[o] = (r * INV257 + 0.5) | 0;
      out[o + 1] = (g * INV257 + 0.5) | 0;
      out[o + 2] = (b * INV257 + 0.5) | 0;
      out[o + 3] = 255;
    } else if (a <= 0) {
      out[o] = 0;
      out[o + 1] = 0;
      out[o + 2] = 0;
      out[o + 3] = 0;
    } else {
      const k = 255 / a;
      out[o] = (r * k + 0.5) | 0;
      out[o + 1] = (g * k + 0.5) | 0;
      out[o + 2] = (b * k + 0.5) | 0;
      out[o + 3] = (a * INV257 + 0.5) | 0;
    }
  }

  /** Colour distance (luma-weighted YUV + alpha) between pixels p and q of the current pass. */
  function df(p: number, q: number): number {
    const Fp = F;
    const pi = p << 2;
    const qi = q << 2;
    let d = Fp[pi]! - Fp[qi]!;
    let s = (d < 0 ? -d : d) * 3;
    d = Fp[pi + 1]! - Fp[qi + 1]!;
    s += d < 0 ? -d : d;
    d = Fp[pi + 2]! - Fp[qi + 2]!;
    s += d < 0 ? -d : d;
    d = Fp[pi + 3]! - Fp[qi + 3]!;
    return s + (d < 0 ? -d : d) * 3;
  }

  /** Features of one row: colour key + Y, U, V, A (computed on premultiplied colour). */
  function featuresRow(y: number): void {
    const P = CP;
    const Fp = F;
    const Kp = K;
    const end = (y + 1) * cw;
    for (let i = y * cw, j = i << 2; i < end; i++, j += 4) {
      const r = P[j]! >> 8;
      const g = P[j + 1]! >> 8;
      const b = P[j + 2]! >> 8;
      const a = P[j + 3]! >> 8;
      const yl = (77 * r + 150 * g + 29 * b) >> 8;
      Fp[j] = yl;
      Fp[j + 1] = b - yl;
      Fp[j + 2] = r - yl;
      Fp[j + 3] = a;
      Kp[i] = (r << 24) | (g << 16) | (b << 8) | a;
    }
  }

  /**
   * Every e/i term of the xBR rules is a distance between diagonal neighbours: per pixel, the distance to the
   * up-right ("/", even slot) and down-right ("\", odd slot) neighbour.
   */
  function diagonalsRow(y: number): void {
    const w = cw;
    const Fp = F;
    const D = DG;
    const up = (y > 0 ? y - 1 : 0) * w;
    const row = y * w;
    const dn = (y < ch - 1 ? y + 1 : y) * w;
    for (let x = 0; x < w; x++) {
      const xr = x < w - 1 ? x + 1 : x;
      const p = (row + x) << 2;
      const py = Fp[p]!;
      const pu = Fp[p + 1]!;
      const pv = Fp[p + 2]!;
      const pa = Fp[p + 3]!;
      let q = (up + xr) << 2;
      let d = py - Fp[q]!;
      let t = (d < 0 ? -d : d) * 3;
      d = pu - Fp[q + 1]!;
      t += d < 0 ? -d : d;
      d = pv - Fp[q + 2]!;
      t += d < 0 ? -d : d;
      d = pa - Fp[q + 3]!;
      const o = (row + x) << 1;
      D[o] = t + (d < 0 ? -d : d) * 3;
      q = (dn + xr) << 2;
      d = py - Fp[q]!;
      t = (d < 0 ? -d : d) * 3;
      d = pu - Fp[q + 1]!;
      t += d < 0 ? -d : d;
      d = pv - Fp[q + 2]!;
      t += d < 0 ? -d : d;
      d = pa - Fp[q + 3]!;
      D[o + 1] = t + (d < 0 ? -d : d) * 3;
    }
  }

  function blend(slot: number, px: number, wgt: number): void {
    const P = CP;
    const s = slot << 2;
    const q = px << 2;
    const iw = 256 - wgt;
    S[s] = (S[s]! * iw + P[q]! * wgt + 128) >> 8;
    S[s + 1] = (S[s + 1]! * iw + P[q + 1]! * wgt + 128) >> 8;
    S[s + 2] = (S[s + 2]! * iw + P[q + 2]! * wgt + 128) >> 8;
    S[s + 3] = (S[s + 3]! * iw + P[q + 3]! * wgt + 128) >> 8;
  }

  function copy(to: number, from: number): void {
    const t = to << 2;
    const f = from << 2;
    S[t] = S[f]!;
    S[t + 1] = S[f + 1]!;
    S[t + 2] = S[f + 2]!;
    S[t + 3] = S[f + 3]!;
  }

  /** The xBR corner rules for one source pixel (x, y) with at least one candidate corner; fills S. */
  function corners(x: number, y: number): void {
    const w = cw;
    const h = ch;
    const Kp = K;
    const D = DG;
    const ym2 = (y > 1 ? y - 2 : 0) * w;
    const ym1 = (y > 0 ? y - 1 : 0) * w;
    const y0 = y * w;
    const yp1 = (y < h - 1 ? y + 1 : h - 1) * w;
    const yp2 = (y < h - 2 ? y + 2 : h - 1) * w;
    const xm2 = x > 1 ? x - 2 : 0;
    const xm1 = x > 0 ? x - 1 : 0;
    const xp1 = x < w - 1 ? x + 1 : w - 1;
    const E = y0 + x;
    const A = ym1 + xm1;
    const B = ym1 + x;
    const C = ym1 + xp1;
    const Dx = y0 + xm1;
    const Fx = y0 + xp1;
    const G = yp1 + xm1;
    const H = yp1 + x;
    const I = yp1 + xp1;
    const kE = Kp[E]!;
    const dB = Kp[B] !== kE;
    const dD = Kp[Dx] !== kE;
    const dF = Kp[Fx] !== kE;
    const dH = Kp[H] !== kE;
    const urE = D[E << 1]!;
    const drE = D[(E << 1) + 1]!;
    // bottom-right corner (edge between H and F)
    if (dH && dF) {
      const H5 = yp2 + x;
      const e = urE + D[G << 1]! + D[H5 << 1]! + D[I << 1]! + 4 * D[H << 1]!;
      const i = D[(Dx << 1) + 1]! + D[(H << 1) + 1]! + D[(Fx << 1) + 1]! + D[(B << 1) + 1]! + 4 * drE;
      if (e <= i) {
        const px = df(E, Fx) <= df(E, H) ? Fx : H;
        if (
          e < i &&
          ((D[(B << 1) + 1]! >= T && D[(Dx << 1) + 1]! >= T) || (drE < T && D[(Fx << 1) + 1]! >= T && D[(H << 1) + 1]! >= T) || D[G << 1]! < T || urE < T)
        ) {
          const ke = df(Fx, G);
          const ki = df(H, C);
          const left = 2 * ke <= ki && kE !== Kp[G] && Kp[Dx] !== Kp[G];
          const up = ke >= 2 * ki && kE !== Kp[C] && Kp[B] !== Kp[C];
          if (left && up) {
            blend(3, px, 224);
            blend(2, px, 64);
            copy(1, 2);
          } else if (left) {
            blend(3, px, 192);
            blend(2, px, 64);
          } else if (up) {
            blend(3, px, 192);
            blend(1, px, 64);
          } else blend(3, px, 128);
        } else blend(3, px, 128);
      }
    }
    // top-right corner (edge between F and B)
    if (dF && dB) {
      const B1 = ym2 + x;
      const e = D[(A << 1) + 1]! + drE + D[(C << 1) + 1]! + D[(B1 << 1) + 1]! + 4 * D[(B << 1) + 1]!;
      const i = D[H << 1]! + D[Fx << 1]! + D[B << 1]! + D[Dx << 1]! + 4 * urE;
      if (e <= i) {
        const px = df(E, B) <= df(E, Fx) ? B : Fx;
        if (e < i && ((D[Dx << 1]! >= T && D[H << 1]! >= T) || (urE < T && D[B << 1]! >= T && D[Fx << 1]! >= T) || drE < T || D[(A << 1) + 1]! < T)) {
          const ke = df(B, I);
          const ki = df(Fx, A);
          const left = 2 * ke <= ki && kE !== Kp[I] && Kp[H] !== Kp[I];
          const up = ke >= 2 * ki && kE !== Kp[A] && Kp[Dx] !== Kp[A];
          if (left && up) {
            blend(1, px, 224);
            blend(3, px, 64);
            copy(0, 3);
          } else if (left) {
            blend(1, px, 192);
            blend(3, px, 64);
          } else if (up) {
            blend(1, px, 192);
            blend(0, px, 64);
          } else blend(1, px, 128);
        } else blend(1, px, 128);
      }
    }
    // top-left corner (edge between B and D)
    if (dB && dD) {
      const D0 = y0 + xm2;
      const A1 = ym2 + xm1;
      const A0 = ym1 + xm2;
      const e = D[G << 1]! + urE + D[A << 1]! + D[D0 << 1]! + 4 * D[Dx << 1]!;
      const i = D[(B << 1) + 1]! + D[(A1 << 1) + 1]! + D[(A0 << 1) + 1]! + D[(Dx << 1) + 1]! + 4 * D[(A << 1) + 1]!;
      if (e <= i) {
        const px = df(E, Dx) <= df(E, B) ? Dx : B;
        if (
          e < i &&
          ((D[(Dx << 1) + 1]! >= T && D[(B << 1) + 1]! >= T) ||
            (D[(A << 1) + 1]! < T && D[(A0 << 1) + 1]! >= T && D[(A1 << 1) + 1]! >= T) ||
            urE < T ||
            D[G << 1]! < T)
        ) {
          const ke = df(Dx, C);
          const ki = df(B, G);
          const left = 2 * ke <= ki && kE !== Kp[C] && Kp[Fx] !== Kp[C];
          const up = ke >= 2 * ki && kE !== Kp[G] && Kp[H] !== Kp[G];
          if (left && up) {
            blend(0, px, 224);
            blend(1, px, 64);
            copy(2, 1);
          } else if (left) {
            blend(0, px, 192);
            blend(1, px, 64);
          } else if (up) {
            blend(0, px, 192);
            blend(2, px, 64);
          } else blend(0, px, 128);
        } else blend(0, px, 128);
      }
    }
    // bottom-left corner (edge between D and H)
    if (dD && dH) {
      const D0 = y0 + xm2;
      const G0 = yp1 + xm2;
      const G5 = yp2 + xm1;
      const e = drE + D[(A << 1) + 1]! + D[(D0 << 1) + 1]! + D[(G << 1) + 1]! + 4 * D[(Dx << 1) + 1]!;
      const i = D[Dx << 1]! + D[G0 << 1]! + D[G5 << 1]! + D[H << 1]! + 4 * D[G << 1]!;
      if (e <= i) {
        const px = df(E, H) <= df(E, Dx) ? H : Dx;
        if (e < i && ((D[H << 1]! >= T && D[Dx << 1]! >= T) || (D[G << 1]! < T && D[G5 << 1]! >= T && D[G0 << 1]! >= T) || D[(A << 1) + 1]! < T || drE < T)) {
          const ke = df(H, A);
          const ki = df(Dx, I);
          const left = 2 * ke <= ki && kE !== Kp[A] && Kp[B] !== Kp[A];
          const up = ke >= 2 * ki && kE !== Kp[I] && Kp[Fx] !== Kp[I];
          if (left && up) {
            blend(2, px, 224);
            blend(0, px, 64);
            copy(3, 0);
          } else if (left) {
            blend(2, px, 192);
            blend(0, px, 64);
          } else if (up) {
            blend(2, px, 192);
            blend(3, px, 64);
          } else blend(2, px, 128);
        } else blend(2, px, 128);
      }
    }
  }

  /** One source row → two output rows (top / bottom), premultiplied 16-bit. */
  function kernelRow(y: number): void {
    const w = cw;
    const h = ch;
    const P = CP;
    const P32 = CP32;
    const Kp = K;
    const tp = top;
    const bt = bottom;
    const t32 = top32;
    const b32 = bottom32;
    const ym1 = (y > 0 ? y - 1 : 0) * w;
    const y0 = y * w;
    const yp1 = (y < h - 1 ? y + 1 : h - 1) * w;
    for (let x = 0; x < w; x++) {
      const E = y0 + x;
      const kE = Kp[E]!;
      const dB = Kp[ym1 + x] !== kE;
      const dD = Kp[x > 0 ? E - 1 : E] !== kE;
      const dF = Kp[x < w - 1 ? E + 1 : E] !== kE;
      const dH = Kp[yp1 + x] !== kE;
      const pe = E << 2;
      const o = x << 3;
      if (!((dH && dF) || (dF && dB) || (dB && dD) || (dD && dH))) {
        // no corner rule can fire: the pixel is simply doubled (whole-pixel 32-bit copies)
        const lo = P32[E << 1]!;
        const hi = P32[(E << 1) + 1]!;
        const o32 = x << 2;
        t32[o32] = lo;
        t32[o32 + 1] = hi;
        t32[o32 + 2] = lo;
        t32[o32 + 3] = hi;
        b32[o32] = lo;
        b32[o32 + 1] = hi;
        b32[o32 + 2] = lo;
        b32[o32 + 3] = hi;
        continue;
      }
      for (let s = 0; s < 16; s += 4) {
        S[s] = P[pe]!;
        S[s + 1] = P[pe + 1]!;
        S[s + 2] = P[pe + 2]!;
        S[s + 3] = P[pe + 3]!;
      }
      corners(x, y);
      tp[o] = S[0]!;
      tp[o + 1] = S[1]!;
      tp[o + 2] = S[2]!;
      tp[o + 3] = S[3]!;
      tp[o + 4] = S[4]!;
      tp[o + 5] = S[5]!;
      tp[o + 6] = S[6]!;
      tp[o + 7] = S[7]!;
      bt[o] = S[8]!;
      bt[o + 1] = S[9]!;
      bt[o + 2] = S[10]!;
      bt[o + 3] = S[11]!;
      bt[o + 4] = S[12]!;
      bt[o + 5] = S[13]!;
      bt[o + 6] = S[14]!;
      bt[o + 7] = S[15]!;
    }
  }

  /** One xBR 2× pass; `emit(y)` is called after source row y has been written to `top` / `bottom`. */
  function xbr2x(w: number, h: number, P: Uint16Array, emit: (y: number) => void): void {
    ensurePool(w * h);
    cw = w;
    ch = h;
    CP = P;
    CP32 = new Uint32Array(P.buffer, P.byteOffset, w * h * 2);
    if (top.length !== w * 8) {
      top = new Uint16Array(w * 8);
      bottom = new Uint16Array(w * 8);
      top32 = new Uint32Array(top.buffer);
      bottom32 = new Uint32Array(bottom.buffer);
    }
    for (let y = 0; y < h; y++) featuresRow(y);
    for (let y = 0; y < h; y++) diagonalsRow(y);
    for (let y = 0; y < h; y++) {
      kernelRow(y);
      emit(y);
    }
  }

  /** Straight output row y from a premultiplied 16-bit row. */
  function writeRow(row: Uint16Array, y: number): void {
    const out = OUT;
    const base = y * OW * 4;
    const n = OW * 4;
    for (let i = 0; i < n; i += 4) put(out, base + i, row[i]!, row[i + 1]!, row[i + 2]!, row[i + 3]!);
  }

  /** 4 premultiplied 4× pixels → 3 (weights 3:1, 2:2, 1:3), summed ×4. */
  function reduceRow(src: Uint16Array, dst: Int32Array): void {
    const n = dst.length;
    for (let s = 0, d = 0; d < n; s += 16, d += 12) {
      for (let k = 0; k < 4; k++) {
        const s0 = src[s + k]!;
        const s1 = src[s + 4 + k]!;
        const s2 = src[s + 8 + k]!;
        const s3 = src[s + 12 + k]!;
        dst[d + k] = 3 * s0 + s1;
        dst[d + 4 + k] = 2 * (s1 + s2);
        dst[d + 8 + k] = s2 + 3 * s3;
      }
    }
  }

  /** Vertical 4 → 3 of the four reduced rows q0..q3 into output rows y..y+2. */
  function flush3(y: number): void {
    const out = OUT;
    const n4 = OW * 4;
    const a0 = q0;
    const a1 = q1;
    const a2 = q2;
    const a3 = q3;
    let base = y * n4;
    for (let i = 0; i < n4; i += 4)
      put(out, base + i, (3 * a0[i]! + a1[i]! + 8) >> 4, (3 * a0[i + 1]! + a1[i + 1]! + 8) >> 4, (3 * a0[i + 2]! + a1[i + 2]! + 8) >> 4, (3 * a0[i + 3]! + a1[i + 3]! + 8) >> 4);
    base += n4;
    for (let i = 0; i < n4; i += 4)
      put(out, base + i, (2 * (a1[i]! + a2[i]!) + 8) >> 4, (2 * (a1[i + 1]! + a2[i + 1]!) + 8) >> 4, (2 * (a1[i + 2]! + a2[i + 2]!) + 8) >> 4, (2 * (a1[i + 3]! + a2[i + 3]!) + 8) >> 4);
    base += n4;
    for (let i = 0; i < n4; i += 4)
      put(out, base + i, (a2[i]! + 3 * a3[i]! + 8) >> 4, (a2[i + 1]! + 3 * a3[i + 1]! + 8) >> 4, (a2[i + 2]! + 3 * a3[i + 2]! + 8) >> 4, (a2[i + 3]! + 3 * a3[i + 3]! + 8) >> 4);
  }

  function emitDirect(y: number): void {
    writeRow(top, 2 * y);
    writeRow(bottom, 2 * y + 1);
  }

  function emitTo2x(y: number): void {
    const stride = cw * 8;
    P2.set(top, 2 * y * stride);
    P2.set(bottom, (2 * y + 1) * stride);
  }

  function emitTo3x(y: number): void {
    if ((y & 1) === 0) {
      reduceRow(top, q0);
      reduceRow(bottom, q1);
      return;
    }
    reduceRow(top, q2);
    reduceRow(bottom, q3);
    flush3(((y - 1) >> 1) * 3);
  }

  function upscale(width: number, height: number, data: Uint8ClampedArray, factor: 2 | 3 | 4): { width: number; height: number; data: Uint8ClampedArray } {
    if (factor !== 2 && factor !== 3 && factor !== 4) throw new Error(`HD upscale factor must be 2, 3 or 4 (got ${String(factor)})`);
    const w = Math.max(0, Math.floor(width));
    const h = Math.max(0, Math.floor(height));
    if (!data || data.length < w * h * 4) throw new Error('HD upscale: pixel data is smaller than width × height × 4');
    const W = w * factor;
    const H = h * factor;
    const out = new Uint8ClampedArray(W * H * 4);
    if (w === 0 || h === 0) return { width: W, height: H, data: out };
    OUT = out;
    OW = W;
    const P = premultiply(w * h, data);
    if (factor === 2) {
      xbr2x(w, h, P, emitDirect);
    } else {
      const w2 = w * 2;
      const h2 = h * 2;
      ensurePool(w2 * h2);
      if (P2.length !== w2 * h2 * 4) P2 = new Uint16Array(w2 * h2 * 4);
      xbr2x(w, h, P, emitTo2x);
      if (factor === 4) xbr2x(w2, h2, P2, emitDirect);
      else {
        if (q0.length !== W * 4) {
          q0 = new Int32Array(W * 4);
          q1 = new Int32Array(W * 4);
          q2 = new Int32Array(W * 4);
          q3 = new Int32Array(W * 4);
        }
        xbr2x(w2, h2, P2, emitTo3x);
      }
    }
    OUT = new Uint8ClampedArray(0);
    return { width: W, height: H, data: out };
  }

  return { upscale };
}

/**
 * Source of a Web Worker running the upscaler. Message in: `{ id, width, height, data, factor }`. Message out:
 * `{ id, width, height, data }` with `data.buffer` transferred (or `{ id, error }` if upscaling failed).
 */
export function hdWorkerSource(): string {
  return [
    `const createHdUpscaler = ${createHdUpscaler.toString()};`,
    'const hd = createHdUpscaler();',
    'self.onmessage = (ev) => {',
    '  const m = ev.data || {};',
    '  try {',
    '    const out = hd.upscale(m.width, m.height, m.data, m.factor);',
    '    self.postMessage({ id: m.id, width: out.width, height: out.height, data: out.data }, [out.data.buffer]);',
    '  } catch (err) {',
    '    self.postMessage({ id: m.id, error: String((err && err.message) || err) });',
    '  }',
    '};',
  ].join('\n');
}
