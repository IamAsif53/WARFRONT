// Deterministic simulation for WARFRONT. No Three.js, no DOM, no Math.random.

import { ENEMIES, MAX_LIVING_ENEMIES, MIN_SPAWN_DISTANCE, enemyDamage, enemyHp } from "./enemies";
import { GUNS, gunOf, unlockedCount } from "./guns";
import { NavGrid } from "./nav";
import {
  clamp,
  damp,
  dist2D,
  forwardFrom,
  makeRng,
  normalize2,
  rayAABB,
  rayGround,
  raySphere,
  segmentClear,
  type AABB,
  type Vec3,
} from "./math";
import type {
  BarrelRuntime,
  Breakable,
  Bullet,
  Charge,
  Enemy,
  EnemyType,
  GunSlot,
  HudSnapshot,
  InputFrame,
  LevelDef,
  LevelId,
  Phase,
  Pickup,
  PracticeTarget,
  Projectile,
  Prop,
  WeaponSlot,
  WorldEvent,
} from "./types";

// ---------------------------------------------------------------- constants

export const PLAYER_R = 0.4;
export const STAND_HEIGHT = 1.8;
export const CROUCH_HEIGHT = 1.15;
export const EYE_STAND = 1.62;
export const EYE_CROUCH = 1.02;
export const WALK_SPEED = 5.2;
export const SPRINT_SPEED = 7.8;
export const CROUCH_SPEED = 2.8;
export const ADS_SPEED = 3.4;
export const JUMP_VELOCITY = 6.2;
export const GRAVITY = 16;
/** Extra reach above the jump apex, so low cover can be mantled. */
export const LEDGE_ASSIST = 0.4;
/** Ledges this high are walked up instead of blocking the body. */
export const STEP_UP = 0.45;
export const STAMINA_DRAIN = 1 / 2.5;
export const STAMINA_RECHARGE = 1 / 2;
export const TITLE_SECONDS = 2;
export const WAVE_BREAK = 3;
export const HURT_INVULN = 0.35;
export const BODY_R = 0.42;
export const HEAD_R = 0.24;
export const ENEMY_HEAD_Y = 1.62;
export const ENEMY_BODY_TOP = 1.5;
const TELEGRAPH_TIME = 0.35;
/** Seconds a hurt enemy stays in cover before it comes back out. */
const COVER_TIME = 3;
/** Seconds after leaving cover before a soldier will hide again. */
const COVER_REST = 6;
const STEP_DISTANCE = 2.1;

// ------------------------------------------------------------------- melee

/** Jab / cross: fast, short, staggers rather than launches. */
export const PUNCH_RANGE = 2.6;
export const PUNCH_DAMAGE = 38;
export const PUNCH_COOLDOWN = 0.26;
export const PUNCH_STAGGER = 0.55;
/** Charged uppercut: damage and launch both scale with the charge. */
export const CHARGE_SECONDS = 0.65;
export const UPPERCUT_DAMAGE_MIN = 55;
export const UPPERCUT_DAMAGE_MAX = 95;
export const UPPERCUT_FORWARD = 11;
export const UPPERCUT_UP = 9.5;
/** Quick-kick: any weapon, costs stamina, sends the target flying. */
export const KICK_RANGE = 2.9;
export const KICK_HALF_ANGLE = (28 * Math.PI) / 180;
export const KICK_DAMAGE = 32;
export const KICK_COOLDOWN = 0.45;
export const KICK_STAMINA = 0.22;
export const KICK_FORWARD = 11;
export const KICK_UP = 3.5;
/** A flying body that touches another soldier knocks it down too. */
export const BOWL_RADIUS = 0.65;
export const BOWL_DAMAGE = 28;
/** Close-quarters enemy swing. */
const BRAWL_RANGE = 2.2;
const BRAWL_WINDUP = 0.35;
const BRAWL_DAMAGE = 14;
const BRAWL_COOLDOWN = 1.4;
const AIRMAIL_BONUS = 200;
const BOWLED_BONUS = 200;
const UPPERCUT_BONUS = 175;
const BOOTED_BONUS = 150;

// -------------------------------------------------------------- explosives

export const FRAG_FUSE = 2.8;
export const FRAG_SPEED = 18;
export const FRAG_RADIUS = 6.5;
export const FRAG_DAMAGE = 135;
export const FRAG_RESTITUTION = 0.48;
export const FRAG_FRICTION = 0.78;
export const FRAG_MAX = 5;
export const C4_SPEED = 13;
export const C4_RADIUS = 7.5;
export const C4_DAMAGE = 175;
export const C4_PANIC = 2;
/** Slot 7: hand-thrown bombs. Every enemy inside the radius dies. */
export const BOMB_RADIUS = 6.5;
export const BOMB_DAMAGE = 140;
/** Fixed flight time, so the launch velocity follows the target distance. */
export const BOMB_FLIGHT_SEC = 0.9;
export const BOMB_COOLDOWN = 0.55;
export const BOMB_START = 5;
export const BOMB_MAX = 5;
/** Self-damage scale: a bomb at your own feet hurts, but is not a death sentence. */
export const BOMB_SELF_SCALE = 0.25;
/** How far the crosshair ray looks for the point a bomb is thrown at. */
export const BOMB_AIM_RANGE = 220;
export const BARREL_FUSE = 0.25;
export const BARREL_CHAIN_DELAY = 0.14;
export const BARREL_RADIUS = 6;
export const BARREL_DAMAGE = 125;
export const BARREL_HP = 25;
export const VEHICLE_HP = 180;
export const VEHICLE_BURN = 1.5;
export const VEHICLE_RADIUS = 8.5;
export const VEHICLE_DAMAGE = 160;
export const CRATE_HP = 40;
const RETURN_BONUS = 250;
const STICKY_BONUS = 250;
const CHAIN_BONUS = 150;
/** Seconds a kill stays live for the next one to extend the combo. */
export const COMBO_WINDOW = 4;
/** Extra score for every kill after the first inside one combo. */
export const COMBO_BONUS = 50;
/** Seconds between barks from the squad as a whole, so a fight is never a wall of noise. */
const BARK_GAP = 2.2;

const BARKS = {
  spot: ["CONTACT!", "THERE HE IS!", "OPEN FIRE!", "TARGET SIGHTED!"],
  grenade: ["FRAG OUT!", "GRENADE!", "COOKING ONE!"],
  panic: ["GET IT OFF ME!", "HELP!", "IT'S STUCK!"],
  down: ["MAN DOWN!", "WE'RE LOSING THEM!", "HE GOT ONE!"],
  cover: ["TAKING COVER!", "NEED BACKUP!", "FALLING BACK!"],
} as const;
type BarkKind = keyof typeof BARKS;

const DEMO_STEPS = [
  "move",
  "look",
  "shoot",
  "ads",
  "jump",
  "crouch",
  "sprint",
  "guns",
  "cover",
  "fight1",
  "fight2",
  "done",
] as const;
type DemoStep = (typeof DEMO_STEPS)[number];

export interface DemoState {
  step: DemoStep;
  moved: { f: boolean; b: boolean; l: boolean; r: boolean };
  lookTravel: number;
  lookStartYaw: number;
  lookStartPitch: number;
  shotsHit: number;
  adsTime: number;
  jumped: boolean;
  crouched: boolean;
  sprinted: boolean;
  gunIndex: number;
  gunsHit: GunSlot[];
  coverTime: number;
  spawned: boolean;
  idle: number;
  totalIdle: number;
}

export function emptyInput(): InputFrame {
  return {
    forward: false,
    back: false,
    left: false,
    right: false,
    sprint: false,
    jump: false,
    crouch: false,
    fire: false,
    ads: false,
    selectSlot: null,
    kickPressed: false,
    fragHeld: false,
    c4Pressed: false,
    cycle: 0,
    lookYaw: 0,
    lookPitch: 0,
    turnYaw: 0,
  };
}

/** Height of the walkable surface under a point, including ramps and steps. */
function surfaceAt(props: Prop[], x: number, z: number, feetY: number): number {
  let top = 0;
  for (const p of props) {
    const b = p.box;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    if (p.ramp) {
      // A ramp climbs toward -Z: z1 is the low end, z0 the high end.
      const t = clamp((b.z1 - z) / (b.z1 - b.z0), 0, 1);
      top = Math.max(top, b.y0 + (b.y1 - b.y0) * t);
    } else if (b.y1 <= feetY + STEP_UP) {
      top = Math.max(top, b.y1);
    }
  }
  return top;
}

// -------------------------------------------------------------------- world

export class World {
  readonly level: LevelDef;
  readonly nav: NavGrid;
  private readonly rng: () => number;
  private solids: AABB[];
  private readonly radarProps: { x0: number; z0: number; x1: number; z1: number }[];

  phase: Phase = "title";
  phaseTime = 0;
  time = 0;
  /**
   * When true the match is held: the clock stops and enemies, their bullets,
   * hazards and wave spawning all freeze. The player can still look, move and
   * swap weapons. The session sets this while the mouse is not captured, so
   * nobody takes damage while they are not actually in control.
   */
  held = false;

