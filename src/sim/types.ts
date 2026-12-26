// WARFRONT shared simulation types. Pure data: no Three.js, no DOM.

import type { AABB, Vec3 } from "./math";

export type GunSlot = 1 | 2 | 3 | 4 | 5 | 6;
/** Slot 0 is the fists; slots 1-6 are guns. */
export type WeaponSlot = 0 | 7 | GunSlot;
export type EnemyType = "rifleman" | "rusher" | "heavy" | "captain";
export type LevelId = 1 | 2 | 3 | 4 | 5 | 6 | "demo" | "chaos";
export type Phase = "title" | "playing" | "paused" | "victory" | "defeat";

/** Solid world geometry. `kind` drives the prop model the renderer builds. */
export type PropKind =
  | "wall"
  | "building"
  | "crate"
  | "crateStack"
  | "container"
  | "barrier"
  | "sandbag"
  | "car"
  | "truck"
  | "pillar"
  | "tower"
  | "booth"
  | "furnace"
  | "platform"
  | "ramp";

export interface Prop {
  kind: PropKind;
  box: AABB;
  /** Ramps climb toward -Z: z1 is the low end, z0 the high end. */
  ramp?: boolean;
  /** Tint variation so repeated props do not look cloned. */
  tint?: number;
}

export interface FirePatch {
  x: number;
  z: number;
  r: number;
}

export interface Barrel {
  x: number;
  z: number;
}

export interface SkyDef {
  top: string;
  horizon: string;
  sun: string;
  sunDir: [number, number, number];
  /** 0 = daylight, 1 = deep night. Drives fog and light intensity. */
  darkness: number;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  ambient: number;
  key: number;
}

export interface GroundDef {
  base: string;
  accent: string;
  /** Painted rectangles drawn on the ground texture. */
  lanes: { x: number; z: number; w: number; d: number; color: string }[];
  /**
   * Landing pad circle in world metres. Declared per level so the renderer
   * never has to guess a position and paint it under a building.
   */
  helipad?: { x: number; z: number; r: number };
  /** Painted ground stencil, e.g. "SECTOR 01". */
  stencil?: string;
}

export interface WaveDef {
  groups: { type: EnemyType; count: number }[];
}

export interface LevelDef {
  id: LevelId;
  name: string;
  objective: string;
  newGun: GunSlot | null;
  size: { x: number; z: number };
  props: Prop[];
  fires: FirePatch[];
  barrels: Barrel[];
  /** Enemy entry points. Always on open ground. */
  gates: { x: number; z: number }[];
  playerStart: { x: number; z: number; yaw: number };
  waves: WaveDef[];
  hpMult: number;
  damageMult: number;
  sky: SkyDef;
  ground: GroundDef;
  /**
   * Which backdrop the renderer builds outside the walls. Defaults to the
   * desert/industrial ring; "harbor" swaps in water, gantry cranes and ships.
   */
  vista?: "default" | "harbor";
}

export interface GunDef {
  slot: GunSlot;
  name: string;
  feel: string;
  unlockedAfter: number;
  damage: number;
  pellets: number;
  /** Half-angle of the pellet cone in radians. */
  coneRad: number;
  auto: boolean;
  shotsPerSec: number;
  magazine: number;
  reloadSec: number;
  range: number;
  /** Camera kick in radians per shot: vertical, then horizontal. */
  recoilV: number;
  recoilH: number;
  /** How quickly recoil recovers, in radians per second. */
  recoilRecover: number;
  /** Visual kick of the viewmodel in metres. */
  kick: number;
  /** Random spread in radians when hip firing. */
  spread: number;
  bulletSpeed: number;
  /** Extra enemies a bolt passes through. */
  pierce: number;
  tracer: string;
  adsFov: number;
  adsTime: number;
  /** Marksman only: swaps ADS for a scope overlay. */
  scoped: boolean;
  headshotMult: number;
  muzzleScale: number;
  /** Height of the sight line above the grip, used to centre ADS. */
  sightY: number;
  /** Sound character used by the audio engine. */
  voice: "pistol" | "smg" | "shotgun" | "ak" | "marksman" | "plasma";
}

export interface InputFrame {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  jump: boolean;
  crouch: boolean;
  fire: boolean;
  ads: boolean;
  selectSlot: WeaponSlot | null;
  /** One-shot edge for the quick-kick. */
  kickPressed: boolean;
  /** Held while cooking a frag grenade. */
  fragHeld: boolean;
  /** One-shot edge for throwing or detonating sticky C4. */
  c4Pressed: boolean;
  cycle: number;
  /** Look deltas in radians, already scaled by sensitivity. */
  lookYaw: number;
  lookPitch: number;
  /** Keyboard-turn fallback, in radians per second. */
  turnYaw: number;
}

