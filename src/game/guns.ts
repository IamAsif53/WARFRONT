// The six guns. Values come straight from the design table.

import type { GunDef, GunSlot } from "./types";

export const GUNS: GunDef[] = [
  {
    slot: 1,
    name: "Pistol",
    feel: "Precise starter",
    unlockedAfter: 0,
    damage: 18,
    pellets: 1,
    coneDeg: 0,
    auto: false,
    shotsPerSec: 4,
    magazine: 12,
    reloadSec: 0.9,
    range: 520,
    recoil: 2,
    bulletSpeed: 1500,
    pierce: 0,
    tracer: "#FFE08A",
  },
  {
    slot: 2,
    name: "SMG",
    feel: "Close spray",
    unlockedAfter: 1,
    damage: 11,
    pellets: 1,
    coneDeg: 5,
    auto: true,
    shotsPerSec: 12,
    magazine: 30,
    reloadSec: 1.3,
    range: 420,
    recoil: 2,
    bulletSpeed: 1400,
    pierce: 0,
    tracer: "#FFD27A",
  },
  {
    slot: 3,
    name: "Shotgun",
    feel: "Wide cone",
    unlockedAfter: 2,
    damage: 9,
    pellets: 6,
    coneDeg: 18,
    auto: false,
    shotsPerSec: 1.1,
    magazine: 6,
    reloadSec: 1.6,
    range: 260,
    recoil: 6,
    bulletSpeed: 1300,
    pierce: 0,
    tracer: "#FFC24A",
  },
  {
    slot: 4,
    name: "AK-47",
    feel: "Main rifle",
    unlockedAfter: 3,
    damage: 22,
    pellets: 1,
    coneDeg: 3,
    auto: true,
    shotsPerSec: 8,
    magazine: 30,
    reloadSec: 1.5,
    range: 640,
    recoil: 3,
    bulletSpeed: 1700,
    pierce: 0,
    tracer: "#FFB347",
  },
  {
    slot: 5,
    name: "Marksman",
    feel: "Long shot",
    unlockedAfter: 4,
    damage: 55,
    pellets: 1,
    coneDeg: 0,
    auto: false,
    shotsPerSec: 1.4,
    magazine: 8,
    reloadSec: 1.7,
    range: 900,
    recoil: 5,
    bulletSpeed: 2200,
    pierce: 0,
    tracer: "#FFF4C2",
  },
  {
    slot: 6,
    name: "Plasma Rifle",
    feel: "Glowing bolt, pierces one enemy",
    unlockedAfter: 5,
    damage: 34,
    pellets: 1,
    coneDeg: 0,
    auto: true,
    shotsPerSec: 6,
    magazine: 24,
    reloadSec: 1.4,
    range: 700,
    recoil: 3,
    bulletSpeed: 1150,
    pierce: 1,
    tracer: "#4AF2FF",
  },
];

export function gunOf(slot: GunSlot): GunDef {
  const g = GUNS[slot - 1];
  if (!g) throw new Error(`no gun in slot ${slot}`);
  return g;
}

/** How many guns exist for a save that has cleared N campaign levels. */
export function unlockedCount(cleared: number): number {
  return Math.max(1, Math.min(GUNS.length, cleared + 1));
}

export function isUnlocked(slot: GunSlot, cleared: number): boolean {
  return slot >= 1 && slot <= unlockedCount(cleared);
}

/** The gun a campaign level hands you at its start, if any. */
export function gunUnlockedByLevel(level: number): GunSlot | null {
  if (level < 1 || level > 5) return null;
  return (level + 1) as GunSlot;
}
