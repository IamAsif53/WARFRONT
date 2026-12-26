// Enemy roster. Numbers come from the design table.

import type { EnemyType, LevelDef } from "./types";

export interface EnemyDef {
  type: EnemyType;
  label: string;
  baseHp: number;
  speed: number;
  /** Preferred distance to the player in pixels. */
  keepAway: number;
  burst: number;
  /** Seconds between shots inside a burst. */
  burstGap: number;
  /** Seconds between bursts. */
  cooldown: number;
  bulletSpeed: number;
  bulletRange: number;
  damage: number;
  /** Cone spread in radians. */
  spread: number;
  score: number;
}

export const ENEMIES: Record<EnemyType, EnemyDef> = {
  rifleman: {
    type: "rifleman",
    label: "Rifleman",
    baseHp: 40,
    speed: 150,
    keepAway: 220,
    burst: 3,
    burstGap: 0.22,
    cooldown: 1.5,
    bulletSpeed: 620,
    bulletRange: 640,
    damage: 7,
    spread: 0.06,
    score: 100,
  },
  rusher: {
    type: "rusher",
    label: "Rusher",
    baseHp: 28,
    speed: 230,
    keepAway: 110,
    burst: 4,
    burstGap: 0.12,
    cooldown: 0.9,
    bulletSpeed: 600,
    bulletRange: 380,
    damage: 5,
    spread: 0.12,
    score: 130,
  },
  heavy: {
    type: "heavy",
    label: "Heavy",
    baseHp: 90,
    speed: 110,
    keepAway: 130,
    burst: 1,
    burstGap: 0.2,
    cooldown: 1.5,
    bulletSpeed: 560,
    bulletRange: 300,
    damage: 16,
    spread: 0.16,
    score: 220,
  },
  captain: {
    type: "captain",
    label: "Captain",
    baseHp: 140,
    speed: 140,
    keepAway: 260,
    burst: 3,
    burstGap: 0.16,
    cooldown: 1.2,
    bulletSpeed: 680,
    bulletRange: 700,
    damage: 9,
    spread: 0.05,
    score: 400,
  },
};

export const MAX_LIVING_ENEMIES = 8;
export const MIN_SPAWN_DISTANCE = 420;

export function enemyHp(type: EnemyType, level: LevelDef): number {
  return Math.round(ENEMIES[type].baseHp * level.hpMult);
}

export function enemyDamage(type: EnemyType, level: LevelDef): number {
  return ENEMIES[type].damage * level.damageMult;
}
