// news-image-20261204 — World News Front Page for Friday, 4 December 2026
// Pure Node 22 TypeScript (standard library only): 2x supersampled anti-aliased
// vector & editorial illustration renderer + self-contained dual font engine
// (Bézier proportional editorial font + crisp proportional bitmap font) +
// deterministic 256-color indexed PNG encoder.
//
// Zero network, zero clock, zero randomness, zero external runtime files.
// Local run: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ============================================================================
// 1. Canvas Constants & Color Palette
// ============================================================================

const OUT_W = 1024;
const OUT_H = 1024;
const SS = 2; // 2x supersampling for smooth anti-aliased rendering
const BUF_W = OUT_W * SS;
const BUF_H = OUT_H * SS;

interface RGB {
  r: number;
  g: number;
  b: number;
}

const PAL = {
  paper: { r: 243, g: 237, b: 225 },
  card: { r: 252, g: 249, b: 242 },
  cardAlt: { r: 246, g: 241, b: 230 },
  ink: { r: 17, g: 22, b: 34 },
  inkBody: { r: 30, g: 38, b: 50 },
  inkMuted: { r: 84, g: 79, b: 70 },
  rule: { r: 210, g: 201, b: 184 },
  ruleDark: { r: 168, g: 158, b: 140 },
  navy: { r: 18, g: 28, b: 48 },
  navyMid: { r: 28, g: 44, b: 74 },
  navyLight: { r: 42, g: 76, b: 120 },
  gold: { r: 204, g: 155, b: 58 },
  goldBright: { r: 240, g: 196, b: 92 },
  ivory: { r: 251, g: 247, b: 238 },
  crimson: { r: 168, g: 34, b: 36 },
  crimsonBright: { r: 196, g: 44, b: 46 },
  crimsonDark: { r: 132, g: 24, b: 28 },
  amber: { r: 186, g: 92, b: 24 },
  amberLight: { r: 230, g: 138, b: 52 },
  teal: { r: 28, g: 106, b: 92 },
  tealLight: { r: 58, g: 142, b: 120 },
  slateBlue: { r: 38, g: 84, b: 132 },
  rust: { r: 146, g: 58, b: 34 },
  white: { r: 255, g: 255, b: 255 },
};

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function lerpColor(a: RGB, b: RGB, t: number): RGB {
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  return {
    r: a.r + (b.r - a.r) * u,
    g: a.g + (b.g - a.g) * u,
    b: a.b + (b.b - a.b) * u,
  };
}

// ============================================================================
// 2. High-Resolution 2x Supersampled Surface & Vector Primitives
// ============================================================================

class Surface {
  w: number;
  h: number;
  data: Uint8Array;
  clipX0: number;
  clipY0: number;
  clipX1: number;
  clipY1: number;

  constructor(w: number, h: number, bg: RGB) {
    this.w = w;
    this.h = h;
    this.data = new Uint8Array(w * h * 3);
    this.clipX0 = 0;
    this.clipY0 = 0;
    this.clipX1 = w;
    this.clipY1 = h;
    for (let i = 0; i < w * h; i++) {
      const o = i * 3;
      this.data[o] = bg.r;
      this.data[o + 1] = bg.g;
      this.data[o + 2] = bg.b;
    }
  }

  setClip(x: number, y: number, w: number, h: number): void {
    this.clipX0 = Math.max(0, Math.floor(x * SS));
    this.clipY0 = Math.max(0, Math.floor(y * SS));
    this.clipX1 = Math.min(this.w, Math.ceil((x + w) * SS));
    this.clipY1 = Math.min(this.h, Math.ceil((y + h) * SS));
  }

  clearClip(): void {
    this.clipX0 = 0;
    this.clipY0 = 0;
    this.clipX1 = this.w;
    this.clipY1 = this.h;
  }

  blendPx(px: number, py: number, c: RGB, alpha: number): void {
    if (px < this.clipX0 || px >= this.clipX1 || py < this.clipY0 || py >= this.clipY1) return;
    if (alpha <= 0) return;
    const o = (py * this.w + px) * 3;
    if (alpha >= 0.999) {
      this.data[o] = clampByte(c.r);
      this.data[o + 1] = clampByte(c.g);
      this.data[o + 2] = clampByte(c.b);
      return;
    }
    const inv = 1 - alpha;
    this.data[o] = clampByte(this.data[o]! * inv + c.r * alpha);
    this.data[o + 1] = clampByte(this.data[o + 1]! * inv + c.g * alpha);
    this.data[o + 2] = clampByte(this.data[o + 2]! * inv + c.b * alpha);
  }

