// Grid navigation on the XZ plane so enemies walk around solid props.

import type { AABB } from "./math";
import type { LevelDef } from "./types";

export const NAV_CELL = 1;
const NAV_BODY = 0.55;

export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  readonly blocked: Uint8Array;
  private readonly open: Int32Array;
  private readonly g: Float32Array;
  private readonly f: Float32Array;
  private readonly from: Int32Array;
  private readonly state: Uint8Array;
  /** World coordinates are centred on the origin, so the grid starts at -size/2. */
  private readonly ox: number;
  private readonly oz: number;

  constructor(level: LevelDef) {
    this.ox = -level.size.x / 2;
    this.oz = -level.size.z / 2;
    this.cols = Math.ceil(level.size.x / NAV_CELL);
    this.rows = Math.ceil(level.size.z / NAV_CELL);
    const n = this.cols * this.rows;
    this.blocked = new Uint8Array(n);

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const x = this.ox + c * NAV_CELL + NAV_CELL / 2;
        const z = this.oz + r * NAV_CELL + NAV_CELL / 2;
        if (
          x < this.ox + NAV_BODY ||
          z < this.oz + NAV_BODY ||
          x > -this.ox - NAV_BODY ||
          z > -this.oz - NAV_BODY
        ) {
          this.blocked[r * this.cols + c] = 1;
          continue;
        }
        if (this.overlaps(x, z, level.props)) this.blocked[r * this.cols + c] = 1;
      }
    }

    this.open = new Int32Array(n);
    this.g = new Float32Array(n);
    this.f = new Float32Array(n);
    this.from = new Int32Array(n);
    this.state = new Uint8Array(n);
  }

  /** Only props that reach body height block navigation; ramps are walkable. */
  private overlaps(x: number, z: number, props: { box: AABB; ramp?: boolean }[]): boolean {
    const x0 = x - NAV_BODY;
    const x1 = x + NAV_BODY;
    const z0 = z - NAV_BODY;
    const z1 = z + NAV_BODY;
    for (const p of props) {
      if (p.ramp) continue;
      const b = p.box;
      if (b.y1 < 0.9) continue;
      if (x0 < b.x1 && x1 > b.x0 && z0 < b.z1 && z1 > b.z0) return true;
    }
    return false;
  }

  cellOf(x: number, z: number): number {
    const c = Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.ox) / NAV_CELL)));
    const r = Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.oz) / NAV_CELL)));
    return r * this.cols + c;
  }

  cellCentre(i: number): { x: number; z: number } {
    return {
      x: this.ox + (i % this.cols) * NAV_CELL + NAV_CELL / 2,
      z: this.oz + Math.floor(i / this.cols) * NAV_CELL + NAV_CELL / 2,
    };
  }

  isBlockedAt(x: number, z: number): boolean {
    return this.blocked[this.cellOf(x, z)] === 1;
  }

  /** Nearest walkable cell to a point, spiralling outward. */
  nearestOpen(x: number, z: number): number {
    const start = this.cellOf(x, z);
    if (this.blocked[start] === 0) return start;
    const sc = start % this.cols;
    const sr = Math.floor(start / this.cols);
    for (let rad = 1; rad < 14; rad++) {
      let best = -1;
      let bestD = Number.POSITIVE_INFINITY;
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
          const c = sc + dc;
          const r = sr + dr;
          if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
          const i = r * this.cols + c;
          if (this.blocked[i] === 1) continue;
          const p = this.cellCentre(i);
          const d = Math.hypot(p.x - x, p.z - z);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
      if (best >= 0) return best;
    }
    return start;
  }

  /** A* over the 8-connected grid. Returns world waypoints, goal excluded. */
  path(fromX: number, fromZ: number, toX: number, toZ: number): { x: number; z: number }[] {
    const start = this.nearestOpen(fromX, fromZ);
    const goal = this.nearestOpen(toX, toZ);
    if (start === goal) return [{ x: toX, z: toZ }];

    const { open, g, f, from, state, cols, rows, blocked } = this;
    state.fill(0);
    const gc = goal % cols;
    const gr = Math.floor(goal / cols);
    const h = (i: number): number => {
      const dc = Math.abs((i % cols) - gc);
      const dr = Math.abs(Math.floor(i / cols) - gr);
      return (dc + dr + (Math.SQRT2 - 2) * Math.min(dc, dr)) * 1.001;
    };

    let openCount = 0;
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
    open[openCount++] = start;

    let found = false;
    let guard = 0;
    while (openCount > 0 && guard++ < 8000) {
      const cur = popBest();
      if (cur === goal) {
        found = true;
        break;
      }
      state[cur] = 2;
      const cc = cur % cols;
      const cr = Math.floor(cur / cols);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const c = cc + dc;
          const r = cr + dr;
          if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
          const ni = r * cols + c;
          if (blocked[ni] === 1 || state[ni] === 2) continue;
          // No corner cutting through diagonal gaps.
          if (dr !== 0 && dc !== 0) {
            if (blocked[cr * cols + c] === 1 || blocked[r * cols + cc] === 1) continue;
          }
          const cost = (g[cur] ?? 0) + (dr !== 0 && dc !== 0 ? Math.SQRT2 : 1);
          if (state[ni] === 1 && cost >= (g[ni] ?? 0)) continue;
          g[ni] = cost;
          f[ni] = cost + h(ni);
          from[ni] = cur;
          if (state[ni] !== 1) {
            state[ni] = 1;
            open[openCount++] = ni;
          }
        }
      }
    }

    if (!found) return [{ x: toX, z: toZ }];

    const out: { x: number; z: number }[] = [];
    let cur = goal;
    while (cur !== start && cur >= 0) {
      out.push(this.cellCentre(cur));
      cur = from[cur] ?? -1;
    }
    out.reverse();
    while (out.length > 1) {
      const first = out[0];
      const second = out[1];
      if (!first || !second) break;
      if (Math.hypot(second.x - fromX, second.z - fromZ) < Math.hypot(first.x - fromX, first.z - fromZ)) out.shift();
      else break;
    }
    return out;
  }
}
