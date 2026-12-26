// The whole simulation. No DOM, no React, no Math.random: state is separate
// from drawing and every decision here is testable in Node.

import { ENEMIES, MAX_LIVING_ENEMIES, MIN_SPAWN_DISTANCE, enemyDamage, enemyHp } from "./enemies";
import {
  clamp,
  dist,
  hasLineOfSight,
  makeRng,
  normalize,
  resolveCircleCircle,
  resolveCircleRect,
  segmentCircle,
  segmentRect,
} from "./geometry";
import { GUNS, gunOf, isUnlocked, unlockedCount } from "./guns";
import { waveEnemyCount } from "./levels";
import { NavGrid } from "./nav";
import type {
  BarrelRuntime,
  Bullet,
  Enemy,
  EnemyType,
  GunSlot,
  HudSnapshot,
  InputFrame,
  LevelDef,
  LevelId,
  MuzzleFlash,
  Phase,
  Player,
  PopText,
  Spark,
  WorldEvent,
  Target,
} from "./types";
import { WORLD_H, WORLD_W } from "./geometry";

export const BODY_R = 19;
export const WALK_SPEED = 220;
export const SPRINT_SPEED = 340;
export const SPRINT_SECONDS = 2.5;
export const SPRINT_RECHARGE_SECONDS = 2;
export const INVULN_SECONDS = 0.35;
export const TITLE_SECONDS = 2;
export const INTERMISSION_SECONDS = 3;
export const MAX_HP = 100;
const FIRE_DPS_TICK = 6;
const BARREL_RADIUS = 120;

type DemoStepId =
  | "move"
  | "aim"
  | "shoot"
  | "reload"
  | "sprint"
  | "guns"
  | "cover"
  | "fight1"
  | "fight2"
  | "done";

const DEMO_STEPS: DemoStepId[] = [
  "move",
  "aim",
  "shoot",
  "reload",
  "sprint",
  "guns",
  "cover",
  "fight1",
  "fight2",
  "done",
];

export interface DemoState {
  step: DemoStepId;
  movedUp: boolean;
  movedDown: boolean;
  movedLeft: boolean;
  movedRight: boolean;
  aimStart: number;
  aimTravel: number;
  /** Cursor position when the aim step began, in world pixels. */
  aimStartX: number;
  aimStartY: number;
  reloadDone: boolean;
  sprinted: boolean;
  gunIndex: number;
  gunsHit: GunSlot[];
  coverTime: number;
  spawned: boolean;
  idle: number;
  totalIdle: number;
}

export class World {
  readonly level: LevelDef;
  readonly nav: NavGrid;
  readonly unlocked: number;
  readonly rng: () => number;

  phase: Phase = "title";
  time = 0;
  phaseTime = 0;

  player: Player;
  enemies: Enemy[] = [];
  bullets: Bullet[] = [];
  sparks: Spark[] = [];
  flashes: MuzzleFlash[] = [];
  pops: PopText[] = [];
  barrels: BarrelRuntime[] = [];
  targets: Target[] = [];
  events: WorldEvent[] = [];

  slot: GunSlot = 1;
  ammo: number[] = [];
  cooldown = 0;
  reloading = 0;
  reloadTotal = 0;
  private fireLatch = false;

  score = 0;
  kills = 0;
  wave = 0;
  waveCount = 0;
  intermission = 0;
  private spawnQueue: EnemyType[] = [];
  private spawnTimer = 0;
  private nextId = 1;
  private reinforcement: EnemyType | null = null;
  unlockedGun: GunSlot | null = null;

  cameraKick = 0;
  private kickX = 0;
  private kickY = 0;

  demo: DemoState | null = null;
  /** World position of the demo sprint circle, when that step is active. */
  demoCircle: { x: number; y: number; r: number } | null = null;
  /** Zone the player must hold during the cover step. */
  demoCover: { x: number; y: number; r: number } | null = null;

  constructor(level: LevelDef, cleared: number, seed = 1) {
    this.level = level;
    this.nav = new NavGrid(level);
    this.unlocked = unlockedCount(cleared);
    this.rng = makeRng(seed * 7919 + (typeof level.id === "number" ? level.id : 99));
    this.player = {
      x: level.playerStart.x,
      y: level.playerStart.y,
      vx: 0,
      vy: 0,
      aim: -Math.PI / 2,
      hp: MAX_HP,
      sprint: 1,
      sprinting: false,
      invuln: 0,
      hurtFlash: 0,
      walkPhase: 0,
      moving: false,
      stepTimer: 0,
    };
    for (const g of GUNS) this.ammo.push(g.magazine);
    this.barrels = level.barrels.map((b) => ({ ...b, alive: true, fuse: 0 }));
    this.waveCount = level.waves.length;
    if (level.id === "demo") this.startDemo();
  }

  // ---------------------------------------------------------------- queries

  get livingEnemies(): number {
    let n = 0;
    for (const e of this.enemies) if (e.alive) n++;
    return n;
  }

  get enemiesLeft(): number {
    return this.livingEnemies + this.spawnQueue.length;
  }

  get magazine(): number {
    return gunOf(this.slot).magazine;
  }

