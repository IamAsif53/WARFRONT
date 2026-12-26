// Grid navigation so enemies walk around walls instead of through them.

import type { LevelDef, Obstacle, Rect } from "./types";
import { WORLD_H, WORLD_W } from "./geometry";

export const NAV_CELL = 40;
export const NAV_COLS = Math.ceil(WORLD_W / NAV_CELL);
export const NAV_ROWS = Math.ceil(WORLD_H / NAV_CELL);

/** Body radius used when deciding whether a nav cell is walkable. */
const NAV_BODY = 24;

export class NavGrid {
  readonly blocked: Uint8Array;
  private readonly obstacles: Obstacle[];
  private readonly open: Int32Array;
  private readonly g: Float32Array;
  private readonly f: Float32Array;
  private readonly from: Int32Array;
  private readonly state: Uint8Array;

  constructor(level: LevelDef) {
    this.obstacles = level.obstacles;
    this.blocked = new Uint8Array(NAV_COLS * NAV_ROWS);
    for (let r = 0; r < NAV_ROWS; r++) {
      for (let c = 0; c < NAV_COLS; c++) {
        const cx = c * NAV_CELL + NAV_CELL / 2;
        const cy = r * NAV_CELL + NAV_CELL / 2;
        // Keep a body-width margin from the world edge too.
        if (
          cx < NAV_BODY ||
          cy < NAV_BODY ||
          cx > WORLD_W - NAV_BODY ||
          cy > WORLD_H - NAV_BODY
        ) {
          this.blocked[r * NAV_COLS + c] = 1;
          continue;
        }
        if (this.overlaps(cx, cy)) this.blocked[r * NAV_COLS + c] = 1;
      }
    }
    const n = NAV_COLS * NAV_ROWS;
    this.open = new Int32Array(n);
    this.g = new Float32Array(n);
    this.f = new Float32Array(n);
    this.from = new Int32Array(n);
    this.state = new Uint8Array(n);
  }

  private overlaps(cx: number, cy: number): boolean {
    const probe: Rect = { x: cx - NAV_BODY, y: cy - NAV_BODY, w: NAV_BODY * 2, h: NAV_BODY * 2 };
    for (const o of this.obstacles) {
      if (probe.x < o.x + o.w && probe.x + probe.w > o.x && probe.y < o.y + o.h && probe.y + probe.h > o.y) {
        return true;
      }
    }
    return false;
  }

  cellOf(x: number, y: number): number {
    const c = Math.max(0, Math.min(NAV_COLS - 1, Math.floor(x / NAV_CELL)));
    const r = Math.max(0, Math.min(NAV_ROWS - 1, Math.floor(y / NAV_CELL)));
    return r * NAV_COLS + c;
  }

  cellCentre(index: number): { x: number; y: number } {
    const c = index % NAV_COLS;
    const r = Math.floor(index / NAV_COLS);
    return { x: c * NAV_CELL + NAV_CELL / 2, y: r * NAV_CELL + NAV_CELL / 2 };
  }

  isBlockedAt(x: number, y: number): boolean {
    return this.blocked[this.cellOf(x, y)] === 1;
  }

  /** Nearest walkable cell to a point, spiralling outward. */
  nearestOpen(x: number, y: number): number {
    const start = this.cellOf(x, y);
    if (this.blocked[start] === 0) return start;
    const sc = start % NAV_COLS;
    const sr = Math.floor(start / NAV_COLS);
    for (let rad = 1; rad < 12; rad++) {
      let best = -1;
      let bestD = Number.POSITIVE_INFINITY;
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
          const c = sc + dc;
          const r = sr + dr;
          if (c < 0 || r < 0 || c >= NAV_COLS || r >= NAV_ROWS) continue;
          const i = r * NAV_COLS + c;
          if (this.blocked[i] === 1) continue;
          const p = this.cellCentre(i);
          const dd = Math.hypot(p.x - x, p.y - y);
          if (dd < bestD) {
            bestD = dd;
            best = i;
          }
        }
      }
      if (best >= 0) return best;
    }
    return start;
  }

  /** A* over the 8-connected grid. Returns world waypoints, goal excluded. */
  path(fromX: number, fromY: number, toX: number, toY: number): { x: number; y: number }[] {
    const start = this.nearestOpen(fromX, fromY);
    const goal = this.nearestOpen(toX, toY);
    if (start === goal) return [{ x: toX, y: toY }];

    const { open, g, f, from, state } = this;
    state.fill(0);
    const gc = goal % NAV_COLS;
    const gr = Math.floor(goal / NAV_COLS);
    const h = (i: number): number => {
      const dc = Math.abs((i % NAV_COLS) - gc);
      const dr = Math.abs(Math.floor(i / NAV_COLS) - gr);
      return (dc + dr + (Math.SQRT2 - 2) * Math.min(dc, dr)) * 1.001;
    };

    let openCount = 0;
    const push = (i: number): void => {
      open[openCount++] = i;
    };
    const popBest = (): number => {
      let bi = 0;
      for (let k = 1; k < openCount; k++) {
        if ((f[open[k] ?? 0] ?? 0) < (f[open[bi] ?? 0] ?? 0)) bi = k;
      }
      const best = open[bi] ?? 0;
      open[bi] = open[openCount - 1] ?? 0;
      openCount--;
      return best;
    };

    g[start] = 0;
    f[start] = h(start);
    from[start] = -1;
    state[start] = 1;
    push(start);

    let found = false;
    let guard = 0;
    while (openCount > 0 && guard++ < 6000) {
      const cur = popBest();
      if (cur === goal) {
        found = true;
        break;
      }
      state[cur] = 2;
      const cc = cur % NAV_COLS;
      const cr = Math.floor(cur / NAV_COLS);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const c = cc + dc;
          const r = cr + dr;
          if (c < 0 || r < 0 || c >= NAV_COLS || r >= NAV_ROWS) continue;
          const ni = r * NAV_COLS + c;
          if (this.blocked[ni] === 1 || state[ni] === 2) continue;
          // No corner cutting through diagonal gaps.
          if (dr !== 0 && dc !== 0) {
            if (this.blocked[cr * NAV_COLS + c] === 1 || this.blocked[r * NAV_COLS + cc] === 1) continue;
          }
          const cost = (g[cur] ?? 0) + (dr !== 0 && dc !== 0 ? Math.SQRT2 : 1);
          if (state[ni] === 1 && cost >= (g[ni] ?? 0)) continue;
          g[ni] = cost;
          f[ni] = cost + h(ni);
          from[ni] = cur;
          if (state[ni] !== 1) {
            state[ni] = 1;
            push(ni);
          }
        }
      }
    }

    if (!found) return [{ x: toX, y: toY }];

    const out: { x: number; y: number }[] = [];
    let cur = goal;
    while (cur !== start && cur >= 0) {
      out.push(this.cellCentre(cur));
      cur = from[cur] ?? -1;
    }
    out.reverse();
    // Skip the first waypoint when the body is already past it.
    while (out.length > 1) {
      const first = out[0];
      if (!first) break;
      const second = out[1];
      if (!second) break;
      if (Math.hypot(second.x - fromX, second.y - fromY) < Math.hypot(first.x - fromX, first.y - fromY)) {
        out.shift();
      } else break;
    }
    return out;
  }
}
