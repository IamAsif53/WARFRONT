// The 3D simulation, exercised headless. No DOM, no Three.js: every test
// drives World.step with plain input frames and asserts on world state.

import { describe, expect, it } from "vitest";
import { GUNS, gunOf, isUnlocked, unlockedCount } from "../src/sim/guns";
import { ENEMIES, MAX_LIVING_ENEMIES, MIN_SPAWN_DISTANCE, enemyDamage, enemyHp } from "../src/sim/enemies";
import { CAMPAIGN_LEVELS, CHAOS_LEVEL, TRAINING_LEVEL, getLevel } from "../src/sim/levels";
import { forwardFrom, rayAABB, segmentClear } from "../src/sim/math";
import {
  LEGACY_STORAGE_KEY,
  STORAGE_KEY,
  defaultSave,
  levelUnlocked,
  parseSave,
  resolveSaveRaw,
} from "../src/state/save";
import {
  BARREL_FUSE,
  C4_PANIC,
  COMBO_BONUS,
  COMBO_WINDOW,
  FRAG_FUSE,
  FRAG_RADIUS,
  KICK_STAMINA,
  PUNCH_DAMAGE,
  UPPERCUT_DAMAGE_MAX,
  UPPERCUT_DAMAGE_MIN,
  WALK_SPEED,
  BOMB_RADIUS,
  World,
  emptyInput,
} from "../src/sim/world";
import type { InputFrame, LevelDef, Prop } from "../src/sim/types";

const DT = 1 / 60;

function run(world: World, frames: number, input: Partial<InputFrame> = {}): void {
  for (let i = 0; i < frames; i++) world.step(DT, { ...emptyInput(), ...input });
}

/** Advance past the title card so the world is actually playing. */
function playing(world: World): World {
  world.phase = "playing";
  return world;
}

/** A bare open field so movement tests are not affected by level props. */
function openField(extra: Prop[] = []): LevelDef {
  return {
    ...getLevel(1),
    props: extra,
    fires: [],
    barrels: [],
    gates: [{ x: 0, z: -18 }],
    playerStart: { x: 0, z: 0, yaw: 0 },
    waves: [{ groups: [{ type: "rifleman", count: 1 }] }],
  };
}

function prop(kind: Prop["kind"], x0: number, z0: number, x1: number, z1: number, y0: number, y1: number): Prop {
  return { kind, box: { x0, y0, z0, x1, y1, z1 } };
}

describe("movement", () => {
  it("walks at the walk speed and not faster", () => {
    const w = playing(new World(openField(), 0));
    run(w, 60, { right: true });
    // Yaw 0 looks down -Z, so +X (right) is to the east.
    expect(w.player.x).toBeGreaterThan(WALK_SPEED * 0.9);
    expect(w.player.x).toBeLessThanOrEqual(WALK_SPEED * 1.05);
  });

  it("diagonal travel covers the same distance as straight travel", () => {
    const straight = playing(new World(openField(), 0));
    run(straight, 60, { right: true });
    const straightDist = Math.hypot(straight.player.x, straight.player.z);

    const diag = playing(new World(openField(), 0));
    run(diag, 60, { right: true, back: true });
    const diagDist = Math.hypot(diag.player.x, diag.player.z);

    expect(Math.abs(diagDist - straightDist)).toBeLessThan(0.15);
  });

  it("moves in all four directions", () => {
    const w = playing(new World(openField(), 0));
    run(w, 20, { forward: true });
    expect(w.player.z).toBeLessThan(-1);
    run(w, 40, { back: true });
    expect(w.player.z).toBeGreaterThan(-1);
    run(w, 20, { left: true });
    expect(w.player.x).toBeLessThan(-0.5);
    run(w, 40, { right: true });
    expect(w.player.x).toBeGreaterThan(-0.5);
  });

  it("slides along a wall instead of sticking", () => {
    // A wall across the path ahead; pushing diagonally must still slide along X.
    const wall = prop("wall", -6, -4, 6, -3, 0, 3);
    const w = playing(new World(openField([wall]), 0));
    run(w, 60, { forward: true, right: true });
    expect(w.player.x).toBeGreaterThan(2);
    expect(w.player.z).toBeGreaterThan(-3);
  });

  it("stops cleanly when input is released", () => {
    const w = playing(new World(openField(), 0));
    run(w, 30, { left: true });
    expect(Math.abs(w.player.vx)).toBeGreaterThan(0);
    run(w, 20);
    expect(w.player.vx).toBe(0);
    expect(w.player.vz).toBe(0);
  });

  it("sprint drains in 2.5 seconds and recharges in 2 seconds", () => {
    const w = playing(new World(openField(), 0));
    // Sprint only engages while moving forward.
    run(w, 150, { forward: true, sprint: true });
    expect(w.player.stamina).toBeLessThan(0.05);
    const s0 = w.player.stamina;
    run(w, 60, { forward: true });
    expect(w.player.stamina - s0).toBeCloseTo(0.5, 1);
    run(w, 60, { forward: true });
    expect(w.player.stamina).toBeCloseTo(1, 2);
  });

  it("jumps, leaves the ground, and lands again", () => {
    const w = playing(new World(openField(), 0));
    let peak = 0;
    for (let i = 0; i < 90; i++) {
      w.step(DT, { ...emptyInput(), jump: i === 0 });
      peak = Math.max(peak, w.player.y);
    }
    expect(peak).toBeGreaterThan(0.8);
    expect(peak).toBeLessThan(1.6);
    expect(w.player.y).toBe(0);
    expect(w.player.onGround).toBe(true);
  });

  it("crouching lowers the eye and raises it again on release", () => {
    const w = playing(new World(openField(), 0));
    const standing = w.eye().y;
    run(w, 40, { crouch: true });
    expect(w.eye().y).toBeLessThan(standing - 0.4);
    run(w, 40);
    expect(w.eye().y).toBeCloseTo(standing, 2);
  });

  it("mantles a low crate on a jump but not a tall wall", () => {
    const crate = prop("crate", -1, -4, 1, -2, 0, 1.1);
    const w = playing(new World(openField([crate]), 0));
    // Jump once on the first frame; holding the key would hop again on landing.
    // 40 frames is 2.1 m of travel: over the crate, but not off its far side.
    run(w, 1, { forward: true, jump: true });
    run(w, 39, { forward: true });
    expect(w.player.z).toBeGreaterThan(-4);
    expect(w.player.y).toBeCloseTo(1.1, 2);
    expect(w.player.onGround).toBe(true);

    const tall = prop("wall", -6, -4, 6, -3, 0, 4);
    const w2 = playing(new World(openField([tall]), 0));
    run(w2, 1, { forward: true, jump: true });
    run(w2, 89, { forward: true });
    expect(w2.player.y).toBe(0);
    expect(w2.player.z).toBeGreaterThan(-3);
  });

  it("walks up a ramp onto a raised platform", () => {
    const platform = prop("platform", -3, -10, 3, -4, 0, 1.4);
    const ramp: Prop = { kind: "ramp", box: { x0: -3, y0: 0, z0: -4, x1: 3, y1: 1.4, z1: 1 }, ramp: true };
    const w = playing(new World(openField([platform, ramp]), 0));
    // Long enough to climb the 5 m ramp and stop on the platform, short enough
    // not to walk off its far edge.
    run(w, 110, { forward: true });
    expect(w.player.z).toBeLessThan(-4);
    expect(w.player.z).toBeGreaterThan(-10);
    expect(w.player.y).toBeCloseTo(1.4, 2);
    expect(w.player.onGround).toBe(true);
  });

  it("no level spawns the player inside a prop or a fire", () => {
    for (const lv of [...CAMPAIGN_LEVELS, TRAINING_LEVEL]) {
      const { x, z } = lv.playerStart;
      for (const p of lv.props) {
        const b = p.box;
        const inside = x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5;
        expect(inside, `${lv.name} start vs ${p.kind}`).toBe(false);
      }
      for (const f of lv.fires) {
        expect(Math.hypot(x - f.x, z - f.z), `${lv.name} fire`).toBeGreaterThan(f.r + 2);
      }
    }
  });

  it("no helipad is painted under a prop footprint", () => {
    for (const lv of [...CAMPAIGN_LEVELS, TRAINING_LEVEL]) {
      const pad = lv.ground.helipad;
      if (!pad) continue;
      for (const prop of lv.props) {
        const b = prop.box;
        // Nearest point of the prop footprint to the pad centre.
        const nx = Math.max(b.x0, Math.min(pad.x, b.x1));
        const nz = Math.max(b.z0, Math.min(pad.z, b.z1));
        const gap = Math.hypot(pad.x - nx, pad.z - nz) - pad.r;
        expect(gap, `${lv.name} helipad vs ${prop.kind}`).toBeGreaterThan(0);
      }
    }
  });

  it("every level carries its own stencil and none repeat", () => {
    const stencils = [...CAMPAIGN_LEVELS, TRAINING_LEVEL].map((lv) => lv.ground.stencil);
    for (const s of stencils) expect(s, "missing stencil").toBeTruthy();
    expect(new Set(stencils).size).toBe(stencils.length);
  });
});