  /** True when no solid obstacle lies between two points. */
  canSee(ax: number, ay: number, bx: number, by: number): boolean {
    return hasLineOfSight(ax, ay, bx, by, this.level.obstacles);
  }

  /** Is a world point inside a searchlight cone this frame? */
  isLit(x: number, y: number): boolean {
    const lights = this.level.searchlights;
    if (lights.length === 0) return true;
    for (const l of lights) {
      const a = l.angle + Math.sin(this.time * l.speed) * l.sweep;
      const dx = x - l.x;
      const dy = y - l.y;
      const d = Math.hypot(dx, dy);
      if (d > l.length) continue;
      let diff = Math.atan2(dy, dx) - a;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) <= l.spread) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ setup

  private startDemo(): void {
    this.demo = {
      step: "move",
      movedUp: false,
      movedDown: false,
      movedLeft: false,
      movedRight: false,
      aimStart: this.player.aim,
      aimTravel: 0,
      aimStartX: this.player.x,
      aimStartY: this.player.y,
      reloadDone: false,
      sprinted: false,
      gunIndex: 0,
      gunsHit: [],
      coverTime: 0,
      spawned: false,
      idle: 0,
      totalIdle: 0,
    };
    this.targets = [
      { x: 1200, y: 520, r: 26, hp: 9999, hitFlash: 0, hits: 0 },
      { x: 1460, y: 560, r: 26, hp: 9999, hitFlash: 0, hits: 0 },
    ];
    // Open ground north of the sandbags: the whole disc is standable.
    this.demoCircle = { x: 920, y: 490, r: 55 };
    // East of the crate stack, so the crates sit between the player and the
    // demo shooter and the line of sight is genuinely blocked.
    this.demoCover = { x: 1750, y: 715, r: 55 };
  }

  // ------------------------------------------------------------------- step

  step(dt: number, input: InputFrame): void {
    this.time += dt;
    this.phaseTime += dt;

    if (this.phase === "title") {
      if (this.phaseTime >= TITLE_SECONDS) this.setPhase("playing");
      this.aimOnly(input);
      return;
    }
    if (this.phase === "paused" || this.phase === "victory" || this.phase === "defeat") {
      this.aimOnly(input);
      return;
    }

    this.handleWeapons(dt, input);
    this.stepPlayer(dt, input);
    this.stepWaves(dt);
    this.stepEnemies(dt);
    this.stepBullets(dt);
    this.stepHazards(dt);
    this.stepEffects(dt);
    if (this.demo) this.stepDemo(dt, input);
  }

  private aimOnly(input: InputFrame): void {
    const p = this.player;
    const a = Math.atan2(input.aimY - p.y, input.aimX - p.x);
    if (Number.isFinite(a)) p.aim = a;
  }

  private setPhase(next: Phase): void {
    this.phase = next;
    this.phaseTime = 0;
  }

  // ---------------------------------------------------------------- weapons

  private handleWeapons(dt: number, input: InputFrame): void {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);

    if (input.selectSlot !== null && isUnlocked(input.selectSlot, this.unlocked - 1)) {
      if (input.selectSlot !== this.slot) {
        this.slot = input.selectSlot;
        this.reloading = 0;
      }
    }
    if (input.cycle !== 0) {
      let next = this.slot;
      for (let i = 0; i < this.unlocked; i++) {
        next = ((next - 1 + input.cycle + this.unlocked) % this.unlocked) + 1;
        break;
      }
      if (next !== this.slot) {
        this.slot = next as GunSlot;
        this.reloading = 0;
      }
    }

    if (this.reloading > 0) {
      this.reloading = Math.max(0, this.reloading - dt);
      if (this.reloading === 0) {
        this.ammo[this.slot - 1] = gunOf(this.slot).magazine;
      }
    }

    const gun = gunOf(this.slot);
    const canReload = this.reloading === 0 && (this.ammo[this.slot - 1] ?? 0) < gun.magazine;
    if (input.reloadPressed && canReload) this.beginReload();