export type EnemyState = "idle" | "advance" | "hold" | "cover" | "flank" | "dead";

export interface Enemy {
  id: number;
  type: EnemyType;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  /** Aim pitch, so shots from high ground are visible as a real angle. */
  pitch: number;
  hp: number;
  maxHp: number;
  state: EnemyState;
  alive: boolean;
  deadFor: number;
  hitFlash: number;
  walkPhase: number;
  moving: boolean;
  path: { x: number; z: number }[];
  pathAge: number;
  burstLeft: number;
  burstTimer: number;
  cooldown: number;
  /** Counts up to the telegraph, then the enemy fires. */
  telegraph: number;
  called: boolean;
  seed: number;
  /** Set when the enemy has been seen, fired, or is close enough to radar. */
  spotted: boolean;
  lastSeenX: number;
  lastSeenZ: number;
  coverX: number;
  coverZ: number;
  /** Time the player has held the same angle on this enemy. */
  exposedFor: number;
  /** Seconds spent in the current cover, so cover is temporary. */
  coverFor: number;
  /** Seconds before a soldier that just left cover is willing to hide again. */
  coverRest: number;
  /** Vertical velocity while launched by melee or an explosion. */
  vy: number;
  /** True while the body is flying; AI and firing are suspended. */
  launched: boolean;
  /** Seconds the soldier stays staggered after a hit or a landing. */
  stagger: number;
  /** Seconds of helmet-loss dizziness remaining. */
  dizzy: number;
  /** Seconds of C4 panic remaining: sprint erratically toward allies. */
  panic: number;
  /** Seconds until this soldier may throw another grenade. */
  grenadeCooldown: number;
  /** False once a melee hit has knocked the helmet off. */
  helmet: boolean;
  /** Close-quarters windup, then cooldown. */
  meleeWindup: number;
  meleeCooldown: number;
  /** Enemies already bowled over during the current flight. */
  bowledIds: number[];
  /** An airborne kill has already paid the AIRMAIL bonus. */
  airmailed: boolean;
  /** Seconds before this soldier may shout another bark. */
  barkCooldown: number;
}

export interface Bullet {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fromPlayer: boolean;
  damage: number;
  kind: GunSlot;
  pierce: number;
  hitIds: number[];
  travelled: number;
  range: number;
  alive: boolean;
}

export interface BarrelRuntime {
  x: number;
  z: number;
  alive: boolean;
  /** Seconds until a damaged barrel goes off; 0 when it is not lit. */
  fuse: number;
  /** Damage it has soaked before the fuse starts. */
  hp: number;
}

/** A live grenade, thrown bomb or C4 brick. */
export interface Projectile {
  id: number;
  kind: "frag" | "bomb" | "c4";
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds until detonation. */
  fuse: number;
  fromPlayer: boolean;
  /** Enemy a C4 brick is stuck to, or 0 when it is free or on a surface. */
  stuckTo: number;
  /** True once a C4 brick has landed and become a placed charge. */
  placed: boolean;
  bounces: number;
  /** Bombs only: the exact point the crosshair marked when it was thrown. */
  target?: Vec3;
}

/** A placed C4 charge waiting for the remote trigger. */
export interface Charge {
  id: number;
  x: number;
  y: number;
  z: number;
  stuckTo: number;
}

/** A destructible prop: a crate, a vehicle or a supply crate. */
export interface Breakable {
  index: number;
  kind: "crate" | "vehicle";
  hp: number;
  /** Seconds of burning before a vehicle explodes; 0 when not burning. */
  burn: number;
  alive: boolean;
}

export interface Pickup {
  id: number;
  kind: "medkit" | "armor" | "frag" | "c4";
  x: number;
  z: number;
  life: number;
}

export interface PracticeTarget {
  x: number;
  y: number;
  z: number;
  r: number;
  hits: number;
  hitFlash: number;
  /** Metres per second of lateral strafe; 0 for a static dummy. */
  strafe: number;
  baseX: number;
  headOnly: boolean;
}

