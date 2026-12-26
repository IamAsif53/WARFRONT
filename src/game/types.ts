// IRON LINE — shared data shapes. No DOM, no React, no Math.random in here.

export type GunSlot = 1 | 2 | 3 | 4 | 5 | 6;

export interface GunDef {
  slot: GunSlot;
  name: string;
  feel: string;
  /** Campaign level that must be cleared before this gun exists (0 = start). */
  unlockedAfter: number;
  damage: number;
  /** Pellets per shot. 1 for everything except the shotgun. */
  pellets: number;
  /** Total cone in degrees across all pellets. */
  coneDeg: number;
  auto: boolean;
  shotsPerSec: number;
  magazine: number;
  reloadSec: number;
  range: number;
  /** Camera kick in pixels. */
  recoil: number;
  bulletSpeed: number;
  /** Enemies a bolt passes through before stopping. */
  pierce: number;
  tracer: string;
}

export type EnemyType = "rifleman" | "rusher" | "heavy" | "captain";

export type ObstacleKind =
  | "wall"
  | "house"
  | "car"
  | "crate"
  | "fence"
  | "rock"
  | "sandbag"
  | "stall"
  | "container"
  | "water"
  | "hay";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Obstacle extends Rect {
  kind: ObstacleKind;
}

export interface Circle {
  x: number;
  y: number;
  r: number;
}

/** Non-blocking ground paint: roads, yards, lanes. */
export interface GroundDecal extends Rect {
  kind: "dirt" | "paved" | "asphalt" | "grass" | "plank" | "concrete";
}

export interface Searchlight {
  x: number;
  y: number;
  /** Centre direction in radians. */
  angle: number;
  /** Half-width of the cone in radians. */
  spread: number;
  length: number;
  /** Sweep amplitude in radians. */
  sweep: number;
  speed: number;
}

export interface Theme {
  soil: string;
  soilDark: string;
  grass: string;
  road: string;
  roadEdge: string;
  paved: string;
  ambient: string;
  /** 0 = daylight, 1 = night. Drives the darkness overlay. */
  night: number;
  water: string;
}

export interface WaveGroup {
  type: EnemyType;
  count: number;
}

export interface WaveDef {
  groups: WaveGroup[];
}

export type LevelId = 1 | 2 | 3 | 4 | 5 | 6 | "demo";

export interface LevelDef {
  id: LevelId;
  name: string;
  objective: string;
  /** Gun first available when this level starts. */
  newGun: GunSlot | null;
  theme: Theme;
  decals: GroundDecal[];
  obstacles: Obstacle[];
  fires: Circle[];
  barrels: Circle[];
  searchlights: Searchlight[];
  playerStart: { x: number; y: number };
  gates: { x: number; y: number }[];
  waves: WaveDef[];
  hpMult: number;
  damageMult: number;
}

export interface Bullet {
  alive: boolean;
  fromPlayer: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  travelled: number;
  range: number;
  pierceLeft: number;
  /** Slots already hit, so a piercing bolt cannot hit the same body twice. */
  hitIds: number[];
  kind: GunSlot | 0;
  color: string;
}

export type EnemyState = "advance" | "hold" | "cover" | "dead";

export interface Enemy {
  id: number;
  type: EnemyType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aim: number;
  hp: number;
  maxHp: number;
  state: EnemyState;
  alive: boolean;
  /** Seconds since death, drives the fall and fade. */
  deadFor: number;
  hitFlash: number;
  walkPhase: number;
  moving: boolean;
  path: { x: number; y: number }[];
  pathAge: number;
  burstLeft: number;
  burstTimer: number;
  cooldown: number;
  /** Captain only: has the reinforcement already been called. */
  called: boolean;
  /** Demo shooter that holds its ground instead of advancing. */
  posted: boolean;
  /** Where the enemy is heading when taking cover. */
  coverX: number;
  coverY: number;
  seed: number;
}

export interface Player {
  x: number;
  y: number;
  vx: number;
  vy: number;
  aim: number;
  hp: number;
  sprint: number;
  sprinting: boolean;
  invuln: number;
  hurtFlash: number;
  walkPhase: number;
  moving: boolean;
  stepTimer: number;
}

export interface GunRuntime {
  ammo: number;
  cooldown: number;
  reloading: number;
}

export interface PopText {
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  life: number;
}

export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  color: string;
  size: number;
}

export interface MuzzleFlash {
  x: number;
  y: number;
  angle: number;
  age: number;
  life: number;
  size: number;
  color: string;
}

export interface BarrelRuntime extends Circle {
  alive: boolean;
  fuse: number;
}

export interface Target {
  x: number;
  y: number;
  r: number;
  hp: number;
  hitFlash: number;
  hits: number;
}

/** One-shot world events; the audio and UI layers drain this every frame. */
export type WorldEvent =
  | { type: "shot"; gun: GunSlot }
  | { type: "enemyShot"; enemy: EnemyType }
  | { type: "impact" }
  | { type: "enemyHit" }
  | { type: "enemyDie"; x: number; y: number }
  | { type: "playerHurt" }
  | { type: "reload" }
  | { type: "step"; sprint: boolean }
  | { type: "empty" }
  | { type: "waveStart"; wave: number; total: number }
  | { type: "waveClear" }
  | { type: "levelClear" }
  | { type: "defeat" }
  | { type: "explosion" }
  | { type: "targetHit" }
  | { type: "unlock"; gun: GunSlot }
  | { type: "demoStep" };

export type Phase = "title" | "playing" | "paused" | "victory" | "defeat";

export interface InputFrame {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  fire: boolean;
  /** World-space aim point. */
  aimX: number;
  aimY: number;
  reloadPressed: boolean;
  selectSlot: GunSlot | null;
  cycle: number;
  pausePressed: boolean;
  mutePressed: boolean;
}

export interface HudSnapshot {
  levelId: LevelId;
  levelName: string;
  wave: number;
  waveCount: number;
  enemiesLeft: number;
  score: number;
  hp: number;
  sprint: number;
  muted: boolean;
  slot: GunSlot;
  unlocked: number;
  ammo: number;
  magazine: number;
  reloading: number;
  reloadTotal: number;
  phase: Phase;
  banner: string | null;
  bannerSub: string | null;
  demoCaption: string | null;
  demoHint: string | null;
  /** True once the player has been idle for 8 seconds on a demo step. */
  demoPulse: boolean;
  demoProgress: string | null;
  intermission: number;
  unlockedGun: GunSlot | null;
}

export interface SaveV1 {
  version: 1;
  /** Highest campaign level cleared. Guns 1..cleared+1 exist. */
  cleared: number;
  muted: boolean;
  bestScore: number;
  trainingDone: boolean;
}