describe("ballistics", () => {
  it("bullets travel along the camera direction", () => {
    const w = playing(new World(openField(), 0));
    run(w, 1, { fire: true });
    const b = w.bullets[0];
    expect(b).toBeTruthy();
    const dir = forwardFrom(w.player.yaw, w.player.pitch);
    const dot = (b!.vx * dir.x + b!.vy * dir.y + b!.vz * dir.z) / Math.hypot(b!.vx, b!.vy, b!.vz);
    expect(dot).toBeGreaterThan(0.999);
  });

  it("solid cover stops a bullet", () => {
    const wall = prop("wall", -6, -6, 6, -5, 0, 3);
    const w = playing(new World(openField([wall]), 0));
    run(w, 1, { fire: true });
    const before = w.bullets[0]!.z;
    expect(before).toBeGreaterThan(-5);
    run(w, 30);
    expect(w.bullets.some((b) => b.alive)).toBe(false);
  });

  it("damage is applied exactly, and a headshot kill is scored as one", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("rifleman", { x: 0, z: -10 });
    expect(e).toBeTruthy();
    const gun = gunOf(1);
    const hp = e!.hp;
    w.damageEnemy(e!, gun.damage, e!.x, 1.0, e!.z, false, true);
    expect(hp - e!.hp).toBeCloseTo(gun.damage, 5);

    const score = w.score;
    w.damageEnemy(e!, 999, e!.x, 1.6, e!.z, true, true);
    expect(e!.alive).toBe(false);
    expect(w.headshots).toBe(1);
    expect(w.score - score).toBe(ENEMIES.rifleman.score + 50);
  });

  it("a bullet to the head from the camera deals the headshot multiple", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("rifleman", { x: 0, z: -10 });
    expect(e).toBeTruthy();
    // The eye sits at head height, so looking level aims at the head.
    const eye = w.eye();
    w.player.pitch = Math.atan2(1.62 - eye.y, 10);
    w.events.length = 0;
    run(w, 1, { fire: true });
    run(w, 20);
    const hit = w.events.find((ev) => ev.type === "enemyHit");
    expect(hit).toBeTruthy();
    expect(hit && hit.type === "enemyHit" ? hit.headshot : false).toBe(true);
    expect(e!.maxHp - e!.hp).toBeCloseTo(gunOf(1).damage * gunOf(1).headshotMult, 5);
  });

  it("the shotgun fires eight pellets inside its cone", () => {
    const w = playing(new World(openField(), 5));
    run(w, 1, { selectSlot: 3 });
    run(w, 30);
    run(w, 1, { fire: true });
    expect(w.bullets.length).toBe(8);
    const dir = forwardFrom(w.player.yaw, w.player.pitch);
    for (const b of w.bullets) {
      const d = Math.hypot(b.vx, b.vy, b.vz);
      const dot = (b.vx * dir.x + b.vy * dir.y + b.vz * dir.z) / d;
      expect(Math.acos(Math.min(1, dot))).toBeLessThanOrEqual(gunOf(3).coneRad + 0.01);
    }
  });

  it("the plasma bolt pierces exactly one enemy", () => {
    const w = playing(new World(openField(), 5));
    run(w, 1, { selectSlot: 6 });
    run(w, 30);
    const a = w.spawnEnemy("rifleman", { x: 0, z: -8 });
    const b = w.spawnEnemy("rifleman", { x: 0, z: -12 });
    const c = w.spawnEnemy("rifleman", { x: 0, z: -16 });
    expect(a && b && c).toBeTruthy();
    w.player.pitch = 0;
    run(w, 1, { fire: true });
    run(w, 60);
    expect(a!.hp).toBeLessThan(a!.maxHp);
    expect(b!.hp).toBeLessThan(b!.maxHp);
    expect(c!.hp).toBe(c!.maxHp);
  });

  it("there is no manual reload, and an empty magazine reloads by itself", () => {
    const w = playing(new World(openField(), 0));
    run(w, 1, { fire: true });
    expect(w.ammo[0]).toBe(11);
    // No input frame carries a reload request any more, so nothing the player
    // does can start a reload while rounds remain.
    run(w, 30);
    expect(w.reloading).toBe(0);
    expect(w.ammo[0]).toBe(11);
    w.ammo[0] = 1;
    run(w, 1, { fire: true });
    expect(w.ammo[0]).toBe(0);
    expect(w.reloading).toBeGreaterThan(0);
    run(w, 120);
    expect(w.ammo[0]).toBe(12);
  });

  it("ads tightens the spread and narrows the field of view", () => {
    const w = playing(new World(openField(), 0));
    run(w, 30);
    const hip = w.spreadNow();
    run(w, 30, { ads: true });
    expect(w.ads).toBeCloseTo(1, 2);
    expect(w.spreadNow()).toBeLessThan(hip * 0.5);
    expect(gunOf(1).adsFov).toBeLessThan(70);
  });
});