  applyPaperGrain(amplitude: number): void {
    const d = this.data;
    const w = this.w;
    const h = this.h;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // Pure deterministic integer hash (no Math.random)
        let n = ((x * 374761393) ^ (y * 668265263)) >>> 0;
        n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
        n = (n ^ (n >>> 16)) & 255;
        const delta = ((n / 255) * 2 - 1) * amplitude;
        const o = (y * w + x) * 3;
        d[o] = clampByte(d[o]! + delta);
        d[o + 1] = clampByte(d[o + 1]! + delta);
        d[o + 2] = clampByte(d[o + 2]! + delta * 0.85);
      }
    }
  }

  fillRect(x: number, y: number, w: number, h: number, c: RGB, alpha = 1): void {
    const x0 = Math.max(this.clipX0, Math.round(x * SS));
    const y0 = Math.max(this.clipY0, Math.round(y * SS));
    const x1 = Math.min(this.clipX1, Math.round((x + w) * SS));
    const y1 = Math.min(this.clipY1, Math.round((y + h) * SS));
    if (x0 >= x1 || y0 >= y1) return;
    if (alpha >= 0.999) {
      const r = clampByte(c.r);
      const g = clampByte(c.g);
      const b = clampByte(c.b);
      for (let py = y0; py < y1; py++) {
        let o = (py * this.w + x0) * 3;
        for (let px = x0; px < x1; px++) {
          this.data[o] = r;
          this.data[o + 1] = g;
          this.data[o + 2] = b;
          o += 3;
        }
      }
    } else {
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          this.blendPx(px, py, c, alpha);
        }
      }
    }
  }

  fillGradientV(x: number, y: number, w: number, h: number, top: RGB, bot: RGB, alpha = 1): void {
    const x0 = Math.max(this.clipX0, Math.round(x * SS));
    const y0 = Math.max(this.clipY0, Math.round(y * SS));
    const x1 = Math.min(this.clipX1, Math.round((x + w) * SS));
    const y1 = Math.min(this.clipY1, Math.round((y + h) * SS));
    const totalH = Math.max(1, h * SS - 1);
    const baseY = y * SS;
    for (let py = y0; py < y1; py++) {
      const t = (py - baseY) / totalH;
      const c = lerpColor(top, bot, t);
      for (let px = x0; px < x1; px++) {
        this.blendPx(px, py, c, alpha);
      }
    }
  }

  fillRoundedRect(x: number, y: number, w: number, h: number, radius: number, c: RGB, alpha = 1): void {
    const sx = x * SS;
    const sy = y * SS;
    const sw = w * SS;
    const sh = h * SS;
    const r = Math.min(radius * SS, sw / 2, sh / 2);
    const x0 = Math.max(this.clipX0, Math.floor(sx - 1));
    const y0 = Math.max(this.clipY0, Math.floor(sy - 1));
    const x1 = Math.min(this.clipX1, Math.ceil(sx + sw + 1));
    const y1 = Math.min(this.clipY1, Math.ceil(sy + sh + 1));
    const cx0 = sx + r;
    const cx1 = sx + sw - r;
    const cy0 = sy + r;
    const cy1 = sy + sh - r;
    for (let py = y0; py < y1; py++) {
      const fy = py + 0.5;
      const dy = fy < cy0 ? cy0 - fy : fy > cy1 ? fy - cy1 : 0;
      for (let px = x0; px < x1; px++) {
        const fx = px + 0.5;
        const dx = fx < cx0 ? cx0 - fx : fx > cx1 ? fx - cx1 : 0;
        let dist: number;
        if (dx > 0 && dy > 0) {
          dist = Math.hypot(dx, dy) - r;
        } else {
          const outX = Math.max(sx - fx, fx - (sx + sw));
          const outY = Math.max(sy - fy, fy - (sy + sh));
          dist = Math.max(outX, outY);
        }
        if (dist <= -0.5) {
          this.blendPx(px, py, c, alpha);
        } else if (dist < 0.5) {
          this.blendPx(px, py, c, alpha * (0.5 - dist));
        }
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, lw: number, c: RGB, alpha = 1): void {
    this.fillRect(x, y, w, lw, c, alpha);
    this.fillRect(x, y + h - lw, w, lw, c, alpha);
    this.fillRect(x, y, lw, h, c, alpha);
    this.fillRect(x + w - lw, y, lw, h, c, alpha);
  }

  fillCircle(cx: number, cy: number, r: number, c: RGB, alpha = 1): void {
    const scx = cx * SS;
    const scy = cy * SS;
    const sr = r * SS;
    const x0 = Math.max(this.clipX0, Math.floor(scx - sr - 1));
    const y0 = Math.max(this.clipY0, Math.floor(scy - sr - 1));
    const x1 = Math.min(this.clipX1, Math.ceil(scx + sr + 1));
    const y1 = Math.min(this.clipY1, Math.ceil(scy + sr + 1));
    for (let py = y0; py < y1; py++) {
      const dy = py + 0.5 - scy;
      for (let px = x0; px < x1; px++) {
        const dx = px + 0.5 - scx;
        const dist = Math.hypot(dx, dy) - sr;
        if (dist <= -0.5) {
          this.blendPx(px, py, c, alpha);
        } else if (dist < 0.5) {
          this.blendPx(px, py, c, alpha * (0.5 - dist));
        }
      }
    }
  }

  strokeCircle(cx: number, cy: number, r: number, lw: number, c: RGB, alpha = 1): void {
    const scx = cx * SS;
    const scy = cy * SS;
    const sr = r * SS;
    const half = (lw * SS) / 2;
    const x0 = Math.max(this.clipX0, Math.floor(scx - sr - half - 2));
    const y0 = Math.max(this.clipY0, Math.floor(scy - sr - half - 2));
    const x1 = Math.min(this.clipX1, Math.ceil(scx + sr + half + 2));
    const y1 = Math.min(this.clipY1, Math.ceil(scy + sr + half + 2));
    for (let py = y0; py < y1; py++) {
      const dy = py + 0.5 - scy;
      for (let px = x0; px < x1; px++) {
        const dx = px + 0.5 - scx;
        const dist = Math.abs(Math.hypot(dx, dy) - sr) - half;
        if (dist <= -0.5) {
          this.blendPx(px, py, c, alpha);
        } else if (dist < 0.5) {
          this.blendPx(px, py, c, alpha * (0.5 - dist));
        }
      }
    }
  }

  fillRadialGlow(cx: number, cy: number, r: number, c: RGB, maxAlpha: number): void {
    const scx = cx * SS;
    const scy = cy * SS;
    const sr = r * SS;
    const x0 = Math.max(this.clipX0, Math.floor(scx - sr));
    const y0 = Math.max(this.clipY0, Math.floor(scy - sr));
    const x1 = Math.min(this.clipX1, Math.ceil(scx + sr));
    const y1 = Math.min(this.clipY1, Math.ceil(scy + sr));
    for (let py = y0; py < y1; py++) {
      const dy = py + 0.5 - scy;
      for (let px = x0; px < x1; px++) {
        const dx = px + 0.5 - scx;
        const t = Math.hypot(dx, dy) / sr;
        if (t < 1) {
          const falloff = (1 - t) * (1 - t);
          this.blendPx(px, py, c, maxAlpha * falloff);
        }
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, alpha = 1): void {
    const scx = cx * SS;
    const scy = cy * SS;
    const srx = rx * SS;
    const sry = ry * SS;
    const x0 = Math.max(this.clipX0, Math.floor(scx - srx - 2));
    const y0 = Math.max(this.clipY0, Math.floor(scy - sry - 2));
    const x1 = Math.min(this.clipX1, Math.ceil(scx + srx + 2));
    const y1 = Math.min(this.clipY1, Math.ceil(scy + sry + 2));
    const minR = Math.min(srx, sry);
    for (let py = y0; py < y1; py++) {
      const dy = (py + 0.5 - scy) / sry;
      for (let px = x0; px < x1; px++) {
        const dx = (px + 0.5 - scx) / srx;
        const dist = (Math.hypot(dx, dy) - 1) * minR;
        if (dist <= -0.5) {
          this.blendPx(px, py, c, alpha);
        } else if (dist < 0.5) {
          this.blendPx(px, py, c, alpha * (0.5 - dist));
        }
      }
    }
  }

  drawSegment(x1: number, y1: number, x2: number, y2: number, lw: number, c: RGB, alpha = 1): void {
    const ax = x1 * SS;
    const ay = y1 * SS;
    const bx = x2 * SS;
    const by = y2 * SS;
    const half = (lw * SS) / 2;
    const pad = Math.ceil(half + 2);
    const minX = Math.max(this.clipX0, Math.floor(Math.min(ax, bx) - pad));
    const maxX = Math.min(this.clipX1, Math.ceil(Math.max(ax, bx) + pad));
    const minY = Math.max(this.clipY0, Math.floor(Math.min(ay, by) - pad));
    const maxY = Math.min(this.clipY1, Math.ceil(Math.max(ay, by) + pad));
    const vx = bx - ax;
    const vy = by - ay;
    const len2 = vx * vx + vy * vy;
    for (let py = minY; py < maxY; py++) {
      const fy = py + 0.5;
      for (let px = minX; px < maxX; px++) {
        const fx = px + 0.5;
        let t = 0;
        if (len2 > 1e-6) {
          t = ((fx - ax) * vx + (fy - ay) * vy) / len2;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
        }
        const dx = fx - (ax + vx * t);
        const dy = fy - (ay + vy * t);
        const dist = Math.hypot(dx, dy) - half;
        if (dist <= -0.5) {
          this.blendPx(px, py, c, alpha);
        } else if (dist < 0.5) {
          this.blendPx(px, py, c, alpha * (0.5 - dist));
        }
      }
    }
  }

  drawDashedLine(x1: number, y1: number, x2: number, y2: number, lw: number, dash: number, gap: number, c: RGB, alpha = 1): void {
    const total = Math.hypot(x2 - x1, y2 - y1);
    if (total < 1e-3) return;
    const dx = (x2 - x1) / total;
    const dy = (y2 - y1) / total;
    let pos = 0;
    while (pos < total) {
      const end = Math.min(total, pos + dash);
      this.drawSegment(x1 + dx * pos, y1 + dy * pos, x1 + dx * end, y1 + dy * end, lw, c, alpha);
      pos += dash + gap;
    }
  }

  drawQuadBezier(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, lw: number, c: RGB, alpha = 1, steps = 14): void {
    let px = x0;
    let py = y0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      const nx = u * u * x0 + 2 * u * t * cx + t * t * x1;
      const ny = u * u * y0 + 2 * u * t * cy + t * t * y1;
      this.drawSegment(px, py, nx, ny, lw, c, alpha);
      px = nx;
      py = ny;
    }
  }

  fillPolygon(pts: ReadonlyArray<readonly [number, number]>, c: RGB, alpha = 1): void {
    if (pts.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    const sp: Array<[number, number]> = [];
    for (const [x, y] of pts) {
      const sx = x * SS;
      const sy = y * SS;
      sp.push([sx, sy]);
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    const y0 = Math.max(this.clipY0, Math.floor(minY));
    const y1 = Math.min(this.clipY1, Math.ceil(maxY));
    const n = sp.length;
    const xs: number[] = [];
    for (let py = y0; py < y1; py++) {
      const fy = py + 0.5;
      xs.length = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const [xi, yi] = sp[i]!;
        const [xj, yj] = sp[j]!;
        if ((yi <= fy && yj > fy) || (yj <= fy && yi > fy)) {
          xs.push(xi + ((fy - yi) * (xj - xi)) / (yj - yi));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const ax = xs[k]!;
        const bx = xs[k + 1]!;
        const ix0 = Math.max(this.clipX0, Math.floor(ax));
        const ix1 = Math.min(this.clipX1, Math.ceil(bx));
        for (let px = ix0; px < ix1; px++) {
          const left = Math.max(px, ax);
          const right = Math.min(px + 1, bx);
          const cov = right - left;
          if (cov > 0) this.blendPx(px, py, c, alpha * cov);
        }
      }
    }
  }

  downsampleToRGB(): Uint8Array {
    const out = new Uint8Array(OUT_W * OUT_H * 3);
    const src = this.data;
    const sw = this.w;
    for (let y = 0; y < OUT_H; y++) {
      const sy0 = y * 2;
      const sy1 = sy0 + 1;
      for (let x = 0; x < OUT_W; x++) {
        const sx0 = x * 2;
        const sx1 = sx0 + 1;
        const i00 = (sy0 * sw + sx0) * 3;
        const i10 = (sy0 * sw + sx1) * 3;
        const i01 = (sy1 * sw + sx0) * 3;
        const i11 = (sy1 * sw + sx1) * 3;
        const o = (y * OUT_W + x) * 3;
        out[o] = (src[i00]! + src[i10]! + src[i01]! + src[i11]! + 2) >> 2;
        out[o + 1] = (src[i00 + 1]! + src[i10 + 1]! + src[i01 + 1]! + src[i11 + 1]! + 2) >> 2;
        out[o + 2] = (src[i00 + 2]! + src[i10 + 2]! + src[i01 + 2]! + src[i11 + 2]! + 2) >> 2;
      }
    }
    return out;
  }
}

// ============================================================================
// 3. Self-Contained Dual Typography Engine
//    (A) Smooth Bézier Proportional Editorial Font (Display, Headlines, Decks)
//    (B) Crisp 5x7 Proportional Bitmap Font (Chart Axes, Micro-Metadata)
// ============================================================================

type StrokeOp =
  | readonly ['L', number, number, number, number]
  | readonly ['Q', number, number, number, number, number, number]
  | readonly ['D', number, number, number]; // dot (cx, cy, rMul)

interface VectorGlyph {
  w: number;
  ops: ReadonlyArray<StrokeOp>;
}

const VFONT: Record<string, VectorGlyph> = {
  ' ': { w: 3.4, ops: [] },
  A: { w: 6.8, ops: [['L', 0.5, 10, 3.4, 0], ['L', 3.4, 0, 6.3, 10], ['L', 1.5, 6.8, 5.3, 6.8]] },
  B: {
    w: 6.8,
    ops: [
      ['L', 0.8, 0, 0.8, 10], ['L', 0.8, 0, 3.8, 0],
      ['Q', 3.8, 0, 6.0, 0, 6.0, 2.3], ['Q', 6.0, 2.3, 6.0, 4.7, 3.8, 4.7],
      ['L', 0.8, 4.7, 4.0, 4.7],
      ['Q', 4.0, 4.7, 6.3, 4.7, 6.3, 7.4], ['Q', 6.3, 7.4, 6.3, 10, 3.9, 10],
      ['L', 3.9, 10, 0.8, 10],
    ],
  },
  C: {
    w: 6.5,
    ops: [
      ['Q', 6.0, 2.0, 5.2, 0, 3.4, 0], ['Q', 3.4, 0, 0.7, 0, 0.7, 5.0],
      ['Q', 0.7, 5.0, 0.7, 10, 3.4, 10], ['Q', 3.4, 10, 5.2, 10, 6.0, 8.0],
    ],
  },
  D: {
    w: 6.9,
    ops: [
      ['L', 0.8, 0, 0.8, 10], ['L', 0.8, 0, 3.1, 0],
      ['Q', 3.1, 0, 6.3, 0, 6.3, 5.0], ['Q', 6.3, 5.0, 6.3, 10, 3.1, 10],
      ['L', 3.1, 10, 0.8, 10],
    ],
  },
  E: { w: 5.9, ops: [['L', 0.8, 0, 0.8, 10], ['L', 0.8, 0, 5.4, 0], ['L', 0.8, 4.9, 4.7, 4.9], ['L', 0.8, 10, 5.5, 10]] },
  F: { w: 5.7, ops: [['L', 0.8, 0, 0.8, 10], ['L', 0.8, 0, 5.3, 0], ['L', 0.8, 5.0, 4.6, 5.0]] },
  G: {
    w: 6.9,
    ops: [
      ['Q', 6.0, 2.0, 5.2, 0, 3.5, 0], ['Q', 3.5, 0, 0.7, 0, 0.7, 5.0],
      ['Q', 0.7, 5.0, 0.7, 10, 3.6, 10], ['Q', 3.6, 10, 6.2, 10, 6.2, 7.6],
      ['L', 6.2, 7.6, 6.2, 5.3], ['L', 3.7, 5.3, 6.2, 5.3],
    ],
  },
  H: { w: 6.6, ops: [['L', 0.8, 0, 0.8, 10], ['L', 5.8, 0, 5.8, 10], ['L', 0.8, 4.9, 5.8, 4.9]] },
  I: { w: 2.8, ops: [['L', 1.4, 0, 1.4, 10]] },
  J: { w: 5.4, ops: [['L', 4.5, 0, 4.5, 7.2], ['Q', 4.5, 7.2, 4.5, 10, 2.5, 10], ['Q', 2.5, 10, 0.7, 10, 0.7, 8.0]] },
  K: { w: 6.5, ops: [['L', 0.8, 0, 0.8, 10], ['L', 5.8, 0, 1.0, 5.5], ['L', 2.3, 4.2, 6.0, 10]] },
  L: { w: 5.6, ops: [['L', 0.8, 0, 0.8, 10], ['L', 0.8, 10, 5.2, 10]] },
  M: { w: 8.2, ops: [['L', 0.8, 10, 0.8, 0], ['L', 0.8, 0, 4.1, 6.5], ['L', 4.1, 6.5, 7.4, 0], ['L', 7.4, 0, 7.4, 10]] },
  N: { w: 6.6, ops: [['L', 0.8, 10, 0.8, 0], ['L', 0.8, 0, 5.8, 10], ['L', 5.8, 10, 5.8, 0]] },
  O: {
    w: 7.2,
    ops: [
      ['Q', 3.6, 0, 0.7, 0, 0.7, 5.0], ['Q', 0.7, 5.0, 0.7, 10, 3.6, 10],
      ['Q', 3.6, 10, 6.5, 10, 6.5, 5.0], ['Q', 6.5, 5.0, 6.5, 0, 3.6, 0],
    ],
  },
  P: {
    w: 6.5,
    ops: [
      ['L', 0.8, 0, 0.8, 10], ['L', 0.8, 0, 3.6, 0],
      ['Q', 3.6, 0, 6.0, 0, 6.0, 2.7], ['Q', 6.0, 2.7, 6.0, 5.4, 3.6, 5.4],
      ['L', 3.6, 5.4, 0.8, 5.4],
    ],
  },
  Q: {
    w: 7.2,
    ops: [
      ['Q', 3.6, 0, 0.7, 0, 0.7, 5.0], ['Q', 0.7, 5.0, 0.7, 10, 3.6, 10],
      ['Q', 3.6, 10, 6.5, 10, 6.5, 5.0], ['Q', 6.5, 5.0, 6.5, 0, 3.6, 0],
      ['L', 4.5, 7.4, 6.7, 10.6],
    ],
  },
  R: {
    w: 6.6,
    ops: [
      ['L', 0.8, 0, 0.8, 10], ['L', 0.8, 0, 3.6, 0],
      ['Q', 3.6, 0, 6.0, 0, 6.0, 2.6], ['Q', 6.0, 2.6, 6.0, 5.2, 3.6, 5.2],
      ['L', 3.6, 5.2, 0.8, 5.2], ['L', 3.6, 5.2, 6.1, 10],
    ],
  },
  S: {
    w: 6.4,
    ops: [
      ['Q', 5.7, 1.7, 5.0, 0, 3.2, 0], ['Q', 3.2, 0, 0.8, 0, 0.8, 2.3],
      ['Q', 0.8, 2.3, 0.8, 4.4, 3.3, 4.9], ['Q', 3.3, 4.9, 5.9, 5.4, 5.9, 7.6],
      ['Q', 5.9, 7.6, 5.9, 10, 3.2, 10], ['Q', 3.2, 10, 1.2, 10, 0.6, 8.2],
    ],
  },
  T: { w: 6.2, ops: [['L', 0.4, 0, 5.8, 0], ['L', 3.1, 0, 3.1, 10]] },
  U: {
    w: 6.6,
    ops: [
      ['L', 0.8, 0, 0.8, 6.8], ['Q', 0.8, 6.8, 0.8, 10, 3.3, 10],
      ['Q', 3.3, 10, 5.8, 10, 5.8, 6.8], ['L', 5.8, 6.8, 5.8, 0],
    ],
  },
  V: { w: 6.6, ops: [['L', 0.5, 0, 3.3, 10], ['L', 3.3, 10, 6.1, 0]] },
  W: { w: 8.6, ops: [['L', 0.5, 0, 2.1, 10], ['L', 2.1, 10, 4.3, 3.4], ['L', 4.3, 3.4, 6.5, 10], ['L', 6.5, 10, 8.1, 0]] },
  X: { w: 6.4, ops: [['L', 0.6, 0, 5.8, 10], ['L', 5.8, 0, 0.6, 10]] },
  Y: { w: 6.4, ops: [['L', 0.5, 0, 3.2, 5.2], ['L', 5.9, 0, 3.2, 5.2], ['L', 3.2, 5.2, 3.2, 10]] },
  Z: { w: 6.2, ops: [['L', 0.6, 0, 5.6, 0], ['L', 5.6, 0, 0.6, 10], ['L', 0.6, 10, 5.6, 10]] },

  // Lowercase proportional glyphs (x-height y=3.3..10.0, ascender 0, descender 12.6)
  a: {
    w: 5.5,
    ops: [
      ['Q', 0.9, 4.3, 1.5, 3.2, 3.0, 3.2], ['Q', 3.0, 3.2, 4.8, 3.2, 4.8, 5.2],
      ['L', 4.8, 5.2, 4.8, 10],
      ['Q', 4.8, 6.3, 3.2, 6.1, 2.3, 6.3], ['Q', 2.3, 6.3, 0.6, 6.6, 0.6, 8.2],
      ['Q', 0.6, 8.2, 0.6, 10, 2.5, 10], ['Q', 2.5, 10, 4.2, 10, 4.8, 8.6],
    ],
  },
  b: {
    w: 5.7,
    ops: [
      ['L', 0.8, 0, 0.8, 10],
      ['Q', 0.8, 4.5, 1.5, 3.2, 3.1, 3.2], ['Q', 3.1, 3.2, 5.1, 3.2, 5.1, 6.6],
      ['Q', 5.1, 6.6, 5.1, 10, 3.1, 10], ['Q', 3.1, 10, 1.5, 10, 0.8, 8.6],
    ],
  },
  c: {
    w: 5.2,
    ops: [
      ['Q', 4.7, 4.5, 4.1, 3.2, 2.8, 3.2], ['Q', 2.8, 3.2, 0.6, 3.2, 0.6, 6.6],
      ['Q', 0.6, 6.6, 0.6, 10, 2.8, 10], ['Q', 2.8, 10, 4.2, 10, 4.7, 8.7],
    ],
  },
  d: {
    w: 5.7,
    ops: [
      ['L', 4.9, 0, 4.9, 10],
      ['Q', 4.9, 4.5, 4.2, 3.2, 2.6, 3.2], ['Q', 2.6, 3.2, 0.6, 3.2, 0.6, 6.6],
      ['Q', 0.6, 6.6, 0.6, 10, 2.6, 10], ['Q', 2.6, 10, 4.2, 10, 4.9, 8.6],
    ],
  },
  e: {
    w: 5.5,
    ops: [
      ['L', 0.7, 6.4, 4.9, 6.4], ['Q', 4.9, 6.4, 4.9, 3.2, 2.8, 3.2],
      ['Q', 2.8, 3.2, 0.6, 3.2, 0.6, 6.6], ['Q', 0.6, 6.6, 0.6, 10, 2.9, 10],
      ['Q', 2.9, 10, 4.3, 10, 4.8, 8.9],
    ],
  },
  f: { w: 3.7, ops: [['Q', 3.4, 0.2, 1.6, 0, 1.6, 2.2], ['L', 1.6, 2.2, 1.6, 10], ['L', 0.4, 3.5, 3.3, 3.5]] },
  g: {
    w: 5.7,
    ops: [
      ['L', 4.9, 3.3, 4.9, 10.6], ['Q', 4.9, 10.6, 4.9, 12.8, 2.7, 12.8], ['Q', 2.7, 12.8, 1.2, 12.8, 0.8, 11.7],
      ['Q', 4.9, 4.5, 4.2, 3.2, 2.6, 3.2], ['Q', 2.6, 3.2, 0.6, 3.2, 0.6, 6.5],
      ['Q', 0.6, 6.5, 0.6, 9.8, 2.6, 9.8], ['Q', 2.6, 9.8, 4.2, 9.8, 4.9, 8.4],
    ],
  },
  h: { w: 5.6, ops: [['L', 0.8, 0, 0.8, 10], ['Q', 0.8, 5.0, 1.4, 3.2, 3.0, 3.2], ['Q', 3.0, 3.2, 4.8, 3.2, 4.8, 5.4], ['L', 4.8, 5.4, 4.8, 10]] },
  i: { w: 2.4, ops: [['L', 1.2, 3.4, 1.2, 10], ['D', 1.2, 0.9, 0.72]] },
  j: { w: 2.8, ops: [['L', 1.6, 3.4, 1.6, 11.0], ['Q', 1.6, 11.0, 1.6, 12.7, 0.2, 12.7], ['D', 1.6, 0.9, 0.72]] },
  k: { w: 5.3, ops: [['L', 0.8, 0, 0.8, 10], ['L', 4.7, 3.3, 1.0, 7.0], ['L', 2.2, 5.8, 4.9, 10]] },
  l: { w: 2.4, ops: [['L', 1.2, 0, 1.2, 10]] },
  m: {
    w: 8.2,
    ops: [
      ['L', 0.8, 3.3, 0.8, 10],
      ['Q', 0.8, 4.8, 1.3, 3.2, 2.5, 3.2], ['Q', 2.5, 3.2, 4.1, 3.2, 4.1, 5.2], ['L', 4.1, 5.2, 4.1, 10],
      ['Q', 4.1, 4.8, 4.6, 3.2, 5.9, 3.2], ['Q', 5.9, 3.2, 7.4, 3.2, 7.4, 5.2], ['L', 7.4, 5.2, 7.4, 10],
    ],
  },
  n: { w: 5.6, ops: [['L', 0.8, 3.3, 0.8, 10], ['Q', 0.8, 5.0, 1.4, 3.2, 3.0, 3.2], ['Q', 3.0, 3.2, 4.8, 3.2, 4.8, 5.4], ['L', 4.8, 5.4, 4.8, 10]] },
  o: {
    w: 5.7,
    ops: [
      ['Q', 2.85, 3.2, 0.6, 3.2, 0.6, 6.6], ['Q', 0.6, 6.6, 0.6, 10, 2.85, 10],
      ['Q', 2.85, 10, 5.1, 10, 5.1, 6.6], ['Q', 5.1, 6.6, 5.1, 3.2, 2.85, 3.2],
    ],
  },
  p: {
    w: 5.7,
    ops: [
      ['L', 0.8, 3.3, 0.8, 12.8],
      ['Q', 0.8, 4.5, 1.5, 3.2, 3.1, 3.2], ['Q', 3.1, 3.2, 5.1, 3.2, 5.1, 6.6],
      ['Q', 5.1, 6.6, 5.1, 10, 3.1, 10], ['Q', 3.1, 10, 1.5, 10, 0.8, 8.6],
    ],
  },
  q: {
    w: 5.7,
    ops: [
      ['L', 4.9, 3.3, 4.9, 12.8],
      ['Q', 4.9, 4.5, 4.2, 3.2, 2.6, 3.2], ['Q', 2.6, 3.2, 0.6, 3.2, 0.6, 6.6],
      ['Q', 0.6, 6.6, 0.6, 10, 2.6, 10], ['Q', 2.6, 10, 4.2, 10, 4.9, 8.6],
    ],
  },
  r: { w: 3.8, ops: [['L', 0.8, 3.3, 0.8, 10], ['Q', 0.8, 5.4, 1.4, 3.2, 3.4, 3.3]] },
  s: {
    w: 5.0,
    ops: [
      ['Q', 4.4, 4.3, 3.8, 3.2, 2.5, 3.2], ['Q', 2.5, 3.2, 0.7, 3.2, 0.7, 4.8],
      ['Q', 0.7, 4.8, 0.7, 6.2, 2.6, 6.6], ['Q', 2.6, 6.6, 4.5, 7.0, 4.5, 8.4],
      ['Q', 4.5, 8.4, 4.5, 10, 2.5, 10], ['Q', 2.5, 10, 1.0, 10, 0.6, 8.8],
    ],
  },
  t: { w: 3.7, ops: [['L', 1.6, 0.9, 1.6, 8.4], ['Q', 1.6, 8.4, 1.6, 10, 3.2, 10], ['L', 0.4, 3.5, 3.2, 3.5]] },
  u: { w: 5.6, ops: [['L', 0.8, 3.3, 0.8, 7.6], ['Q', 0.8, 7.6, 0.8, 10, 2.6, 10], ['Q', 2.6, 10, 4.3, 10, 4.8, 8.4], ['L', 4.8, 3.3, 4.8, 10]] },
  v: { w: 5.2, ops: [['L', 0.5, 3.3, 2.6, 10], ['L', 2.6, 10, 4.7, 3.3]] },
  w: { w: 7.4, ops: [['L', 0.5, 3.3, 1.9, 10], ['L', 1.9, 10, 3.7, 4.8], ['L', 3.7, 4.8, 5.5, 10], ['L', 5.5, 10, 6.9, 3.3]] },
  x: { w: 5.1, ops: [['L', 0.6, 3.3, 4.5, 10], ['L', 4.5, 3.3, 0.6, 10]] },
  y: { w: 5.2, ops: [['L', 0.5, 3.3, 2.6, 9.8], ['L', 4.7, 3.3, 1.9, 12.2], ['Q', 1.9, 12.2, 1.5, 12.8, 0.6, 12.8]] },
  z: { w: 4.9, ops: [['L', 0.6, 3.3, 4.4, 3.3], ['L', 4.4, 3.3, 0.6, 10], ['L', 0.6, 10, 4.4, 10]] },

  // Digits 0-9
  '0': {
    w: 6.4,
    ops: [
      ['Q', 3.2, 0, 0.7, 0, 0.7, 5.0], ['Q', 0.7, 5.0, 0.7, 10, 3.2, 10],
      ['Q', 3.2, 10, 5.7, 10, 5.7, 5.0], ['Q', 5.7, 5.0, 5.7, 0, 3.2, 0],
    ],
  },
  '1': { w: 4.8, ops: [['L', 1.0, 2.0, 2.9, 0], ['L', 2.9, 0, 2.9, 10], ['L', 0.9, 10, 4.4, 10]] },
  '2': {
    w: 6.2,
    ops: [
      ['Q', 0.7, 2.4, 0.9, 0, 3.2, 0], ['Q', 3.2, 0, 5.6, 0, 5.6, 2.6],
      ['Q', 5.6, 2.6, 5.6, 4.6, 3.4, 6.7], ['L', 3.4, 6.7, 0.6, 10], ['L', 0.6, 10, 5.8, 10],
    ],
  },
  '3': {
    w: 6.2,
    ops: [
      ['Q', 0.8, 1.7, 1.4, 0, 3.2, 0], ['Q', 3.2, 0, 5.5, 0, 5.5, 2.4],
      ['Q', 5.5, 2.4, 5.5, 4.7, 2.7, 4.7], ['Q', 2.7, 4.7, 5.7, 4.7, 5.7, 7.4],
      ['Q', 5.7, 7.4, 5.7, 10, 3.1, 10], ['Q', 3.1, 10, 1.1, 10, 0.6, 8.2],
    ],
  },
  '4': { w: 6.4, ops: [['L', 4.6, 10, 4.6, 0], ['L', 4.6, 0, 0.5, 6.9], ['L', 0.5, 6.9, 6.0, 6.9]] },
  '5': {
    w: 6.2,
    ops: [
      ['L', 5.4, 0, 1.1, 0], ['L', 1.1, 0, 0.8, 4.6],
      ['Q', 0.8, 4.6, 2.0, 3.7, 3.3, 3.7], ['Q', 3.3, 3.7, 5.7, 3.7, 5.7, 6.9],
      ['Q', 5.7, 6.9, 5.7, 10, 3.1, 10], ['Q', 3.1, 10, 1.1, 10, 0.6, 8.4],
    ],
  },
  '6': {
    w: 6.4,
    ops: [
      ['Q', 5.4, 1.3, 4.7, 0, 3.3, 0], ['Q', 3.3, 0, 0.7, 0, 0.7, 5.4],
      ['Q', 0.7, 5.4, 0.7, 10, 3.3, 10], ['Q', 3.3, 10, 5.8, 10, 5.8, 6.9],
      ['Q', 5.8, 6.9, 5.8, 4.1, 3.3, 4.1], ['Q', 3.3, 4.1, 0.9, 4.1, 0.7, 6.2],
    ],
  },
  '7': { w: 6.0, ops: [['L', 0.6, 0, 5.6, 0], ['L', 5.6, 0, 2.1, 10]] },
  '8': {
    w: 6.4,
    ops: [
      ['Q', 3.2, 0, 0.9, 0, 0.9, 2.4], ['Q', 0.9, 2.4, 0.9, 4.7, 3.2, 4.7],
      ['Q', 3.2, 4.7, 5.5, 4.7, 5.5, 2.4], ['Q', 5.5, 2.4, 5.5, 0, 3.2, 0],
      ['Q', 3.2, 4.7, 0.6, 4.7, 0.6, 7.4], ['Q', 0.6, 7.4, 0.6, 10, 3.2, 10],
      ['Q', 3.2, 10, 5.8, 10, 5.8, 7.4], ['Q', 5.8, 7.4, 5.8, 4.7, 3.2, 4.7],
    ],
  },
  '9': {
    w: 6.4,
    ops: [
      ['Q', 1.0, 8.7, 1.7, 10, 3.1, 10], ['Q', 3.1, 10, 5.7, 10, 5.7, 4.6],
      ['Q', 5.7, 4.6, 5.7, 0, 3.1, 0], ['Q', 3.1, 0, 0.6, 0, 0.6, 3.1],
      ['Q', 0.6, 3.1, 0.6, 5.9, 3.1, 5.9], ['Q', 3.1, 5.9, 5.5, 5.9, 5.7, 3.8],
    ],
  },

  // Punctuation
  '.': { w: 2.2, ops: [['D', 1.1, 9.6, 0.78]] },
  ',': { w: 2.4, ops: [['D', 1.2, 9.4, 0.72], ['Q', 1.5, 9.6, 1.4, 11.2, 0.6, 11.9]] },
  ':': { w: 2.2, ops: [['D', 1.1, 3.8, 0.74], ['D', 1.1, 9.4, 0.74]] },
  ';': { w: 2.5, ops: [['D', 1.2, 3.8, 0.74], ['D', 1.2, 9.3, 0.74], ['Q', 1.5, 9.5, 1.4, 11.1, 0.6, 11.8]] },
  '-': { w: 4.2, ops: [['L', 0.6, 5.6, 3.6, 5.6]] },
  '+': { w: 5.4, ops: [['L', 0.6, 5.4, 4.8, 5.4], ['L', 2.7, 2.8, 2.7, 8.0]] },
  '/': { w: 4.4, ops: [['L', 3.8, 0, 0.6, 10.4]] },
  '%': {
    w: 7.4,
    ops: [
      ['L', 6.2, 0, 1.2, 10],
      ['Q', 2.0, 0.2, 0.7, 0.2, 0.7, 1.9], ['Q', 0.7, 1.9, 0.7, 3.6, 2.0, 3.6],
      ['Q', 2.0, 3.6, 3.3, 3.6, 3.3, 1.9], ['Q', 3.3, 1.9, 3.3, 0.2, 2.0, 0.2],
      ['Q', 5.4, 6.4, 4.1, 6.4, 4.1, 8.1], ['Q', 4.1, 8.1, 4.1, 9.8, 5.4, 9.8],
      ['Q', 5.4, 9.8, 6.7, 9.8, 6.7, 8.1], ['Q', 6.7, 8.1, 6.7, 6.4, 5.4, 6.4],
    ],
  },
  '(': { w: 3.4, ops: [['Q', 2.7, 0, 0.6, 5.0, 2.7, 10.5]] },
  ')': { w: 3.4, ops: [['Q', 0.7, 0, 2.8, 5.0, 0.7, 10.5]] },
  "'": { w: 2.0, ops: [['L', 1.0, 0, 1.0, 2.8]] },
  '~': { w: 5.6, ops: [['Q', 0.5, 5.8, 1.6, 3.8, 2.8, 5.4], ['Q', 2.8, 5.4, 4.0, 7.0, 5.1, 5.0]] },
  '|': { w: 2.6, ops: [['L', 1.3, 0, 1.3, 10]] },
  '•': { w: 3.6, ops: [['D', 1.8, 5.2, 1.15]] },
  '$': {
    w: 6.4,
    ops: [
      ['L', 3.2, -0.7, 3.2, 10.8],
      ['Q', 5.6, 2.0, 5.0, 0.5, 3.2, 0.5], ['Q', 3.2, 0.5, 0.9, 0.5, 0.9, 2.6],
      ['Q', 0.9, 2.6, 0.9, 4.5, 3.3, 5.0], ['Q', 3.3, 5.0, 5.7, 5.5, 5.7, 7.4],
      ['Q', 5.7, 7.4, 5.7, 9.5, 3.2, 9.5], ['Q', 3.2, 9.5, 1.2, 9.5, 0.7, 8.0],
    ],
  },
  '&': {
    w: 6.8,
    ops: [
      ['Q', 5.6, 10, 1.0, 4.4, 1.2, 2.0], ['Q', 1.2, 2.0, 1.2, 0, 3.0, 0],
      ['Q', 3.0, 0, 4.6, 0, 4.6, 1.8], ['Q', 4.6, 1.8, 4.6, 3.4, 2.4, 4.8],
      ['Q', 2.4, 4.8, 0.6, 6.0, 0.6, 7.8], ['Q', 0.6, 7.8, 0.6, 10, 2.8, 10],
      ['Q', 2.8, 10, 4.6, 10, 6.0, 6.6],
    ],
  },
};

const KERN_PAIRS: Record<string, number> = {
  AV: -0.65, AW: -0.5, AT: -0.55, AY: -0.6,
  VA: -0.65, WA: -0.5, TA: -0.55, YA: -0.6,
  TO: -0.4, TY: -0.3, LT: -0.55, LY: -0.5,
  FA: -0.55, PA: -0.5, KY: -0.35, YO: -0.45,
  Te: -0.35, To: -0.35, Tr: -0.25, Va: -0.45,
  Wa: -0.35, We: -0.3, Yo: -0.4, Ye: -0.4,
  '7.': -0.6, '4.': -0.3, 'F.': -0.6, 'P.': -0.5,
  'Y.': -0.6, 'T.': -0.5, 'U.': -0.25,
};

function measureVectorText(text: string, size: number, tracking = 0.75): number {
  const scale = size / 10;
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (!(ch in VFONT)) {
      console.error(`[MISSING VFONT GLYPH] "${ch}" in "${text}"`);
    }
    const g = VFONT[ch] ?? VFONT[' ']!;
    w += g.w * scale;
    if (i + 1 < text.length) {
      const pair = ch + text[i + 1]!;
      const k = KERN_PAIRS[pair] ?? 0;
      w += (tracking + k) * scale;
    }
  }
  return w;
}

function drawVectorText(
  surf: Surface,
  text: string,
  x: number,
  y: number,
  size: number,
  weight: number,
  color: RGB,
  opts?: { align?: 'left' | 'center' | 'right'; tracking?: number; alpha?: number; maxWidth?: number; label?: string },
): number {
  const tracking = opts?.tracking ?? 0.75;
  const alpha = opts?.alpha ?? 1;
  const align = opts?.align ?? 'left';
  const totalW = measureVectorText(text, size, tracking);
  if (opts?.maxWidth !== undefined && totalW > opts.maxWidth + 0.5) {
    console.error(`[LAYOUT OVERFLOW] "${text}" (${opts.label ?? 'text'}): ${totalW.toFixed(1)}px > max ${opts.maxWidth}px`);
  }
  let cx = x;
  if (align === 'center') cx = x - totalW / 2;
  else if (align === 'right') cx = x - totalW;

  const scale = size / 10;
  const lw = Math.max(0.85, size * weight);

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (!(ch in VFONT)) {
      console.error(`[MISSING VFONT GLYPH] "${ch}" in "${text}"`);
    }
    const g = VFONT[ch] ?? VFONT[' ']!;
    for (const op of g.ops) {
      if (op[0] === 'L') {
        surf.drawSegment(cx + op[1] * scale, y + op[2] * scale, cx + op[3] * scale, y + op[4] * scale, lw, color, alpha);
      } else if (op[0] === 'Q') {
        surf.drawQuadBezier(
          cx + op[1] * scale, y + op[2] * scale,
          cx + op[3] * scale, y + op[4] * scale,
          cx + op[5] * scale, y + op[6] * scale,
          lw, color, alpha, 12,
        );
      } else if (op[0] === 'D') {
        surf.fillCircle(cx + op[1] * scale, y + op[2] * scale, lw * op[3], color, alpha);
      }
    }
    cx += g.w * scale;
    if (i + 1 < text.length) {
      const k = KERN_PAIRS[ch + text[i + 1]!] ?? 0;
      cx += (tracking + k) * scale;
    }
  }
  return totalW;
}

// Self-contained crisp 5x7 proportional bitmap font for fine chart ticks, datelines & print metadata
const BFONT_5X7: Record<string, readonly string[]> = {
  ' ': ['...', '...', '...', '...', '...', '...', '...'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#..##', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '###'],
  J: ['..###', '...#.', '...#.', '...#.', '#..#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#...#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '0': ['.###.', '#..##', '#.#.#', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['.#.', '##.', '.#.', '.#.', '.#.', '.#.', '###'],
  '2': ['.###.', '#...#', '....#', '..##.', '.#...', '#....', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '####.', '#...#', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  '.': ['.', '.', '.', '.', '.', '.', '#'],
  ',': ['..', '..', '..', '..', '..', '.#', '#.'],
  ':': ['.', '.', '#', '.', '.', '#', '.'],
  '-': ['....', '....', '....', '####', '....', '....', '....'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  '/': ['....#', '...#.', '...#.', '..#..', '.#...', '.#...', '#....'],
  '%': ['##..#', '##.#.', '..#..', '..#..', '.#.##', '#..##', '.....'],
  '(': ['.#', '#.', '#.', '#.', '#.', '#.', '.#'],
  ')': ['#.', '.#', '.#', '.#', '.#', '.#', '#.'],
  '•': ['...', '...', '.#.', '###', '.#.', '...', '...'],
  '~': ['.....', '.....', '.##.#', '#..#.', '.....', '.....', '.....'],
  '&': ['.##..', '#..#.', '#.#..', '.##..', '#..##', '#..#.', '.##.#'],
  "'": ['#', '#', '.', '.', '.', '.', '.'],
  '!': ['#', '#', '#', '#', '#', '.', '#'],
  '$': ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..'],
};

function measureBitmapText(text: string, pxSize: number): number {
  const up = text.toUpperCase();
  let cols = 0;
  for (let i = 0; i < up.length; i++) {
    const ch = up[i]!;
    const g = BFONT_5X7[ch] ?? BFONT_5X7[' ']!;
    cols += g[0]!.length + (i + 1 < up.length ? 1 : 0);
  }
  return cols * pxSize;
}

function drawBitmapText(
  surf: Surface,
  text: string,
  x: number,
  y: number,
  pxSize: number,
  color: RGB,
  align: 'left' | 'center' | 'right' = 'left',
  alpha = 1,
): number {
  const up = text.toUpperCase();
  const totalW = measureBitmapText(up, pxSize);
  let cx = x;
  if (align === 'center') cx = x - totalW / 2;
  else if (align === 'right') cx = x - totalW;

  for (let i = 0; i < up.length; i++) {
    const ch = up[i]!;
    if (!(ch in BFONT_5X7)) {
      console.error(`[MISSING BFONT GLYPH] "${ch}" in "${text}"`);
    }
    const g = BFONT_5X7[ch] ?? BFONT_5X7[' ']!;
    const gw = g[0]!.length;
    for (let row = 0; row < g.length; row++) {
      const line = g[row]!;
      for (let col = 0; col < gw; col++) {
        if (line[col] === '#') {
          surf.fillRect(cx + col * pxSize, y + row * pxSize, pxSize, pxSize, color, alpha);
        }
      }
    }
    cx += (gw + 1) * pxSize;
  }
  return totalW;
}

// ============================================================================
// 4. Shared Editorial UI Helpers
// ============================================================================

function drawKickerPill(surf: Surface, x: number, y: number, label: string, bg: RGB): number {
  const fontSize = 9.5;
  const padX = 8;
  const tw = measureVectorText(label, fontSize, 1.0);
  const pw = Math.ceil(tw + padX * 2);
  const ph = 18;
  surf.fillRoundedRect(x, y, pw, ph, 2.5, bg);
  drawVectorText(surf, label, x + padX, y + 4.3, fontSize, 0.145, PAL.ivory, { tracking: 1.0 });
  return pw;
}

function drawCardShell(surf: Surface, x: number, y: number, w: number, h: number, accent: RGB, barH = 3.5): void {
  // Subtle drop shadow
  surf.fillRect(x + 2, y + 3, w, h, { r: 198, g: 190, b: 174 }, 0.45);
  // Crisp paper card body
  surf.fillRect(x, y, w, h, PAL.card);
  surf.strokeRect(x, y, w, h, 1, PAL.rule);
  // Top accent bar
  surf.fillRect(x, y, w, barH, accent);
}

// ============================================================================
// 5. Masthead & Date Banner (Y = 0..104)
// ============================================================================

function drawMasthead(surf: Surface): void {
  // Deep navy broadsheet header band
  surf.fillGradientV(0, 0, OUT_W, 70, PAL.navy, PAL.navyMid);
  surf.fillRect(0, 0, OUT_W, 4, PAL.gold);
  surf.fillRect(0, 68, OUT_W, 2, PAL.gold);

  // Left editorial globe mark
  const gx = 56;
  const gy = 36;
  const gr = 19;
  surf.fillCircle(gx, gy, gr, { r: 24, g: 56, b: 92 });
  surf.strokeCircle(gx, gy, gr, 1.4, PAL.gold);
  // Latitude / longitude lines
  surf.drawSegment(gx - gr, gy, gx + gr, gy, 0.9, PAL.gold, 0.55);
  surf.drawSegment(gx, gy - gr, gx, gy + gr, 0.9, PAL.gold, 0.55);
  surf.drawQuadBezier(gx - 15, gy - 9, gx, gy - 6, gx + 15, gy - 9, 0.9, PAL.gold, 0.5);
  surf.drawQuadBezier(gx - 15, gy + 9, gx, gy + 6, gx + 15, gy + 9, 0.9, PAL.gold, 0.5);
  surf.drawQuadBezier(gx, gy - gr, gx - 11, gy, gx, gy + gr, 0.9, PAL.gold, 0.55);
  surf.drawQuadBezier(gx, gy - gr, gx + 11, gy, gx, gy + gr, 0.9, PAL.gold, 0.55);
  // Subtle gold landmass hints
  surf.fillPolygon([[gx - 11, gy - 8], [gx - 3, gy - 11], [gx - 2, gy - 3], [gx - 8, gy + 1]], PAL.goldBright, 0.72);
  surf.fillPolygon([[gx + 2, gy - 10], [gx + 12, gy - 6], [gx + 10, gy + 3], [gx + 3, gy + 1]], PAL.goldBright, 0.72);
  surf.fillPolygon([[gx + 4, gy + 4], [gx + 10, gy + 5], [gx + 7, gy + 13], [gx + 3, gy + 10]], PAL.goldBright, 0.65);

  // Ornamental gold rules framing the title
  surf.fillRect(88, 32, 78, 1.2, PAL.gold, 0.68);
  surf.fillRect(88, 37, 58, 1.2, PAL.gold, 0.40);
  surf.fillRect(OUT_W - 180, 32, 76, 1.2, PAL.gold, 0.68);
  surf.fillRect(OUT_W - 160, 37, 56, 1.2, PAL.gold, 0.40);

  // Right edition badge (crisp gold-framed broadsheet box with generous inner margin)
  surf.fillRoundedRect(OUT_W - 92, 16, 70, 38, 3, { r: 22, g: 38, b: 64 });
  surf.strokeRect(OUT_W - 92, 16, 70, 38, 1.2, PAL.gold, 0.9);
  drawVectorText(surf, 'GLOBAL', OUT_W - 57, 22, 8.8, 0.155, PAL.goldBright, { align: 'center', tracking: 0.9 });
  surf.fillRect(OUT_W - 82, 34, 50, 0.8, PAL.gold, 0.5);
  drawVectorText(surf, 'DEC 04', OUT_W - 57, 39, 9.2, 0.155, PAL.ivory, { align: 'center', tracking: 0.85 });

  // Centered authoritative masthead title
  drawVectorText(surf, 'THE WORLD DISPATCH', OUT_W / 2, 18.5, 32.5, 0.138, PAL.ivory, {
    align: 'center',
    tracking: 1.5,
    maxWidth: 630,
    label: 'masthead',
  });

  // High-contrast Crimson Date Banner (Y = 70..104)
  surf.fillGradientV(0, 70, OUT_W, 34, PAL.crimsonBright, PAL.crimsonDark);
  surf.fillRect(0, 70, OUT_W, 1, PAL.ivory, 0.28);
  surf.fillRect(0, 104, OUT_W, 3, { r: 160, g: 150, b: 136 }, 0.55);

  // Crisp edition captions flanking date banner
  drawVectorText(surf, 'ONE DAY IN WORLD NEWS', 24, 82.5, 9.0, 0.145, PAL.ivory, { align: 'left', tracking: 0.9, alpha: 0.92 });
  drawVectorText(surf, '16 STORIES • 6 CONTINENTS', OUT_W - 24, 82.5, 9.0, 0.145, PAL.ivory, { align: 'right', tracking: 0.9, alpha: 0.92, maxWidth: 245, label: 'banner-right' });

  // Giant Unmistakable Date Centerpiece (legible even at 300px wide!)
  const dateText = 'FRIDAY, 4 DECEMBER 2026';
  const dateW = drawVectorText(surf, dateText, OUT_W / 2, 78, 18, 0.152, PAL.white, {
    align: 'center',
    tracking: 1.35,
    maxWidth: 480,
    label: 'date-banner',
  });
  // Flanking gold diamonds
  const dl = OUT_W / 2 - dateW / 2 - 16;
  const dr = OUT_W / 2 + dateW / 2 + 16;
  surf.fillPolygon([[dl, 83], [dl + 4, 87], [dl, 91], [dl - 4, 87]], PAL.goldBright);
  surf.fillPolygon([[dr, 83], [dr + 4, 87], [dr, 91], [dr - 4, 87]], PAL.goldBright);
}

// ============================================================================
// 6. Lead Story 1: U.S. Economy — Payrolls Drop 6,000 (X=20..608, Y=109..415)
// ============================================================================

function drawLeadEconomy(surf: Surface): void {
  const x = 20;
  const y = 109;
  const w = 588;
  const h = 306;
  drawCardShell(surf, x, y, w, h, PAL.crimson, 4);

  const ix = x + 16;
  drawKickerPill(surf, ix, y + 10, '1 • NORTH AMERICA • ECONOMY', PAL.crimson);
  drawVectorText(surf, 'BLS REPORT • NOV 2026', x + w - 16, y + 14.5, 8.8, 0.14, PAL.inkMuted, { align: 'right', tracking: 0.85 });

  // Bold 2-line hero headline
  drawVectorText(surf, 'U.S. PAYROLLS DROP 6,000', ix, y + 33, 23.5, 0.152, PAL.ink, {
    tracking: 0.75,
    maxWidth: 556,
    label: 'lead1-h1',
  });
  drawVectorText(surf, 'IN SHOCK NOVEMBER SLUMP', ix, y + 61, 23.5, 0.152, PAL.crimsonDark, {
    tracking: 0.75,
    maxWidth: 556,
    label: 'lead1-h2',
  });

  // ---- Left Panel: Editorial Bar Chart (X = 36..412, H = 160) ----
  const cx = ix;
  const cy = y + 89;
  const cw = 376;
  const ch = 160;
  surf.fillRect(cx, cy, cw, ch, PAL.cardAlt);
  surf.strokeRect(cx, cy, cw, ch, 1, PAL.rule);

  drawBitmapText(surf, 'MONTHLY NONFARM PAYROLL CHANGE (THOUSANDS)', cx + 10, cy + 7, 1.0, PAL.inkMuted, 'left');

  // Chart plot area (generous top clearance for +144K label)
  const px0 = cx + 46;
  const px1 = cx + cw - 12;
  const pyTop = cy + 35;
  const pyZero = cy + 121; // zero axis
  const pyBot = cy + 141;
  const scalePerK = (pyZero - pyTop) / 160; // +160K at top

  // Subtle horizontal gridlines
  for (const val of [150, 100, 50]) {
    const gy = pyZero - val * scalePerK;
    surf.fillRect(px0, gy, px1 - px0, 0.8, PAL.rule, 0.85);
    drawBitmapText(surf, `+${val}K`, px0 - 6, gy - 3.5, 1.0, PAL.inkMuted, 'right');
  }
  drawBitmapText(surf, '0', px0 - 6, pyZero - 3.5, 1.0, PAL.ink, 'right');

  // Dashed Consensus Forecast Line (+88K)
  const estY = pyZero - 88 * scalePerK;
  surf.drawDashedLine(px0, estY, px1, estY, 1.4, 5, 4, PAL.amber, 0.9);
  surf.fillRoundedRect(px1 - 96, estY - 14, 94, 12, 2, { r: 248, g: 232, b: 205 });
  drawBitmapText(surf, '+88K FORECAST', px1 - 49, estY - 11.5, 1.0, PAL.amber, 'center');

  // Bold zero baseline
  surf.fillRect(px0, pyZero, px1 - px0, 1.6, PAL.ink, 0.85);

  // Bar 1: SEP (+3K revised)
  const b1x = px0 + 28;
  const bw = 64;
  const b1h = Math.max(4, 3 * scalePerK);
  surf.fillRect(b1x, pyZero - b1h, bw, b1h, { r: 108, g: 136, b: 168 });
  drawVectorText(surf, '+3K', b1x + bw / 2, pyZero - b1h - 16, 12.5, 0.15, PAL.inkBody, { align: 'center' });
  drawBitmapText(surf, 'SEP (REV)', b1x + bw / 2, pyBot + 5, 1.0, PAL.inkMuted, 'center');

  // Bar 2: OCT (+144K revised)
  const b2x = px0 + 124;
  const b2h = 144 * scalePerK;
  surf.fillGradientV(b2x, pyZero - b2h, bw, b2h, PAL.navyLight, PAL.navyMid);
  surf.fillRect(b2x, pyZero - b2h, bw, 3, PAL.gold);
  drawVectorText(surf, '+144K', b2x + bw / 2, pyZero - b2h - 16, 12.5, 0.155, PAL.navy, { align: 'center' });
  drawBitmapText(surf, 'OCT (REV)', b2x + bw / 2, pyBot + 5, 1.0, PAL.inkMuted, 'center');

  // Bar 3: NOV (-6K shock drop below zero!)
  const b3x = px0 + 220;
  const b3h = 15; // visually unmistakable dip below zero while labeled accurately -6,000
  surf.fillGradientV(b3x, pyZero + 1.5, bw, b3h, PAL.crimsonBright, PAL.crimsonDark);
  // Crisp highlight callout box above zero pointing down to Nov bar
  surf.fillRoundedRect(b3x - 10, pyZero - 42, bw + 20, 26, 3, PAL.crimson);
  drawVectorText(surf, '-6,000', b3x + bw / 2, pyZero - 36, 14.5, 0.16, PAL.white, { align: 'center', tracking: 0.6 });
  // Small crimson pointer triangle
  surf.fillPolygon([
    [b3x + bw / 2 - 5, pyZero - 16],
    [b3x + bw / 2 + 5, pyZero - 16],
    [b3x + bw / 2, pyZero - 7],
  ], PAL.crimson);
  drawBitmapText(surf, 'NOV 2026', b3x + bw / 2, pyBot + 5, 1.0, PAL.crimsonDark, 'center');

  // ---- Right Panel: 3 Stacked Key Stat Callout Tiles (X = 424..592) ----
  const sx = cx + cw + 12;
  const sw = x + w - 16 - sx; // 168px
  const stats: ReadonlyArray<{ val: string; label: string; sub: string; col: RGB }> = [
    { val: '4.0%', label: 'JOBLESS RATE', sub: 'DOWN FROM 4.1%', col: PAL.navy },
    { val: '-78K', label: 'PRIOR REVISIONS', sub: 'SEP & OCT CUT', col: PAL.crimson },
    { val: '3.0%', label: 'WAGE GROWTH', sub: 'SLOWEST SINCE 2021', col: PAL.amber },
  ];
  for (let i = 0; i < stats.length; i++) {
    const st = stats[i]!;
    const ty = cy + i * 55;
    const th = 49;
    surf.fillRect(sx, ty, sw, th, PAL.cardAlt);
    surf.strokeRect(sx, ty, sw, th, 1, PAL.rule);
    surf.fillRect(sx, ty, 4, th, st.col);
    drawVectorText(surf, st.val, sx + 12, ty + 5, 18.2, 0.16, st.col, { tracking: 0.55 });
    drawVectorText(surf, st.label, sx + 12, ty + 27, 8.2, 0.15, PAL.ink, { tracking: 0.7 });
    drawBitmapText(surf, st.sub, sx + 12, ty + 38.5, 1.0, PAL.inkMuted, 'left');
  }

  // ---- Bottom 2-line Factual Deck (same 14.2px size as v8) ----
  drawVectorText(
    surf,
    'Payrolls shed 6,000 vs 86-90K est.; prior 2 mos cut 78K.',
    ix, y + 258, 14.2, 0.144, PAL.ink,
    { tracking: 0.48, maxWidth: 556, label: 'lead1-d1' },
  );
  drawVectorText(
    surf,
    'Wall Street dips; Treasuries rally ahead of Dec 9 Fed.',
    ix, y + 281, 14.2, 0.144, PAL.inkBody,
    { tracking: 0.48, maxWidth: 556, label: 'lead1-d2' },
  );
}

// ============================================================================
// 7. Lead Story 2: Strait of Hormuz F-16 Down & Rescue (X=622..1004, Y=109..415)
// ============================================================================

function drawLeadHormuz(surf: Surface): void {
  const x = 622;
  const y = 109;
  const w = 382;
  const h = 306;
  drawCardShell(surf, x, y, w, h, PAL.amber, 4);

  const ix = x + 16;
  const iw = w - 32; // 350px
  drawKickerPill(surf, ix, y + 10, '2 • MIDDLE EAST • PERSIAN GULF', PAL.amber);

  // 2-line Bold Headline
  drawVectorText(surf, 'U.S. F-16 DOWN NEAR', ix, y + 33, 20.5, 0.152, PAL.ink, {
    tracking: 0.7,
    maxWidth: iw,
    label: 'lead2-h1',
  });
  drawVectorText(surf, 'HORMUZ; PILOT SAVED', ix, y + 59, 20.5, 0.152, PAL.amber, {
    tracking: 0.7,
    maxWidth: iw,
    label: 'lead2-h2',
  });

  // ---- Bespoke Editorial Illustration: Dusk Rescue in Strait of Hormuz ----
  const ax = ix;
  const ay = y + 85;
  const aw = iw; // 350
  const ah = 146;
  surf.setClip(ax, ay, aw, ah);

  // Layered dusk sky
  surf.fillGradientV(ax, ay, aw, 92, { r: 17, g: 31, b: 56 }, { r: 72, g: 66, b: 86 });
  surf.fillGradientV(ax, ay + 52, aw, 46, { r: 170, g: 84, b: 42 }, { r: 246, g: 188, b: 98 }, 0.88);
  // Setting sun halo near horizon
  surf.fillRadialGlow(ax + 266, ay + 88, 64, { r: 252, g: 205, b: 118 }, 0.68);
  surf.fillCircle(ax + 266, ay + 88, 16, { r: 255, g: 230, b: 162 }, 0.92);

  // Far dark strait mountain silhouettes (Musandam & northern shore)
  surf.fillPolygon([
    [ax, ay + 96], [ax, ay + 76], [ax + 28, ay + 69], [ax + 58, ay + 79],
    [ax + 96, ay + 74], [ax + 132, ay + 89], [ax + 158, ay + 96],
  ], { r: 28, g: 38, b: 54 });
  surf.fillPolygon([
    [ax + 228, ay + 96], [ax + 264, ay + 83], [ax + 296, ay + 69],
    [ax + 328, ay + 76], [ax + aw, ay + 65], [ax + aw, ay + 96],
  ], { r: 24, g: 33, b: 48 });

  // Bold Smoke & Contrail Arc behind pitching-down F-16 (cleanly below locator tag!)
  surf.drawQuadBezier(ax + 12, ay + 30, ax + 62, ay + 28, ax + 112, ay + 47, 5.5, { r: 36, g: 40, b: 48 }, 0.65);
  surf.drawQuadBezier(ax + 26, ay + 30, ax + 70, ay + 30, ax + 114, ay + 48, 2.4, { r: 214, g: 196, b: 172 }, 0.55);
  // Billowing dark smoke puffs along F-16 descent trail
  const trailPuffs: ReadonlyArray<readonly [number, number, number, number]> = [
    [ax + 38, ay + 31, 6.2, 0.45],
    [ax + 58, ay + 33, 7.2, 0.52],
    [ax + 78, ay + 37, 8.2, 0.60],
    [ax + 96, ay + 42, 8.8, 0.68],
    [ax + 112, ay + 48, 8.0, 0.78],
  ];
  for (const [sx, sy, sr, sa] of trailPuffs) {
    surf.fillCircle(sx, sy, sr, { r: 44, g: 46, b: 56 }, sa);
    surf.fillCircle(sx + 1.5, sy - 1.5, sr * 0.55, { r: 162, g: 132, b: 108 }, sa * 0.45);
  }
  // Fire/afterburner distress flare at tail of F-16
  surf.fillRadialGlow(ax + 114, ay + 48, 16, { r: 248, g: 118, b: 36 }, 0.85);
  surf.fillPolygon([
    [ax + 116, ay + 49], [ax + 101, ay + 41], [ax + 107, ay + 49], [ax + 100, ay + 54],
  ], { r: 246, g: 122, b: 38 }, 0.92);
  surf.fillCircle(ax + 112, ay + 48, 4.5, { r: 255, g: 222, b: 118 }, 0.95);

  // Enlarged, Unmistakable F-16 Fighting Falcon pitching downward toward strait (~62px long)
  const jx = ax + 136;
  const jy = ay + 55;
  // Swept far wing (upper silhouette)
  surf.fillPolygon([
    [jx - 8, jy - 3], [jx - 16, jy - 19], [jx - 4, jy - 17], [jx + 10, jy + 1],
  ], { r: 26, g: 34, b: 48 });
  // Vertical tailfin (classic tall single F-16 fin)
  surf.fillPolygon([
    [jx - 24, jy - 6], [jx - 28, jy - 24], [jx - 18, jy - 21], [jx - 11, jy - 3],
  ], { r: 18, g: 24, b: 36 });
  // Main sleek fuselage angled down-right
  surf.fillPolygon([
    [jx - 26, jy - 7], [jx + 6, jy + 1], [jx + 34, jy + 14], [jx + 14, jy + 11],
    [jx - 8, jy + 6], [jx - 28, jy - 1],
  ], { r: 22, g: 29, b: 42 });
  // Upper fuselage sunlight rim highlight for crisp contrast
  surf.drawSegment(jx - 24, jy - 6, jx + 30, jy + 13, 1.4, { r: 238, g: 204, b: 146 }, 0.82);
  // Swept near delta wing + ventral intake
  surf.fillPolygon([
    [jx - 4, jy + 2], [jx - 18, jy + 16], [jx - 4, jy + 16], [jx + 12, jy + 8],
  ], { r: 40, g: 50, b: 66 });
  // Bubble canopy highlight (golden glint)
  surf.fillPolygon([
    [jx + 1, jy - 1], [jx + 12, jy + 2], [jx + 16, jy + 6], [jx + 4, jy + 3],
  ], { r: 252, g: 214, b: 126 }, 0.88);

  // Deep teal Persian Gulf sea with layered swells
  surf.fillGradientV(ax, ay + 92, aw, ah - 92, { r: 16, g: 60, b: 82 }, { r: 9, g: 32, b: 48 });
  // Sun reflection ripples on sea
  for (let r = 0; r < 6; r++) {
    const ry = ay + 97 + r * 8;
    const rw = 42 - r * 5;
    surf.fillRect(ax + 266 - rw / 2, ry, rw, 2, { r: 250, g: 200, b: 114 }, 0.52 - r * 0.06);
  }
  // Stylized wave ridges
  for (let wy = 0; wy < 3; wy++) {
    const base = ay + 106 + wy * 15;
    for (let wx = ax - 10; wx < ax + aw; wx += 48) {
      surf.drawQuadBezier(wx, base, wx + 24, base - 4, wx + 48, base, 1.3, { r: 86, g: 146, b: 170 }, 0.35);
    }
  }

  // Focal Element 2: Descending Ejected Pilot & Parachute (right-center, balanced with jet)
  const px = ax + 242;
  const py = ay + 35;
  surf.fillPolygon([
    [px - 21, py + 7], [px - 17, py - 4], [px - 7, py - 11], [px + 7, py - 11],
    [px + 17, py - 4], [px + 21, py + 7],
  ], { r: 234, g: 98, b: 34 });
  surf.fillPolygon([
    [px - 12, py + 7], [px - 9, py - 9], [px - 3.5, py - 11], [px - 3.5, py + 7],
  ], PAL.ivory);
  surf.fillPolygon([
    [px + 3.5, py + 7], [px + 3.5, py - 11], [px + 9, py - 9], [px + 12, py + 7],
  ], PAL.ivory);
  surf.drawSegment(px - 19, py + 7, px, py + 31, 0.95, PAL.ivory, 0.88);
  surf.drawSegment(px - 7, py + 7, px, py + 31, 0.95, PAL.ivory, 0.88);
  surf.drawSegment(px + 7, py + 7, px, py + 31, 0.95, PAL.ivory, 0.88);
  surf.drawSegment(px + 19, py + 7, px, py + 31, 0.95, PAL.ivory, 0.88);
  surf.fillCircle(px, py + 32, 3, PAL.ink);
  surf.fillRect(px - 2.5, py + 35, 5, 8, PAL.ink);

  // Focal Element 3: Bolder, Larger U.S. Autonomous Rescue Drone Boat & High-Contrast Radar Arcs
  const bx = ax + 114;
  const by = ay + 123;
  // Wide churning white foam wake & bow spray
  surf.fillPolygon([
    [ax + 8, by + 6], [bx - 4, by - 1], [bx - 4, by + 11], [ax + 8, by + 15],
  ], PAL.ivory, 0.62);
  surf.drawSegment(ax + 16, by + 7, bx - 2, by + 3, 2.4, PAL.white, 0.88);
  surf.drawQuadBezier(bx + 68, by + 7, bx + 84, by + 1, bx + 98, by + 9, 2.2, PAL.white, 0.85);
  surf.drawQuadBezier(bx + 72, by + 10, bx + 88, by + 7, bx + 102, by + 13, 1.4, PAL.ivory, 0.6);
  // Larger angular USV hull (~90px long, high-contrast light hull + dark waterline)
  surf.fillPolygon([
    [bx - 10, by + 8], [bx + 70, by + 8], [bx + 88, by - 5], [bx + 54, by - 8], [bx - 6, by - 3],
  ], { r: 230, g: 236, b: 242 });
  surf.fillPolygon([
    [bx - 10, by + 8], [bx + 70, by + 8], [bx + 76, by + 2], [bx - 8, by + 2],
  ], { r: 34, g: 46, b: 62 });
  surf.drawSegment(bx - 6, by - 3, bx + 54, by - 8, 1.3, PAL.white, 0.9);
  // Distinct angular sensor superstructure & tall radar mast
  surf.fillPolygon([
    [bx + 20, by - 5], [bx + 44, by - 5], [bx + 38, by - 16], [bx + 24, by - 16],
  ], { r: 32, g: 44, b: 62 });
  surf.fillRect(bx + 26, by - 13, 10, 3, PAL.goldBright, 0.85);
  surf.drawSegment(bx + 32, by - 16, bx + 32, by - 29, 2.0, PAL.ivory);
  surf.fillCircle(bx + 32, by - 30, 3.2, PAL.goldBright);

  // High-Contrast Rescue Radar / Beacon Arcs sweeping boldly toward the pilot
  for (let a = 1; a <= 3; a++) {
    const r = a * 14;
    surf.drawQuadBezier(
      bx + 38 + r * 0.65, by - 35 - r * 0.35,
      bx + 46 + r * 1.0, by - 22 - r * 0.12,
      bx + 42 + r * 0.7, by - 9,
      2.1, PAL.goldBright, 0.92 - a * 0.15,
    );
  }

  // Corner locator tag inside illustration (crisp 1.0px bitmap)
  surf.fillRect(ax + 8, ay + 8, 114, 16, PAL.navy, 0.86);
  drawBitmapText(surf, 'STRAIT OF HORMUZ', ax + 14, ay + 12.5, 1.0, PAL.goldBright, 'left');

  surf.clearClip();
  surf.strokeRect(ax, ay, aw, ah, 1.2, PAL.ruleDark);

  // ---- 3-line Factual Deck (same 13.8px size as v8) ----
  drawVectorText(surf, 'USAF jet down near strait; pilot', ix, y + 239, 13.8, 0.144, PAL.ink, { tracking: 0.45, maxWidth: iw, label: 'lead2-d1' });
  drawVectorText(surf, 'saved by U.S. drone boat. Cause', ix, y + 260, 13.8, 0.144, PAL.inkBody, { tracking: 0.45, maxWidth: iw, label: 'lead2-d2' });
  drawVectorText(surf, 'probed; Iran mine claim disputed.', ix, y + 281, 13.8, 0.144, PAL.inkBody, { tracking: 0.45, maxWidth: iw, label: 'lead2-d3' });
}

// ============================================================================
// 8. 2x2 Illustrated Feature Cards (Y = 421..747)
// ============================================================================

function drawFeatureFrame(
  surf: Surface,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: RGB,
  kicker: string,
  h1: string,
  h2: string,
  deck: readonly string[],
  drawArt: (ax: number, ay: number, aw: number, ah: number) => void,
): void {
  drawCardShell(surf, x, y, w, h, accent, 3.5);

  // Left artwork panel (158 x 138)
  const ax = x + 11;
  const ay = y + 11;
  const aw = 158;
  const ah = 138;
  surf.setClip(ax, ay, aw, ah);
  drawArt(ax, ay, aw, ah);
  surf.clearClip();
  surf.strokeRect(ax, ay, aw, ah, 1.1, PAL.ruleDark);

  // Right editorial text block
  const tx = x + 183;
  const tw = w - 196; // 289px
  drawKickerPill(surf, tx, y + 9, kicker, accent);
  drawVectorText(surf, h1, tx, y + 32, 18.2, 0.152, PAL.ink, { tracking: 0.65, maxWidth: tw, label: kicker + '-h1' });
  drawVectorText(surf, h2, tx, y + 55, 18.2, 0.152, accent, { tracking: 0.65, maxWidth: tw, label: kicker + '-h2' });

  // Subtle hairline divider
  surf.fillRect(tx, y + 79, tw, 1, PAL.rule);

  // 3-line enlarged factual summary (same 14.0px size as v8)
  for (let i = 0; i < deck.length; i++) {
    drawVectorText(surf, deck[i]!, tx, y + 87 + i * 21.5, 14.0, 0.144, i === 0 ? PAL.ink : PAL.inkBody, {
      tracking: 0.44,
      maxWidth: tw,
      label: `${kicker}-d${i + 1}`,
    });
  }
}

// Card 3: Kyiv Official Day of Mourning
function drawCardKyiv(surf: Surface): void {
  drawFeatureFrame(
    surf, 20, 421, 485, 160, PAL.slateBlue,
    '3 • EUROPE • UKRAINE',
    'KYIV MOURNS AFTER',
    'DEADLY AIR STRIKES',
    [
      'Dec 4 Day of Mourning after',
      'Dec 2-3 drone strikes hit a',
      'mall, killing 13+ civilians.',
    ],
    (ax, ay, aw, ah) => {
      // Solemn dusk twilight sky
      surf.fillGradientV(ax, ay, aw, ah, { r: 17, g: 28, b: 48 }, { r: 54, g: 74, b: 106 });
      surf.fillCircle(ax + 20, ay + 12, 1.1, PAL.ivory, 0.55);
      surf.fillCircle(ax + 72, ay + 9, 1.1, PAL.ivory, 0.5);
      surf.fillCircle(ax + 140, ay + 13, 1.2, PAL.ivory, 0.55);

      // Enlarged Iconic Kyiv St. Sophia Cathedral & Hillside Skyline (readable from art alone!)
      const sx = ax + 76; // cathedral center
      // Distant Kyiv hillside roofs on far left & right
      surf.fillPolygon([
        [ax, ay + ah], [ax, ay + 108], [ax + 26, ay + 100], [ax + 38, ay + 106],
        [ax + aw, ay + 106], [ax + aw, ay + ah],
      ], { r: 22, g: 31, b: 48 });

      // St. Sophia Cathedral whitewashed Baroque body
      surf.fillRect(sx - 44, ay + 92, 88, 46, { r: 122, g: 136, b: 158 });
      surf.fillRect(sx - 28, ay + 76, 56, 62, { r: 146, g: 160, b: 180 });
      // Warm golden candlelit glow on right cathedral facade
      surf.fillRect(sx + 6, ay + 76, 22, 62, { r: 214, g: 188, b: 146 }, 0.35);
      surf.fillRect(sx + 26, ay + 92, 18, 46, { r: 214, g: 188, b: 146 }, 0.32);
      // Curved Baroque pediment gables & dark roof bands
      surf.fillPolygon([
        [sx - 30, ay + 78], [sx, ay + 66], [sx + 30, ay + 78],
      ], { r: 34, g: 58, b: 74 });
      surf.fillRect(sx - 46, ay + 91, 92, 4, { r: 34, g: 58, b: 74 });
      // Glowing arched church windows
      for (const wx of [sx - 16, sx, sx + 16]) {
        surf.fillRect(wx - 3.5, ay + 96, 7, 15, PAL.goldBright, 0.85);
        surf.fillCircle(wx, ay + 96, 3.5, PAL.goldBright, 0.85);
      }
      for (const wx of [sx - 36, sx + 36]) {
        surf.fillRect(wx - 3, ay + 110, 6, 12, PAL.gold, 0.72);
        surf.fillCircle(wx, ay + 110, 3, PAL.gold, 0.72);
      }

      // Monumental Multi-Domed Golden Onion Domes of St. Sophia (5 domes + Orthodox crosses!)
      const drawGoldDome = (dx: number, dy: number, rx: number, ry: number, drumH: number): void => {
        surf.fillRect(dx - rx * 0.72, dy + ry * 0.5, rx * 1.44, drumH, { r: 168, g: 180, b: 196 });
        surf.fillRect(dx - rx * 0.18, dy + ry * 0.7, rx * 0.36, drumH * 0.55, PAL.navy, 0.65);
        surf.fillEllipse(dx, dy, rx, ry, PAL.gold);
        surf.fillPolygon([[dx, dy - ry - 7], [dx - rx * 0.48, dy - ry * 0.3], [dx + rx * 0.48, dy - ry * 0.3]], PAL.gold);
        surf.fillEllipse(dx + rx * 0.25, dy - ry * 0.08, rx * 0.38, ry * 0.74, PAL.goldBright, 0.68);
        const topY = dy - ry - 14;
        surf.drawSegment(dx, topY, dx, dy - ry - 5, 1.3, PAL.goldBright);
        surf.drawSegment(dx - 3.5, topY + 3.5, dx + 3.5, topY + 3.5, 1.2, PAL.goldBright);
      };
      drawGoldDome(sx - 34, ay + 73, 9.5, 10.0, 13);
      drawGoldDome(sx + 34, ay + 73, 9.5, 10.0, 13);
      drawGoldDome(sx - 17, ay + 61, 10.5, 11.0, 12);
      drawGoldDome(sx + 17, ay + 61, 10.5, 11.0, 12);
      drawGoldDome(sx, ay + 47, 15.5, 16.0, 15);

      // Flagpole on left with Ukrainian flag lowered unmistakably to HALF-MAST
      const fx = ax + 17;
      surf.drawSegment(fx, ay + 10, fx, ay + 118, 2.4, { r: 212, g: 218, b: 226 });
      surf.fillCircle(fx, ay + 9, 3.2, PAL.goldBright);
      surf.fillPolygon([
        [fx + 1.5, ay + 41], [fx + 21, ay + 44], [fx + 43, ay + 42], [fx + 41, ay + 53], [fx + 20, ay + 55], [fx + 1.5, ay + 53],
      ], { r: 28, g: 112, b: 204 }); // Ukraine blue
      surf.fillPolygon([
        [fx + 1.5, ay + 53], [fx + 20, ay + 55], [fx + 41, ay + 53], [fx + 39, ay + 64], [fx + 19, ay + 66], [fx + 1.5, ay + 64],
      ], { r: 248, g: 208, b: 54 }); // Ukraine yellow
      surf.fillPolygon([
        [fx + 16, ay + 43], [fx + 25, ay + 44], [fx + 23, ay + 65], [fx + 14, ay + 65],
      ], { r: 18, g: 28, b: 48 }, 0.14);

      // Foreground warm glowing memorial candle (right foreground)
      const cx = ax + 131;
      const flameY = ay + 68;
      surf.fillRadialGlow(cx, flameY, 40, { r: 252, g: 178, b: 64 }, 0.58);
      surf.fillRadialGlow(cx, flameY, 18, { r: 255, g: 226, b: 128 }, 0.78);
      surf.fillRect(cx - 11, ay + 82, 22, 56, { r: 246, g: 238, b: 220 });
      surf.fillRect(cx + 3, ay + 82, 8, 56, { r: 214, g: 202, b: 180 });
      surf.fillRect(cx - 11, ay + 82, 22, 12, { r: 252, g: 218, b: 146 }, 0.35);
      surf.fillEllipse(cx - 6, ay + 89, 2.0, 4.8, PAL.ivory);
      surf.fillEllipse(cx, ay + 82, 11, 3.0, PAL.ivory);
      surf.drawSegment(cx, ay + 82, cx, ay + 75, 1.4, PAL.ink);
      surf.fillPolygon([
        [cx, ay + 51], [cx + 7.2, ay + 66], [cx + 5.2, ay + 74], [cx, ay + 77],
        [cx - 5.2, ay + 74], [cx - 7.2, ay + 66],
      ], { r: 238, g: 122, b: 32 });
      surf.fillPolygon([
        [cx, ay + 59], [cx + 3.8, ay + 68], [cx, ay + 74], [cx - 3.8, ay + 68],
      ], { r: 255, g: 245, b: 188 });
    },
  );
}

// Card 4: Gaza International Stabilization Force (30-60 Days)
function drawCardGaza(surf: Surface): void {
  drawFeatureFrame(
    surf, 519, 421, 485, 160, PAL.teal,
    '4 • MIDDLE EAST • GAZA',
    'GAZA FORCE COULD',
    'ENTER IN 30 TO 60 DAYS',
    [
      'Board of Peace envoy tells AP',
      'troops near entry; police',
      'training begins soon in Egypt.',
    ],
    (ax, ay, aw, ah) => {
      // High-contrast Eastern Mediterranean map backdrop (deep sea left, warm sand Levant/Sinai right)
      surf.fillGradientV(ax, ay, aw, ah, { r: 224, g: 202, b: 162 }, { r: 202, g: 176, b: 134 });
      surf.fillPolygon([
        [ax, ay], [ax + 94, ay], [ax + 76, ay + 40], [ax + 56, ay + 76],
        [ax + 34, ay + 106], [ax, ay + 112],
      ], { r: 20, g: 72, b: 108 });
      surf.fillPolygon([
        [ax + 84, ay], [ax + 94, ay], [ax + 76, ay + 40], [ax + 56, ay + 76],
        [ax + 34, ay + 106], [ax + 24, ay + 106], [ax + 46, ay + 72], [ax + 66, ay + 36],
      ], { r: 44, g: 118, b: 148 }, 0.72);
      surf.drawQuadBezier(ax + 94, ay, ax + 66, ay + 59, ax + 34, ay + 106, 2.0, { r: 16, g: 52, b: 74 });
      surf.fillPolygon([
        [ax + 70, ay + 44], [ax + 82, ay + 49], [ax + 64, ay + 82], [ax + 51, ay + 76],
      ], { r: 196, g: 146, b: 56 }, 0.78);
      surf.drawSegment(ax + 70, ay + 44, ax + 82, ay + 49, 1.3, PAL.navy, 0.8);
      surf.drawSegment(ax + 82, ay + 49, ax + 64, ay + 82, 1.3, PAL.navy, 0.8);
      surf.drawSegment(ax + 64, ay + 82, ax + 51, ay + 76, 1.3, PAL.navy, 0.8);
      surf.drawDashedLine(ax + 51, ay + 76, ax + 82, ay + 104, 1.3, 4, 3, { r: 112, g: 88, b: 58 }, 0.85);
      for (let gx = ax + 32; gx < ax + aw; gx += 40) {
        surf.fillRect(gx, ay, 0.8, ah - 34, { r: 255, g: 255, b: 255 }, 0.16);
      }
      for (let gy = ay + 28; gy < ay + ah - 34; gy += 36) {
        surf.fillRect(ax, gy, aw, 0.8, { r: 255, g: 255, b: 255 }, 0.16);
      }
      drawBitmapText(surf, 'MED. SEA', ax + 8, ay + 6, 1.0, PAL.ivory, 'left', 0.88);

      // Enlarged, Bold Olive Wreath (high-contrast bright sage on sea side, rich emerald on land side)
      const cx = ax + aw / 2 + 2;
      const cy = ay + 51;
      surf.drawQuadBezier(cx - 10, cy + 45, cx - 62, cy + 29, cx - 51, cy - 31, 2.7, { r: 162, g: 214, b: 178 });
      surf.drawQuadBezier(cx + 10, cy + 45, cx + 62, cy + 29, cx + 51, cy - 31, 2.7, { r: 18, g: 82, b: 68 });
      const leftLeaves: ReadonlyArray<readonly [number, number, number, number]> = [
        [-47, 23, -64, 14], [-53, 4, -69, -5], [-50, -15, -64, -26],
        [-36, 34, -33, 18], [-43, 15, -33, 1], [-40, -7, -30, -19],
      ];
      for (const [lx, ly, tx, ty] of leftLeaves) {
        const mx = (lx + tx) / 2;
        const my = (ly + ty) / 2;
        surf.fillPolygon([
          [cx + lx, cy + ly], [cx + mx - 3.3, cy + my - 4.2], [cx + tx, cy + ty], [cx + mx + 3.3, cy + my + 4.2],
        ], { r: 122, g: 204, b: 158 });
        surf.drawSegment(cx + lx, cy + ly, cx + tx, cy + ty, 0.85, { r: 222, g: 244, b: 224 }, 0.78);
        surf.fillPolygon([
          [cx - lx, cy + ly], [cx - mx + 3.3, cy + my - 4.2], [cx - tx, cy + ty], [cx - mx - 3.3, cy + my + 4.2],
        ], { r: 30, g: 122, b: 96 });
        surf.drawSegment(cx - lx, cy + ly, cx - tx, cy + ty, 0.85, { r: 16, g: 72, b: 56 }, 0.82);
      }

      // Enlarged High-Contrast Navy & Gold Diplomatic Timeframe Seal (r = 39)
      surf.fillCircle(cx + 2, cy + 3, 39, PAL.ink, 0.30);
      surf.fillCircle(cx, cy, 39, PAL.navy);
      surf.strokeCircle(cx, cy, 39, 2.6, PAL.gold);
      surf.strokeCircle(cx, cy, 34, 1.0, PAL.goldBright, 0.65);
      drawVectorText(surf, '30-60', cx, cy - 18.5, 19.5, 0.165, PAL.white, { align: 'center', tracking: 0.35 });
      drawVectorText(surf, 'DAYS', cx, cy + 7, 13.0, 0.155, PAL.goldBright, { align: 'center', tracking: 1.35 });

      // High-Contrast Deep Navy Milestone Bar at Bottom
      const ty = ay + 117;
      surf.fillRect(ax, ay + 104, aw, 34, PAL.navy);
      surf.fillRect(ax, ay + 104, aw, 1.5, PAL.gold, 0.8);
      surf.drawSegment(ax + 26, ty, ax + aw - 26, ty, 2.2, PAL.goldBright, 0.85);
      const steps: ReadonlyArray<readonly [number, string]> = [
        [ax + 26, 'OK'],
        [ax + aw / 2, 'POLICE'],
        [ax + aw - 26, 'ISF'],
      ];
      for (const [sx, lbl] of steps) {
        surf.fillCircle(sx, ty, 4.8, PAL.tealLight);
        surf.strokeCircle(sx, ty, 4.8, 1.2, PAL.goldBright);
        surf.fillCircle(sx, ty, 1.9, PAL.white);
        drawBitmapText(surf, lbl, sx, ty + 8, 1.0, PAL.ivory, 'center');
      }
    },
  );
}

// Card 5: Indonesia Papua Riots Toll Hits 62 Dead
function drawCardPapua(surf: Surface): void {
  drawFeatureFrame(
    surf, 20, 587, 485, 160, PAL.crimson,
    '5 • ASIA-PACIFIC • INDONESIA',
    'PAPUA RIOTS TOLL',
    'CLIMBS TO 62 DEAD',
    [
      'Police confirm 62 dead, 69',
      'hurt and 11,000+ displaced;',
      '39 killed in Wamena alone.',
    ],
    (ax, ay, aw, ah) => {
      // Ocean map backdrop with crisp lat/lon graticule
      surf.fillGradientV(ax, ay, aw, ah, { r: 212, g: 228, b: 235 }, { r: 186, g: 209, b: 221 });
      for (let gx = ax + 26; gx < ax + aw; gx += 32) {
        surf.fillRect(gx, ay, 0.8, ah, { r: 152, g: 178, b: 192 }, 0.55);
      }
      for (let gy = ay + 24; gy < ay + ah; gy += 32) {
        surf.fillRect(ax, gy, aw, 0.8, { r: 152, g: 178, b: 192 }, 0.55);
      }

      // Stylized map silhouette of western New Guinea (Indonesian Papua)
      const papuaPoly: ReadonlyArray<readonly [number, number]> = [
        [ax + 12, ay + 36], [ax + 26, ay + 24], [ax + 44, ay + 28], [ax + 48, ay + 42],
        [ax + 64, ay + 46], [ax + 80, ay + 33], [ax + 112, ay + 31], [ax + 145, ay + 42],
        [ax + 147, ay + 101], [ax + 120, ay + 97], [ax + 96, ay + 83], [ax + 68, ay + 73],
        [ax + 45, ay + 62], [ax + 24, ay + 56],
      ];
      surf.fillPolygon(papuaPoly.map(([px, py]) => [px + 2, py + 3] as const), { r: 120, g: 144, b: 158 }, 0.45);
      surf.fillPolygon(papuaPoly, { r: 222, g: 202, b: 164 });
      for (let i = 0; i < papuaPoly.length; i++) {
        const [x1, y1] = papuaPoly[i]!;
        const [x2, y2] = papuaPoly[(i + 1) % papuaPoly.length]!;
        surf.drawSegment(x1, y1, x2, y2, 1.3, { r: 138, g: 118, b: 84 });
      }
      surf.drawDashedLine(ax + 146, ay + 42, ax + 147, ay + 101, 1.2, 4, 3, PAL.inkMuted);

      for (const [mx, my] of [[84, 50], [94, 52], [104, 51], [90, 62]] as const) {
        surf.drawSegment(ax + mx - 4, ay + my + 2, ax + mx, ay + my - 2, 0.9, { r: 158, g: 136, b: 98 }, 0.6);
        surf.drawSegment(ax + mx, ay + my - 2, ax + mx + 4, ay + my + 2, 0.9, { r: 158, g: 136, b: 98 }, 0.6);
      }

      drawBitmapText(surf, 'PAPUA, INDONESIA', ax + 9, ay + 6, 1.0, PAL.navy, 'left');

      const sites: ReadonlyArray<{ x: number; y: number; r: number; lbl: string; lx: number; ly: number; halo: RGB }> = [
        { x: ax + 115, y: ay + 61, r: 11.5, lbl: 'WAMENA', lx: ax + 120, ly: ay + 81, halo: { r: 222, g: 202, b: 164 } },
        { x: ax + 133, y: ay + 41, r: 7.5, lbl: 'JAYAPURA', lx: ax + 111, ly: ay + 19, halo: { r: 204, g: 222, b: 230 } },
        { x: ax + 76, y: ay + 59, r: 7.5, lbl: 'PANIAI', lx: ax + 46, ly: ay + 77, halo: { r: 194, g: 215, b: 225 } },
      ];
      for (const s of sites) {
        surf.fillCircle(s.x, s.y, s.r, PAL.crimsonBright, 0.24);
        surf.strokeCircle(s.x, s.y, s.r, 1.1, PAL.crimson, 0.68);
        surf.fillCircle(s.x, s.y, 3.5, PAL.crimson);
        surf.fillCircle(s.x, s.y, 1.3, PAL.white);
        const lw = measureBitmapText(s.lbl, 1.0);
        surf.fillRoundedRect(s.lx - lw / 2 - 2.5, s.ly - 1.5, lw + 5, 10, 1.5, s.halo, 0.85);
        drawBitmapText(surf, s.lbl, s.lx, s.ly, 1.0, PAL.ink, 'center');
      }

      surf.fillRect(ax, ay + ah - 30, aw, 30, PAL.crimsonDark);
      drawVectorText(surf, '62 DEAD', ax + 9, ay + ah - 22, 13.5, 0.16, PAL.white, { tracking: 0.5 });
      surf.fillRect(ax + 84, ay + ah - 24, 1, 18, PAL.goldBright, 0.65);
      drawBitmapText(surf, '11,000+ FLED', ax + aw - 7, ay + ah - 18.5, 1.0, PAL.goldBright, 'right');
    },
  );
}

// Card 6: Russia Shiveluch Volcano Erupts (10 km Ash Plume)
function drawCardShiveluch(surf: Surface): void {
  drawFeatureFrame(
    surf, 519, 587, 485, 160, PAL.rust,
    '6 • EURASIA • EARTH SCIENCE',
    'SHIVELUCH ERUPTS',
    '10 KM ASH PLUME',
    [
      'Kamchatka volcano explodes',
      'after seismic unrest, sending',
      'ash 10 km (33,000 ft) high.',
    ],
    (ax, ay, aw, ah) => {
      surf.fillGradientV(ax, ay, aw, ah, { r: 30, g: 52, b: 84 }, { r: 176, g: 198, b: 220 });

      const vx = ax + 64;
      const craterY = ay + 91;

      surf.fillPolygon([
        [vx + 20, ay + 12], [ax + aw, ay + 15], [ax + aw, ay + 27], [vx + 26, ay + 31],
      ], { r: 176, g: 186, b: 198 }, 0.78);
      surf.fillPolygon([
        [vx + 22, ay + 20], [ax + aw, ay + 22], [ax + aw, ay + 30], [vx + 24, ay + 33],
      ], { r: 78, g: 86, b: 100 }, 0.72);

      surf.fillPolygon([
        [vx - 6, craterY - 2], [vx - 11, ay + 68], [vx - 17, ay + 42],
        [vx - 33, ay + 24], [vx - 14, ay + 12], [vx + 24, ay + 11],
        [vx + 48, ay + 16], [vx + 42, ay + 29], [vx + 24, ay + 33],
        [vx + 19, ay + 56], [vx + 13, ay + 74], [vx + 9, craterY - 2],
      ], { r: 224, g: 230, b: 238 });
      const rimCrests: ReadonlyArray<readonly [number, number, number]> = [
        [vx + 6, ay + 16, 14], [vx + 25, ay + 19, 12.5], [vx + 37, ay + 22, 9],
        [vx + 15, ay + 40, 11], [vx + 11, ay + 59, 8.5],
      ];
      for (const [rx, ry, rr] of rimCrests) {
        surf.fillCircle(rx, ry, rr, { r: 234, g: 239, b: 244 }, 0.90);
      }

      surf.fillPolygon([
        [vx - 9, craterY - 1], [vx - 13, ay + 69], [vx - 21, ay + 45],
        [vx - 35, ay + 26], [vx - 24, ay + 14], [vx + 12, ay + 14],
        [vx + 37, ay + 20], [vx + 33, ay + 30], [vx + 18, ay + 34],
        [vx + 14, ay + 56], [vx + 9, ay + 74], [vx + 6, craterY - 1],
      ], { r: 84, g: 92, b: 106 });

      const midFolds: ReadonlyArray<readonly [number, number, number, RGB]> = [
        [vx - 28, ay + 23, 10, { r: 78, g: 86, b: 100 }],
        [vx - 18, ay + 21, 13, { r: 72, g: 80, b: 94 }],
        [vx - 4, ay + 19, 15, { r: 96, g: 104, b: 118 }],
        [vx + 17, ay + 21, 13, { r: 122, g: 130, b: 142 }],
        [vx - 8, ay + 40, 12, { r: 68, g: 75, b: 88 }],
        [vx + 6, ay + 42, 11, { r: 112, g: 120, b: 132 }],
        [vx - 4, ay + 59, 9, { r: 62, g: 68, b: 80 }],
        [vx + 4, ay + 63, 8.5, { r: 102, g: 108, b: 120 }],
      ];
      for (const [fx, fy, fr, fc] of midFolds) {
        surf.fillCircle(fx, fy, fr, fc, 0.95);
      }
      surf.fillPolygon([
        [vx - 36, ay + 30], [vx - 12, ay + 34], [vx - 6, ay + 56],
        [vx - 9, craterY - 2], [vx + 1, craterY - 2], [vx + 2, ay + 54],
        [vx + 25, ay + 33], [vx + 37, ay + 28], [vx + 4, ay + 28],
      ], { r: 44, g: 50, b: 62 }, 0.72);

      surf.drawQuadBezier(vx - 16, ay + 12, vx + 8, ay + 8, vx + 35, ay + 15, 2.0, PAL.white, 0.78);
      surf.drawQuadBezier(vx + 19, ay + 34, vx + 21, ay + 47, vx + 13, ay + 68, 1.8, { r: 234, g: 240, b: 246 }, 0.72);

      surf.fillRadialGlow(vx, craterY - 4, 24, { r: 244, g: 104, b: 38 }, 0.80);
      for (const [ex, ey] of [[-10, -14], [8, -18], [-4, -23], [12, -10], [-1, -16]] as const) {
        surf.fillCircle(vx + ex, craterY + ey, 1.4, { r: 255, g: 214, b: 112 }, 0.94);
      }

      surf.fillPolygon([
        [ax, ay + ah], [ax, ay + 114], [ax + 34, ay + 105], [ax + aw, ay + 112], [ax + aw, ay + ah],
      ], { r: 84, g: 102, b: 126 });

      surf.fillPolygon([
        [ax - 4, ay + ah], [vx - 11, craterY], [vx + 11, craterY], [ax + 140, ay + ah],
      ], { r: 38, g: 44, b: 54 });
      surf.fillPolygon([
        [ax + 8, ay + ah], [vx - 10, craterY + 10], [vx - 18, ay + 117], [ax + 34, ay + ah],
      ], { r: 230, g: 238, b: 246 }, 0.84);
      surf.fillPolygon([
        [vx + 11, craterY + 8], [ax + 118, ay + ah], [ax + 95, ay + ah], [vx + 8, ay + 112],
      ], { r: 212, g: 222, b: 234 }, 0.72);

      surf.fillPolygon([
        [vx - 10, craterY + 1], [vx, craterY - 5], [vx + 10, craterY + 1], [vx, craterY + 5],
      ], { r: 248, g: 118, b: 42 });
      surf.fillEllipse(vx, craterY - 1, 5.2, 2.5, { r: 255, g: 230, b: 138 });

      const gx = ax + 144;
      surf.drawSegment(gx, ay + 11, gx, craterY, 1.5, PAL.ivory, 0.94);
      surf.drawSegment(gx - 5, ay + 11, gx + 4, ay + 11, 1.5, PAL.ivory);
      surf.drawSegment(gx - 5, craterY, gx + 4, craterY, 1.5, PAL.ivory);
      surf.fillRoundedRect(ax + 88, ay + 43, 50, 22, 3, PAL.rust);
      surf.drawSegment(ax + 138, ay + 54, gx, ay + 54, 1.3, PAL.ivory, 0.92);
      drawVectorText(surf, '10 KM', ax + 113, ay + 48.5, 11.4, 0.16, PAL.white, { align: 'center', tracking: 0.4 });
    },
  );
}

// ============================================================================
// 9. 4 DEC UTC Timeline (Y = 753..781) + World Map & 6 Briefs (Y = 787..954)
//    + Also Reported 6-Continent Wire Strip (Y = 960..1018)
// ============================================================================

function drawTimelineDateCheck(surf: Surface): void {
  const x = 20;
  const y = 753;
  const w = 984;
  const h = 28;

  // Deep navy chronological bar (clean measured spacing, connectors only between items)
  surf.fillRect(x, y, w, h, PAL.navy);
  surf.fillRect(x, y, 5, h, PAL.gold);

  // Left title badge
  drawVectorText(surf, '4 DEC UTC', x + 14, y + 8.5, 11.0, 0.165, PAL.goldBright, { tracking: 0.85 });

  // Right-aligned explicit Date-Check verification badge
  const bx = x + w - 194;
  surf.fillRoundedRect(bx, y + 4, 186, 20, 3, { r: 22, g: 98, b: 78 });
  surf.strokeRect(bx, y + 4, 186, 20, 1, PAL.goldBright, 0.85);
  drawVectorText(surf, 'DATE CHECK: ALL 16 ON 4 DEC', bx + 93, y + 9.5, 8.5, 0.16, PAL.white, {
    align: 'center',
    tracking: 0.5,
  });

  // 5 chronological regional milestones spaced cleanly between x+108 and bx-14 (zero collision!)
  const labels: readonly string[] = [
    'ASIA: KIM & YOON',
    'EUR: KYIV & SAROV',
    'AFRICA: SENEGAL',
    'GULF: F-16 & GAZA',
    '13:30 UTC: US -6K',
  ];
  const lblSize = 8.4;
  const lblTrack = 0.42;
  const itemWidths = labels.map((l) => 10 + measureVectorText(l, lblSize, lblTrack));
  const totalItemsW = itemWidths.reduce((a, b) => a + b, 0);
  const zoneStart = x + 108;
  const zoneEnd = bx - 14;
  const gap = (zoneEnd - zoneStart - totalItemsW) / (labels.length - 1);
  const railY = y + 14;

  let curX = zoneStart;
  for (let i = 0; i < labels.length; i++) {
    const lbl = labels[i]!;
    const iw = itemWidths[i]!;
    surf.fillCircle(curX + 3, railY, 3.4, PAL.goldBright);
    surf.fillCircle(curX + 3, railY, 1.4, PAL.navy);
    drawVectorText(surf, lbl, curX + 10, y + 9.5, lblSize, 0.145, PAL.ivory, { tracking: lblTrack });
    if (i + 1 < labels.length) {
      const segStart = curX + iw + 5;
      const segEnd = curX + iw + gap - 5;
      if (segEnd > segStart + 2) {
        surf.drawSegment(segStart, railY, segEnd, railY, 1.3, PAL.gold, 0.55);
      }
    }
    curX += iw + gap;
  }
}

function drawWorldMapAndBriefs(surf: Surface): void {
  const y = 787;
  const totalH = 167;

  // ---- LEFT: Editorial World Map with 16 Accurate Story Pins (X = 20..324, W = 304) ----
  const mx = 20;
  const mw = 304;
  surf.fillRect(mx + 1.5, y + 2, mw, totalH, { r: 198, g: 190, b: 174 }, 0.4);
  surf.fillRect(mx, y, mw, totalH, PAL.card);
  surf.strokeRect(mx, y, mw, totalH, 1, PAL.rule);

  // Map header strip
  surf.fillRect(mx, y, mw, 20, PAL.navy);
  surf.fillRect(mx, y, 4, 20, PAL.gold);
  drawVectorText(surf, 'WORLD MAP • 16 DATED PINS', mx + 12, y + 5.5, 9.2, 0.16, PAL.goldBright, { tracking: 0.75 });

  // Equirectangular projection canvas (Y = y+20 .. y+148, H = 128)
  const mapX = mx + 1;
  const mapY = y + 20;
  const mapW = mw - 2;
  const mapH = 128;
  surf.setClip(mapX, mapY, mapW, mapH);
  surf.fillGradientV(mapX, mapY, mapW, mapH, { r: 204, g: 224, b: 236 }, { r: 184, g: 209, b: 224 });

  const proj = (lon: number, lat: number): readonly [number, number] => [
    mapX + 6 + ((lon + 168) / 352) * (mapW - 12),
    mapY + 6 + ((76 - lat) / 132) * (mapH - 12),
  ];

  // Subtle equator & meridian gridlines
  const eqY = proj(0, 0)[1];
  surf.drawDashedLine(mapX, eqY, mapX + mapW, eqY, 0.8, 3, 3, { r: 126, g: 158, b: 178 }, 0.65);
  for (const lon of [-120, -60, 0, 60, 120]) {
    const gx = proj(lon, 0)[0];
    surf.fillRect(gx, mapY, 0.7, mapH, { r: 144, g: 174, b: 192 }, 0.45);
  }
  for (const lat of [30, -30]) {
    const gy = proj(0, lat)[1];
    surf.fillRect(mapX, gy, mapW, 0.7, { r: 144, g: 174, b: 192 }, 0.40);
  }

  // Stylized accurate world continent polygons
  const continents: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
    // North America + Central America
    [[-162, 66], [-140, 70], [-100, 68], [-78, 62], [-60, 52], [-68, 44], [-80, 26], [-84, 21], [-88, 16], [-79, 9], [-85, 9], [-98, 17], [-110, 24], [-118, 33], [-126, 48], [-148, 60]],
    // Greenland
    [[-54, 62], [-42, 74], [-22, 74], [-26, 65], [-44, 60]],
    // Cuba
    [[-85, 22], [-75, 20], [-76, 22], [-84, 23.5]],
    // South America
    [[-79, 9], [-62, 10], [-50, 1], [-35, -6], [-40, -22], [-54, -34], [-66, -52], [-74, -46], [-72, -18], [-81, -4]],
    // Europe
    [[-10, 37], [-9, 43], [-4, 48], [6, 54], [10, 58], [18, 69], [32, 69], [42, 66], [44, 48], [30, 46], [24, 38], [14, 40], [5, 43]],
    // UK & Ireland
    [[-6, 50], [-2, 58], [2, 53], [-1, 50]],
    // Africa
    [[-17, 15], [-10, 33], [10, 37], [32, 31], [43, 12], [51, 11], [40, -8], [34, -26], [20, -35], [14, -22], [9, 4], [-5, 5], [-15, 11]],
    // Madagascar
    [[44, -14], [49, -13], [47, -25], [43, -24]],
    // Asia + Middle East + Kamchatka
    [[28, 41], [42, 46], [42, 66], [72, 71], [110, 73], [150, 70], [174, 65], [162, 58], [156, 51], [142, 54], [134, 43], [128, 35], [122, 38], [120, 24], [108, 18], [102, 10], [97, 18], [88, 22], [78, 8], [68, 24], [58, 25], [52, 15], [44, 13], [35, 30]],
    // Japan
    [[130, 32], [141, 41], [145, 44], [139, 36]],
    // Indonesia / Sumatra / Java / Borneo / New Guinea (Papua)
    [[96, 5], [105, -6], [116, -8], [115, -6], [104, -3], [98, 4]],
    [[109, 2], [118, 5], [117, -3], [110, -3]],
    [[131, -2], [141, -3], [150, -9], [142, -8], [133, -4]],
    // Australia + NZ
    [[114, -22], [130, -12], [142, -12], [153, -27], [151.2, -34], [148, -38], [136, -35], [115, -34]],
    [[167, -45], [176, -36], [178, -39], [170, -46]],
  ];

  const landCol: RGB = { r: 225, g: 205, b: 166 };
  const coastCol: RGB = { r: 142, g: 124, b: 92 };
  for (const poly of continents) {
    const pts = poly.map(([lon, lat]) => proj(lon, lat));
    surf.fillPolygon(pts, landCol);
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i]!;
      const [x2, y2] = pts[(i + 1) % pts.length]!;
      surf.drawSegment(x1, y1, x2, y2, 0.8, coastCol, 0.85);
    }
  }

  // 16 Accurate Story Pins across all 6 inhabited continents (1-6 Crimson Leads, 7-16 Navy/Gold Briefs)
  const mapPins: ReadonlyArray<{ lon: number; lat: number; lead: boolean }> = [
    { lon: -79, lat: 39, lead: true },     // 1. Washington (Payrolls)
    { lon: 56, lat: 26, lead: true },      // 2. Strait of Hormuz (F-16)
    { lon: 30.5, lat: 50.5, lead: true },  // 3. Kyiv (Day of Mourning)
    { lon: 34.4, lat: 31.4, lead: true },  // 4. Gaza (ISF 30-60d)
    { lon: 139, lat: -4, lead: true },     // 5. Papua (62 Dead)
    { lon: 161, lat: 56.6, lead: true },   // 6. Shiveluch (10 km ash)
    { lon: 127, lat: 36, lead: false },    // 7. Seoul (Yoon 23 yrs)
    { lon: 118, lat: 41, lead: false },    // 8. Pyongyang/Beijing (Kim)
    { lon: -82, lat: 23, lead: false },    // 9. Havana (Leaflets)
    { lon: -77, lat: 39, lead: false },    // 10. Maryland/DC (Bolton)
    { lon: -17, lat: 15, lead: false },    // 11. Dakar, Senegal (AFRICA)
    { lon: 44, lat: 55, lead: false },     // 12. Sarov, Russia (Blast)
    { lon: 149, lat: -33, lead: false },   // 13. Sydney/NSW, Australia (OCEANIA — Woolworths)
    { lon: -57, lat: -34, lead: false },   // 14. Montevideo, Uruguay (S. AMERICA — Mercosur)
    { lon: 74, lat: 19, lead: false },     // 15. Mumbai, India (S. ASIA — RBI 6.0%)
    { lon: 114, lat: 22, lead: false },    // 16. Hong Kong (E. ASIA — Abby Choi)
  ];

  for (const p of mapPins) {
    const [px, py] = proj(p.lon, p.lat);
    if (p.lead) {
      surf.fillCircle(px, py, 6.2, PAL.crimsonBright, 0.28);
      surf.fillCircle(px, py, 3.8, PAL.crimson);
      surf.strokeCircle(px, py, 3.8, 0.9, PAL.white);
    } else {
      surf.fillCircle(px, py, 5.2, PAL.teal, 0.25);
      surf.fillCircle(px, py, 3.2, PAL.navy);
      surf.strokeCircle(px, py, 3.2, 0.9, PAL.goldBright);
    }
  }

  surf.clearClip();

  // Map bottom legend bar (Y = y+148..y+167, H = 19)
  surf.fillRect(mx, y + 148, mw, 19, PAL.navyMid);
  surf.fillCircle(mx + 14, y + 157.5, 3.5, PAL.crimsonBright);
  surf.strokeCircle(mx + 14, y + 157.5, 3.5, 0.8, PAL.white);
  drawBitmapText(surf, '1-6 LEADS', mx + 22, y + 154, 1.0, PAL.ivory, 'left');
  surf.fillCircle(mx + 92, y + 157.5, 3.2, PAL.navy);
  surf.strokeCircle(mx + 92, y + 157.5, 3.2, 0.9, PAL.goldBright);
  drawBitmapText(surf, '7-16 BRIEFS', mx + 100, y + 154, 1.0, PAL.goldBright, 'left');
  drawBitmapText(surf, '6 CONTINENTS', mx + mw - 8, y + 154, 1.0, PAL.ivory, 'right', 0.9);

  // ---- RIGHT: 2 Columns x 3 Tall, Crisp Enlarged Brief Cards (X = 334..1004, W = 670) ----
  const bx0 = 334;
  const bw = 330;
  const bh = 53;
  const gapX = 10;
  const gapY = 4;

  const briefs: ReadonlyArray<{ tag: string; accent: RGB; title: string; line: string }> = [
    {
      tag: '7 • SEOUL • LAW',
      accent: PAL.slateBlue,
      title: 'Yoon Term Cut to 23 Yrs',
      line: 'Court trims 30-yr martial-law drone term.',
    },
    {
      tag: '10 • WASHINGTON • LAW',
      accent: PAL.navyLight,
      title: 'Bolton Gets 6 Months',
      line: 'Ex-NSA fined $2.25M over classified files.',
    },
    {
      tag: '8 • PYONGYANG • ASIA',
      accent: PAL.crimson,
      title: 'Kim Ends China Visit',
      line: 'Home by train; first state visit since 1982.',
    },
    {
      tag: '11 • SENEGAL • AFRICA',
      accent: PAL.teal,
      title: 'TikTok Cuts Boat Posts',
      line: 'Removes migrant boat clips on police plea.',
    },
    {
      tag: '9 • HAVANA • CUBA',
      accent: PAL.amber,
      title: 'Leaflets Over Havana',
      line: 'Planes drop election flyers; jets scrambled.',
    },
    {
      tag: '12 • SAROV • RUSSIA',
      accent: PAL.rust,
      title: '5 Dead in Sarov Blast',
      line: 'Blast reported 4 Dec; radiation OK.',
    },
  ];

  for (let i = 0; i < briefs.length; i++) {
    const b = briefs[i]!;
    const col = i % 2;
    const row = Math.floor(i / 2);
    const cx = bx0 + col * (bw + gapX);
    const cy = y + row * (bh + gapY);

    surf.fillRect(cx + 1.5, cy + 2, bw, bh, { r: 198, g: 190, b: 174 }, 0.4);
    surf.fillRect(cx, cy, bw, bh, PAL.card);
    surf.strokeRect(cx, cy, bw, bh, 1, PAL.rule);
    surf.fillRect(cx, cy, 4.5, bh, b.accent);

    const tx = cx + 12;
    const tw = bw - 18; // 312px
    drawVectorText(surf, b.tag, tx, cy + 4.0, 8.8, 0.165, b.accent, {
      tracking: 0.72,
      maxWidth: tw,
      label: `brief-${i}-tag`,
    });
    drawVectorText(surf, b.title, tx, cy + 16.0, 14.8, 0.162, PAL.ink, {
      tracking: 0.44,
      maxWidth: tw,
      label: `brief-${i}-title`,
    });
    drawVectorText(surf, b.line, tx, cy + 35.5, 12.8, 0.144, PAL.inkBody, {
      tracking: 0.38,
      maxWidth: tw,
      label: `brief-${i}-line`,
    });
  }
}

function drawAlsoReportedStrip(surf: Surface): void {
  const x = 20;
  const y = 960;
  const w = 984;
  const h = 58;
  const hdrW = 104;

  // Card shell + drop shadow
  surf.fillRect(x + 1.5, y + 2, w, h, { r: 198, g: 190, b: 174 }, 0.4);
  surf.fillRect(x, y, w, h, PAL.card);
  surf.strokeRect(x, y, w, h, 1, PAL.rule);

  // Left navy broadsheet section header
  surf.fillRect(x, y, hdrW, h, PAL.navy);
  surf.fillRect(x, y, 4.5, h, PAL.gold);
  const hx = x + 54;
  drawVectorText(surf, 'ALSO', hx, y + 10.0, 12.2, 0.165, PAL.goldBright, { align: 'center', tracking: 0.95 });
  drawVectorText(surf, 'REPORTED', hx, y + 26.0, 10.6, 0.16, PAL.ivory, { align: 'center', tracking: 0.65 });
  drawVectorText(surf, '4 DEC 2026', hx, y + 42.0, 8.2, 0.155, PAL.goldBright, { align: 'center', tracking: 0.55, alpha: 0.92 });

  // Right 2x2 global wire grid (X = 124..1004, W = 880 -> 2 cols x 440, 2 rows x 29)
  const gx0 = x + hdrW;
  const colW = (w - hdrW) / 2; // 440px
  const rowH = h / 2; // 29px
  surf.fillRect(gx0 + colW, y + 1, 1, h - 2, PAL.rule);
  surf.fillRect(gx0 + 1, y + rowH, w - hdrW - 2, 1, PAL.rule);

  const wireItems: ReadonlyArray<{ pill: string; accent: RGB; text: string }> = [
    {
      pill: '13 OCEANIA',
      accent: PAL.teal,
      text: 'Woolworths hack hits up to 14M Australians',
    },
    {
      pill: '14 S. AMERICA',
      accent: PAL.amber,
      text: 'Brazil to break Mercosur joint-trade rule',
    },
    {
      pill: '15 INDIA',
      accent: PAL.slateBlue,
      text: 'RBI surprises with 50 bps rate hike to 6.0%',
    },
    {
      pill: '16 HONG KONG',
      accent: PAL.crimson,
      text: '3 get life terms in Abby Choi murder case',
    },
  ];

  const pillW = 88;
  for (let i = 0; i < wireItems.length; i++) {
    const item = wireItems[i]!;
    const col = i % 2;
    const row = Math.floor(i / 2);
    const cx = gx0 + col * colW;
    const cy = y + row * rowH;

    // Uniform-width colored region pill for crisp vertical broadsheet alignment
    const pillSize = 8.4;
    const pillTrack = 0.52;
    const px = cx + 9;
    const py = cy + 6;
    surf.fillRoundedRect(px, py, pillW, 17, 2.5, item.accent);
    drawVectorText(surf, item.pill, px + pillW / 2, py + 4.3, pillSize, 0.168, PAL.white, {
      align: 'center',
      tracking: pillTrack,
      maxWidth: pillW - 6,
      label: `also-pill-${i + 13}`,
    });

    // Bold single-line headline/clause (12.8px — matches brief deck legibility)
    const tx = px + pillW + 8;
    const maxTw = cx + colW - 8 - tx;
    drawVectorText(surf, item.text, tx, cy + 8.1, 12.8, 0.158, PAL.ink, {
      tracking: 0.35,
      maxWidth: maxTw,
      label: `also-${i + 13}`,
    });
  }
}

// ============================================================================
// 10. Pure Deterministic RGB PNG Encoder (Node 22 node:zlib, Adaptive Filter)
// ============================================================================

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Uint8Array): Buffer {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, 4, 'ascii');
  chunk.set(data, 8);
  const crcInput = chunk.subarray(4, 8 + data.length);
  chunk.writeUInt32BE(crc32(crcInput), 8 + data.length);
  return chunk;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

// Pure deterministic 256-color Indexed PNG (Color Type 3: IHDR + PLTE + IDAT + IEND)
// Uses 6-bit/channel histogram + variance-aware median-cut + deterministic Lloyd refinement +
// exact UI-color anchors + adaptive 4x4 Bayer ordered dithering (zero noise on flat surfaces).
interface ColorBin {
  r: number;
  g: number;
  b: number;
  count: number;
  idx: number;
}

const BAYER_4X4: readonly number[] = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function encodeIndexedPng(rgb: Uint8Array, width: number, height: number): Buffer {
  const nPx = width * height;
  // 1. Build deterministic 6-bit/channel RGB histogram (262,144 bins) with exact true-color sums
  const BIN_COUNT = 262144;
  const counts = new Uint32Array(BIN_COUNT);
  const sumR = new Float64Array(BIN_COUNT);
  const sumG = new Float64Array(BIN_COUNT);
  const sumB = new Float64Array(BIN_COUNT);

  for (let i = 0; i < nPx; i++) {
    const o = i * 3;
    const r = rgb[o]!;
    const g = rgb[o + 1]!;
    const b = rgb[o + 2]!;
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    counts[key]! += 1;
    sumR[key]! += r;
    sumG[key]! += g;
    sumB[key]! += b;
  }

  const bins: ColorBin[] = [];
  for (let k = 0; k < BIN_COUNT; k++) {
    const c = counts[k]!;
    if (c > 0) {
      bins.push({ r: sumR[k]! / c, g: sumG[k]! / c, b: sumB[k]! / c, count: c, idx: k });
    }
  }

  // Reserve exact core solid UI/typography colors so flat backgrounds & text have 0 quantization error
  const fixedAnchors: readonly RGB[] = [
    PAL.paper, PAL.card, PAL.cardAlt, PAL.ink, PAL.inkBody, PAL.inkMuted,
    PAL.rule, PAL.navy, PAL.navyMid, PAL.gold, PAL.goldBright, PAL.ivory,
    PAL.crimson, PAL.crimsonDark, PAL.amber, PAL.teal, PAL.slateBlue, PAL.rust, PAL.white,
  ];
  const dynamicSlots = 256 - fixedAnchors.length;

  // 2. Deterministic Median-Cut prioritizing artwork gradient ramps (low count exponent = 0.20)
  interface Box {
    bins: ColorBin[];
    score: number;
    axis: 0 | 1 | 2;
  }

  const makeBox = (arr: ColorBin[]): Box => {
    let minR = 255; let maxR = 0;
    let minG = 255; let maxG = 0;
    let minB = 255; let maxB = 0;
    let total = 0;
    for (const item of arr) {
      if (item.r < minR) minR = item.r;
      if (item.r > maxR) maxR = item.r;
      if (item.g < minG) minG = item.g;
      if (item.g > maxG) maxG = item.g;
      if (item.b < minB) minB = item.b;
      if (item.b > maxB) maxB = item.b;
      total += item.count;
    }
    const dR = maxR - minR;
    const dG = maxG - minG;
    const dB = maxB - minB;
    // Perceptual luminance weighting on splitting axis (green > red > blue)
    const wR = dR * 1.0;
    const wG = dG * 1.15;
    const wB = dB * 0.85;
    const axis: 0 | 1 | 2 = wG >= wR && wG >= wB ? 1 : wR >= wB ? 0 : 2;
    const span = Math.hypot(wR, wG, wB);
    const score = arr.length > 1 ? span * Math.pow(total, 0.20) : 0;
    return { bins: arr, score, axis };
  };

  const boxes: Box[] = [makeBox(bins)];
  while (boxes.length < dynamicSlots) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < boxes.length; i++) {
      const sc = boxes[i]!.score;
      if (sc > bestScore) {
        bestScore = sc;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    const box = boxes[bestIdx]!;
    const sorted = box.bins.slice().sort((a, b) => {
      const va = box.axis === 0 ? a.r : box.axis === 1 ? a.g : a.b;
      const vb = box.axis === 0 ? b.r : box.axis === 1 ? b.g : b.b;
      return va !== vb ? va - vb : a.idx - b.idx;
    });
    // Split at midpoint of sqrt-weighted mass so gradient ranges divide evenly
    let totalW = 0;
    for (const item of sorted) totalW += Math.sqrt(item.count);
    const half = totalW / 2;
    let acc = 0;
    let split = 1;
    for (let i = 0; i < sorted.length - 1; i++) {
      acc += Math.sqrt(sorted[i]!.count);
      if (acc >= half) {
        split = i + 1;
        break;
      }
    }
    boxes.splice(bestIdx, 1, makeBox(sorted.slice(0, split)), makeBox(sorted.slice(split)));
  }

  // 3. Initial palette = fixed solid UI anchors + median-cut dynamic centroids
  const palR = new Float64Array(256);
  const palG = new Float64Array(256);
  const palB = new Float64Array(256);
  const fixedCount = fixedAnchors.length;
  for (let i = 0; i < fixedCount; i++) {
    palR[i] = fixedAnchors[i]!.r;
    palG[i] = fixedAnchors[i]!.g;
    palB[i] = fixedAnchors[i]!.b;
  }
  let palLen = fixedCount;
  for (const box of boxes) {
    if (palLen >= 256) break;
    let wr = 0; let wg = 0; let wb = 0; let wc = 0;
    for (const item of box.bins) {
      const wt = Math.sqrt(item.count);
      wr += item.r * wt;
      wg += item.g * wt;
      wb += item.b * wt;
      wc += wt;
    }
    palR[palLen] = wr / wc;
    palG[palLen] = wg / wc;
    palB[palLen] = wb / wc;
    palLen++;
  }

  // 4. Deterministic 2-pass Lloyd k-means refinement on dynamic slots (keeps fixed anchors exact)
  for (let iter = 0; iter < 2; iter++) {
    const accR = new Float64Array(palLen);
    const accG = new Float64Array(palLen);
    const accB = new Float64Array(palLen);
    const accW = new Float64Array(palLen);
    for (let bi = 0; bi < bins.length; bi++) {
      const item = bins[bi]!;
      const br = item.r;
      const bg = item.g;
      const bb = item.b;
      let bestP = 0;
      let bestD = Infinity;
      for (let p = 0; p < palLen; p++) {
        const dr = br - palR[p]!;
        const dg = bg - palG[p]!;
        const db = bb - palB[p]!;
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) {
          bestD = d;
          bestP = p;
        }
      }
      const wt = Math.sqrt(item.count);
      accR[bestP]! += br * wt;
      accG[bestP]! += bg * wt;
      accB[bestP]! += bb * wt;
      accW[bestP]! += wt;
    }
    for (let p = fixedCount; p < palLen; p++) {
      const w = accW[p]!;
      if (w > 0) {
        palR[p] = accR[p]! / w;
        palG[p] = accG[p]! / w;
        palB[p] = accB[p]! / w;
      }
    }
  }

  // Deduplicate & sort deterministically by luminance for compact DEFLATE compression
  const palSeen = new Set<number>();
  const palList: Array<{ r: number; g: number; b: number; lum: number }> = [];
  for (let p = 0; p < palLen; p++) {
    const r = clampByte(palR[p]!);
    const g = clampByte(palG[p]!);
    const b = clampByte(palB[p]!);
    const code = (r << 16) | (g << 8) | b;
    if (!palSeen.has(code)) {
      palSeen.add(code);
      palList.push({ r, g, b, lum: 299 * r + 587 * g + 114 * b });
    }
  }
  palList.sort((a, b) => (a.lum !== b.lum ? a.lum - b.lum : a.r !== b.r ? a.r - b.r : a.g - b.g));

  const finalLen = palList.length;
  const pR = new Int32Array(finalLen);
  const pG = new Int32Array(finalLen);
  const pB = new Int32Array(finalLen);
  const plte = Buffer.alloc(finalLen * 3);
  for (let i = 0; i < finalLen; i++) {
    const c = palList[i]!;
    pR[i] = c.r;
    pG[i] = c.g;
    pB[i] = c.b;
    plte[i * 3] = c.r;
    plte[i * 3 + 1] = c.g;
    plte[i * 3 + 2] = c.b;
  }

  // Exact true-8-bit nearest-palette lookup with deterministic memoization cache
  const exactIdxCache = new Map<number, number>();
  const exactErrCache = new Map<number, number>();
  const nearestColor = (r: number, g: number, b: number): number => {
    const cr = r < 0 ? 0 : r > 255 ? 255 : r;
    const cg = g < 0 ? 0 : g > 255 ? 255 : g;
    const cb = b < 0 ? 0 : b > 255 ? 255 : b;
    const code = (cr << 16) | (cg << 8) | cb;
    const cached = exactIdxCache.get(code);
    if (cached !== undefined) return cached;
    let bestP = 0;
    let bestD = 0x7fffffff;
    for (let p = 0; p < finalLen; p++) {
      const dr = cr - pR[p]!;
      const dg = cg - pG[p]!;
      const db = cb - pB[p]!;
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) {
        bestD = d;
        bestP = p;
        if (d === 0) break;
      }
    }
    exactIdxCache.set(code, bestP);
    exactErrCache.set(code, bestD);
    return bestP;
  };

  // 5. Map pixels with adaptive thresholded 4x4 Bayer ordered dithering:
  //    - Solid UI / exact-match pixels (err2 <= 18): zero dithering (clean flat areas & sharp text)
  //    - Smooth gradient ramps (err2 > 18): subtle Bayer ordered dither breaks up visible bands
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    const outOff = y * (width + 1);
    raw[outOff] = 0; // filter None
    const rowPx = y * width;
    const bayerRow = (y & 3) << 2;
    for (let x = 0; x < width; x++) {
      const o = (rowPx + x) * 3;
      const r = rgb[o]!;
      const g = rgb[o + 1]!;
      const b = rgb[o + 2]!;
      const code = (r << 16) | (g << 8) | b;
      const baseIdx = nearestColor(r, g, b);
      const err2 = exactErrCache.get(code)!;
      if (err2 <= 18) {
        raw[outOff + 1 + x] = baseIdx;
      } else {
        const bVal = (BAYER_4X4[bayerRow | (x & 3)]! + 0.5) / 16 - 0.5;
        const spread = Math.min(22, Math.sqrt(err2) * 1.6);
        const off = Math.round(bVal * spread);
        raw[outOff + 1 + x] = nearestColor(r + off, g + off, b + off);
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 3; // color type: Indexed-color (PLTE)
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter: adaptive
  ihdr[12] = 0; // interlace: none

  const idat = deflateSync(raw, { level: 9 });
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('PLTE', plte),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ============================================================================
// 11. Main Entrypoint
// ============================================================================

function renderFrontPage(): Buffer {
  const surf = new Surface(BUF_W, BUF_H, PAL.paper);
  // Crisp flat archival newsprint (no invisible high-frequency noise)

  drawMasthead(surf);
  drawLeadEconomy(surf);
  drawLeadHormuz(surf);
  drawCardKyiv(surf);
  drawCardGaza(surf);
  drawCardPapua(surf);
  drawCardShiveluch(surf);
  drawTimelineDateCheck(surf);
  drawWorldMapAndBriefs(surf);
  drawAlsoReportedStrip(surf);

  const rgb = surf.downsampleToRGB();
  return encodeIndexedPng(rgb, OUT_W, OUT_H);
}

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
const png = renderFrontPage();
writeFileSync(join(outDir, 'entry.png'), png);
