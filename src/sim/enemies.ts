// Enemy roster. Numbers are tuned so level 1 is winnable with the pistol.

import type { EnemyType, LevelDef } from "./types";

export interface EnemyDef {
  type: EnemyType;
  label: string;
  baseHp: number;
  speed: number;
  /** Preferred distance to the player in metres. */
  keepAway: number;
  burst: number;
  /** Seconds between shots inside a burst. */
  burstGap: number;
  /** Seconds between bursts. */
  cooldown: number;
  bulletSpeed: number;
  bulletRange: number;
  damage: number;
  spread: number;
  score: number;
}

export const ENEMIES: Record<EnemyType, EnemyDef> = {
  rifleman: {
    type: "rifleman",
    label: "Rifleman",
    baseHp: 40,
    speed: 3.4,
    keepAway: 14,
    burst: 3,
    burstGap: 0.2,
    cooldown: 1.9,
    bulletSpeed: 70,
    bulletRange: 60,
    damage: 7,
    spread: 0.03,
    score: 100,
  },
  rusher: {
    type: "rusher",
    label: "Rusher",
    baseHp: 28,
    speed: 5.4,
    keepAway: 6,
    burst: 4,
    burstGap: 0.11,
    cooldown: 1.2,
    bulletSpeed: 64,
    bulletRange: 30,
    damage: 5,
    spread: 0.06,
    score: 130,
  },
  heavy: {
    type: "heavy",
    label: "Heavy",
    baseHp: 90,
    speed: 2.3,
    keepAway: 8,
    burst: 1,
    burstGap: 0.2,
    cooldown: 1.9,
    bulletSpeed: 60,
    bulletRange: 24,
    damage: 16,
    spread: 0.09,
    score: 220,
  },
  captain: {
    type: "captain",
    label: "Captain",
    baseHp: 140,
    speed: 3.1,
    keepAway: 18,
    burst: 3,
    burstGap: 0.15,
    cooldown: 1.5,
    bulletSpeed: 80,
    bulletRange: 70,
    damage: 9,
    spread: 0.02,
    score: 400,
  },
};

export const MAX_LIVING_ENEMIES = 8;
export const MIN_SPAWN_DISTANCE = 16;

export function enemyHp(type: EnemyType, level: LevelDef): number {
  return Math.round(ENEMIES[type].baseHp * level.hpMult);
}

export function enemyDamage(type: EnemyType, level: LevelDef): number {
  return ENEMIES[type].damage * level.damageMult;
}