describe("line of sight", () => {
  it("a wall blocks sight and open ground does not", () => {
    const wall = prop("wall", -6, -6, 6, -5, 0, 3);
    const w = new World(openField([wall]), 0);
    expect(w.canSee({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: -10 })).toBe(false);
    expect(w.canSee({ x: 10, y: 1.6, z: 0 }, { x: 10, y: 1.6, z: -10 })).toBe(true);
  });

  it("low cover blocks a crouched player but not a standing one", () => {
    const cover = prop("barrier", -3, -6, 3, -5, 0, 1.0);
    const w = new World(openField([cover]), 0);
    // Standing eyes at 1.7 clear a 1.0 m barrier; crouched eyes at 1.1 do not.
    expect(w.canSee({ x: 0, y: 1.7, z: -5.4 }, { x: 0, y: 1.6, z: -10 })).toBe(true);
    expect(w.canSee({ x: 0, y: 1.0, z: -5.4 }, { x: 0, y: 1.6, z: -10 })).toBe(false);
  });

  it("segmentClear agrees with rayAABB", () => {
    const box = { x0: -1, y0: 0, z0: -6, x1: 1, y1: 3, z1: -5 };
    expect(rayAABB({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, box, 20)).toBeCloseTo(5, 5);
    expect(segmentClear({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: -10 }, [box])).toBe(false);
    expect(segmentClear({ x: 5, y: 1, z: 0 }, { x: 5, y: 1, z: -10 }, [box])).toBe(true);
  });
});

describe("arsenal", () => {
  it("every gun is available from the first moment of any level", () => {
    for (let cleared = 0; cleared <= 6; cleared++) {
      expect(unlockedCount(cleared)).toBe(6);
      for (let slot = 1; slot <= 6; slot++) {
        expect(isUnlocked(slot as 1 | 2 | 3 | 4 | 5 | 6, cleared)).toBe(true);
      }
    }
    expect(playing(new World(openField(), 0)).unlocked).toBe(6);
    expect(playing(new World(getLevel(1), 0)).unlocked).toBe(6);
    expect(playing(new World(TRAINING_LEVEL, 0)).unlocked).toBe(6);
  });

  it("ships the six named guns in slot order", () => {
    expect(GUNS.map((g) => g.name)).toEqual(["Pistol", "SMG", "Shotgun", "AK-47", "Marksman", "Plasma Rifle"]);
    expect(GUNS.map((g) => g.slot)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("any gun can be selected and fired immediately on level 1", () => {
    for (const slot of [1, 2, 3, 4, 5, 6] as const) {
      const w = playing(new World(openField(), 0));
      run(w, 1, { selectSlot: slot });
      expect(w.slot).toBe(slot);
      run(w, 30);
      run(w, 1, { fire: true });
      expect(w.shots).toBe(1);
    }
  });

  it("cycling visits all six guns and returns to the start", () => {
    const w = playing(new World(openField(), 0));
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      run(w, 1, { cycle: 1 });
      seen.push(w.slot);
    }
    expect(seen).toEqual([2, 3, 4, 5, 6, 1]);
    run(w, 1, { cycle: -1 });
    expect(w.slot).toBe(6);
  });
});

describe("enemy scaling", () => {
  it("matches the level multiplier table", () => {
    const expected = [1.0, 1.25, 1.5, 1.8, 2.15, 2.5];
    expect(CAMPAIGN_LEVELS).toHaveLength(expected.length);
    CAMPAIGN_LEVELS.forEach((lv, i) => {
      expect(lv.hpMult).toBe(expected[i]);
      expect(enemyHp("rifleman", lv)).toBe(Math.round(ENEMIES.rifleman.baseHp * (expected[i] ?? 0)));
    });
  });

  it("rises every level for every enemy type", () => {
    for (const type of ["rifleman", "rusher", "heavy", "captain"] as const) {
      for (let i = 1; i < CAMPAIGN_LEVELS.length; i++) {
        const prev = CAMPAIGN_LEVELS[i - 1]!;
        const cur = CAMPAIGN_LEVELS[i]!;
        expect(enemyHp(type, cur)).toBeGreaterThan(enemyHp(type, prev));
      }
    }
  });

  it("the training ground uses the 0.8 multiplier", () => {
    expect(TRAINING_LEVEL.hpMult).toBe(0.8);
    expect(enemyHp("rifleman", TRAINING_LEVEL)).toBe(Math.round(ENEMIES.rifleman.baseHp * 0.8));
  });

  it("enemy damage rises slowly with level", () => {
    expect(enemyDamage("rifleman", getLevel(1))).toBeCloseTo(ENEMIES.rifleman.damage, 5);
    expect(enemyDamage("rifleman", getLevel(6))).toBeCloseTo(ENEMIES.rifleman.damage * 1.4, 5);
  });

  it("enemies spawn with the scaled hp", () => {
    const w = playing(new World(getLevel(3), 2));
    const e = w.spawnEnemy("heavy", { x: 0, z: -10 });
    expect(e?.maxHp).toBe(Math.round(ENEMIES.heavy.baseHp * 1.5));
  });

  it("all four archetypes are present with distinct silhouettes", () => {
    expect(Object.keys(ENEMIES).sort()).toEqual(["captain", "heavy", "rifleman", "rusher"]);
    const hp = Object.values(ENEMIES).map((e) => e.baseHp);
    expect(new Set(hp).size).toBe(4);
  });
});

describe("waves", () => {
  it("advances through every wave and clears the level", () => {
    const level = openField();
    level.waves = [{ groups: [{ type: "rifleman", count: 1 }] }, { groups: [{ type: "rifleman", count: 2 }] }];
    const w = playing(new World(level, 0));
    run(w, 60);
    expect(w.wave).toBe(1);

    const wavesSeen = new Set<number>();
    for (let i = 0; i < 2400 && w.phase === "playing"; i++) {
      wavesSeen.add(w.wave);
      for (const e of w.enemies) if (e.alive) w.damageEnemy(e, 9999, e.x, 1, e.z, false, true);
      run(w, 1);
    }
    expect([...wavesSeen].sort()).toEqual([1, 2]);
    expect(w.phase).toBe("victory");
  });

  it("level 1 has exactly the wave plan 1, 2, 3 riflemen", () => {
    const lv = getLevel(1);
    expect(lv.waves.map((w) => w.groups[0]?.count)).toEqual([1, 2, 3]);
    expect(lv.waves.every((w) => w.groups.every((g) => g.type === "rifleman"))).toBe(true);
  });

  it("never has more than eight living enemies", () => {
    const w = playing(new World(getLevel(5), 4));
    for (let i = 0; i < 900; i++) {
      w.step(DT, emptyInput());
      expect(w.livingEnemies).toBeLessThanOrEqual(MAX_LIVING_ENEMIES);
    }
  });

  it("enemies never spawn closer than the minimum distance", () => {
    for (const lv of CAMPAIGN_LEVELS) {
      const w = playing(new World(lv, 0));
      for (let i = 0; i < 400; i++) {
        w.step(DT, emptyInput());
        if (w.time > 1) break;
        for (const e of w.enemies) {
          if (!e.alive) continue;
          const d = Math.hypot(e.x - w.player.x, e.z - w.player.z);
          expect(d).toBeGreaterThanOrEqual(MIN_SPAWN_DISTANCE - 0.05);
        }
      }
    }
  });

  it("every campaign level can reach victory when its enemies are all removed", () => {
    for (const lv of CAMPAIGN_LEVELS) {
      const w = playing(new World(lv, 5));
      for (let i = 0; i < 6000 && w.phase === "playing"; i++) {
        for (const e of w.enemies) if (e.alive) w.damageEnemy(e, 9999, e.x, 1, e.z, false, true);
        run(w, 1);
      }
      expect(w.phase, lv.name).toBe("victory");
    }
  });
});

describe("enemy ai", () => {
  it("an enemy never shoots through a wall", () => {
    const wall = prop("wall", -8, -6, 8, -5, 0, 4);
    const w = playing(new World(openField([wall]), 0));
    const e = w.spawnEnemy("rifleman", { x: 0, z: -12 });
    expect(e).toBeTruthy();
    let blockedFrames = 0;
    for (let i = 0; i < 900; i++) {
      w.events.length = 0;
      const hp = w.player.hp;
      const sees = w.canSee({ x: e!.x, y: e!.y + 1.4, z: e!.z }, w.eye());
      if (!sees) blockedFrames++;
      w.step(DT, emptyInput());
      // No line of sight means no shot and no damage on that step.
      if (!sees) {
        expect(w.events.some((ev) => ev.type === "enemyShot")).toBe(false);
        expect(w.player.hp).toBe(hp);
      }
    }
    // The soldier must have spent real time behind the wall for this to mean
    // anything, and must eventually have walked around it to fight.
    expect(blockedFrames).toBeGreaterThan(30);
    expect(w.player.hp).toBeLessThan(100);
  });

  it("a hurt enemy takes cover, then comes back out to fight", () => {
    const w = playing(new World(openField([prop("crate", -3, -12, -1, -10, 0, 2)]), 0));
    const e = w.spawnEnemy("rifleman", { x: 0, z: -14 });
    expect(e).toBeTruthy();
    w.damageEnemy(e!, 30, e!.x, 1, e!.z, false, true);
    let covered = false;
    let left = false;
    for (let i = 0; i < 900; i++) {
      w.step(DT, emptyInput());
      if (e!.state === "cover") covered = true;
      else if (covered) left = true;
    }
    expect(covered).toBe(true);
    expect(left).toBe(true);
  });

  it("an enemy telegraphs before it fires", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("rifleman", { x: 0, z: -10 });
    expect(e).toBeTruthy();
    let sawTelegraph = false;
    let sawEnemyShot = false;
    for (let i = 0; i < 600; i++) {
      w.step(DT, emptyInput());
      if (e!.telegraph > 0) sawTelegraph = true;
      if (w.events.some((ev) => ev.type === "enemyShot")) sawEnemyShot = true;
      if (sawEnemyShot) break;
    }
    expect(sawTelegraph).toBe(true);
    expect(sawEnemyShot).toBe(true);
  });

  it("enemies path around solid props instead of walking through them", () => {
    const wall = prop("wall", -10, -8, 10, -7, 0, 4);
    const w = playing(new World(openField([wall]), 0));
    const e = w.spawnEnemy("rifleman", { x: 0, z: -14 });
    expect(e).toBeTruthy();
    for (let i = 0; i < 600; i++) {
      w.step(DT, emptyInput());
      const b = wall.box;
      const inside = e!.x > b.x0 && e!.x < b.x1 && e!.z > b.z0 && e!.z < b.z1;
      expect(inside).toBe(false);
    }
  });
});

describe("melee", () => {
  it("selects fists on slot 0 and never fires a gun with them", () => {
    const w = playing(new World(openField(), 0));
    run(w, 1, { selectSlot: 0 });
    expect(w.fists).toBe(true);
    const shots = w.shots;
    run(w, 10, { fire: true });
    expect(w.shots).toBe(shots);
    expect(w.bullets).toHaveLength(0);
  });

  it("a jab damages a soldier in front of the player and staggers it", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("rifleman", { x: 0, z: -2 });
    expect(e).toBeTruthy();
    run(w, 1, { selectSlot: 0 });
    run(w, 1, { fire: true });
    expect(e!.maxHp - e!.hp).toBe(PUNCH_DAMAGE);
    expect(e!.stagger).toBeGreaterThan(0);
    expect(e!.helmet).toBe(true);
  });

  it("a jab misses a soldier outside the forward arc", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("rifleman", { x: 2, z: 0 });
    expect(e).toBeTruthy();
    run(w, 1, { selectSlot: 0 });
    run(w, 1, { fire: true });
    expect(e!.hp).toBe(e!.maxHp);
  });

  it("a charged uppercut scales damage and launches the target", () => {
    const short = playing(new World(openField(), 0));
    const shortTarget = short.spawnEnemy("heavy", { x: 0, z: -2 })!;
    shortTarget.stagger = 10;
    run(short, 1, { selectSlot: 0 });
    run(short, 6, { ads: true });
    run(short, 1);

    const full = playing(new World(openField(), 0));
    const fullTarget = full.spawnEnemy("heavy", { x: 0, z: -2 })!;
    fullTarget.stagger = 10;
    run(full, 1, { selectSlot: 0 });
    run(full, 60, { ads: true });
    run(full, 1);

    const shortDamage = shortTarget.maxHp - shortTarget.hp;
    const fullDamage = fullTarget.maxHp - fullTarget.hp;
    expect(shortDamage).toBeGreaterThanOrEqual(UPPERCUT_DAMAGE_MIN);
    expect(fullDamage).toBeGreaterThan(shortDamage);
    expect(fullDamage).toBeLessThanOrEqual(UPPERCUT_DAMAGE_MAX);
    expect(fullTarget.launched).toBe(true);
    expect(fullTarget.vy).toBeGreaterThan(0);
    expect(fullTarget.helmet).toBe(false);
  });

  it("the quick-kick costs stamina, works with a gun, and launches", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("rifleman", { x: 0, z: -2.2 })!;
    const stamina = w.player.stamina;
    run(w, 1, { kickPressed: true });
    expect(w.player.stamina).toBeLessThan(stamina - KICK_STAMINA + 0.01);
    expect(w.fists).toBe(false);
    expect(e.launched).toBe(true);
    expect(e.helmet).toBe(false);
    expect(Math.hypot(e.vx, e.vz)).toBeGreaterThan(8);
    expect(w.events.some((ev) => ev.type === "melee" && ev.kind === "kick" && ev.hit)).toBe(true);
  });

  it("the quick-kick cannot be spammed without stamina", () => {
    const w = playing(new World(openField(), 0));
    w.player.stamina = 0.1;
    w.events.length = 0;
    run(w, 1, { kickPressed: true });
    expect(w.events.some((ev) => ev.type === "melee" && ev.kind === "kick")).toBe(false);
  });

  it("a kicked body bowls over the soldier it flies into", () => {
    const w = playing(new World(openField(), 0));
    const front = w.spawnEnemy("heavy", { x: 0, z: -2.2 })!;
    const behind = w.spawnEnemy("heavy", { x: 0, z: -3.1 })!;
    const behindHp = behind.hp;
    run(w, 1, { kickPressed: true });
    run(w, 30);
    expect(front.launched).toBe(true);
    expect(behind.hp).toBeLessThan(behindHp);
    expect(behind.launched).toBe(true);
    expect(w.events.some((ev) => ev.type === "style" && ev.label === "BOWLED OVER!")).toBe(true);
  });

  it("killing a soldier while it is airborne pays the AIRMAIL bonus once", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("rifleman", { x: 0, z: -2.2 })!;
    run(w, 1, { kickPressed: true });
    run(w, 12);
    expect(e.y).toBeGreaterThan(0.3);
    const before = w.score;
    w.damageEnemy(e, 9999, e.x, e.y + 1, e.z, false, true);
    expect(w.score - before).toBeGreaterThanOrEqual(200);
    expect(w.events.filter((ev) => ev.type === "style" && ev.label === "AIRMAIL!")).toHaveLength(1);
    w.damageEnemy(e, 9999, e.x, e.y + 1, e.z, false, true);
    expect(w.events.filter((ev) => ev.type === "style" && ev.label === "AIRMAIL!")).toHaveLength(1);
  });

  it("a launched body lands and stops flying", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("rifleman", { x: 0, z: -2.2 })!;
    run(w, 1, { kickPressed: true });
    run(w, 180);
    expect(e.launched).toBe(false);
    expect(e.y).toBe(0);
    expect(e.vx).toBe(0);
    expect(e.vz).toBe(0);
  });

  it("a soldier at close quarters winds up before it swings", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("rusher", { x: 0, z: -1.8 })!;
    e.meleeCooldown = 0;
    let woundUp = false;
    let swung = false;
    for (let i = 0; i < 120 && !swung; i++) {
      // Pin the pair at brawl distance so the test observes the windup and the
      // swing rather than the rusher's pathing.
      e.x = 0;
      e.z = -1.8;
      w.player.invuln = 0;
      const hp = w.player.hp + w.player.armor;
      w.step(DT, emptyInput());
      if (e.meleeWindup > 0) woundUp = true;
      const swing = w.events.find((ev) => ev.type === "enemyMelee");
      if (swing) {
        swung = true;
        expect(woundUp).toBe(true);
        expect(swing.hit).toBe(true);
        expect(w.player.hp + w.player.armor).toBeLessThan(hp);
      }
    }
    expect(swung).toBe(true);
  });
});

