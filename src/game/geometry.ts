// Pure geometry helpers used by movement, bullets and AI.

import type { Circle, Obstacle, Rect } from "./types";

export const WORLD_W = 2400;
export const WORLD_H = 1600;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

/** Normalize a movement vector so diagonals are not faster than a straight line. */
export function normalize(x: number, y: number): { x: number; y: number } {
  const len = Math.hypot(x, y);
  if (len === 0) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function pointInRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export function circleHitsRect(c: Circle, r: Rect): boolean {
  const nx = clamp(c.x, r.x, r.x + r.w);
  const ny = clamp(c.y, r.y, r.y + r.h);
  const dx = c.x - nx;
  const dy = c.y - ny;
  return dx * dx + dy * dy < c.r * c.r;
}

/**
 * Push a circle out of a rectangle along the shallowest axis.
 * Returns true when a correction was applied, which is what makes bodies
 * slide along obstacles instead of sticking.
 */
export function resolveCircleRect(c: Circle, r: Rect): boolean {
  const nx = clamp(c.x, r.x, r.x + r.w);
  const ny = clamp(c.y, r.y, r.y + r.h);
  const dx = c.x - nx;
  const dy = c.y - ny;
  const d2 = dx * dx + dy * dy;
  if (d2 >= c.r * c.r) return false;

  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    const push = c.r - d;
    c.x += (dx / d) * push;
    c.y += (dy / d) * push;
    return true;
  }

  // Centre is inside the rectangle: leave through the nearest edge.
  const left = c.x - r.x;
  const right = r.x + r.w - c.x;
  const top = c.y - r.y;
  const bottom = r.y + r.h - c.y;
  const m = Math.min(left, right, top, bottom);
  if (m === left) c.x = r.x - c.r;
  else if (m === right) c.x = r.x + r.w + c.r;
  else if (m === top) c.y = r.y - c.r;
  else c.y = r.y + r.h + c.r;
  return true;
}

/** Push two circles apart so bodies never overlap. */
export function resolveCircleCircle(a: Circle, b: Circle): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const min = a.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= min * min) return false;
  const d = Math.sqrt(d2);
  if (d < 1e-6) {
    b.x += min;
    return true;
  }
  const push = (min - d) / 2;
  a.x -= (dx / d) * push;
  a.y -= (dy / d) * push;
  b.x += (dx / d) * push;
  b.y += (dy / d) * push;
  return true;
}

/** Segment versus rectangle: the entry fraction in [0,1], or null when clear. */
export function segmentRect(x0: number, y0: number, x1: number, y1: number, r: Rect): number | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;

  const axis = (p: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-9) return p >= lo && p <= hi;
    let ta = (lo - p) / d;
    let tb = (hi - p) / d;
    if (ta > tb) {
      const s = ta;
      ta = tb;
      tb = s;
    }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    return t0 <= t1;
  };

  if (!axis(x0, dx, r.x, r.x + r.w)) return null;
  if (!axis(y0, dy, r.y, r.y + r.h)) return null;
  return t0;
}

/** Segment versus circle: the entry fraction in [0,1], or null when clear. */
export function segmentCircle(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  cr: number,
): number | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const fx = x0 - cx;
  const fy = y0 - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return fx * fx + fy * fy <= cr * cr ? 0 : null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - cr * cr;
  if (c <= 0) return 0;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}

/** Is the straight line between two points free of blocking obstacles? */
export function hasLineOfSight(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  obstacles: Obstacle[],
): boolean {
  for (const o of obstacles) {
    if (o.kind === "water") continue;
    if (segmentRect(x0, y0, x1, y1, o) !== null) return false;
  }
  return true;
}

/** Small deterministic generator so AI variation never needs Math.random. */
export function makeRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
