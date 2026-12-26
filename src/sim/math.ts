// Pure 3D math for the simulation. No Three.js, no DOM.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Frame-rate independent approach to a target. */
export function damp(current: number, target: number, rate: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-rate * dt));
}

export function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

export function dist3D(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

/** Normalize a 2D movement vector so diagonals are not faster. */
export function normalize2(x: number, z: number): { x: number; z: number } {
  const len = Math.hypot(x, z);
  if (len === 0) return { x: 0, z: 0 };
  return { x: x / len, z: z / len };
}

/** Unit forward vector for a yaw/pitch pair. Yaw 0 looks down -Z. */
export function forwardFrom(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

/** Deterministic PRNG so AI variation never needs Math.random. */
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

/** Ray versus box. Returns the entry distance, or null when it misses. */
export function rayAABB(o: Vec3, d: Vec3, b: AABB, maxDist: number): number | null {
  let t0 = 0;
  let t1 = maxDist;

  const axis = (p: number, dir: number, lo: number, hi: number): boolean => {
    if (Math.abs(dir) < 1e-9) return p >= lo && p <= hi;
    let a = (lo - p) / dir;
    let c = (hi - p) / dir;
    if (a > c) {
      const s = a;
      a = c;
      c = s;
    }
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    return t0 <= t1;
  };

  if (!axis(o.x, d.x, b.x0, b.x1)) return null;
  if (!axis(o.y, d.y, b.y0, b.y1)) return null;
  if (!axis(o.z, d.z, b.z0, b.z1)) return null;
  return t0;
}

/** Ray versus sphere. Returns the entry distance, or null when it misses. */
export function raySphere(o: Vec3, d: Vec3, c: Vec3, r: number, maxDist: number): number | null {
  const fx = o.x - c.x;
  const fy = o.y - c.y;
  const fz = o.z - c.z;
  const b = fx * d.x + fy * d.y + fz * d.z;
  const cc = fx * fx + fy * fy + fz * fz - r * r;
  if (cc > 0 && b > 0) return null;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const t = Math.max(0, -b - Math.sqrt(disc));
  return t <= maxDist ? t : null;
}

/** Ray versus the ground plane at y = 0. */
export function rayGround(o: Vec3, d: Vec3, maxDist: number): number | null {
  if (d.y >= -1e-6) return null;
  const t = -o.y / d.y;
  return t >= 0 && t <= maxDist ? t : null;
}

/** Is the straight segment between two points free of boxes? */
export function segmentClear(a: Vec3, b: Vec3, boxes: AABB[]): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return true;
  const d = { x: dx / len, y: dy / len, z: dz / len };
  for (const box of boxes) {
    if (rayAABB(a, d, box, len) !== null) return false;
  }
  return true;
}