describe("explosives", () => {
  it("holds a frag while cooking, throws it on release, and spends one", () => {
    const w = playing(new World(openField(), 0));
    const frags = w.frags;
    run(w, 30, { fragHeld: true });
    expect(w.fragCooking).toBeCloseTo(30 * DT, 3);
    expect(w.projectiles).toHaveLength(0);
    run(w, 1);
    expect(w.projectiles).toHaveLength(1);
    expect(w.projectiles[0]!.kind).toBe("frag");
    expect(w.frags).toBe(frags - 1);
    expect(w.fragCooking).toBe(0);
  });

  it("an overcooked frag detonates in the player's hand", () => {
    const w = playing(new World(openField(), 0));
    const hp = w.player.hp + w.player.armor;
    w.player.invuln = 0;
    run(w, Math.ceil(FRAG_FUSE / DT) + 2, { fragHeld: true });
    expect(w.projectiles).toHaveLength(0);
    expect(w.events.some((ev) => ev.type === "blast")).toBe(true);
    expect(w.player.hp + w.player.armor).toBeLessThan(hp);
  });

  it("a thrown frag bounces before it detonates", () => {
    const w = playing(new World(openField(), 0));
    w.player.pitch = -0.5;
    run(w, 1, { fragHeld: true });
    run(w, 1);
    const frag = w.projectiles[0]!;
    let bounced = false;
    for (let i = 0; i < 400 && w.projectiles.includes(frag); i++) {
      w.step(DT, emptyInput());
      if (frag.bounces > 0) bounced = true;
    }
    expect(bounced).toBe(true);
    expect(w.events.some((ev) => ev.type === "blast" && ev.radius === FRAG_RADIUS)).toBe(true);
  });

  it("blast damage falls off quadratically with distance", () => {
    const near = playing(new World(openField(), 0));
    const nearEnemy = near.spawnEnemy("heavy", { x: 0, z: -1 })!;
    near.blast(0, 0.6, 0, 6.5, 135, true);

    const far = playing(new World(openField(), 0));
    const farEnemy = far.spawnEnemy("heavy", { x: 0, z: -4 })!;
    far.blast(0, 0.6, 0, 6.5, 135, true);

    expect(nearEnemy.maxHp - nearEnemy.hp).toBeGreaterThan(farEnemy.maxHp - farEnemy.hp);
    // The blast centre is at 0.6 m and the body centre at 0.9 m, so the
    // distance is slightly more than the 4 m ground separation.
    const d = Math.hypot(4, 0.3);
    expect(farEnemy.maxHp - farEnemy.hp).toBeCloseTo(135 * (1 - d / 6.5) ** 2, 3);
  });

  it("the quick-kick sends an enemy frag back and awards the return", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("heavy", { x: 0, z: -9 })!;
    const frag = { ...w.projectiles[0], id: 99, kind: "frag" as const, x: 0, y: 0.3, z: -1.6, vx: 0, vy: 0, vz: 0, fuse: 3, fromPlayer: false, stuckTo: 0, placed: false, bounces: 0 };
    w.projectiles.push(frag);
    const before = w.score;
    run(w, 1, { kickPressed: true });
    expect(frag.fromPlayer).toBe(true);
    expect(Math.hypot(frag.vx, frag.vz)).toBeGreaterThan(20);
    expect(w.score - before).toBeGreaterThanOrEqual(250);
    void e;
  });

  it("sticky C4 attaches to an enemy, panics it, and detonates on the second press", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("heavy", { x: 0, z: -2.2 })!;
    e.stagger = 0;
    w.player.pitch = -0.05;
    run(w, 1, { c4Pressed: true });
    expect(w.c4).toBe(1);
    for (let i = 0; i < 120 && w.charges.length === 0; i++) w.step(DT, emptyInput());
    expect(w.charges).toHaveLength(1);
    expect(w.charges[0]!.stuckTo).toBe(e.id);
    expect(e.panic).toBeGreaterThanOrEqual(C4_PANIC - 0.1);
    expect(w.events.some((ev) => ev.type === "style" && ev.label === "STICKY SURPRISE!")).toBe(true);
    run(w, 1, { c4Pressed: true });
    expect(w.charges).toHaveLength(0);
    expect(w.projectiles).toHaveLength(0);
    expect(e.alive).toBe(false);
  });

  it("a C4 brick on open ground places exactly one charge", () => {
    const w = playing(new World(openField(), 0));
    w.player.pitch = -0.3;
    run(w, 1, { c4Pressed: true });
    expect(w.c4).toBe(1);
    run(w, 180);
    expect(w.charges).toHaveLength(1);
    expect(w.charges[0]!.stuckTo).toBe(0);
    run(w, 1, { c4Pressed: true });
    expect(w.charges).toHaveLength(0);
  });

  it("a panicked soldier runs toward an ally instead of standing still", () => {
    const w = playing(new World(openField(), 0));
    const carrier = w.spawnEnemy("rifleman", { x: 0, z: -6 })!;
    const ally = w.spawnEnemy("rifleman", { x: 8, z: -6 })!;
    ally.meleeCooldown = 99;
    carrier.meleeCooldown = 99;
    const before = Math.hypot(carrier.x - ally.x, carrier.z - ally.z);
    carrier.panic = C4_PANIC;
    run(w, 30);
    expect(Math.hypot(carrier.x - ally.x, carrier.z - ally.z)).toBeLessThan(before - 1);
    expect(carrier.telegraph).toBe(0);
  });

  it("a rifleman at mid range throws a telegraphed enemy frag", () => {
    const w = playing(new World(openField(), 0));
    const e = w.spawnEnemy("rifleman", { x: 0, z: -12 })!;
    e.grenadeCooldown = 0;
    let thrown = false;
    for (let i = 0; i < 180 && !thrown; i++) {
      w.step(DT, emptyInput());
      thrown = w.projectiles.some((p) => p.kind === "frag" && !p.fromPlayer);
    }
    expect(thrown).toBe(true);
    expect(w.events.some((ev) => ev.type === "enemyGrenade" && ev.enemyId === e.id)).toBe(true);
    expect(e.grenadeCooldown).toBeGreaterThan(0);
  });

  it("a damaged barrel lights a fuse, then explodes and chains its neighbour", () => {
    const w = playing(new World(openField(), 0));
    w.barrels = [
      { x: 6, z: 6, alive: true, fuse: 0, hp: 25 },
      { x: 9, z: 6, alive: true, fuse: 0, hp: 25 },
    ];
    w.damageBarrel(w.barrels[0]!, 25);
    expect(w.barrels[0]!.alive).toBe(true);
    expect(w.barrels[0]!.fuse).toBe(BARREL_FUSE);
    run(w, Math.ceil(BARREL_FUSE / DT) + 2);
    expect(w.barrels[0]!.alive).toBe(false);
    // The neighbour is lit by the first blast and goes off after its own fuse.
    run(w, Math.ceil(BARREL_FUSE / DT) + 2);
    expect(w.barrels[1]!.alive).toBe(false);
    expect(w.events.some((ev) => ev.type === "style" && ev.label === "CHAIN BOOM!")).toBe(true);
  });

  it("slot 7 throws a bomb that arcs up and lands on the marked point", () => {
    const w = playing(new World(openField(), 0));
    run(w, 1, { selectSlot: 7 });
    expect(w.boom).toBe(true);
    // Aim at the ground 12 m ahead.
    const eye = w.eye();
    w.player.pitch = Math.atan2(-eye.y, 12);
    run(w, 20);
    const target = w.aimPoint();
    expect(Math.hypot(target.x - eye.x, target.z - eye.z)).toBeCloseTo(12, 1);
    expect(target.y).toBeCloseTo(0, 2);
    run(w, 1, { fire: true });
    const bomb = w.projectiles.find((p) => p.kind === "bomb")!;
    expect(bomb).toBeTruthy();
    const startY = bomb.y;
    let peak = startY;
    w.events.length = 0;
    for (let i = 0; i < 600 && w.projectiles.includes(bomb); i++) {
      w.step(DT, emptyInput());
      peak = Math.max(peak, bomb.y);
    }
    // The path is a real upward arc, not a straight line.
    expect(peak).toBeGreaterThan(startY + 0.5);
    const blast = w.events.find((ev) => ev.type === "blast");
    expect(blast).toBeTruthy();
    if (blast && blast.type === "blast") {
      expect(Math.hypot(blast.x - target.x, blast.y - target.y, blast.z - target.z)).toBeLessThan(0.01);
    }
  });

  it("a bomb kills every enemy inside its blast radius", () => {
    const w = playing(new World(openField(), 0));
    run(w, 1, { selectSlot: 7 });
    const eye = w.eye();
    w.player.pitch = Math.atan2(-eye.y, 12);
    run(w, 20);
    const target = w.aimPoint();
    const inside = w.spawnEnemy("rifleman", { x: target.x + 0.5, z: target.z - 1 });
    const edge = w.spawnEnemy("heavy", { x: target.x, z: target.z + BOMB_RADIUS - 0.6 });
    const outside = w.spawnEnemy("rifleman", { x: target.x, z: target.z + BOMB_RADIUS + 3 });
    expect(inside && edge && outside).toBeTruthy();
    w.player.invuln = 999;
    // Stage the blast at the marked point directly, so the enemies cannot walk
    // out of the radius between the throw and the detonation.
    w.blast(target.x, target.y, target.z, BOMB_RADIUS, 140, true, 0.25, true);
    expect(inside!.alive).toBe(false);
    expect(edge!.alive).toBe(false);
    expect(outside!.alive).toBe(true);
  });

  it("a shattered crate drops a pickup inside the level bounds", () => {
    const w = playing(new World(openField([prop("crate", -1, -6, 0, -5, 0, 1)]), 0));
    const crate = w.breakables.find((b) => b.kind === "crate");
    expect(crate).toBeTruthy();
    w.damageBreakable(crate!, 9999);
    expect(crate!.alive).toBe(false);
    expect(w.pickups).toHaveLength(1);
    const drop = w.pickups[0]!;
    expect(Math.abs(drop.x)).toBeLessThan(w.level.size.x / 2);
    expect(Math.abs(drop.z)).toBeLessThan(w.level.size.z / 2);
  });
});