  readonly player = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    hp: 100,
    armor: 50,
    stamina: 1,
    onGround: true,
    crouch: 0,
    height: STAND_HEIGHT,
    invuln: 0,
    hurtFlash: 0,
    sprinting: false,
    stepAcc: 0,
    recoilPitch: 0,
    recoilYaw: 0,
    moveSpeed: 0,
  };

  slot: GunSlot = 1;
  /** True while the fists are out; `slot` keeps the last gun for the HUD. */
  fists = false;
  /** 0..1 charge on the uppercut. */
  meleeCharge = 0;
  /** Seconds left in the current melee animation, and which swing it is. */
  meleeTimer = 0;
  meleeKind: "punch" | "uppercut" | "kick" | null = null;
  /** Alternates so the jab and the cross use different hands. */
  meleeSide = 1;
  kickCooldown = 0;
  private meleeLatch = false;
  private chargeHeld = false;
  /** True while slot 7, the hand bombs, is out. */
  boom = false;
  /** Bombs left in the pouch. Slot 7 throws one per press of fire. */
  bombs = BOMB_START;
  frags = 3;
  c4 = 2;
  /** Seconds the current grenade has been cooking. */
  fragCooking = 0;
  private fragArmed = false;
  private boomCooldown = 0;
  unlocked: number;
  ammo: number[] = [];
  cooldown = 0;
  reloading = 0;
  reloadTotal = 0;
  ads = 0;
  private fireLatch = false;
  private switchTimer = 0;
  private sprintLock = false;

  enemies: Enemy[] = [];
  bullets: Bullet[] = [];
  barrels: BarrelRuntime[] = [];
  projectiles: Projectile[] = [];
  charges: Charge[] = [];
  breakables: Breakable[] = [];
  pickups: Pickup[] = [];
  private nextProjectileId = 1;
  targets: PracticeTarget[] = [];
  events: WorldEvent[] = [];

  score = 0;
  kills = 0;
  headshots = 0;
  shots = 0;
  hits = 0;
  /** Kills chained inside COMBO_WINDOW, and the time left to extend the chain. */
  combo = 0;
  private comboTimer = 0;
  private barkTimer = 0;
  private nextBark = 0;
  wave = 0;
  waveCount = 0;
  intermission = 0;
  private spawnQueue: EnemyType[] = [];
  private spawnTimer = 0;
  private nextId = 1;
  private reinforcement: EnemyType | null = null;
  unlockedGun: GunSlot | null = null;
  muted = false;

  demo: DemoState | null = null;
  demoCircle: { x: number; z: number; r: number } | null = null;
  demoCover: { x: number; z: number; r: number } | null = null;

  constructor(level: LevelDef, cleared: number, seed = 1) {
    // Chaos Mode scales its generated waves, so it gets a private definition
    // instead of mutating the shared level object other sessions read.
    const own = level.id === "chaos" ? { ...level } : level;
    this.level = own;
    this.nav = new NavGrid(own);
    // Every level, training included, hands over the full arsenal.
    this.unlocked = unlockedCount(cleared);
    this.rng = makeRng(seed * 7919 + (typeof level.id === "number" ? level.id : 99));
    this.solids = own.props.filter((p) => !p.ramp).map((p) => p.box);
    this.radarProps = own.props
      .filter((p) => !p.ramp && p.box.y1 >= 0.9)
      .map((p) => ({ x0: p.box.x0, z0: p.box.z0, x1: p.box.x1, z1: p.box.z1 }));
    this.player.x = own.playerStart.x;
    this.player.z = own.playerStart.z;
    this.player.yaw = own.playerStart.yaw;
    for (const g of GUNS) this.ammo.push(g.magazine);
    this.barrels = own.barrels.map((b) => ({ x: b.x, z: b.z, alive: true, fuse: 0, hp: BARREL_HP }));
    this.breakables = own.props.flatMap((prop, index) =>
      prop.kind === "crate" || prop.kind === "car" || prop.kind === "truck"
        ? [{ index, kind: prop.kind === "crate" ? "crate" : "vehicle", hp: prop.kind === "crate" ? CRATE_HP : VEHICLE_HP, burn: 0, alive: true }]
        : [],
    );
    this.waveCount = own.waves.length;
    if (own.id === "demo") this.initDemo();
  }

  // ------------------------------------------------------------------ demo

  private initDemo(): void {
    const p = this.player;
    this.demo = {
      step: "move",
      moved: { f: false, b: false, l: false, r: false },
      lookTravel: 0,
      lookStartYaw: p.yaw,
      lookStartPitch: p.pitch,
      shotsHit: 0,
      adsTime: 0,
      jumped: false,
      crouched: false,
      sprinted: false,
      gunIndex: 0,
      gunsHit: [],
      coverTime: 0,
      spawned: false,
      idle: 0,
      totalIdle: 0,
    };
    // The range: dummies at 10m, 25m and 50m down the firing lane, plus two
    // strafing targets and a headshot-only plate.
    this.targets = [
      { x: 0, y: 1.2, z: -10, r: 0.5, hits: 0, hitFlash: 0, strafe: 0, baseX: 0, headOnly: false },
      { x: -4, y: 1.2, z: -25, r: 0.55, hits: 0, hitFlash: 0, strafe: 0, baseX: -4, headOnly: false },
      { x: 5, y: 1.3, z: -50, r: 0.7, hits: 0, hitFlash: 0, strafe: 0, baseX: 5, headOnly: false },
      { x: 9, y: 1.2, z: -18, r: 0.5, hits: 0, hitFlash: 0, strafe: 3.2, baseX: 9, headOnly: false },
      { x: -9, y: 1.2, z: -18, r: 0.5, hits: 0, hitFlash: 0, strafe: -3.2, baseX: -9, headOnly: false },
      { x: 0, y: 1.65, z: -16, r: 0.26, hits: 0, hitFlash: 0, strafe: 0, baseX: 0, headOnly: true },
    ];
    this.demoCircle = { x: 0, z: -12, r: 2.2 };
    this.demoCover = { x: -6, z: -6, r: 1.6 };
  }

  private advanceDemo(): void {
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
    d.lookStartYaw = this.player.yaw;
    d.lookStartPitch = this.player.pitch;
    d.lookTravel = 0;
    this.events.push({ type: "demoStep" });
  }

  private stepDemo(dt: number, input: InputFrame): void {
    const d = this.demo;
    if (!d) return;
    const p = this.player;
    const active =
      input.forward ||
      input.back ||
      input.left ||
      input.right ||
      input.fire ||
      input.ads ||
      input.jump ||
      input.crouch ||
      input.selectSlot !== null ||
      input.cycle !== 0 ||
      Math.abs(input.lookYaw) + Math.abs(input.lookPitch) > 1e-4;
    d.idle = active ? 0 : d.idle + dt;
    d.totalIdle += dt;

    switch (d.step) {
      case "move":
        if (input.forward) d.moved.f = true;
        if (input.back) d.moved.b = true;
        if (input.left) d.moved.l = true;
        if (input.right) d.moved.r = true;
        if (d.moved.f && d.moved.b && d.moved.l && d.moved.r) this.advanceDemo();
        break;
      case "look": {
        d.lookTravel += Math.abs(input.lookYaw) + Math.abs(input.lookPitch);
        if (d.lookTravel > 0.9) this.advanceDemo();
        break;
      }
      case "shoot":
        if (d.shotsHit >= 3) this.advanceDemo();
        break;
      case "ads":
        if (this.ads > 0.8) d.adsTime += dt;
        if (d.adsTime > 0.6) this.advanceDemo();
        break;
      case "jump":
        if (!p.onGround && p.vy > 0) d.jumped = true;
        if (d.jumped && p.onGround) this.advanceDemo();
        break;
      case "crouch":
        if (p.crouch > 0.8) d.crouched = true;
        if (d.crouched && p.crouch < 0.2) this.advanceDemo();
        break;
      case "sprint":
        if (p.sprinting) d.sprinted = true;
        if (d.sprinted && this.demoCircle && dist2D(p.x, p.z, this.demoCircle.x, this.demoCircle.z) < this.demoCircle.r) {
          this.advanceDemo();
        }
        break;
      case "guns": {
        if (d.gunIndex >= this.unlocked) {
          this.advanceDemo();
          break;
        }
        const want = (d.gunIndex + 1) as GunSlot;
        if (d.gunsHit.includes(want) && this.slot === want) {
          d.gunIndex++;
          this.slot = this.unlocked === 1 ? 1 : ((Math.min(this.unlocked, want + 1)) as GunSlot);
        }
        break;
      }
      case "cover": {
        if (!d.spawned) {
          d.spawned = true;
          const e = this.spawnEnemy("rifleman", { x: 6, z: -22 });
          if (e) {
            e.state = "hold";
            e.cooldown = 1.2;
          }
        }
        const inside = this.demoCover ? dist2D(p.x, p.z, this.demoCover.x, this.demoCover.z) < this.demoCover.r : false;
        const shooter = this.enemies.find((e) => e.alive);
        const eye = this.eye();
        const blocked = shooter ? !this.canSee(eye, { x: shooter.x, y: shooter.y + 1.4, z: shooter.z }) : false;
        if (inside && blocked) d.coverTime += dt;
        else d.coverTime = Math.max(0, d.coverTime - dt * 0.5);
        if (d.coverTime >= 2.5) {
          for (const e of this.enemies) if (e.alive) this.killEnemy(e, false);
          this.advanceDemo();
        }
        break;
      }
      case "fight1": {
        if (!d.spawned) {
          d.spawned = true;
          this.spawnEnemy("rifleman", { x: 0, z: -24 });
        }
        if (this.livingEnemies === 0) this.advanceDemo();
        break;
      }
      case "fight2": {
        if (!d.spawned) {
          d.spawned = true;
          this.spawnEnemy("rifleman", { x: -8, z: -26 });
          this.spawnEnemy("rusher", { x: 8, z: -26 });
        }
        if (this.livingEnemies === 0) this.advanceDemo();
        break;
      }
      case "done":
        if (this.phase === "playing") {
          this.setPhase("victory");
          this.events.push({ type: "victory" });
        }
        break;
    }
  }

  /** One-line hint for the current demo step, shown under the caption. */
  demoHint(): string | null {
    const d = this.demo;
    if (!d) return null;
    switch (d.step) {
      case "move":
        return "W A S D";
      case "look":
        return "Move the mouse";
      case "shoot":
        return "Left mouse or V";
      case "ads":
        return "Hold right mouse";
      case "jump":
        return "Space";
      case "crouch":
        return "C or Ctrl";
      case "sprint":
        return "Shift + W";
      case "guns":
        return "1 to 6, wheel, Q / E";
      case "cover":
        return "Hide behind the crate";
      case "fight1":
      case "fight2":
        return "Left mouse or V";
      default:
        return null;
    }
  }

  demoCaption(): string | null {
    const d = this.demo;
    if (!d) return null;
    const locked = GUNS.length - this.unlocked;
    switch (d.step) {
      case "move":
        return "Walk with W, A, S and D. Cover all four directions.";
      case "look":
        return "Look around with the mouse. Your gun follows your view.";
      case "shoot":
        return "Aim at a target and fire with the left mouse button or V. An empty magazine reloads by itself.";
      case "ads":
        return "Hold the right mouse button to aim down sights. Tighter, slower, steadier.";
      case "jump":
        return "Press Space to jump.";
      case "crouch":
        return "Press C or Ctrl to crouch. Crouching steadies your aim and hides you behind low cover.";
      case "sprint":
        return "Hold Shift and W to sprint to the marked circle.";
      case "guns":
        return locked > 0
          ? `Switch guns and hit a target with each one. ${locked} still locked — clear campaign levels to earn them.`
          : "Switch guns and hit a target with each one.";
      case "cover":
        return "Take cover. Stand behind the crate while the enemy fires at you.";
      case "fight1":
        return "Fight one enemy. Watch for the glint before it fires.";
      case "fight2":
        return "Fight two enemies. Keep moving and use cover.";
      default:
        return "Training complete. Every control and every gun is yours.";
    }
  }

  demoProgress(): string | null {
    const d = this.demo;
    if (!d) return null;
    return `${DEMO_STEPS.indexOf(d.step) + 1} / ${DEMO_STEPS.length}`;
  }

  // ------------------------------------------------------------------ step

  step(dt: number, input: InputFrame): void {
    this.phaseTime += dt;

    if (this.phase === "title") {
      this.time += dt;
      this.look(dt, input);
      if (this.phaseTime >= TITLE_SECONDS) this.setPhase("playing");
      return;
    }
    if (this.phase !== "playing") {
      // The run is over: the match clock must stop, so the summary shows the
      // time the player actually survived rather than a number still counting.
      this.look(dt, input);
      return;
    }

    if (this.held) {
      // The player may look, reposition and swap weapons, but nothing can hurt
      // them and the clock does not advance. Firing is not handled, so no shot
      // is wasted into a world that is not being simulated.
      this.look(dt, input);
      this.stepPlayer(dt, input);
      this.selectWeapon(input);
      return;
    }

    this.time += dt;
    this.look(dt, input);
    this.stepFeedback(dt);
    this.handleWeapons(dt, input);
    this.stepPlayer(dt, input);
    this.stepBullets(dt);
    this.stepExplosives(dt, input);
    this.stepBodies(dt);
    this.stepEnemies(dt);
    this.stepHazards(dt);
    if (this.demo) this.stepDemo(dt, input);
    else this.stepWaves(dt);

    // Drop dead bodies and spent bullets.
    for (const e of this.enemies) if (!e.alive) e.deadFor += dt;
    if (this.enemies.length > 0 && this.enemies.every((e) => !e.alive && e.deadFor > 1.6 && !e.launched)) this.enemies = [];
    if (this.bullets.length > 256) this.bullets = this.bullets.filter((b) => b.alive);
  }

  private setPhase(next: Phase): void {
    this.phase = next;
    this.phaseTime = 0;
  }

  /** Combo and bark timers run with the match, so a pause freezes both. */
  private stepFeedback(dt: number): void {
    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer === 0) this.combo = 0;
    }
    if (this.barkTimer > 0) this.barkTimer = Math.max(0, this.barkTimer - dt);
  }

  /**
   * One soldier shouts. Every soldier has its own cooldown and the squad shares
   * a shorter one, so a firefight produces call-outs rather than a wall of text.
   */
  private bark(e: Enemy, kind: BarkKind): void {
    if (e.barkCooldown > 0 || this.barkTimer > 0) return;
    const lines = BARKS[kind];
    const text = lines[(e.seed + this.nextBark++) % lines.length] ?? lines[0];
    e.barkCooldown = 6;
    this.barkTimer = BARK_GAP;
    this.events.push({ type: "bark", enemyId: e.id, text });
  }

  eye(): Vec3 {
    const p = this.player;
    return { x: p.x, y: p.y + EYE_STAND + (EYE_CROUCH - EYE_STAND) * p.crouch, z: p.z };
  }

  aimDir(): Vec3 {
    const p = this.player;
    return forwardFrom(p.yaw + p.recoilYaw, p.pitch + p.recoilPitch);
  }

  private look(dt: number, input: InputFrame): void {
    const p = this.player;
    p.yaw += input.lookYaw + input.turnYaw * dt;
    p.pitch = clamp(p.pitch + input.lookPitch, -1.48, 1.48);
    // Recoil settles back toward zero so the gun does not climb forever.
    p.recoilPitch = damp(p.recoilPitch, 0, gunOf(this.slot).recoilRecover, dt);
    p.recoilYaw = damp(p.recoilYaw, 0, gunOf(this.slot).recoilRecover, dt);
  }

  // --------------------------------------------------------------- weapons

  private handleWeapons(dt: number, input: InputFrame): void {
    const p = this.player;

    if (this.switchTimer > 0) this.switchTimer = Math.max(0, this.switchTimer - dt);
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.kickCooldown > 0) this.kickCooldown = Math.max(0, this.kickCooldown - dt);
    if (this.meleeTimer > 0) this.meleeTimer = Math.max(0, this.meleeTimer - dt);

    // Selection: number keys, wheel, Q/E. Locked guns do nothing.
    this.selectWeapon(input);
    const gun = gunOf(this.slot);
    this.stepKick(input);
    if (this.boom) {
      this.stepBoom(dt, input);
      return;
    }
    if (this.fists) {
      this.stepFists(dt, input);
      return;
    }
    const adsTarget = input.ads && !p.sprinting && this.reloading === 0 && this.switchTimer === 0 ? 1 : 0;
    const adsRate = 1 / gun.adsTime;
    this.ads = adsTarget === 1 ? Math.min(1, this.ads + adsRate * dt) : Math.max(0, this.ads - adsRate * dt);

    if (this.reloading > 0) {
      this.reloading = Math.max(0, this.reloading - dt);
      if (this.reloading === 0) {
        this.ammo[this.slot - 1] = gun.magazine;
        this.events.push({ type: "reloadEnd", slot: this.slot });
      }
      return;
    }

    // Automatic reload only: an empty magazine starts reloading on its own,
    // even while the trigger is not being pressed.
    const mag = this.ammo[this.slot - 1] ?? 0;
    if (mag <= 0) {
      this.beginReload();
      return;
    }
    const canFire = this.cooldown === 0 && this.switchTimer === 0 && !p.sprinting;
    if (!canFire) {
      if (!input.fire) this.fireLatch = false;
      return;
    }
    if (!input.fire) {
      this.fireLatch = false;
      return;
    }
    if (!gun.auto && this.fireLatch) return;
    this.fireLatch = true;
    this.fire(gun);
  }

  /**
   * Apply a weapon-selection request from this tick's input. Kept separate from
   * handleWeapons so swapping still works while the world is held (mouse not
   * captured), where firing and aiming are deliberately suppressed.
   */
  private selectWeapon(input: InputFrame): void {
    let want: WeaponSlot | null = null;
    if (input.selectSlot !== null && (input.selectSlot === 0 || input.selectSlot === 7 || input.selectSlot <= this.unlocked)) {
      want = input.selectSlot;
    }
    if (input.cycle !== 0) {
      const next = ((this.slot - 1 + input.cycle + this.unlocked) % this.unlocked) + 1;
      // From the fists, a wheel step goes to the gun the wheel direction names.
      want = this.fists || this.boom ? ((input.cycle > 0 ? 1 : this.unlocked) as WeaponSlot) : (next as GunSlot);
    }
    if (want === null || (want === this.slot && !this.fists && !this.boom)) return;
    if (want !== 0 && want !== 7) this.slot = want;
    this.fists = want === 0;
    this.boom = want === 7;
    this.reloading = 0;
    this.cooldown = 0;
    this.switchTimer = 0.28;
    this.fireLatch = true;
    this.meleeCharge = 0;
    this.chargeHeld = false;
    this.events.push({ type: "switch", slot: this.slot });
  }

  // ------------------------------------------------------------ explosives

  private spawnProjectile(kind: Projectile["kind"], speed: number, fuse: number, fromPlayer: boolean): Projectile {
    const eye = this.eye();
    const dir = this.aimDir();
    return this.spawnFrom(kind, speed, fuse, fromPlayer, eye, dir);
  }

  private spawnFrom(
    kind: Projectile["kind"],
    speed: number,
    fuse: number,
    fromPlayer: boolean,
    origin: { x: number; y: number; z: number },
    dir: { x: number; y: number; z: number },
  ): Projectile {
    const p: Projectile = {
      id: this.nextProjectileId++,
      kind,
      x: origin.x + dir.x * 0.4,
      y: origin.y + (fromPlayer ? -0.15 : 0),
      z: origin.z + dir.z * 0.4,
      vx: dir.x * speed,
      vy: dir.y * speed + (kind === "frag" ? 3.2 : 0),
      vz: dir.z * speed,
      fuse,
      fromPlayer,
      stuckTo: 0,
      placed: false,
      bounces: 0,
    };
    this.projectiles.push(p);
    return p;
  }

  /**
   * Radial damage. Public so browser QA can stage a blast deterministically.
   * `lethal` makes the blast kill every living enemy inside the radius: no
   * falloff survival at the edge.
   */
  blast(
    x: number,
    y: number,
    z: number,
    radius: number,
    damage: number,
    fromPlayer: boolean,
    selfScale = 1,
    lethal = false,
  ): void {
    this.events.push({ type: "blast", x, y, z, radius });
    const p = this.player;
    const dp = Math.hypot(p.x - x, p.y + 0.9 - y, p.z - z);
    if (dp < radius) {
      const falloff = 1 - dp / radius;
      // A bomb at your own feet hurts, but is not a death sentence.
      this.damagePlayer(damage * falloff * falloff * selfScale, x, z);
      p.onGround = false;
    }
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const de = Math.hypot(e.x - x, e.y + 0.9 - y, e.z - z);
      if (de >= radius) continue;
      const falloff = 1 - de / radius;
      // A lethal blast kills outright, whatever the enemy's remaining health.
      const amount = lethal ? Math.max(damage, e.hp + e.maxHp) : damage * falloff * falloff;
      this.damageEnemy(e, amount, e.x, e.y + 1, e.z, false, fromPlayer);
      const d2 = Math.hypot(e.x - x, e.z - z) || 1;
      e.vx = ((e.x - x) / d2) * 11 * falloff;
      e.vz = ((e.z - z) / d2) * 11 * falloff;
      e.vy = 6 + 5 * falloff;
      e.launched = true;
      e.bowledIds.length = 0;
    }
    // Barrels chain; crates and vehicles take blast damage.
    for (const b of this.barrels) {
      if (!b.alive) continue;
      if (dist2D(b.x, b.z, x, z) < radius) {
        b.hp = 0;
        b.fuse = Math.max(b.fuse, BARREL_CHAIN_DELAY);
      }
    }
    for (const b of this.breakables) {
      if (!b.alive) continue;
      const box = this.level.props[b.index]?.box;
      if (!box) continue;
      const cx = (box.x0 + box.x1) / 2;
      const cz = (box.z0 + box.z1) / 2;
      if (dist2D(cx, cz, x, z) < radius) this.damageBreakable(b, damage);
    }
  }

  damageBreakable(b: Breakable, amount: number): void {
    if (!b.alive) return;
    b.hp -= amount;
    if (b.hp > 0) {
      if (b.kind === "vehicle" && b.hp <= VEHICLE_HP * 0.5 && b.burn === 0) b.burn = VEHICLE_BURN;
      return;
    }
    const box = this.level.props[b.index]?.box;
    if (!box) return;
    const x = (box.x0 + box.x1) / 2;
    const y = (box.y0 + box.y1) / 2;
    const z = (box.z0 + box.z1) / 2;
    if (b.kind === "vehicle") {
      b.alive = false;
      this.events.push({ type: "propBreak", index: b.index, kind: b.kind, x, y, z });
      this.blast(x, y, z, VEHICLE_RADIUS, VEHICLE_DAMAGE, true);
      return;
    }
    b.alive = false;
    this.events.push({ type: "propBreak", index: b.index, kind: b.kind, x, y, z });
    // A shattered crate no longer blocks movement, bullets or sight.
    const solid = this.solids.indexOf(box);
    if (solid >= 0) this.solids.splice(solid, 1);
    // A shattered supply crate drops one of four pickups.
    const kinds: Pickup["kind"][] = ["medkit", "armor", "frag", "c4"];
    const kind = kinds[Math.floor(this.rng() * kinds.length) % kinds.length] ?? "medkit";
    this.pickups.push({ id: this.nextProjectileId++, kind, x, z, life: 20 });
  }

  private detonateBarrel(b: BarrelRuntime): void {
    if (!b.alive) return;
    b.alive = false;
    this.events.push({ type: "explosion", x: b.x, z: b.z });
    const chained = this.barrels.filter((o) => o.alive && dist2D(o.x, o.z, b.x, b.z) < BARREL_RADIUS).length;
    this.blast(b.x, 0.6, b.z, BARREL_RADIUS, BARREL_DAMAGE, true);
    if (chained > 0) {
      this.score += CHAIN_BONUS * chained;
      this.events.push({ type: "style", label: "CHAIN BOOM!", bonus: CHAIN_BONUS * chained, x: b.x, y: 2, z: b.z });
    }
  }

  /** Bullets and melee light the fuse rather than exploding the barrel at once. */
  damageBarrel(b: BarrelRuntime, amount: number): void {
    if (!b.alive) return;
    b.hp -= amount;
    if (b.hp <= 0 && b.fuse === 0) b.fuse = BARREL_FUSE;
  }

  /**
   * Slot 7: one bomb per press of fire. The bomb is aimed at the exact point
   * the crosshair marks and flies a ballistic arc to it.
   */
  private stepBoom(dt: number, input: InputFrame): void {
    const p = this.player;
    this.ads = Math.max(0, this.ads - dt * 8);
    if (this.boomCooldown > 0) this.boomCooldown = Math.max(0, this.boomCooldown - dt);
    if (!input.fire) {
      this.fireLatch = false;
      return;
    }
    const ready = this.boomCooldown === 0 && this.switchTimer === 0 && !p.sprinting;
    if (!ready || this.fireLatch) return;
    this.fireLatch = true;
    if (this.bombs <= 0) {
      this.events.push({ type: "empty" });
      this.boomCooldown = 0.3;
      return;
    }
    this.bombs--;
    this.boomCooldown = BOMB_COOLDOWN;
    this.throwBomb(dt);
  }

  /**
   * The exact point the crosshair marks, using the same nearest-hit ray test
   * the bullets use: solid box, ground, enemy head or body, practice target
   * or barrel, whichever is closest.
   */
  aimPoint(): Vec3 {
    const origin = this.eye();
    const dir = this.aimDir();
    let best = BOMB_AIM_RANGE;
    for (const box of this.solids) {
      const t = rayAABB(origin, dir, box, best);
      if (t !== null && t < best) best = t;
    }
    const g = rayGround(origin, dir, best);
    if (g !== null && g < best) best = g;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const head = raySphere(origin, dir, { x: e.x, y: e.y + ENEMY_HEAD_Y, z: e.z }, HEAD_R, best);
      if (head !== null && head < best) best = head;
      const body = rayAABB(
        origin,
        dir,
        { x0: e.x - BODY_R, y0: e.y, z0: e.z - BODY_R, x1: e.x + BODY_R, y1: e.y + ENEMY_BODY_TOP, z1: e.z + BODY_R },
        best,
      );
      if (body !== null && body < best) best = body;
    }
    for (const t of this.targets) {
      const hit = raySphere(origin, dir, { x: t.x, y: t.y, z: t.z }, t.r, best);
      if (hit !== null && hit < best) best = hit;
    }
    for (const br of this.barrels) {
      if (!br.alive) continue;
      const hit = rayAABB(
        origin,
        dir,
        { x0: br.x - 0.35, y0: 0, z0: br.z - 0.35, x1: br.x + 0.35, y1: 1, z1: br.z + 0.35 },
        best,
      );
      if (hit !== null && hit < best) best = hit;
    }
    return { x: origin.x + dir.x * best, y: origin.y + dir.y * best, z: origin.z + dir.z * best };
  }

  /**
   * Throw a bomb from the hand at the marked point. The flight time is fixed,
   * so the launch velocity follows from the target distance and the bomb lands
   * exactly on the crosshair after a real ballistic arc under gravity.
   */
  private throwBomb(dt: number): void {
    const eye = this.eye();
    const dir = this.aimDir();
    const target = this.aimPoint();
    const start = { x: eye.x + dir.x * 0.4, y: eye.y - 0.15, z: eye.z + dir.z * 0.4 };
    // A whole number of simulation steps, so the flight ends exactly on the
    // step the fuse runs out.
    const steps = Math.max(1, Math.round(BOMB_FLIGHT_SEC / dt));
    const t = steps * dt;
    // The arc is integrated step by step (velocity first, then position), so
    // the launch velocity is solved for that discrete sum and the bomb lands
    // exactly on the marked point.
    const drop = 0.5 * GRAVITY * dt * dt * steps * (steps + 1);
    const bomb: Projectile = {
      id: this.nextProjectileId++,
      kind: "bomb",
      x: start.x,
      y: start.y,
      z: start.z,
      vx: (target.x - start.x) / t,
      vy: (target.y - start.y + drop) / t,
      vz: (target.z - start.z) / t,
      fuse: t,
      fromPlayer: true,
      stuckTo: 0,
      placed: false,
      bounces: 0,
      target,
    };
    this.projectiles.push(bomb);
    this.events.push({ type: "bombThrow" });
  }

  private stepExplosives(dt: number, input: InputFrame): void {
    // Frag: hold to cook, release to throw, overcook and it goes off in hand.
    if (input.fragHeld && this.frags > 0) {
      if (!this.fragArmed) {
        this.fragArmed = true;
        this.fragCooking = 0;
        this.events.push({ type: "pinPull" });
      }
      this.fragCooking += dt;
      if (this.fragCooking >= FRAG_FUSE) {
        this.fragArmed = false;
        this.fragCooking = 0;
        this.frags--;
        const eye = this.eye();
        this.blast(eye.x, eye.y, eye.z, FRAG_RADIUS, FRAG_DAMAGE, true);
      }
    } else if (this.fragArmed) {
      this.fragArmed = false;
      this.frags--;
      const frag = this.spawnProjectile("frag", FRAG_SPEED, FRAG_FUSE - this.fragCooking, true);
      frag.vy += this.fragCooking * 0;
      this.fragCooking = 0;
    }

    // C4: the first press throws while charges remain, the next detonates.
    if (input.c4Pressed) {
      if (this.charges.length > 0) {
        const ids = new Set(this.charges.map((c) => c.id));
        for (const c of this.charges) this.blast(c.x, c.y, c.z, C4_RADIUS, C4_DAMAGE, true);
        this.projectiles = this.projectiles.filter((p) => !ids.has(p.id));
        this.charges.length = 0;
      } else if (this.c4 > 0) {
        this.c4--;
        this.spawnProjectile("c4", C4_SPEED, 8, true);
      }
    }

    for (const p of this.projectiles) {
      if (p.stuckTo !== 0) {
        const host = this.enemies.find((e) => e.id === p.stuckTo && e.alive);
        if (!host) {
          p.stuckTo = 0;
          p.vy = 0;
          continue;
        }
        p.x = host.x;
        p.y = host.y + 1.2;
        p.z = host.z;
        host.panic = C4_PANIC;
        host.stagger = 0;
        continue;
      }
      if (p.kind === "bomb") {
        // A bomb flies its arc untouched and detonates on the marked point,
        // so it can never be knocked off course by a wall or the ground.
        p.vy -= GRAVITY * dt;
        p.fuse -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.fuse <= 1e-9) {
          p.fuse = 0;
          if (p.target) {
            p.x = p.target.x;
            p.y = p.target.y;
            p.z = p.target.z;
          }
        }
        continue;
      }
      p.vy -= GRAVITY * dt;
      p.fuse -= dt;
      const nx = p.x + p.vx * dt;
      const ny = p.y + p.vy * dt;
      const nz = p.z + p.vz * dt;
      const hitGround = ny <= 0.08;
      const blocked = this.nav.isBlockedAt(nx, nz) && ny < 3;
      const hitEnemy = p.fromPlayer && this.enemies.some((e) => e.alive && dist2D(e.x, e.z, nx, nz) < BODY_R + 0.25 && ny < e.y + 1.9 && ny > e.y);

      if (p.kind === "c4" && (hitGround || blocked || hitEnemy)) {
        // A brick on the ground is not "stuck to" anything, so it would be
        // re-detected every tick. `placed` makes landing a one-time event.
        if (p.placed) continue;
        const host = hitEnemy ? this.enemies.find((e) => e.alive && dist2D(e.x, e.z, nx, nz) < BODY_R + 0.25) : undefined;
        p.x = nx;
        p.y = Math.max(0.08, ny);
        p.z = nz;
        p.stuckTo = host?.id ?? 0;
        p.placed = true;
        p.vx = p.vy = p.vz = 0;
        p.fuse = 1e9;
        this.charges.push({ id: p.id, x: p.x, y: p.y, z: p.z, stuckTo: p.stuckTo });
        this.events.push({ type: "c4Stick", x: p.x, y: p.y, z: p.z, onEnemy: !!host });
        if (host) {
          host.panic = C4_PANIC;
          this.award("STICKY SURPRISE!", STICKY_BONUS, host);
        }
        continue;
      }
      if (hitGround || blocked) {
        if (hitGround) {
          p.y = 0.08;
          p.vy = -p.vy * FRAG_RESTITUTION;
        } else {
          p.vx *= -FRAG_RESTITUTION;
          p.vz *= -FRAG_RESTITUTION;
        }
        p.vx *= FRAG_FRICTION;
        p.vz *= FRAG_FRICTION;
        p.bounces++;
        if (p.bounces <= 3) this.events.push({ type: "grenadeBounce", x: p.x, y: p.y, z: p.z });
      } else {
        p.x = nx;
        p.y = ny;
        p.z = nz;
      }
    }

    const spent = this.projectiles.filter((p) => p.fuse <= 0 && p.stuckTo === 0 && p.kind !== "c4");
    for (const p of spent) {
      if (p.kind === "frag") this.blast(p.x, p.y, p.z, FRAG_RADIUS, FRAG_DAMAGE, p.fromPlayer);
      // The bomb blast is lethal: every living enemy inside the radius dies.
      else if (p.kind === "bomb") this.blast(p.x, p.y, p.z, BOMB_RADIUS, BOMB_DAMAGE, true, BOMB_SELF_SCALE, true);
    }
    this.projectiles = this.projectiles.filter((p) => !(p.fuse <= 0 && p.stuckTo === 0));

    for (const b of this.barrels) {
      if (!b.alive || b.fuse === 0) continue;
      b.fuse -= dt;
      if (b.fuse <= 0) this.detonateBarrel(b);
    }
    for (const b of this.breakables) {
      if (!b.alive || b.burn === 0) continue;
      b.burn -= dt;
      if (b.burn <= 0) this.damageBreakable(b, VEHICLE_HP);
    }

    const p = this.player;
    for (const pick of this.pickups) {
      pick.life -= dt;
      if (dist2D(pick.x, pick.z, p.x, p.z) > 1.3) continue;
      if (pick.kind === "medkit") p.hp = Math.min(100, p.hp + 25);
      else if (pick.kind === "armor") p.armor = Math.min(100, p.armor + 25);
      else if (pick.kind === "frag") this.frags = Math.min(FRAG_MAX, this.frags + 1);
      else this.c4 = Math.min(5, this.c4 + 1);
      pick.life = 0;
      this.events.push({ type: "pickup", kind: pick.kind });
    }
    this.pickups = this.pickups.filter((k) => k.life > 0);
  }

  /** A boot lights a nearby barrel and shatters a nearby supply crate. */
  private kickProps(): void {
    const p = this.player;
    for (const b of this.barrels) {
      if (b.alive && dist2D(b.x, b.z, p.x, p.z) < KICK_RANGE) this.damageBarrel(b, BARREL_HP);
    }
    for (const b of this.breakables) {
      if (!b.alive || b.kind !== "crate") continue;
      const box = this.level.props[b.index]?.box;
      if (!box) continue;
      const cx = (box.x0 + box.x1) / 2;
      const cz = (box.z0 + box.z1) / 2;
      if (dist2D(cx, cz, p.x, p.z) < KICK_RANGE) this.damageBreakable(b, CRATE_HP);
    }
  }

  /** A kick that reaches a live grenade flips it and sends it back. */
  private kickProjectile(): void {
    const p = this.player;
    for (const g of this.projectiles) {
      if (g.fromPlayer || g.kind !== "frag") continue;
      if (dist2D(g.x, g.z, p.x, p.z) > 2.6 || g.y > 1.4) continue;
      const dir = this.aimDir();
      g.fromPlayer = true;
      g.vx = dir.x * 24;
      g.vy = dir.y * 24 + 2;
      g.vz = dir.z * 24;
      g.fuse = Math.min(g.fuse, 1.2);
      const e = this.enemies.find((x) => x.alive);
      if (e) this.award("RETURN TO SENDER!", RETURN_BONUS, e);
    }
  }

  // ----------------------------------------------------------------- melee

  /** Enemies inside a forward cone of `halfAngle`, nearest first. */
  private meleeTargets(range: number, halfAngle: number): Enemy[] {
    const p = this.player;
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    const eye = this.eye();
    const out: Enemy[] = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > range) continue;
      if (d > 0.3) {
        const dot = (dx * fx + dz * fz) / d;
        if (Math.acos(Math.max(-1, Math.min(1, dot))) > halfAngle) continue;
      }
      if (!this.canSee(eye, { x: e.x, y: e.y + 1.2, z: e.z })) continue;
      out.push(e);
    }
    out.sort((a, b) => dist2D(a.x, a.z, p.x, p.z) - dist2D(b.x, b.z, p.x, p.z));
    return out;
  }

  private award(label: string, bonus: number, e: Enemy): void {
    this.score += bonus;
    this.events.push({ type: "style", label, bonus, x: e.x, y: e.y + 2, z: e.z });
  }

  /** Throw a body along the player's facing. It flies, bounces and bowls. */
  private launch(e: Enemy, forward: number, up: number): void {
    const p = this.player;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    e.vx = (dx / d) * forward;
    e.vz = (dz / d) * forward;
    e.vy = up;
    e.launched = true;
    e.stagger = Math.max(e.stagger, 0.9);
    e.telegraph = 0;
    e.burstLeft = 0;
    e.bowledIds.length = 0;
  }

  /** Damage, optional helmet pop, and a launch. Returns true on a kill. */
  private strike(e: Enemy, damage: number, forward: number, up: number, popHelmet: boolean): boolean {
    if (popHelmet && e.helmet) {
      e.helmet = false;
      e.dizzy = 0.9;
      this.events.push({ type: "helmetPop", enemyId: e.id, x: e.x, y: e.y + 1.75, z: e.z });
    }
    const wasAlive = e.alive;
    this.damageEnemy(e, damage, e.x, e.y + 1.3, e.z, false, true);
    const killed = wasAlive && !e.alive;
    if (forward > 0) this.launch(e, forward, up);
    else if (e.alive) e.stagger = Math.max(e.stagger, PUNCH_STAGGER);
    return killed;
  }

  private stepKick(input: InputFrame): void {
    const p = this.player;
    if (!input.kickPressed || this.kickCooldown > 0 || p.stamina < KICK_STAMINA) return;
    p.stamina -= KICK_STAMINA;
    this.kickCooldown = KICK_COOLDOWN;
    this.meleeKind = "kick";
    this.meleeTimer = KICK_COOLDOWN;
    const target = this.meleeTargets(KICK_RANGE, KICK_HALF_ANGLE)[0];
    this.kickProjectile();
    this.kickProps();
    if (!target) {
      this.events.push({ type: "melee", kind: "kick", hit: false });
      return;
    }
    const killed = this.strike(target, KICK_DAMAGE, KICK_FORWARD, KICK_UP, true);
    if (killed) this.award("BOOTED!", BOOTED_BONUS, target);
    this.events.push({ type: "melee", kind: "kick", hit: true });
  }

  private stepFists(dt: number, input: InputFrame): void {
    this.ads = Math.max(0, this.ads - dt * 8);

    // Right button holds the uppercut charge; releasing it swings.
    if (input.ads) {
      this.chargeHeld = true;
      this.meleeCharge = Math.min(1, this.meleeCharge + dt / CHARGE_SECONDS);
    } else if (this.chargeHeld) {
      this.chargeHeld = false;
      const charge = this.meleeCharge;
      this.meleeCharge = 0;
      if (this.cooldown > 0) return;
      this.cooldown = PUNCH_COOLDOWN * 2;
      this.meleeKind = "uppercut";
      this.meleeTimer = 0.4;
      const target = this.meleeTargets(PUNCH_RANGE, KICK_HALF_ANGLE)[0];
      if (!target) {
        this.events.push({ type: "melee", kind: "uppercut", hit: false });
        return;
      }
      const damage = UPPERCUT_DAMAGE_MIN + (UPPERCUT_DAMAGE_MAX - UPPERCUT_DAMAGE_MIN) * charge;
      const killed = this.strike(target, damage, UPPERCUT_FORWARD * (0.6 + 0.4 * charge), UPPERCUT_UP * (0.6 + 0.4 * charge), true);
      if (killed) this.award("UPPERCUT KO!", UPPERCUT_BONUS, target);
      this.events.push({ type: "melee", kind: "uppercut", hit: true });
      return;
    }

    // Left button: jab, then cross, alternating hands.
    if (!input.fire) {
      this.meleeLatch = false;
      return;
    }
    if (this.meleeLatch || this.cooldown > 0) return;
    this.meleeLatch = true;
    this.cooldown = PUNCH_COOLDOWN;
    this.meleeSide = -this.meleeSide;
    this.meleeKind = "punch";
    this.meleeTimer = PUNCH_COOLDOWN;
    const target = this.meleeTargets(PUNCH_RANGE, KICK_HALF_ANGLE)[0];
    if (!target) {
      this.events.push({ type: "melee", kind: "punch", hit: false });
      return;
    }
    this.strike(target, PUNCH_DAMAGE, 0, 0, false);
    this.events.push({ type: "melee", kind: "punch", hit: true });
  }

  /** Gravity, bounce and bowling-pin collisions for every flying body. */
  private stepBodies(dt: number): void {
    for (const e of this.enemies) {
      if (!e.launched) continue;
      e.vy -= GRAVITY * dt;
      const nx = e.x + e.vx * dt;
      const nz = e.z + e.vz * dt;
      if (this.nav.isBlockedAt(nx, nz)) {
        // Hit a wall: kill the forward speed and bounce back a little.
        e.vx *= -0.35;
        e.vz *= -0.35;
        this.events.push({ type: "bodyBounce", x: e.x, y: e.y + 1, z: e.z });
      } else {
        e.x = nx;
        e.z = nz;
      }
      e.y += e.vy * dt;

      // Bowling: a flying body knocks down anyone it touches.
      for (const o of this.enemies) {
        if (o === e || !o.alive || o.launched || e.bowledIds.includes(o.id)) continue;
        if (dist2D(e.x, e.z, o.x, o.z) > BOWL_RADIUS || e.y > o.y + 1.8) continue;
        e.bowledIds.push(o.id);
        const speed = Math.max(4, Math.hypot(e.vx, e.vz) * 0.7);
        const killed = this.strike(o, BOWL_DAMAGE, speed, 4, false);
        void killed;
        this.award("BOWLED OVER!", BOWLED_BONUS, o);
      }

      if (e.y <= 0) {
        e.y = 0;
        if (e.vy < -3) this.events.push({ type: "bodyBounce", x: e.x, y: 0.2, z: e.z });
        e.vy = e.vy < -3 ? -e.vy * 0.35 : 0;
        if (e.vy === 0) {
          e.vx = 0;
          e.vz = 0;
          e.launched = false;
          if (e.alive) e.stagger = Math.max(e.stagger, 0.6);
        }
      }
    }
  }

  private beginReload(): void {
    const gun = gunOf(this.slot);
    if (this.reloading > 0) return;
    if ((this.ammo[this.slot - 1] ?? 0) >= gun.magazine) return;
    this.reloading = gun.reloadSec;
    this.reloadTotal = gun.reloadSec;
    this.events.push({ type: "reloadStart", slot: this.slot });
  }

  /** Current spread in radians, before the per-shot cone. */
  spreadNow(): number {
    const p = this.player;
    const gun = gunOf(this.slot);
    let s = gun.spread;
    if (p.moveSpeed > 1) s *= 1 + Math.min(1.4, p.moveSpeed / WALK_SPEED) * 0.7;
    if (!p.onGround) s *= 2.2;
    s *= 1 - 0.3 * p.crouch;
    s *= 1 - 0.75 * this.ads;
    return s;
  }

  private fire(gun: GunDefLike): void {
    const p = this.player;
    const eye = this.eye();
    this.ammo[this.slot - 1] = (this.ammo[this.slot - 1] ?? 0) - 1;
    this.cooldown = 1 / gun.shotsPerSec;
    this.shots++;

    // recoilPitch and recoilYaw are applied to the camera when it renders,
    // so the shot has to add them here to leave where the crosshair points.
    const aim = this.aimDir();
    const base = forwardFrom(this.player.yaw + this.player.recoilYaw, this.player.pitch + this.player.recoilPitch);
    void aim;
    const spread = this.spreadNow();
    let first = true;
    for (let i = 0; i < gun.pellets; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * (gun.pellets > 1 ? gun.coneRad : spread);
      const dir = this.deflect(base, r, a);
      this.spawnBullet(eye, dir, gun, true);
      if (first) {
        first = false;
        this.events.push({
          type: "shot",
          slot: gun.slot,
          originX: eye.x,
          originY: eye.y,
          originZ: eye.z,
          dirX: dir.x,
          dirY: dir.y,
          dirZ: dir.z,
        });
      }
    }

    // Recoil: the camera kicks up and slightly sideways, then recovers.
    const steady = 1 - 0.3 * p.crouch - 0.35 * this.ads;
    p.recoilPitch += gun.recoilV * Math.max(0.35, steady);
    p.recoilYaw += (this.rng() - 0.35) * 2 * gun.recoilH * Math.max(0.35, steady);

    if ((this.ammo[this.slot - 1] ?? 0) <= 0) this.beginReload();
  }

  /** Rotate a unit direction by a small angle around a random axis. */
  private deflect(dir: Vec3, angle: number, radius: number): Vec3 {
    const up = Math.abs(dir.y) > 0.95 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const rx = dir.y * up.z - dir.z * up.y;
    const ry = dir.z * up.x - dir.x * up.z;
    const rz = dir.x * up.y - dir.y * up.x;
    const rl = Math.hypot(rx, ry, rz) || 1;
    const ux = dir.y * (rz / rl) - dir.z * (ry / rl);
    const uy = dir.z * (rx / rl) - dir.x * (rz / rl);
    const uz = dir.x * (ry / rl) - dir.y * (rx / rl);
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    return {
      x: dir.x * ca + (rx / rl) * sa * Math.cos(radius) + ux * sa * Math.sin(radius),
      y: dir.y * ca + (ry / rl) * sa * Math.cos(radius) + uy * sa * Math.sin(radius),
      z: dir.z * ca + (rz / rl) * sa * Math.cos(radius) + uz * sa * Math.sin(radius),
    };
  }

  private spawnBullet(origin: Vec3, dir: Vec3, gun: GunDefLike, fromPlayer: boolean, damage = gun.damage): void {
    this.bullets.push({
      id: this.nextId++,
      x: origin.x,
      y: origin.y,
      z: origin.z,
      vx: dir.x * gun.bulletSpeed,
      vy: dir.y * gun.bulletSpeed,
      vz: dir.z * gun.bulletSpeed,
      fromPlayer,
      damage,
      kind: gun.slot,
      pierce: gun.pierce,
      hitIds: [],
      travelled: 0,
      range: gun.range,
      alive: true,
    });
  }

  // ---------------------------------------------------------------- player

  private stepPlayer(dt: number, input: InputFrame): void {
    const p = this.player;
    const props = this.level.props;

    // Crouch blends the eye height and the collision height together.
    const wantCrouch = input.crouch;
    p.crouch = damp(p.crouch, wantCrouch ? 1 : 0, 14, dt);
    if (wantCrouch) p.crouch = Math.max(p.crouch, Math.min(1, p.crouch + dt * 8));
    p.height = STAND_HEIGHT + (CROUCH_HEIGHT - STAND_HEIGHT) * p.crouch;
    if (!input.crouch && p.crouch < 0.02) p.crouch = 0;

    let mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let mz = (input.back ? 1 : 0) - (input.forward ? 1 : 0);
    const n = normalize2(mx, mz);
    mx = n.x;
    mz = n.z;

    const moving = mx !== 0 || mz !== 0;
    const canSprint = input.sprint && moving && mz < 0 && p.stamina > 0 && !input.ads && p.crouch < 0.5;
    p.sprinting = canSprint && !this.sprintLock;
    if (p.sprinting) {
      p.stamina = Math.max(0, p.stamina - STAMINA_DRAIN * dt);
      if (p.stamina <= 0) this.sprintLock = true;
    } else {
      p.stamina = Math.min(1, p.stamina + STAMINA_RECHARGE * dt);
      if (p.stamina > 0.25) this.sprintLock = false;
    }

    let speed = WALK_SPEED;
    if (p.sprinting) speed = SPRINT_SPEED;
    else if (this.ads > 0.5) speed = ADS_SPEED;
    else if (p.crouch > 0.5) speed = CROUCH_SPEED;

    // Movement is relative to the facing direction.
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    const wx = mx * cos + mz * sin;
    const wz = -mx * sin + mz * cos;
    p.vx = wx * speed;
    p.vz = wz * speed;
    p.moveSpeed = Math.hypot(p.vx, p.vz);

    if (input.jump && p.onGround && p.crouch < 0.5) {
      p.vy = JUMP_VELOCITY;
      p.onGround = false;
      this.events.push({ type: "jump" });
    }
    p.vy -= GRAVITY * dt;

    this.moveBody(p, dt);

    if (p.onGround && p.moveSpeed > 1) {
      p.stepAcc += p.moveSpeed * dt;
      if (p.stepAcc >= STEP_DISTANCE * (p.sprinting ? 1.25 : 1)) {
        p.stepAcc = 0;
        this.events.push({ type: "step", sprint: p.sprinting });
      }
    }

    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    if (p.hurtFlash > 0) p.hurtFlash = Math.max(0, p.hurtFlash - dt * 2.2);
    void props;
  }

  /** Move with axis-separated collision so the body slides along walls. */
  private moveBody(
    p: { x: number; y: number; z: number; vx: number; vy: number; vz: number; onGround: boolean; height: number },
    dt: number,
  ): void {
    const solids = this.solids;
    const r = PLAYER_R;
    const top = () => p.y + p.height;

    // Ledge assist: an airborne body that clips a low edge is lifted onto it,
    // which is what lets a jump mantle a crate or a barrier.
    const mantle = (b: AABB): boolean => {
      if (p.onGround) return false;
      const reach = b.y1 - p.y;
      if (reach <= 0 || reach > LEDGE_ASSIST) return false;
      p.y = b.y1;
      p.vy = 0;
      p.onGround = true;
      return true;
    };

    // X axis.
    p.x += p.vx * dt;
    p.x = clamp(p.x, -this.level.size.x / 2 + r, this.level.size.x / 2 - r);
    for (const b of solids) {
      if (p.z + r <= b.z0 || p.z - r >= b.z1) continue;
      if (top() <= b.y0 + 0.02 || p.y >= b.y1 - STEP_UP) continue;
      if (p.x + r > b.x0 && p.x - r < b.x1) {
        if (mantle(b)) continue;
        if (p.vx > 0) p.x = b.x0 - r;
        else if (p.vx < 0) p.x = b.x1 + r;
        else p.x = p.x < (b.x0 + b.x1) / 2 ? b.x0 - r : b.x1 + r;
      }
    }

    // Z axis.
    p.z += p.vz * dt;
    p.z = clamp(p.z, -this.level.size.z / 2 + r, this.level.size.z / 2 - r);
    for (const b of solids) {
      if (p.x + r <= b.x0 || p.x - r >= b.x1) continue;
      if (top() <= b.y0 + 0.02 || p.y >= b.y1 - STEP_UP) continue;
      if (p.z + r > b.z0 && p.z - r < b.z1) {
        if (mantle(b)) continue;
        if (p.vz > 0) p.z = b.z0 - r;
        else if (p.vz < 0) p.z = b.z1 + r;
        else p.z = p.z < (b.z0 + b.z1) / 2 ? b.z0 - r : b.z1 + r;
      }
    }

    // Y axis.
    const wasAir = !p.onGround;
    p.y += p.vy * dt;
    p.onGround = false;
    if (p.y <= 0) {
      p.y = 0;
      p.vy = 0;
      p.onGround = true;
    }
    for (const b of solids) {
      if (p.x + r <= b.x0 || p.x - r >= b.x1 || p.z + r <= b.z0 || p.z - r >= b.z1) continue;
      if (p.vy <= 0 && p.y < b.y1 && p.y + p.height * 0.5 > b.y1) {
        // Landing on top.
        p.y = b.y1;
        p.vy = 0;
        p.onGround = true;
      } else if (p.vy > 0 && p.y + p.height > b.y0 && p.y < b.y0) {
        p.y = b.y0 - p.height;
        p.vy = 0;
      }
    }

    // Ramps and low slabs: snap to the surface when walking over them.
    const s = surfaceAt(this.level.props, p.x, p.z, p.y);
    if (s > 0 && p.y <= s + 0.35 && p.vy <= 0) {
      p.y = s;
      p.vy = 0;
      p.onGround = true;
    }

    if (wasAir && p.onGround) this.events.push({ type: "land" });
  }

  // --------------------------------------------------------------- bullets

  private stepBullets(dt: number): void {
    for (const b of this.bullets) {
      if (!b.alive) continue;
      const speed = Math.hypot(b.vx, b.vy, b.vz);
      const stepLen = speed * dt;
      if (stepLen <= 0) continue;
      const dir = { x: b.vx / speed, y: b.vy / speed, z: b.vz / speed };
      const origin = { x: b.x, y: b.y, z: b.z };

      let bestT = stepLen;
      let kind: "none" | "wall" | "ground" | "enemy" | "target" | "barrel" | "player" = "none";
      let hitEnemy: Enemy | null = null;
      let headshot = false;
      let hitTarget: PracticeTarget | null = null;
      let hitBarrel: BarrelRuntime | null = null;
      let normal = { x: 0, y: 1, z: 0 };

      for (const box of this.solids) {
        const t = rayAABB(origin, dir, box, bestT);
        if (t !== null && t < bestT) {
          bestT = t;
          kind = "wall";
          normal = this.boxNormal(origin, dir, box, t);
        }
      }
      const g = rayGround(origin, dir, bestT);
      if (g !== null && g < bestT) {
        bestT = g;
        kind = "ground";
        normal = { x: 0, y: 1, z: 0 };
      }

      if (b.fromPlayer) {
        for (const e of this.enemies) {
          if (!e.alive || b.hitIds.includes(e.id)) continue;
          const head = raySphere(origin, dir, { x: e.x, y: e.y + ENEMY_HEAD_Y, z: e.z }, HEAD_R, bestT);
          if (head !== null && head < bestT) {
            bestT = head;
            kind = "enemy";
            hitEnemy = e;
            headshot = true;
          }
          const body = rayAABB(
            origin,
            dir,
            { x0: e.x - BODY_R, y0: e.y, z0: e.z - BODY_R, x1: e.x + BODY_R, y1: e.y + ENEMY_BODY_TOP, z1: e.z + BODY_R },
            bestT,
          );
          if (body !== null && body < bestT) {
            bestT = body;
            kind = "enemy";
            hitEnemy = e;
            headshot = false;
          }
        }
        for (const t of this.targets) {
          const hit = raySphere(origin, dir, { x: t.x, y: t.y, z: t.z }, t.r, bestT);
          if (hit !== null && hit < bestT) {
            bestT = hit;
            kind = "target";
            hitTarget = t;
          }
        }
      } else {
        const p = this.player;
        const head = { x: p.x, y: p.y + p.height - 0.2, z: p.z };
        const hit = raySphere(origin, dir, head, PLAYER_R, bestT);
        if (hit !== null && hit < bestT) {
          bestT = hit;
          kind = "player";
        }
      }

      for (const br of this.barrels) {
        if (!br.alive) continue;
        const hit = rayAABB(
          origin,
          dir,
          { x0: br.x - 0.35, y0: 0, z0: br.z - 0.35, x1: br.x + 0.35, y1: 1, z1: br.z + 0.35 },
          bestT,
        );
        if (hit !== null && hit < bestT) {
          bestT = hit;
          kind = "barrel";
          hitBarrel = br;
        }
      }

      b.x += dir.x * bestT;
      b.y += dir.y * bestT;
      b.z += dir.z * bestT;
      b.travelled += bestT;

      if (kind === "none") {
        if (b.travelled >= b.range) b.alive = false;
        continue;
      }

      if (kind === "enemy" && hitEnemy) {
        const mult = headshot ? gunOf(b.kind).headshotMult : 1;
        this.damageEnemy(hitEnemy, b.damage * mult, b.x, b.y, b.z, headshot, true);
        b.hitIds.push(hitEnemy.id);
        if (b.pierce > 0) {
          b.pierce--;
          continue;
        }
        b.alive = false;
        continue;
      }
      if (kind === "target" && hitTarget) {
        hitTarget.hits++;
        hitTarget.hitFlash = 0.2;
        this.hits++;
        this.events.push({ type: "targetHit", x: b.x, y: b.y, z: b.z, headshot: hitTarget.headOnly });
        b.alive = false;
        continue;
      }
      if (kind === "barrel" && hitBarrel) {
        this.damageBarrel(hitBarrel, b.damage);
        b.alive = false;
        continue;
      }
      if (kind === "player") {
        this.damagePlayer(b.damage, b.x - dir.x, b.z - dir.z);
        b.alive = false;
        continue;
      }

      this.events.push({
        type: "impact",
        x: b.x,
        y: b.y,
        z: b.z,
        nx: normal.x,
        ny: normal.y,
        nz: normal.z,
        surface: kind === "ground" ? "ground" : "wall",
      });
      b.alive = false;
    }
  }

  private boxNormal(o: Vec3, d: Vec3, b: AABB, t: number): Vec3 {
    const px = o.x + d.x * t;
    const py = o.y + d.y * t;
    const pz = o.z + d.z * t;
    const e = 1e-3;
    if (Math.abs(px - b.x0) < e) return { x: -1, y: 0, z: 0 };
    if (Math.abs(px - b.x1) < e) return { x: 1, y: 0, z: 0 };
    if (Math.abs(py - b.y0) < e) return { x: 0, y: -1, z: 0 };
    if (Math.abs(py - b.y1) < e) return { x: 0, y: 1, z: 0 };
    if (Math.abs(pz - b.z0) < e) return { x: 0, y: 0, z: -1 };
    return { x: 0, y: 0, z: 1 };
  }

  canSee(a: Vec3, b: Vec3): boolean {
    return segmentClear(a, b, this.solids);
  }

  // --------------------------------------------------------------- enemies

  get livingEnemies(): number {
    let n = 0;
    for (const e of this.enemies) if (e.alive) n++;
    return n;
  }

  spawnEnemy(type: EnemyType, at: { x: number; z: number }): Enemy | null {
    if (this.livingEnemies >= MAX_LIVING_ENEMIES) return null;
    if (this.nav.isBlockedAt(at.x, at.z)) return null;
    const hp = enemyHp(type, this.level);
    const e: Enemy = {
      id: this.nextId++,
      type,
      x: at.x,
      y: 0,
      z: at.z,
      vx: 0,
      vz: 0,
      yaw: Math.atan2(this.player.x - at.x, this.player.z - at.z),
      pitch: 0,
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
      cooldown: 0.8 + this.rng() * 0.8,
      telegraph: 0,
      called: false,
      seed: (this.rng() * 1e6) | 0,
      spotted: false,
      lastSeenX: this.player.x,
      lastSeenZ: this.player.z,
      coverX: at.x,
      coverZ: at.z,
      exposedFor: 0,
      coverFor: 0,
      coverRest: 0,
      vy: 0,
      launched: false,
      stagger: 0,
      dizzy: 0,
      panic: 0,
      grenadeCooldown: 6,
      helmet: true,
      meleeWindup: 0,
      meleeCooldown: 0.6,
      bowledIds: [],
      airmailed: false,
      barkCooldown: 0,
    };
    this.enemies.push(e);
    return e;
  }

  private pickSpawn(): { x: number; z: number } | null {
    const p = this.player;
    const gates = this.level.gates;
    const far = gates.filter((g) => dist2D(g.x, g.z, p.x, p.z) >= MIN_SPAWN_DISTANCE);
    const pool = far.length > 0 ? far : gates;
    let best: { x: number; z: number } | null = null;
    let bestScore = -Infinity;
    for (const g of pool) {
      if (this.nav.isBlockedAt(g.x, g.z)) continue;
      let crowded = false;
      for (const e of this.enemies) {
        if (e.alive && dist2D(e.x, e.z, g.x, g.z) < 1.6) crowded = true;
      }
      const score = (crowded ? -1000 : 0) + this.rng() * 100;
      if (score > bestScore) {
        bestScore = score;
        best = g;
      }
    }
    return best;
  }

  private stepEnemies(dt: number): void {
    const p = this.player;
    const eye = this.eye();
    const chest = { x: p.x, y: p.y + p.height * 0.62, z: p.z };

    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 5);
      if (e.barkCooldown > 0) e.barkCooldown = Math.max(0, e.barkCooldown - dt);
      if (e.launched) {
        e.moving = false;
        continue;
      }
      if (e.panic > 0) {
        // A soldier carrying a live charge runs at the nearest ally instead of
        // fighting, which is what turns one sticky brick into collateral.
        e.panic = Math.max(0, e.panic - dt);
        let ally: Enemy | null = null;
        let best = 60;
        for (const o of this.enemies) {
          if (o === e || !o.alive || o.panic > 0) continue;
          const od = dist2D(o.x, o.z, e.x, e.z);
          if (od < best) {
            best = od;
            ally = o;
          }
        }
        const tx = ally ? ally.x : p.x;
        const tz = ally ? ally.z : p.z;
        const dx = tx - e.x;
        const dz = tz - e.z;
        const dl = Math.hypot(dx, dz) || 1;
        const wobble = Math.sin(this.time * 9 + e.seed) * 0.7;
        const vx = (dx / dl - (dz / dl) * wobble) * 6.5;
        const vz = (dz / dl + (dx / dl) * wobble) * 6.5;
        const nx = e.x + vx * dt;
        const nz = e.z + vz * dt;
        if (!this.nav.isBlockedAt(nx, nz)) {
          e.x = nx;
          e.z = nz;
        }
        e.vx = vx;
        e.vz = vz;
        e.moving = true;
        e.walkPhase += 6.5 * dt * 2.2;
        e.yaw = Math.atan2(vx, vz);
        e.telegraph = 0;
        e.burstLeft = 0;
        this.bark(e, "panic");
        continue;
      }
      if (e.grenadeCooldown > 0) e.grenadeCooldown = Math.max(0, e.grenadeCooldown - dt);
      if (e.stagger > 0 || e.dizzy > 0) {
        e.stagger = Math.max(0, e.stagger - dt);
        e.dizzy = Math.max(0, e.dizzy - dt);
        e.moving = false;
        e.telegraph = 0;
        e.burstLeft = 0;
        continue;
      }
      const def = ENEMIES[e.type];
      const muzzle = { x: e.x, y: e.y + 1.4, z: e.z };
      const sees = this.canSee(muzzle, chest);
      const d = dist2D(e.x, e.z, p.x, p.z);

      // Radar visibility: seen, firing, or simply close.
      if (sees || e.burstLeft > 0 || d < 9) {
        if (!e.spotted) this.bark(e, "spot");
        e.spotted = true;
        e.lastSeenX = e.x;
        e.lastSeenZ = e.z;
      } else {
        e.spotted = false;
      }

      // Captain calls one extra rifleman, once.
      if (e.type === "captain" && !e.called && e.hp < e.maxHp * 0.7) {
        e.called = true;
        this.reinforcement = "rifleman";
      }

      // Choose where to stand.
      let tx = p.x;
      let tz = p.z;
      let wantMove = true;
      if (e.state === "hold") {
        wantMove = false;
      } else if (e.state === "cover" && e.hp < e.maxHp * 0.4) {
        tx = e.coverX;
        tz = e.coverZ;
        if (dist2D(e.x, e.z, tx, tz) < 0.8) wantMove = false;
        // Cover is a breather, not a hiding place: after a few seconds the
        // soldier comes back out, so a fight can never stall.
        e.coverFor += dt;
        if (e.coverFor > COVER_TIME) {
          e.state = "advance";
          e.coverFor = 0;
          e.coverRest = COVER_REST;
        }
      } else if (d > def.keepAway + 2 || !sees) {
        // Close in until there is a clear line of fire; standing off behind
        // cover with no shot is a stalemate, not a tactic.
        tx = p.x;
        tz = p.z;
      } else if (d < def.keepAway - 3) {
        // Back away along the line from the player.
        tx = e.x + (e.x - p.x) * 2;
        tz = e.z + (e.z - p.z) * 2;
      } else {
        // Hold the angle; flank when the player has stared for too long.
        if (e.exposedFor > 4 && e.type !== "heavy") {
          const side = e.seed % 2 === 0 ? 1 : -1;
          tx = p.x + (e.z - p.z) * side;
          tz = p.z - (e.x - p.x) * side;
          e.state = "flank";
        } else {
          wantMove = false;
        }
      }
      if (e.state === "flank" && e.exposedFor < 0.5) e.state = "advance";
      e.exposedFor = sees ? e.exposedFor + dt : Math.max(0, e.exposedFor - dt * 2);

      // Path following.
      e.pathAge += dt;
      if (wantMove && (e.path.length === 0 || e.pathAge > 0.6)) {
        e.path = this.nav.path(e.x, e.z, tx, tz);
        e.pathAge = 0;
      }
      let mvx = 0;
      let mvz = 0;
      if (wantMove && e.path.length > 0) {
        const wp = e.path[0];
        if (wp) {
          const dx = wp.x - e.x;
          const dz = wp.z - e.z;
          const dl = Math.hypot(dx, dz);
          if (dl < 0.5) {
            e.path.shift();
          } else {
            mvx = (dx / dl) * def.speed;
            mvz = (dz / dl) * def.speed;
          }
        }
      }

      // Keep bodies apart.
      for (const o of this.enemies) {
        if (o === e || !o.alive) continue;
        const dx = e.x - o.x;
        const dz = e.z - o.z;
        const dl = Math.hypot(dx, dz);
        if (dl < 1.1 && dl > 1e-4) {
          mvx += (dx / dl) * 2;
          mvz += (dz / dl) * 2;
        }
      }
      if (d < 1.4 && d > 1e-4) {
        mvx += ((e.x - p.x) / d) * 3;
        mvz += ((e.z - p.z) / d) * 3;
      }

      e.vx = mvx;
      e.vz = mvz;
      e.moving = Math.hypot(mvx, mvz) > 0.3;
      const nx = e.x + mvx * dt;
      const nz = e.z + mvz * dt;
      if (!this.nav.isBlockedAt(nx, nz)) {
        e.x = nx;
        e.z = nz;
      } else if (!this.nav.isBlockedAt(nx, e.z)) {
        e.x = nx;
      } else if (!this.nav.isBlockedAt(e.x, nz)) {
        e.z = nz;
      }
      if (e.moving) e.walkPhase += Math.hypot(mvx, mvz) * dt * 2.2;

      // Face the player; pitch so shots from high ground look right.
      const want = Math.atan2(p.x - e.x, p.z - e.z);
      let dy = want - e.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      e.yaw += dy * Math.min(1, dt * 9);
      e.pitch = Math.atan2(chest.y - muzzle.y, Math.max(0.5, d));

      // Close-quarters brawl: a visible windup, then a short swing.
      if (e.meleeCooldown > 0) e.meleeCooldown = Math.max(0, e.meleeCooldown - dt);
      if (e.meleeWindup > 0) {
        e.meleeWindup -= dt;
        if (e.meleeWindup <= 0) {
          e.meleeCooldown = BRAWL_COOLDOWN;
          // The swing reaches a little past the windup distance, so backing away
          // during the windup is what dodges it.
          const hit = d < BRAWL_RANGE + 0.9;
          if (hit) this.damagePlayer(BRAWL_DAMAGE, e.x, e.z);
          this.events.push({ type: "enemyMelee", enemyId: e.id, hit });
        }
        e.telegraph = 0;
        e.burstLeft = 0;
        continue;
      }
      if (d < BRAWL_RANGE && e.meleeCooldown === 0 && sees) {
        e.meleeWindup = BRAWL_WINDUP;
        e.moving = false;
        continue;
      }

      // A rifleman or captain with a clear mid-range shot lobs a telegraphed
      // frag. The throw is rate-limited and never replaces shooting entirely.
      if (
        (e.type === "rifleman" || e.type === "captain") &&
        e.grenadeCooldown === 0 &&
        sees &&
        d > 7 &&
        d < 22 &&
        e.state !== "cover"
      ) {
        e.grenadeCooldown = 11 + (e.seed % 5);
        const from = { x: e.x, y: e.y + 1.5, z: e.z };
        const to = { x: p.x, y: p.y + 0.2, z: p.z };
        const dx = to.x - from.x;
        const dz = to.z - from.z;
        const flat = Math.hypot(dx, dz) || 1;
        const time = flat / 12;
        // Solve the launch angle that lands on the target in `time` seconds.
        const dir = {
          x: dx / flat,
          y: (to.y - from.y + 0.5 * GRAVITY * time * time) / (12 * time),
          z: dz / flat,
        };
        const len = Math.hypot(dir.x, dir.y, dir.z);
        this.spawnFrom("frag", 12 * len, FRAG_FUSE, false, from, { x: dir.x / len, y: dir.y / len, z: dir.z / len });
        this.events.push({ type: "enemyGrenade", enemyId: e.id });
        this.bark(e, "grenade");
      }

      // Firing: telegraph, then burst.
      if (e.cooldown > 0) e.cooldown = Math.max(0, e.cooldown - dt);
      const inRange = d < def.bulletRange;
      if (e.burstLeft > 0) {
        e.burstTimer -= dt;
        if (e.burstTimer <= 0) {
          if (sees) this.enemyShoot(e, def);
          e.burstLeft--;
          e.burstTimer = def.burstGap;
          if (e.burstLeft === 0) e.cooldown = def.cooldown * (0.85 + this.rng() * 0.4);
        }
      } else if (e.telegraph > 0) {
        e.telegraph -= dt;
        if (e.telegraph <= 0) {
          e.burstLeft = def.burst;
          e.burstTimer = 0;
        }
      } else if (sees && inRange && e.cooldown === 0) {
        e.telegraph = TELEGRAPH_TIME;
        this.events.push({ type: "telegraph", enemyId: e.id, x: e.x, y: e.y + 1.5, z: e.z });
      }

      // Hurt enemies look for cover, unless they only just left it.
      if (e.coverRest > 0) e.coverRest = Math.max(0, e.coverRest - dt);
      if (e.hp < e.maxHp * 0.4 && e.coverRest === 0 && e.state !== "cover" && e.state !== "hold") {
        const spot = this.findCover(e);
        if (spot) {
          e.state = "cover";
          e.coverFor = 0;
          e.coverX = spot.x;
          e.coverZ = spot.z;
          this.bark(e, "cover");
        }
      }
      void eye;
    }
  }

  private enemyShoot(e: Enemy, def: (typeof ENEMIES)[EnemyType]): void {
    const p = this.player;
    const origin = { x: e.x, y: e.y + 1.4, z: e.z };
    const target = { x: p.x, y: p.y + p.height * 0.6, z: p.z };
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const dz = target.z - origin.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const base = { x: dx / len, y: dy / len, z: dz / len };
    // deflect takes the tilt angle first, then the azimuth around the aim axis.
    const dir = this.deflect(base, this.rng() * def.spread, this.rng() * Math.PI * 2);
    const gun = gunOf(1);
    this.spawnBullet(origin, dir, { ...gun, slot: 1, bulletSpeed: def.bulletSpeed, range: def.bulletRange, pierce: 0 }, false, enemyDamage(e.type, this.level));
    this.events.push({ type: "enemyShot", enemyType: e.type, enemyId: e.id, x: origin.x, y: origin.y, z: origin.z, dx: dir.x, dy: dir.y, dz: dir.z });
  }

  /** A spot near the enemy that is hidden from the player's eye. */
  private findCover(e: Enemy): { x: number; z: number } | null {
    const eye = this.eye();
    let best: { x: number; z: number } | null = null;
    let bestD = 9;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      for (const r of [2, 4, 6]) {
        const x = e.x + Math.cos(a) * r;
        const z = e.z + Math.sin(a) * r;
        if (this.nav.isBlockedAt(x, z)) continue;
        const hidden = !segmentClear({ x, y: 1.4, z }, eye, this.solids);
        if (!hidden) continue;
        const d = dist2D(x, z, e.x, e.z);
        if (d < bestD) {
          bestD = d;
          best = { x, z };
        }
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- damage

  damageEnemy(e: Enemy, amount: number, hx: number, hy: number, hz: number, headshot: boolean, fromPlayer: boolean): void {
    if (!e.alive) return;
    e.hp -= amount;
    e.hitFlash = 1;
    if (fromPlayer) this.hits++;
    const killed = e.hp <= 0;
    if (fromPlayer) {
      this.events.push({ type: "enemyHit", x: hx, y: hy, z: hz, damage: amount, headshot, killed });
    }
    if (killed) this.killEnemy(e, fromPlayer, headshot);
    if (killed && fromPlayer && e.launched && e.y > 0.3 && !e.airmailed) {
      e.airmailed = true;
      this.award("AIRMAIL!", AIRMAIL_BONUS, e);
    }
  }

  private killEnemy(e: Enemy, scored: boolean, headshot = false): void {
    e.alive = false;
    e.hp = 0;
    e.state = "dead";
    e.deadFor = 0;
    if (scored) {
      this.kills++;
      if (headshot) this.headshots++;
      // A kill inside the window extends the chain; every link after the
      // first pays a bonus, so a streak is worth more than lone kills.
      this.combo = this.comboTimer > 0 ? this.combo + 1 : 1;
      this.comboTimer = COMBO_WINDOW;
      const bonus = this.combo > 1 ? COMBO_BONUS * (this.combo - 1) : 0;
      this.score += ENEMIES[e.type].score + (headshot ? 50 : 0) + bonus;
      this.events.push({ type: "kill", enemyId: e.id, enemyType: e.type, headshot, combo: this.combo, bonus });
      // The nearest squadmate reacts to losing one of their own.
      let witness: Enemy | null = null;
      let nearest = 30;
      for (const o of this.enemies) {
        if (!o.alive) continue;
        const d = dist2D(o.x, o.z, e.x, e.z);
        if (d < nearest) {
          nearest = d;
          witness = o;
        }
      }
      if (witness) this.bark(witness, "down");
    }
  }

  damagePlayer(amount: number, fromX: number, fromZ: number): void {
    const p = this.player;
    if (p.invuln > 0 || this.phase !== "playing") return;
    // Armor soaks part of the hit until it is gone.
    let hpLoss = amount;
    if (p.armor > 0) {
      const soak = Math.min(p.armor, amount * 0.6);
      p.armor -= soak;
      hpLoss = amount - soak;
    }
    p.hp -= hpLoss;
    p.invuln = HURT_INVULN;
    p.hurtFlash = 1;
    this.events.push({ type: "playerHit", damage: hpLoss, fromX, fromZ });

    if (this.demo) {
      // Training never kills a careful player.
      p.hp = Math.max(p.hp, 40);
      return;
    }
    if (p.hp <= 0) {
      p.hp = 0;
      this.setPhase("defeat");
      this.events.push({ type: "defeat" });
    }
  }

  private stepHazards(dt: number): void {
    const p = this.player;
    for (const f of this.level.fires) {
      if (dist2D(p.x, p.z, f.x, f.z) < f.r) {
        // Fire burns only while you stand in it, and never one-shots.
        p.hp = Math.max(1, p.hp - 22 * dt);
        if (p.hurtFlash <= 0) p.hurtFlash = 0.6;
      }
    }
    for (const t of this.targets) {
      if (t.hitFlash > 0) t.hitFlash = Math.max(0, t.hitFlash - dt);
      if (t.strafe !== 0) {
        t.x += t.strafe * dt;
        if (Math.abs(t.x - t.baseX) > 6) t.strafe = -t.strafe;
      }
    }
  }

  // ----------------------------------------------------------------- waves

  private stepWaves(dt: number): void {
    if (this.phase !== "playing") return;

    if (this.intermission > 0) {
      this.intermission -= dt;
      if (this.intermission <= 0) this.beginWave();
      return;
    }
    if (this.wave === 0) {
      this.intermission = 0.6;
      return;
    }

    if (this.spawnQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const next = this.spawnQueue.shift();
        const at = this.pickSpawn();
        if (next && at) this.spawnEnemy(next, at);
        this.spawnTimer = 0.55;
      }
      return;
    }
    if (this.reinforcement) {
      const at = this.pickSpawn();
      if (at) this.spawnEnemy(this.reinforcement, at);
      this.reinforcement = null;
      return;
    }
    if (this.livingEnemies > 0) return;

    // Wave cleared.
    this.events.push({ type: "waveClear", wave: this.wave });
    if (this.level.id === "chaos") {
      // Endless mode never reaches victory. A clear is the breather that keeps
      // the next, harder wave fair.
      this.player.hp = 100;
      this.player.armor = Math.max(this.player.armor, 50);
      this.frags = FRAG_MAX;
      this.c4 = Math.max(this.c4, 3);
      this.intermission = WAVE_BREAK;
      return;
    }
    if (this.wave >= this.waveCount) {
      this.setPhase("victory");
      this.events.push({ type: "victory" });
      return;
    }
    this.intermission = WAVE_BREAK;
  }

  private beginWave(): void {
    this.wave++;
    if (this.level.id === "chaos") {
      this.level.hpMult = 1 + (this.wave - 1) * 0.15;
      this.level.damageMult = 1 + (this.wave - 1) * 0.06;
      const count = Math.min(14, 3 + this.wave);
      const pool: EnemyType[] = this.wave < 2 ? ["rifleman"] : this.wave < 3 ? ["rifleman", "rusher"] : this.wave < 5 ? ["rifleman", "rusher", "heavy"] : ["rifleman", "rusher", "heavy", "captain"];
      this.spawnQueue = [];
      for (let i = 0; i < count; i++) this.spawnQueue.push(pool[(this.rng() * pool.length) | 0] ?? "rifleman");
      this.spawnTimer = 0;
      this.events.push({ type: "waveStart", wave: this.wave, total: this.waveCount });
      return;
    }
    const def = this.level.waves[this.wave - 1];
    this.spawnQueue = [];
    if (def) {
      for (const g of def.groups) for (let i = 0; i < g.count; i++) this.spawnQueue.push(g.type);
    }
    this.spawnTimer = 0;
    this.events.push({ type: "waveStart", wave: this.wave, total: this.waveCount });
  }

  // ------------------------------------------------------------------- hud

  /** Obstacle footprints and spotted enemies for the tactical radar. */
  radar(): { px: number; pz: number; yaw: number; size: { x: number; z: number }; props: { x0: number; z0: number; x1: number; z1: number }[]; blips: { x: number; z: number }[] } {
    const p = this.player;
    return {
      px: p.x,
      pz: p.z,
      yaw: p.yaw,
      size: this.level.size,
      props: this.radarProps,
      blips: this.enemies.filter((e) => e.alive && e.spotted).map((e) => ({ x: e.x, z: e.z })),
    };
  }

  hud(): HudSnapshot {
    const gun = gunOf(this.slot);
    const d = this.demo;
    let banner: string | null = null;
    let bannerSub: string | null = null;
    if (this.phase === "playing" && !d) {
      if (this.intermission > 0 && this.wave > 0 && (this.level.id === "chaos" || this.wave < this.waveCount)) {
        banner = `WAVE ${this.wave + 1} / ${this.waveCount}`;
        bannerSub = `Next wave in ${Math.ceil(this.intermission)}`;
      } else if (this.wave > 0) {
        banner = `WAVE ${this.wave} / ${this.waveCount}`;
        bannerSub = `${this.livingEnemies + this.spawnQueue.length} enemies left`;
      }
    }
    return {
      phase: this.phase,
      levelId: this.level.id as LevelId,
      levelName: this.level.name,
      objective: this.level.objective,
      wave: this.wave,
      waveCount: this.waveCount,
      enemiesLeft: this.livingEnemies,
      score: this.score,
      hp: Math.max(0, Math.round(this.player.hp)),
      armor: Math.round(this.player.armor),
      stamina: this.player.stamina,
      slot: this.slot,
      fists: this.fists,
      meleeCharge: this.meleeCharge,
      boom: this.boom,
      bombs: this.bombs,
      frags: this.frags,
      c4: this.c4,
      fragCooking: this.fragCooking,
      combo: this.combo,
      chaos: this.level.id === "chaos",
      unlocked: this.unlocked,
      ammo: this.ammo[this.slot - 1] ?? 0,
      magazine: gun.magazine,
      reloading: this.reloading > 0,
      reloadProgress: this.reloading > 0 && this.reloadTotal > 0 ? 1 - this.reloading / this.reloadTotal : 0,
      ads: this.ads,
      scoped: gun.scoped && this.ads > 0.85,
      crosshairSpread: this.spreadNow(),
      muted: this.muted,
      banner,
      bannerSub,
      demoCaption: this.demoCaption(),
      demoHint: this.demoHint(),
      demoProgress: this.demoProgress(),
      demoPulse: d ? d.idle >= 8 : false,
      kills: this.kills,
      headshots: this.headshots,
      shots: this.shots,
      hits: this.hits,
      time: this.time,
    };
  }
}

interface GunDefLike {
  slot: GunSlot;
  damage: number;
  pellets: number;
  coneRad: number;
  auto: boolean;
  shotsPerSec: number;
  magazine: number;
  reloadSec: number;
  range: number;
  recoilV: number;
  recoilH: number;
  recoilRecover: number;
  kick: number;
  spread: number;
  bulletSpeed: number;
  pierce: number;
  tracer: string;
  adsFov: number;
  adsTime: number;
  scoped: boolean;
  headshotMult: number;
  muzzleScale: number;
}