export type WorldEvent =
  | { type: "shot"; slot: GunSlot; originX: number; originY: number; originZ: number; dirX: number; dirY: number; dirZ: number }
  | { type: "enemyShot"; enemyType: EnemyType; enemyId: number; x: number; y: number; z: number; dx: number; dy: number; dz: number }
  | { type: "impact"; x: number; y: number; z: number; nx: number; ny: number; nz: number; surface: "wall" | "ground" | "flesh" | "metal" }
  | { type: "enemyHit"; x: number; y: number; z: number; damage: number; headshot: boolean; killed: boolean }
  | { type: "kill"; enemyId: number; enemyType: EnemyType; headshot: boolean; combo: number; bonus: number }
  | { type: "playerHit"; damage: number; fromX: number; fromZ: number }
  | { type: "telegraph"; enemyId: number; x: number; y: number; z: number }
  | { type: "explosion"; x: number; z: number }
  | { type: "blast"; x: number; y: number; z: number; radius: number }
  | { type: "grenadeBounce"; x: number; y: number; z: number }
  | { type: "pinPull" }
  | { type: "c4Stick"; x: number; y: number; z: number; onEnemy: boolean }
  | { type: "c4Beep"; x: number; y: number; z: number }
  | { type: "bombThrow" }
  | { type: "enemyGrenade"; enemyId: number }
  | { type: "bark"; enemyId: number; text: string }
  | { type: "pickup"; kind: Pickup["kind"] }
  | { type: "propBreak"; index: number; kind: Breakable["kind"]; x: number; y: number; z: number }
  | { type: "waveStart"; wave: number; total: number }
  | { type: "waveClear"; wave: number }
  | { type: "victory" }
  | { type: "defeat" }
  | { type: "reloadStart"; slot: GunSlot }
  | { type: "reloadEnd"; slot: GunSlot }
  | { type: "empty" }
  | { type: "switch"; slot: GunSlot }
  | { type: "jump" }
  | { type: "land" }
  | { type: "step"; sprint: boolean }
  | { type: "targetHit"; x: number; y: number; z: number; headshot: boolean }
  | { type: "demoStep" }
  | { type: "melee"; kind: "punch" | "uppercut" | "kick"; hit: boolean }
  | { type: "helmetPop"; enemyId: number; x: number; y: number; z: number }
  | { type: "enemyMelee"; enemyId: number; hit: boolean }
  | { type: "bodyBounce"; x: number; y: number; z: number }
  | { type: "style"; label: string; bonus: number; x: number; y: number; z: number };

export interface Settings {
  sensitivity: number;
  invertY: boolean;
  volume: number;
}

export interface RadarBlip {
  x: number;
  z: number;
}

export interface RadarSnapshot {
  px: number;
  pz: number;
  yaw: number;
  size: { x: number; z: number };
  props: { x0: number; z0: number; x1: number; z1: number }[];
  blips: RadarBlip[];
}

export interface SaveV1 {
  version: 1;
  cleared: number;
  muted: boolean;
  bestScore: number;
  trainingDone: boolean;
  settings?: Settings;
}

export interface HudSnapshot {
  phase: Phase;
  levelId: LevelId;
  levelName: string;
  objective: string;
  wave: number;
  waveCount: number;
  enemiesLeft: number;
  score: number;
  hp: number;
  armor: number;
  stamina: number;
  slot: GunSlot;
  fists: boolean;
  meleeCharge: number;
  /** True while slot 7, the hand bombs, is out. */
  boom: boolean;
  /** Bombs left in the pouch. */
  bombs: number;
  frags: number;
  c4: number;
  fragCooking: number;
  /** Consecutive kills inside the combo window; 0 when no combo is live. */
  combo: number;
  chaos: boolean;
  unlocked: number;
  ammo: number;
  magazine: number;
  reloading: boolean;
  reloadProgress: number;
  ads: number;
  scoped: boolean;
  crosshairSpread: number;
  muted: boolean;
  banner: string | null;
  bannerSub: string | null;
  demoCaption: string | null;
  demoHint: string | null;
  demoProgress: string | null;
  demoPulse: boolean;
  kills: number;
  headshots: number;
  shots: number;
  hits: number;
  time: number;
}

/** Presentation state the session layers on top of the simulation snapshot. */
export interface HudOverlay {
  hitMarker: "none" | "body" | "head" | "kill";
  hurtFlash: number;
  /** Angle to the last attacker, 0 = dead ahead, positive = to the right. */
  damageAngle: number | null;
  locked: boolean;
  /** True once the player chose to play without a mouse. */
  keyboardMode: boolean;
  /** The browser is blocking audio even though the game is not muted. */
  soundBlocked: boolean;
  radar: RadarSnapshot;
  /** Right-side kill and style feed, newest first, capped at five rows. */
  feed: StyleFeedRow[];
}

export interface StyleFeedRow {
  id: number;
  label: string;
  bonus: number;
  life: number;
  kind: "kill" | "style";
}