describe("training ground", () => {
  it("starts with the movement caption and no enemies", () => {
    const w = playing(new World(TRAINING_LEVEL, 5));
    expect(w.demo?.step).toBe("move");
    expect(w.demoCaption()).toContain("W, A, S and D");
    run(w, 300);
    expect(w.enemies.length).toBe(0);
  });

  it("has practice targets at the marked ranges", () => {
    const w = playing(new World(TRAINING_LEVEL, 5));
    expect(w.targets.length).toBeGreaterThan(0);
    for (const t of w.targets) expect(t.y).toBeGreaterThan(0);
  });

  it("the player cannot die in training", () => {
    const w = playing(new World(TRAINING_LEVEL, 5));
    for (let i = 0; i < 600; i++) {
      w.damagePlayer(50, 0, -10);
      w.step(DT, emptyInput());
    }
    expect(w.player.hp).toBeGreaterThan(0);
    expect(w.phase).not.toBe("defeat");
  });
});

describe("phase 5 feedback", () => {
  it("chains kills inside the combo window and pays each extra link", () => {
    const w = playing(new World(openField(), 0));
    const a = w.spawnEnemy("rifleman", { x: 0, z: -8 })!;
    const b = w.spawnEnemy("rifleman", { x: 2, z: -8 })!;
    const c = w.spawnEnemy("rifleman", { x: -2, z: -8 })!;
    w.damageEnemy(a, 9999, a.x, 1, a.z, false, true);
    expect(w.combo).toBe(1);
    expect(w.events.some((ev) => ev.type === "kill" && ev.combo === 1 && ev.bonus === 0)).toBe(true);
    w.damageEnemy(b, 9999, b.x, 1, b.z, false, true);
    expect(w.combo).toBe(2);
    expect(w.events.some((ev) => ev.type === "kill" && ev.combo === 2 && ev.bonus === COMBO_BONUS)).toBe(true);
    w.damageEnemy(c, 9999, c.x, 1, c.z, false, true);
    expect(w.combo).toBe(3);
    expect(w.events.some((ev) => ev.type === "kill" && ev.combo === 3 && ev.bonus === COMBO_BONUS * 2)).toBe(true);
  });

  it("drops the combo once the window closes", () => {
    const w = playing(new World(openField(), 0));
    const a = w.spawnEnemy("rifleman", { x: 0, z: -8 })!;
    w.damageEnemy(a, 9999, a.x, 1, a.z, false, true);
    expect(w.combo).toBe(1);
    run(w, Math.ceil(COMBO_WINDOW / DT) + 2);
    expect(w.combo).toBe(0);
  });

  it("rate-limits barks and never shouts for a dead soldier", () => {
    const w = playing(new World(openField(), 0));
    const a = w.spawnEnemy("rifleman", { x: 0, z: -8 })!;
    const b = w.spawnEnemy("rifleman", { x: 2, z: -8 })!;
    const e = w.spawnEnemy("rifleman", { x: -2, z: -8 })!;
    // First contact produces exactly one call-out for the whole squad.
    w.events.length = 0;
    a.spotted = false;
    b.spotted = false;
    e.spotted = false;
    run(w, 30);
    expect(w.events.filter((ev) => ev.type === "bark")).toHaveLength(1);
    // A witness calls out a death, still inside the shared cooldown.
    w.events.length = 0;
    w.damageEnemy(a, 9999, a.x, 1, a.z, false, true);
    expect(w.events.some((ev) => ev.type === "bark" && ev.enemyId === a.id)).toBe(false);
  });
});

