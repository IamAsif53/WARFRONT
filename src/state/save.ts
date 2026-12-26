// Save data for WARFRONT. Stored under warfront.v1 in localStorage; a save
// written by the previous IRON LINE build is migrated forward on first read.

import type { SaveV1, Settings } from "../sim/types";

export const STORAGE_KEY = "warfront.v1";
/** Key the retired IRON LINE build wrote to. Never deleted, only read once. */
export const LEGACY_STORAGE_KEY = "ironline.v1";
export const SAVE_VERSION = 1;
export const MAX_LEVEL = 6;

export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, invertY: false, volume: 0.8 };

export function defaultSave(): SaveV1 {
  return { version: 1, cleared: 0, muted: false, bestScore: 0, trainingDone: false, settings: { ...DEFAULT_SETTINGS } };
}

function validSettings(v: unknown): v is Settings {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s.sensitivity === "number" &&
    Number.isFinite(s.sensitivity) &&
    typeof s.invertY === "boolean" &&
    typeof s.volume === "number" &&
    Number.isFinite(s.volume)
  );
}

function validSave(v: unknown): v is SaveV1 {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  return (
    p.version === SAVE_VERSION &&
    typeof p.cleared === "number" &&
    Number.isFinite(p.cleared) &&
    typeof p.muted === "boolean" &&
    typeof p.bestScore === "number" &&
    Number.isFinite(p.bestScore) &&
    typeof p.trainingDone === "boolean"
  );
}

export function parseSave(raw: string | null): SaveV1 {
  if (!raw) return defaultSave();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!validSave(parsed)) return defaultSave();
    const settings = validSettings(parsed.settings) ? parsed.settings : DEFAULT_SETTINGS;
    return {
      version: 1,
      cleared: Math.max(0, Math.min(MAX_LEVEL, Math.floor(parsed.cleared))),
      muted: parsed.muted,
      bestScore: Math.max(0, Math.floor(parsed.bestScore)),
      trainingDone: parsed.trainingDone,
      settings: {
        sensitivity: Math.max(0.2, Math.min(2.5, settings.sensitivity)),
        invertY: settings.invertY,
        volume: Math.max(0, Math.min(1, settings.volume)),
      },
    };
  } catch {
    return defaultSave();
  }
}

/**
 * Pick the raw save to read. A WARFRONT save always wins; when none exists
 * yet, the legacy IRON LINE save is adopted verbatim so unlocks, best score
 * and settings survive the rebrand.
 */
export function resolveSaveRaw(current: string | null, legacy: string | null): string | null {
  if (current !== null) return current;
  return legacy;
}

export function loadSave(): SaveV1 {
  try {
    const store = window.localStorage;
    const current = store.getItem(STORAGE_KEY);
    const raw = resolveSaveRaw(current, current === null ? store.getItem(LEGACY_STORAGE_KEY) : null);
    if (current === null && raw !== null) store.setItem(STORAGE_KEY, raw);
    return parseSave(raw);
  } catch {
    return defaultSave();
  }
}

export function persistSave(save: SaveV1): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Private mode or quota: the game still runs, it just will not remember.
  }
}

/**
 * Every campaign level is open from the start, so a player can jump straight to
 * any map. `cleared` is kept only for the CLEARED badge and best scores.
 */
export function levelUnlocked(level: number, cleared: number): boolean {
  void cleared;
  return level >= 1 && level <= MAX_LEVEL;
}