    const canFire = this.reloading === 0 && this.cooldown === 0;
    // Semi-auto guns need a fresh press; automatic guns fire while held.
    const wants = gun.auto ? input.fire : input.fire && !this.fireLatch;
    this.fireLatch = input.fire;
    if (wants && canFire) {
      if ((this.ammo[this.slot - 1] ?? 0) <= 0) {
        this.beginReload();
        this.events.push({ type: "empty" });
      } else {
        this.fire();
      }
    }
  }

  private beginReload(): void {
    const gun = gunOf(this.slot);
    this.reloading = gun.reloadSec;
    this.reloadTotal = gun.reloadSec;
    this.events.push({ type: "reload" });
  }

  private fire(): void {
    const gun = gunOf(this.slot);
    const p = this.player;
    this.ammo[this.slot - 1] = (this.ammo[this.slot - 1] ?? 0) - 1;
    this.cooldown = 1 / gun.shotsPerSec;

    const ox = p.x + Math.cos(p.aim) * 30;
    const oy = p.y - 6 + Math.sin(p.aim) * 30;
    const half = ((gun.coneDeg * Math.PI) / 180) * 0.5;
    for (let i = 0; i < gun.pellets; i++) {
      const spread = gun.pellets > 1 ? (i / (gun.pellets - 1) - 0.5) * 2 * half : (this.rng() - 0.5) * 2 * half;
      const a = p.aim + spread;
      this.bullets.push({
        alive: true,
        fromPlayer: true,
        x: ox,
        y: oy,
        vx: Math.cos(a) * gun.bulletSpeed,
        vy: Math.sin(a) * gun.bulletSpeed,
        damage: gun.damage,
        travelled: 0,
        range: gun.range,
        pierceLeft: gun.pierce,
        hitIds: [],
        kind: gun.slot,
        color: gun.tracer,
      });
    }

    this.flashes.push({
      x: ox,
      y: oy,
      angle: p.aim,
      age: 0,
      life: 0.07,
      size: gun.slot === 3 ? 30 : gun.slot === 5 ? 26 : 18,
      color: gun.slot === 6 ? "#7AF6FF" : "#FFD27A",
    });
    this.cameraKick = gun.recoil;
    this.kickX = Math.cos(p.aim + Math.PI);
    this.kickY = Math.sin(p.aim + Math.PI);
    this.events.push({ type: "shot", gun: gun.slot });

    if ((this.ammo[this.slot - 1] ?? 0) <= 0) this.beginReload();
  }

  /** Camera kick offset for this frame; decays quickly. */
  kick(): { x: number; y: number } {
    return { x: this.kickX * this.cameraKick, y: this.kickY * this.cameraKick };
  }

  // ----------------------------------------------------------------- player

  private stepPlayer(dt: number, input: InputFrame): void {
    const p = this.player;
    const dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    const dir = normalize(dx, dy);

    const wantsSprint = input.sprint && (dir.x !== 0 || dir.y !== 0) && p.sprint > 0;
    p.sprinting = wantsSprint;
    if (wantsSprint) {
      p.sprint = Math.max(0, p.sprint - dt / SPRINT_SECONDS);
    } else {
      p.sprint = Math.min(1, p.sprint + dt / SPRINT_RECHARGE_SECONDS);
    }

    const speed = wantsSprint ? SPRINT_SPEED : WALK_SPEED;
    const tx = dir.x * speed;
    const ty = dir.y * speed;
    // Snappy but not instant: reach full speed in a couple of frames, stop cleanly.
    const k = Math.min(1, dt * 22);
    p.vx += (tx - p.vx) * k;
    p.vy += (ty - p.vy) * k;
    if (dir.x === 0 && dir.y === 0 && Math.hypot(p.vx, p.vy) < 12) {
      p.vx = 0;
      p.vy = 0;
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    this.collideBody(p);

    p.moving = Math.hypot(p.vx, p.vy) > 20;
    if (p.moving) {
      p.walkPhase += dt * (wantsSprint ? 14 : 9);
      p.stepTimer -= dt;
      if (p.stepTimer <= 0) {
        p.stepTimer = wantsSprint ? 0.24 : 0.36;
        this.events.push({ type: "step", sprint: wantsSprint });
      }
    } else {
      p.stepTimer = 0;
    }

    const a = Math.atan2(input.aimY - (p.y - 6), input.aimX - p.x);
    if (Number.isFinite(a)) p.aim = a;

    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    if (p.hurtFlash > 0) p.hurtFlash = Math.max(0, p.hurtFlash - dt);
  }

  private collideBody(body: { x: number; y: number }): void {
    const c = { x: body.x, y: body.y, r: BODY_R };
    for (let pass = 0; pass < 2; pass++) {
      for (const o of this.level.obstacles) {
        resolveCircleRect(c, o);
      }
      for (const b of this.barrels) {
        if (b.alive) resolveCircleCircle(c, { x: b.x, y: b.y, r: b.r });
      }
    }
    c.x = clamp(c.x, BODY_R + 4, WORLD_W - BODY_R - 4);
    c.y = clamp(c.y, BODY_R + 4, WORLD_H - BODY_R - 4);
    body.x = c.x;
    body.y = c.y;
  }

  // ------------------------------------------------------------------ waves

  private stepWaves(dt: number): void {
    if (this.level.id === "demo") return;
    if (this.phase !== "playing") return;

    if (this.intermission > 0) {
      this.intermission -= dt;
      if (this.intermission <= 0) this.beginWave(this.wave + 1);
      return;
    }

    if (this.wave === 0) {
      this.beginWave(1);
      return;
    }

    if (this.spawnQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.livingEnemies < MAX_LIVING_ENEMIES) {
        const type = this.spawnQueue.shift();
        if (type) this.spawnEnemy(type);
        this.spawnTimer = 0.4;
      }
      return;
    }

    if (this.livingEnemies === 0) {
      if (this.reinforcement) {
        this.spawnQueue.push(this.reinforcement);
        this.reinforcement = null;
        this.spawnTimer = 0.3;
        return;
      }
      if (this.wave >= this.waveCount) {
        this.setPhase("victory");
        this.events.push({ type: "levelClear" });
      } else {
        this.events.push({ type: "waveClear" });
        this.intermission = INTERMISSION_SECONDS;
      }
    }
  }

  private beginWave(index: number): void {
    this.wave = index;
    const def = this.level.waves[index - 1];
    if (!def) return;
    this.spawnQueue = [];
    // Interleave group types so a wave arrives mixed, not sorted by type.
    const pools = def.groups.map((g) => ({ type: g.type, left: g.count }));
    let remaining = waveEnemyCount(def);
    let cursor = 0;
    while (remaining > 0) {
      const pool = pools[cursor % pools.length];
      if (pool && pool.left > 0) {
        this.spawnQueue.push(pool.type);
        pool.left--;
        remaining--;
      }
      cursor++;
      if (cursor > 200) break;
    }
    this.spawnTimer = 0.2;
    this.events.push({ type: "waveStart", wave: index, total: this.waveCount });
  }

  // ---------------------------------------------------------------- enemies

  spawnEnemy(type: EnemyType, at?: { x: number; y: number }): Enemy | null {
    const pos = at ?? this.pickSpawn();
    if (!pos) return null;
    const def = ENEMIES[type];
    const hp = enemyHp(type, this.level);
    const e: Enemy = {
      id: this.nextId++,
      type,
      x: pos.x,
      y: pos.y,
      vx: 0,
      vy: 0,
      aim: Math.atan2(this.player.y - pos.y, this.player.x - pos.x),
      hp,
      maxHp: hp,
      state: "advance",
      alive: true,
      deadFor: 0,
      hitFlash: 0,
      walkPhase: this.rng() * 6,
      moving: false,
      path: [],
      pathAge: 0,
      burstLeft: 0,
      burstTimer: 0,
      cooldown: 0.6 + this.rng() * 0.8,
      called: false,
      posted: false,
      coverX: 0,
      coverY: 0,
      seed: (this.rng() * 1e6) | 0,
    };
    void def;
    this.enemies.push(e);
    return e;
  }

  /** An open gate at least the minimum distance from the player. */
  private pickSpawn(): { x: number; y: number } | null {
    const p = this.player;
    const gates = this.level.gates;
    const far = gates.filter((g) => dist(g.x, g.y, p.x, p.y) >= MIN_SPAWN_DISTANCE);
    const pool = far.length > 0 ? far : gates;
    let best: { x: number; y: number } | null = null;
    let bestScore = -Infinity;
    for (const g of pool) {
      if (this.nav.isBlockedAt(g.x, g.y)) continue;
      let crowded = false;
      for (const e of this.enemies) {
        if (e.alive && dist(e.x, e.y, g.x, g.y) < BODY_R * 2 + 12) crowded = true;
      }
      const score = (crowded ? -1000 : 0) + this.rng() * 100;
      if (score > bestScore) {
        bestScore = score;
        best = { x: g.x, y: g.y };
      }
    }
    return best;
  }

  private stepEnemies(dt: number): void {
    const p = this.player;
    for (const e of this.enemies) {
      if (!e.alive) {
        e.deadFor += dt;
        continue;
      }
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);

      const def = ENEMIES[e.type];
      const d = dist(e.x, e.y, p.x, p.y);
      const los = hasLineOfSight(e.x, e.y, p.x, p.y, this.level.obstacles);

      // Hurt and near cover: retreat to it.
      if (e.state !== "cover" && e.hp < e.maxHp * 0.4) {
        const cover = this.findCover(e);
        if (cover) {
          e.state = "cover";
          e.coverX = cover.x;
          e.coverY = cover.y;
          e.path = [];
          e.pathAge = 0;
        }
      }

      let tx = p.x;
      let ty = p.y;
      let wantMove = true;
      if (e.posted) {
        // A posted demo shooter stays where it is and fires when it can see.
        e.state = "hold";
        wantMove = false;
      } else if (e.state === "cover") {
        tx = e.coverX;
        ty = e.coverY;
        if (dist(e.x, e.y, tx, ty) < 14) wantMove = false;
        // Back in the fight once recovered enough or the player is on top of them.
        if (e.hp > e.maxHp * 0.6 || d < 110) e.state = "advance";
      } else if (los && d <= def.keepAway) {
        e.state = "hold";
        wantMove = false;
        if (d < def.keepAway * 0.55) {
          // Back off rather than stand in the player's face.
          tx = e.x - (p.x - e.x);
          ty = e.y - (p.y - e.y);
          wantMove = true;
        }
      } else {
        e.state = "advance";
      }

      if (wantMove) this.moveEnemy(e, tx, ty, dt, def.speed);
      else {
        e.vx = 0;
        e.vy = 0;
        e.moving = false;
      }

      const target = Math.atan2(p.y - 6 - (e.y - 6), p.x - e.x);
      e.aim = target;

      // Captain calls one extra rifleman the first time he is hurt.
      if (e.type === "captain" && !e.called && e.hp < e.maxHp * 0.85 && this.level.id !== "demo") {
        e.called = true;
        this.reinforcement = "rifleman";
        this.spawnQueue.push("rifleman");
        this.spawnTimer = 0.6;
      }

      // Fire only with a clear line.
      if (los && d <= def.bulletRange) {
        if (e.burstLeft > 0) {
          e.burstTimer -= dt;
          if (e.burstTimer <= 0) {
            e.burstTimer = def.burstGap;
            e.burstLeft--;
            this.enemyFire(e);
          }
        } else {
          e.cooldown -= dt;
          if (e.cooldown <= 0) {
            e.burstLeft = def.burst;
            e.burstTimer = 0;
            e.cooldown = def.cooldown * (0.85 + this.rng() * 0.3);
          }
        }
      } else {
        e.burstLeft = 0;
        if (e.cooldown < 0.4) e.cooldown = 0.4;
      }
    }

    // Bodies never overlap.
    const pa = { x: p.x, y: p.y, r: BODY_R };
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (!a || !a.alive) continue;
      const ca = { x: a.x, y: a.y, r: BODY_R };
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (!b || !b.alive) continue;
        const cb = { x: b.x, y: b.y, r: BODY_R };
        if (resolveCircleCircle(ca, cb)) {
          a.x = ca.x;
          a.y = ca.y;
          b.x = cb.x;
          b.y = cb.y;
        }
      }
      if (resolveCircleCircle(ca, pa)) {
        a.x = ca.x;
        a.y = ca.y;
        p.x = pa.x;
        p.y = pa.y;
      }
    }
    this.collideBody(p);

    this.enemies = this.enemies.filter((e) => e.alive || e.deadFor < 1.2);
  }

  private moveEnemy(e: Enemy, tx: number, ty: number, dt: number, speed: number): void {
    e.pathAge -= dt;
    if (e.pathAge <= 0 || e.path.length === 0) {
      e.path = this.nav.path(e.x, e.y, tx, ty);
      e.pathAge = 0.45;
    }
    const next = e.path[0];
    const goalX = next ? next.x : tx;
    const goalY = next ? next.y : ty;
    const d = dist(e.x, e.y, goalX, goalY);
    if (next && d < 16 && e.path.length > 1) {
      e.path.shift();
    }
    const dir = normalize(goalX - e.x, goalY - e.y);
    e.vx = dir.x * speed;
    e.vy = dir.y * speed;
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.moving = true;
    e.walkPhase += dt * (speed / 20);
    this.collideBody(e);
  }

  private enemyFire(e: Enemy): void {
    const def = ENEMIES[e.type];
    const p = this.player;
    const a = e.aim + (this.rng() - 0.5) * 2 * def.spread;
    const ox = e.x + Math.cos(e.aim) * 30;
    const oy = e.y - 6 + Math.sin(e.aim) * 30;
    this.bullets.push({
      alive: true,
      fromPlayer: false,
      x: ox,
      y: oy,
      vx: Math.cos(a) * def.bulletSpeed,
      vy: Math.sin(a) * def.bulletSpeed,
      damage: enemyDamage(e.type, this.level),
      travelled: 0,
      range: def.bulletRange,
      pierceLeft: 0,
      hitIds: [],
      kind: 0,
      color: "#FF6A5A",
    });
    this.flashes.push({ x: ox, y: oy, angle: e.aim, age: 0, life: 0.06, size: 14, color: "#FF9A6A" });
    this.events.push({ type: "enemyShot", enemy: e.type });
    void p;
  }

  /** A spot beside a crate that hides the body from the player. */
  private findCover(e: Enemy): { x: number; y: number } | null {
    const p = this.player;
    let best: { x: number; y: number } | null = null;
    let bestD = 180;
    for (const o of this.level.obstacles) {
      if (o.kind !== "crate" && o.kind !== "sandbag" && o.kind !== "container") continue;
      const cx = o.x + o.w / 2;
      const cy = o.y + o.h / 2;
      const d = dist(e.x, e.y, cx, cy);
      if (d > 180) continue;
      // Stand on the side of the obstacle facing away from the player.
      const away = normalize(cx - p.x, cy - p.y);
      const half = Math.max(o.w, o.h) / 2 + BODY_R + 8;
      const spot = { x: cx + away.x * half, y: cy + away.y * half };
      if (this.nav.isBlockedAt(spot.x, spot.y)) continue;
      if (hasLineOfSight(spot.x, spot.y, p.x, p.y, this.level.obstacles)) continue;
      if (d < bestD) {
        bestD = d;
        best = spot;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- bullets

  private stepBullets(dt: number): void {
    const obstacles = this.level.obstacles;
    for (const b of this.bullets) {
      if (!b.alive) continue;
      const stepLen = Math.hypot(b.vx, b.vy) * dt;
      const nx = b.x + b.vx * dt;
      const ny = b.y + b.vy * dt;

      // Walls stop bullets; water does not.
      let wallT: number | null = null;
      for (const o of obstacles) {
        if (o.kind === "water") continue;
        const t = segmentRect(b.x, b.y, nx, ny, o);
        if (t !== null && (wallT === null || t < wallT)) wallT = t;
      }

      let bestT = wallT ?? 2;
      let hitEnemy: Enemy | null = null;
      let hitPlayer = false;
      let hitTarget: Target | null = null;
      let hitBarrel: BarrelRuntime | null = null;

      if (b.fromPlayer) {
        for (const e of this.enemies) {
          if (!e.alive || b.hitIds.includes(e.id)) continue;
          const t = segmentCircle(b.x, b.y, nx, ny, e.x, e.y, BODY_R);
          if (t !== null && t < bestT) {
            bestT = t;
            hitEnemy = e;
          }
        }
        for (const tg of this.targets) {
          const t = segmentCircle(b.x, b.y, nx, ny, tg.x, tg.y, tg.r);
          if (t !== null && t < bestT) {
            bestT = t;
            hitTarget = tg;
            hitEnemy = null;
          }
        }
      } else {
        const p = this.player;
        const t = segmentCircle(b.x, b.y, nx, ny, p.x, p.y, BODY_R - 2);
        if (t !== null && t < bestT) {
          bestT = t;
          hitPlayer = true;
        }
      }

      for (const br of this.barrels) {
        if (!br.alive) continue;
        const t = segmentCircle(b.x, b.y, nx, ny, br.x, br.y, br.r);
        if (t !== null && t < bestT) {
          bestT = t;
          hitBarrel = br;
          hitEnemy = null;
          hitTarget = null;
          hitPlayer = false;
        }
      }

      if (bestT <= 1) {
        const hx = b.x + (nx - b.x) * bestT;
        const hy = b.y + (ny - b.y) * bestT;
        if (hitEnemy) {
          this.damageEnemy(hitEnemy, b.damage, hx, hy);
          b.hitIds.push(hitEnemy.id);
          if (b.pierceLeft > 0) {
            b.pierceLeft--;
            b.x = nx;
            b.y = ny;
            b.travelled += stepLen;
            continue;
          }
          b.alive = false;
          continue;
        }
        if (hitTarget) {
          hitTarget.hitFlash = 0.12;
          hitTarget.hits++;
          this.events.push({ type: "targetHit" });
          this.sparks.push(...this.burst(hx, hy, 6, "#FFE08A"));
          if (this.demo) this.noteTargetHit(b.kind);
          b.alive = false;
          continue;
        }
        if (hitBarrel) {
          this.detonate(hitBarrel);
          b.alive = false;
          continue;
        }
        if (hitPlayer) {
          this.damagePlayer(b.damage);
          b.alive = false;
          continue;
        }
        this.sparks.push(...this.burst(hx, hy, 5, "#D8DDE6"));
        this.events.push({ type: "impact" });
        b.alive = false;
        continue;
      }

      b.x = nx;
      b.y = ny;
      b.travelled += stepLen;
      if (b.travelled >= b.range || b.x < 0 || b.y < 0 || b.x > WORLD_W || b.y > WORLD_H) {
        b.alive = false;
      }
    }
    this.bullets = this.bullets.filter((b) => b.alive);
  }

  private burst(x: number, y: number, n: number, color: string): Spark[] {
    const out: Spark[] = [];
    for (let i = 0; i < n; i++) {
      const a = this.rng() * Math.PI * 2;
      const s = 60 + this.rng() * 180;
      out.push({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        age: 0,
        life: 0.18 + this.rng() * 0.2,
        color,
        size: 2 + this.rng() * 2,
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- damage

  damageEnemy(e: Enemy, amount: number, hx: number, hy: number): void {
    if (!e.alive) return;
    e.hp -= amount;
    e.hitFlash = 0.12;
    this.pops.push({ x: hx, y: hy - 24, text: `${Math.round(amount)}`, color: "#FFE08A", age: 0, life: 0.7 });
    this.sparks.push(...this.burst(hx, hy, 5, "#FF8A6A"));
    this.events.push({ type: "enemyHit" });
    if (e.hp <= 0) this.killEnemy(e);
  }

  private killEnemy(e: Enemy): void {
    e.alive = false;
    e.hp = 0;
    e.state = "dead";
    e.deadFor = 0;
    const def = ENEMIES[e.type];
    this.score += def.score;
    this.kills++;
    this.pops.push({ x: e.x, y: e.y - 46, text: `+${def.score}`, color: "#7CFFB2", age: 0, life: 0.9 });
    this.events.push({ type: "enemyDie", x: e.x, y: e.y });
  }

  damagePlayer(amount: number): void {
    const p = this.player;
    if (p.invuln > 0 || this.phase !== "playing") return;
    // The guided demo must never kill a careful player.
    const floor = this.level.id === "demo" ? 40 : 0;
    if (p.hp <= floor) return;
    p.hp = Math.max(floor, p.hp - amount);
    p.invuln = INVULN_SECONDS;
    p.hurtFlash = 0.25;
    this.events.push({ type: "playerHurt" });
    if (p.hp <= 0 && this.level.id !== "demo") {
      this.setPhase("defeat");
      this.events.push({ type: "defeat" });
    }
  }

  private detonate(b: BarrelRuntime): void {
    if (!b.alive) return;
    b.alive = false;
    b.fuse = 0.25;
    this.events.push({ type: "explosion" });
    this.sparks.push(...this.burst(b.x, b.y, 26, "#FFB347"));
    this.flashes.push({ x: b.x, y: b.y, angle: 0, age: 0, life: 0.22, size: 150, color: "#FFD27A" });
    this.cameraKick = 6;
    this.kickX = 0;
    this.kickY = -1;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = dist(e.x, e.y, b.x, b.y);
      if (d <= BARREL_RADIUS) this.damageEnemy(e, 70 * (1 - d / BARREL_RADIUS) + 20, e.x, e.y - 20);
    }
    const p = this.player;
    const pd = dist(p.x, p.y, b.x, b.y);
    if (pd <= BARREL_RADIUS) this.damagePlayer(30);
    for (const other of this.barrels) {
      if (other.alive && dist(other.x, other.y, b.x, b.y) <= BARREL_RADIUS) this.detonate(other);
    }
  }

  private stepHazards(dt: number): void {
    const p = this.player;
    for (const f of this.level.fires) {
      if (dist(p.x, p.y, f.x, f.y) <= f.r - 4) {
        this.damagePlayer(FIRE_DPS_TICK);
      }
    }
    for (const b of this.barrels) {
      if (b.alive || b.fuse <= 0) continue;
      b.fuse -= dt;
    }
    void dt;
  }

  // ---------------------------------------------------------------- effects

  private stepEffects(dt: number): void {
    if (this.cameraKick > 0) this.cameraKick = Math.max(0, this.cameraKick - dt * 40);
    for (const s of this.sparks) {
      s.age += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    this.sparks = this.sparks.filter((s) => s.age < s.life);
    for (const f of this.flashes) f.age += dt;
    this.flashes = this.flashes.filter((f) => f.age < f.life);
    for (const t of this.pops) {
      t.age += dt;
      t.y -= dt * 34;
    }
    this.pops = this.pops.filter((t) => t.age < t.life);
    for (const tg of this.targets) {
      if (tg.hitFlash > 0) tg.hitFlash = Math.max(0, tg.hitFlash - dt);
    }
  }

  // ------------------------------------------------------------------- demo

  private noteTargetHit(kind: GunSlot | 0): void {
    const d = this.demo;
    if (!d || kind === 0) return;
    if (!d.gunsHit.includes(kind)) d.gunsHit.push(kind);
  }

  private stepDemo(dt: number, input: InputFrame): void {
    const d = this.demo;
    if (!d) return;
    const p = this.player;

    const active =
      (d.step === "move" && (input.up || input.down || input.left || input.right)) ||
      (d.step === "aim" && d.aimTravel > 0.02) ||
      (d.step === "shoot" && input.fire) ||
      (d.step === "reload" && input.reloadPressed) ||
      (d.step === "sprint" && input.sprint && p.moving) ||
      (d.step === "guns" && input.fire) ||
      (d.step === "cover" && d.coverTime > 0) ||
      (d.step === "fight1" && input.fire) ||
      (d.step === "fight2" && input.fire);
    d.idle = active ? 0 : d.idle + dt;
    d.totalIdle += dt;

    switch (d.step) {
      case "move":
        if (input.up) d.movedUp = true;
        if (input.down) d.movedDown = true;
        if (input.left) d.movedLeft = true;
        if (input.right) d.movedRight = true;
        if (d.movedUp && d.movedDown && d.movedLeft && d.movedRight) this.advanceDemo(input);
        break;
      case "aim": {
        let diff = p.aim - d.aimStart;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        d.aimTravel = Math.max(d.aimTravel, Math.abs(diff));
        // Walking under a parked cursor also swings the aim angle, so the step
        // waits for the cursor itself to travel before it counts.
        const cursorTravel = Math.hypot(input.aimX - d.aimStartX, input.aimY - d.aimStartY);
        if (d.aimTravel > 0.6 && cursorTravel > 60) this.advanceDemo(input);
        break;
      }
      case "shoot":
        if (this.targets.some((t) => t.hits > 0)) this.advanceDemo();
        break;
      case "reload":
        // R must work even with a full magazine, so the demo never dead-ends.
        if (input.reloadPressed && this.reloading === 0) this.beginReload();
        if (d.reloadDone) this.advanceDemo();
        break;
      case "sprint":
        if (input.sprint && p.moving) d.sprinted = true;
        if (d.sprinted && this.demoCircle && dist(p.x, p.y, this.demoCircle.x, this.demoCircle.y) < this.demoCircle.r) {
          this.advanceDemo(input);
        }
        break;
      case "guns": {
        if (d.gunIndex < this.unlocked) {
          const want = (d.gunIndex + 1) as GunSlot;
          if (d.gunsHit.includes(want) && this.slot === want) d.gunIndex++;
          if (d.gunIndex >= this.unlocked) this.advanceDemo(input);
        } else {
          this.advanceDemo(input);
        }
        break;
      }
      case "cover": {
        if (!d.spawned) {
          d.spawned = true;
          const shooter = this.spawnEnemy("rifleman", { x: 820, y: 800 });
          if (shooter) shooter.posted = true;
        }
        const inside = this.demoCover ? dist(p.x, p.y, this.demoCover.x, this.demoCover.y) < this.demoCover.r : false;
        const shooter = this.enemies.find((e) => e.alive);
        const blocked = shooter ? !hasLineOfSight(p.x, p.y, shooter.x, shooter.y, this.level.obstacles) : false;
        if (inside && blocked) d.coverTime += dt;
        else d.coverTime = Math.max(0, d.coverTime - dt * 0.5);
        if (d.coverTime >= 3) {
          for (const e of this.enemies) if (e.alive) this.killEnemy(e);
          this.advanceDemo(input);
        }
        break;
      }
      case "fight1": {
        if (!d.spawned) {
          d.spawned = true;
          this.spawnEnemy("rifleman", { x: 150, y: 800 });
        }
        if (this.livingEnemies === 0) this.advanceDemo(input);
        break;
      }
      case "fight2": {
        if (!d.spawned) {
          d.spawned = true;
          this.spawnEnemy("rifleman", { x: 150, y: 700 });
          this.spawnEnemy("rusher", { x: 150, y: 900 });
        }
        if (this.livingEnemies === 0) this.advanceDemo(input);
        break;
      }
      case "done":
        if (!d.spawned) {
          d.spawned = true;
          this.setPhase("victory");
          this.events.push({ type: "levelClear" });
        }
        break;
    }

    // Demo reload tracking: pressing R during the reload step counts, whether or
    // not a magazine was partially spent.
    if (d.step === "reload" && input.reloadPressed) d.reloadDone = true;
  }

  private advanceDemo(input?: InputFrame): void {
    const d = this.demo;
    if (!d) return;
    const i = DEMO_STEPS.indexOf(d.step);
    const next = DEMO_STEPS[i + 1];
    if (!next) return;
    d.step = next;
    d.spawned = false;
    d.idle = 0;
    d.gunIndex = 0;
    d.coverTime = 0;
    // The aim step must see a fresh change of direction, not the motion made
    // while walking around in the previous step.
    d.aimStart = this.player.aim;
    d.aimTravel = 0;
    d.aimStartX = input ? input.aimX : this.player.x;
    d.aimStartY = input ? input.aimY : this.player.y;
    this.events.push({ type: "demoStep" });
  }

  /** Jump straight to a demo step; used by tests and QA. */
  setDemoStep(step: DemoStepId): void {
    const d = this.demo;
    if (!d) return;
    for (const e of this.enemies) if (e.alive) this.killEnemy(e);
    d.step = step;
    d.spawned = false;
    d.idle = 0;
    d.gunIndex = 0;
    d.coverTime = 0;
    d.aimStart = this.player.aim;
    d.aimTravel = 0;
    d.aimStartX = this.player.x;
    d.aimStartY = this.player.y;
  }

  // ------------------------------------------------------------------- hud

  hud(muted: boolean): HudSnapshot {
    const d = this.demo;
    return {
      levelId: this.level.id,
      levelName: this.level.name,
      wave: this.wave,
      waveCount: this.waveCount,
      enemiesLeft: this.enemiesLeft,
      score: this.score,
      hp: Math.max(0, Math.round(this.player.hp)),
      sprint: this.player.sprint,
      muted,
      slot: this.slot,
      unlocked: this.unlocked,
      ammo: this.ammo[this.slot - 1] ?? 0,
      magazine: this.magazine,
      reloading: this.reloading,
      reloadTotal: this.reloadTotal,
      phase: this.phase,
      banner: null,
      bannerSub: null,
      demoCaption: d ? this.captionFor(d) : null,
      demoHint: d ? this.hintFor(d) : null,
      demoPulse: d ? d.idle >= 8 : false,
      demoProgress: d ? `${DEMO_STEPS.indexOf(d.step) + 1} / ${DEMO_STEPS.length}` : null,
      intermission: this.intermission,
      unlockedGun: this.unlockedGun,
    };
  }

  captionFor(d: DemoState): string {
    switch (d.step) {
      case "move":
        return "Move with the Arrow keys or W A S D. Walk up, down, left and right.";
      case "aim":
        return "Aim with the mouse. Your soldier turns to face the cursor.";
      case "shoot":
        return "Fire at the round practice target. Left mouse button or Space.";
      case "reload":
        return "Reload with R. A magazine must be refilled before you can fire again.";
      case "sprint":
        return "Hold Shift and run to the marked circle to sprint.";
      case "guns":
        return "Switch guns and hit a target with each one. Press 1 to 6, scroll the wheel, or Q and E.";
      case "cover":
        return "Take cover. Stand behind the crates while the enemy fires at you.";
      case "fight1":
        return "Fight one enemy. Aim at it and hold fire.";
      case "fight2":
        return "Now fight two enemies at once. Keep moving.";
      case "done":
        return "Training complete. You know every control and every gun.";
    }
  }

  hintFor(d: DemoState): string | null {
    switch (d.step) {
      case "move":
        return "Arrow keys or W A S D";
      case "aim":
        return "Move the mouse";
      case "shoot":
        return "Left mouse or Space";
      case "reload":
        return "R";
      case "sprint":
        return "Shift";
      case "guns": {
        const want = Math.min(d.gunIndex + 1, this.unlocked);
        return `Press ${want} then fire at a target`;
      }
      case "cover":
        return "Stand behind the crates";
      case "fight1":
      case "fight2":
        return "Left mouse or Space";
      case "done":
        return null;
    }
  }

  /** Text for the next required gun in the demo gun step, or null. */
  demoNextGun(): GunSlot | null {
    const d = this.demo;
    if (!d || d.step !== "guns") return null;
    if (d.gunIndex >= this.unlocked) return null;
    return (d.gunIndex + 1) as GunSlot;
  }

  /** How many guns remain locked, used by the demo caption. */
  demoLockedNote(): string | null {
    const d = this.demo;
    if (!d || d.step !== "guns") return null;
    const locked = GUNS.length - this.unlocked;
    if (locked <= 0) return null;
    return `${locked} gun${locked === 1 ? " is" : "s are"} still locked. Clear more campaign levels to unlock them.`;
  }
}

export type { LevelId };