describe("chaos mode", () => {
  it("uses generated waves that grow harder and never end", () => {
    const w = playing(new World(CHAOS_LEVEL, 0));
    expect(w.level.id).toBe("chaos");
    expect(w.waveCount).toBe(0);
    for (let i = 0; i < 120 && w.wave === 0; i++) w.step(DT, emptyInput());
    expect(w.wave).toBe(1);
    const firstHp = w.level.hpMult;
    for (const e of w.enemies) w.damageEnemy(e, 99999, e.x, 1, e.z, false, true);
    for (let i = 0; i < 2400 && w.wave < 2; i++) {
      w.step(DT, emptyInput());
      for (const e of w.enemies) if (e.alive) w.damageEnemy(e, 99999, e.x, 1, e.z, false, true);
    }
    expect(w.wave).toBeGreaterThanOrEqual(2);
    expect(w.level.hpMult).toBeGreaterThan(firstHp);
    expect(w.phase).toBe("playing");
  });

  it("refills the player after every cleared wave", () => {
    const w = playing(new World(CHAOS_LEVEL, 0));
    for (let i = 0; i < 120 && w.wave === 0; i++) w.step(DT, emptyInput());
    w.player.hp = 20;
    w.player.armor = 0;
    w.frags = 0;
    for (let i = 0; i < 1200; i++) {
      w.step(DT, emptyInput());
      for (const e of w.enemies) if (e.alive) w.damageEnemy(e, 99999, e.x, 1, e.z, false, true);
      if (w.intermission > 0) break;
    }
    expect(w.intermission).toBeGreaterThan(0);
    expect(w.player.hp).toBe(100);
    expect(w.player.armor).toBeGreaterThanOrEqual(50);
    expect(w.frags).toBeGreaterThan(0);
  });
});

describe("save and load", () => {
  it("starts with nothing cleared and sound on", () => {
    const s = defaultSave();
    expect(s.version).toBe(1);
    expect(s.cleared).toBe(0);
    expect(s.muted).toBe(false);
    expect(s.bestScore).toBe(0);
    expect(s.trainingDone).toBe(false);
    expect(s.settings?.sensitivity).toBe(1);
  });

  it("round-trips a valid save including settings", () => {
    const raw = JSON.stringify({
      version: 1,
      cleared: 3,
      muted: true,
      bestScore: 4200,
      trainingDone: true,
      settings: { sensitivity: 1.5, invertY: true, volume: 0.4 },
    });
    const s = parseSave(raw);
    expect(s.cleared).toBe(3);
    expect(s.muted).toBe(true);
    expect(s.bestScore).toBe(4200);
    expect(s.trainingDone).toBe(true);
    expect(s.settings).toEqual({ sensitivity: 1.5, invertY: true, volume: 0.4 });
  });

  it("accepts a save written before settings existed", () => {
    const s = parseSave(JSON.stringify({ version: 1, cleared: 1, muted: false, bestScore: 10, trainingDone: false }));
    expect(s.cleared).toBe(1);
    expect(s.settings?.sensitivity).toBe(1);
  });

  it("rejects corrupt or foreign data", () => {
    expect(parseSave(null)).toEqual(defaultSave());
    expect(parseSave("not json")).toEqual(defaultSave());
    expect(parseSave(JSON.stringify({ version: 2, cleared: 1 }))).toEqual(defaultSave());
    expect(parseSave(JSON.stringify({ version: 1, cleared: "x", muted: false, bestScore: 0, trainingDone: false }))).toEqual(
      defaultSave(),
    );
  });

  it("clamps out-of-range values", () => {
    const s = parseSave(
      JSON.stringify({
        version: 1,
        cleared: 99,
        muted: false,
        bestScore: -5,
        trainingDone: false,
        settings: { sensitivity: 40, invertY: false, volume: 9 },
      }),
    );
    expect(s.cleared).toBe(6);
    expect(s.bestScore).toBe(0);
    expect(s.settings?.sensitivity).toBe(2.5);
    expect(s.settings?.volume).toBe(1);
  });

  it("opens every campaign level from a fresh save", () => {
    for (let n = 1; n <= 6; n++) {
      expect(levelUnlocked(n, 0)).toBe(true);
      expect(levelUnlocked(n, 6)).toBe(true);
    }
    // Levels outside the campaign still do not exist.
    expect(levelUnlocked(0, 6)).toBe(false);
    expect(levelUnlocked(7, 6)).toBe(false);
  });

  it("stores under warfront.v1 and reads the retired ironline.v1 key", () => {
    expect(STORAGE_KEY).toBe("warfront.v1");
    expect(LEGACY_STORAGE_KEY).toBe("ironline.v1");
  });

  it("prefers a warfront save over the legacy one", () => {
    expect(resolveSaveRaw('{"cleared":4}', '{"cleared":1}')).toBe('{"cleared":4}');
  });

  it("adopts the legacy save when no warfront save exists", () => {
    expect(resolveSaveRaw(null, '{"cleared":1}')).toBe('{"cleared":1}');
    expect(resolveSaveRaw(null, null)).toBeNull();
  });
});
