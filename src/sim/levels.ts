// Campaign levels and the Training Ground, laid out in metres on the XZ plane.
// The player starts at the south edge and looks north, down -Z.

import type { LevelDef, Prop, PropKind, SkyDef } from "./types";
import type { AABB } from "./math";

function box(x0: number, z0: number, x1: number, z1: number, y0 = 0, y1 = 3): AABB {
  return { x0, y0, z0, x1, y1, z1 };
}

function p(kind: PropKind, x: number, z: number, w: number, d: number, h: number, tint = 0, y0 = 0): Prop {
  return { kind, box: box(x - w / 2, z - d / 2, x + w / 2, z + d / 2, y0, y0 + h), tint };
}

/** A walkable slope: z1 is the low end, z0 the high end, so it climbs north. */
function ramp(x0: number, z0: number, x1: number, z1: number, h: number): Prop {
  return { kind: "ramp", box: { x0, y0: 0, z0, x1, y1: h, z1 }, ramp: true };
}

const DAY: SkyDef = {
  top: "#5B8FD4",
  horizon: "#BFD8F2",
  sun: "#FFF2D0",
  sunDir: [0.45, 0.78, 0.35],
  darkness: 0,
  fogColor: "#C9D8E8",
  fogNear: 40,
  fogFar: 150,
  ambient: 0.85,
  key: 2.6,
};

const OVERCAST: SkyDef = {
  top: "#7C8894",
  horizon: "#AEB8C2",
  sun: "#E6EDF5",
  sunDir: [-0.3, 0.85, 0.2],
  darkness: 0.15,
  fogColor: "#A9B4BE",
  fogNear: 30,
  fogFar: 120,
  ambient: 0.95,
  key: 1.7,
};

const DESERT: SkyDef = {
  top: "#D08A4A",
  horizon: "#F2D9A8",
  sun: "#FFD08A",
  sunDir: [0.62, 0.5, 0.42],
  darkness: 0.05,
  fogColor: "#E9C99A",
  fogNear: 35,
  fogFar: 130,
  ambient: 0.85,
  key: 2.9,
};

const DUSK: SkyDef = {
  top: "#2A2438",
  horizon: "#C4613A",
  sun: "#FF9A5A",
  sunDir: [-0.7, 0.32, 0.3],
  darkness: 0.45,
  fogColor: "#6A3F38",
  fogNear: 24,
  fogFar: 100,
  ambient: 0.6,
  key: 2.2,
};

const NIGHT: SkyDef = {
  top: "#0A1020",
  horizon: "#1B2A46",
  sun: "#9DB8FF",
  sunDir: [0.35, 0.72, -0.4],
  darkness: 0.75,
  fogColor: "#121C30",
  fogNear: 22,
  fogFar: 95,
  ambient: 0.42,
  key: 1.3,
};

const STORM: SkyDef = {
  top: "#1A1E2A",
  horizon: "#C0553A",
  sun: "#FF8A4A",
  sunDir: [0.55, 0.26, 0.6],
  darkness: 0.5,
  fogColor: "#4A3238",
  fogNear: 26,
  fogFar: 110,
  ambient: 0.55,
  key: 2.3,
};

// ------------------------------------------------------------------ levels

function training(): LevelDef {
  const props: Prop[] = [
    p("wall", 0, -34, 30, 1, 4),
    p("wall", -17, -12, 1, 26, 4),
    p("wall", 17, -12, 1, 26, 4),
    p("wall", 0, 8, 34, 1, 4),
    p("crate", -6, -6, 1.6, 1.6, 1.4),
    p("crate", 6, -8, 1.4, 1.4, 1.2),
    p("crateStack", 11, -14, 2.4, 2.4, 2.6),
    p("barrier", -9, -13, 3, 0.6, 1.0),
    p("barrier", 3, -14, 3, 0.6, 1.0),
    p("sandbag", -3, -22, 3.2, 1, 0.9),
    p("sandbag", 7, -26, 3.2, 1, 0.9),
    p("pillar", -11, -24, 1.2, 1.2, 5),
    p("pillar", 13, -20, 1.2, 1.2, 5),
  ];
  return {
    id: "demo",
    name: "Training Ground",
    objective: "Follow the captions. Every control, every gun.",
    newGun: null,
    size: { x: 36, z: 44 },
    props,
    fires: [],
    barrels: [],
    gates: [
      { x: -12, z: -30 },
      { x: 12, z: -30 },
      { x: 0, z: -31 },
    ],
    playerStart: { x: 0, z: 4, yaw: 0 },
    waves: [],
    hpMult: 0.8,
    damageMult: 0.8,
    sky: DAY,
    ground: {
      base: "#8E8574",
      accent: "#7C7464",
      lanes: [
        { x: 0, z: -14, w: 30, d: 34, color: "#A09580" },
        { x: 0, z: -10, w: 1.2, d: 20, color: "#F2A33A" },
      ],
      stencil: "RANGE 00",
    },
  };
}

function outpost(): LevelDef {
  const props: Prop[] = [
    p("wall", 0, -30, 44, 1.2, 4.2),
    p("wall", -21, -8, 1.2, 44, 4.2),
    p("wall", 21, -8, 1.2, 44, 4.2),
    p("wall", 0, 14, 44, 1.2, 4.2),
    p("building", -12, -20, 10, 8, 4.6),
    p("booth", 12, -6, 3.2, 3.2, 3),
    p("crate", 0, -8, 1.6, 1.6, 1.4),
    p("crate", -5, -4, 1.4, 1.4, 1.2),
    p("crateStack", 6, -16, 2.6, 2.6, 2.8),
    p("crateStack", -9, -10, 2.2, 2.2, 2.4),
    p("barrier", 4, -2, 3.4, 0.7, 1.0),
    p("barrier", -3, -14, 3.4, 0.7, 1.0),
    p("sandbag", 10, -14, 3.4, 1, 0.95),
    p("sandbag", -14, -2, 3.4, 1, 0.95),
    p("car", 8, 4, 2, 4.4, 1.5),
    p("pillar", -6, -24, 1.2, 1.2, 5),
  ];
  return {
    id: 1,
    name: "Outpost Courtyard",
    objective: "Hold the courtyard. Clear every wave with your pistol.",
    newGun: null,
    size: { x: 44, z: 46 },
    props,
    fires: [],
    barrels: [
      { x: 3, z: -18 },
      { x: -12, z: -14 },
    ],
    gates: [
      { x: -16, z: -26 },
      { x: 16, z: -26 },
      { x: 0, z: -26 },
      { x: -17, z: -6 },
      { x: 17, z: -10 },
    ],
    playerStart: { x: 0, z: 9, yaw: 0 },
    waves: [
      { groups: [{ type: "rifleman", count: 1 }] },
      { groups: [{ type: "rifleman", count: 2 }] },
      { groups: [{ type: "rifleman", count: 3 }] },
    ],
    hpMult: 1.0,
    damageMult: 1.0,
    sky: DAY,
    ground: {
      base: "#B8A27E",
      accent: "#A8916E",
      lanes: [{ x: 0, z: -8, w: 38, d: 40, color: "#C9B48E" }],
      stencil: "SECTOR 01",
    },
  };
}

function dockyard(): LevelDef {
  const props: Prop[] = [
    p("wall", 0, -34, 56, 1.2, 5),
    p("wall", -27, -6, 1.2, 56, 5),
    p("wall", 27, -6, 1.2, 56, 5),
    p("wall", 0, 22, 56, 1.2, 5),
    p("container", -14, -24, 12, 2.6, 2.7, 1),
    p("container", -14, -21, 12, 2.6, 2.7, 1.1),
    p("container", 14, -24, 12, 2.6, 2.7, 1.2),
    p("container", 0, -12, 2.6, 12, 2.7, 1.3),
    p("container", 16, -6, 2.6, 12, 2.7, 1),
    p("container", -18, -4, 2.6, 12, 2.7, 1.2),
    p("container", 10, 8, 12, 2.6, 2.7, 1.1),
    p("container", -8, 10, 12, 2.6, 2.7, 1.3),
    p("truck", -20, -14, 2.6, 6.5, 2.8),
    p("truck", 20, -18, 2.6, 6.5, 2.8),
    p("crate", 6, -18, 1.6, 1.6, 1.4),
    p("crate", -4, 2, 1.6, 1.6, 1.4),
    p("crateStack", 8, 2, 2.6, 2.6, 2.8),
    p("barrier", -6, -6, 3.4, 0.7, 1.0),
    p("barrier", 6, -6, 3.4, 0.7, 1.0),
  ];
  return {
    id: 2,
    name: "Cargo Dockyard",
    objective: "Fight between the containers. Rushers flank fast, so keep moving.",
    newGun: 2,
    size: { x: 56, z: 58 },
    props,
    fires: [],
    barrels: [
      { x: -8, z: -18 },
      { x: 12, z: -12 },
      { x: 4, z: 14 },
    ],
    gates: [
      { x: -22, z: -30 },
      { x: 22, z: -30 },
      { x: 0, z: -30 },
      { x: -24, z: -2 },
      { x: 24, z: -2 },
    ],
    playerStart: { x: 0, z: 16, yaw: 0 },
    waves: [
      { groups: [{ type: "rifleman", count: 2 }] },
      { groups: [{ type: "rusher", count: 2 }, { type: "rifleman", count: 1 }] },
      { groups: [{ type: "rifleman", count: 2 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "rusher", count: 3 }, { type: "rifleman", count: 2 }] },
    ],
    hpMult: 1.25,
    damageMult: 1.08,
    sky: OVERCAST,
    ground: {
      base: "#6E747C",
      accent: "#5F656D",
      lanes: [
        { x: 0, z: -6, w: 50, d: 52, color: "#7A8088" },
        { x: 0, z: -6, w: 50, d: 0.4, color: "#F2A33A" },
      ],
      stencil: "DOCK 02",
    },
    vista: "harbor",
  };
}

function crossroads(): LevelDef {
  const props: Prop[] = [
    p("wall", 0, -36, 64, 1.2, 4.5),
    p("wall", -31, -6, 1.2, 60, 4.5),
    p("wall", 31, -6, 1.2, 60, 4.5),
    p("wall", 0, 24, 64, 1.2, 4.5),
    p("building", -18, -22, 12, 10, 5),
    p("building", 18, -22, 12, 10, 5),
    p("building", -18, 8, 10, 10, 5),
    p("building", 18, 8, 10, 10, 5),
    p("sandbag", 0, -12, 5, 1.2, 1.0),
    p("sandbag", 0, -2, 5, 1.2, 1.0),
    p("sandbag", -8, -7, 1.2, 4, 1.0),
    p("sandbag", 8, -7, 1.2, 4, 1.0),
    p("car", -6, -18, 2, 4.4, 1.5),
    p("car", 7, 2, 4.4, 2, 1.5),
    p("truck", 0, -26, 2.6, 6.5, 2.8),
    p("crate", -4, 6, 1.6, 1.6, 1.4),
    p("crate", 12, -12, 1.6, 1.6, 1.4),
    p("crateStack", -12, -12, 2.6, 2.6, 2.8),
    p("pillar", 0, -18, 1.2, 1.2, 5),
  ];
  return {
    id: 3,
    name: "Desert Crossroads",
    objective: "Take the crossing. A heavy is coming, and your shotgun answers it.",
    newGun: 3,
    size: { x: 64, z: 62 },
    props,
    fires: [],
    barrels: [
      { x: 4, z: -18 },
      { x: -10, z: -2 },
      { x: 12, z: 2 },
    ],
    gates: [
      { x: -26, z: -30 },
      { x: 26, z: -30 },
      { x: 0, z: -31 },
      { x: -26, z: -6 },
      { x: 26, z: -6 },
    ],
    playerStart: { x: 0, z: 18, yaw: 0 },
    waves: [
      { groups: [{ type: "rifleman", count: 2 }] },
      { groups: [{ type: "heavy", count: 1 }, { type: "rifleman", count: 2 }] },
      { groups: [{ type: "rusher", count: 2 }, { type: "heavy", count: 1 }] },
      { groups: [{ type: "rifleman", count: 3 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "heavy", count: 2 }, { type: "rifleman", count: 2 }] },
    ],
    hpMult: 1.5,
    damageMult: 1.16,
    sky: DESERT,
    ground: {
      base: "#D2A86E",
      accent: "#C09660",
      lanes: [
        { x: 0, z: -6, w: 60, d: 10, color: "#B98E5E" },
        { x: 0, z: -6, w: 10, d: 58, color: "#B98E5E" },
      ],
      // East of the central sandbags and south of the north-east building:
      // the pad clears every prop footprint and the nearest gate.
      helipad: { x: 18, z: -6, r: 4.5 },
      stencil: "OUTPOST 03",
    },
  };
}

function foundry(): LevelDef {
  const props: Prop[] = [
    p("wall", 0, -36, 60, 1.2, 7),
    p("wall", -29, -6, 1.2, 60, 7),
    p("wall", 29, -6, 1.2, 60, 7),
    p("wall", 0, 24, 60, 1.2, 7),
    p("furnace", -18, -24, 6, 6, 5),
    p("furnace", 18, -24, 6, 6, 5),
    p("furnace", 0, -30, 6, 5, 5),
    p("pillar", -10, -14, 1.4, 1.4, 7),
    p("pillar", 10, -14, 1.4, 1.4, 7),
    p("pillar", -10, 0, 1.4, 1.4, 7),
    p("pillar", 10, 0, 1.4, 1.4, 7),
    p("pillar", 0, -7, 1.4, 1.4, 7),
    p("platform", -20, -6, 8, 14, 1.4),
    p("platform", 20, -6, 8, 14, 1.4),
    ramp(-22, 1, -18, 5, 1.4),
    ramp(18, 1, 22, 5, 1.4),
    p("crate", -6, -20, 1.6, 1.6, 1.4),
    p("crate", 6, -20, 1.6, 1.6, 1.4),
    p("crateStack", -4, 6, 2.6, 2.6, 2.8),
    p("crateStack", 4, 6, 2.6, 2.6, 2.8),
    p("barrier", 0, -14, 4, 0.7, 1.0),
    p("barrier", 0, 2, 4, 0.7, 1.0),
    p("car", 12, -8, 2, 4.4, 1.5),
  ];
  return {
    id: 4,
    name: "Industrial Foundry",
    objective: "Take the foundry floor. The fires burn only where you stand in them.",
    newGun: 4,
    size: { x: 60, z: 62 },
    props,
    fires: [
      { x: -14, z: -16, r: 1.8 },
      { x: 14, z: -4, r: 1.8 },
      { x: 0, z: -20, r: 1.5 },
    ],
    barrels: [
      { x: -6, z: -12 },
      { x: 8, z: -18 },
      { x: -2, z: 12 },
    ],
    gates: [
      { x: -24, z: -30 },
      { x: 24, z: -30 },
      { x: 0, z: -26 },
      { x: -24, z: -12 },
      { x: 24, z: -12 },
    ],
    playerStart: { x: 0, z: 18, yaw: 0 },
    waves: [
      { groups: [{ type: "rifleman", count: 3 }] },
      { groups: [{ type: "rifleman", count: 2 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "heavy", count: 1 }, { type: "rifleman", count: 2 }, { type: "rusher", count: 1 }] },
      { groups: [{ type: "rifleman", count: 3 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "heavy", count: 2 }, { type: "rifleman", count: 2 }, { type: "rusher", count: 1 }] },
    ],
    hpMult: 1.8,
    damageMult: 1.24,
    sky: DUSK,
    ground: {
      base: "#4E4A4C",
      accent: "#423E40",
      lanes: [{ x: 0, z: -6, w: 54, d: 56, color: "#5A5658" }],
      stencil: "FOUNDRY 04",
    },
  };
}

function garrison(): LevelDef {
  const props: Prop[] = [
    p("wall", 0, -38, 66, 1.2, 5),
    p("wall", -32, -6, 1.2, 64, 5),
    p("wall", 32, -6, 1.2, 64, 5),
    p("wall", 0, 26, 66, 1.2, 5),
    p("tower", -20, -26, 4, 4, 9),
    p("tower", 20, -26, 4, 4, 9),
    p("building", -22, -6, 10, 12, 5),
    p("building", 22, -6, 10, 12, 5),
    p("sandbag", 0, -16, 6, 1.2, 1.0),
    p("sandbag", 0, -4, 6, 1.2, 1.0),
    p("sandbag", -10, -10, 1.2, 5, 1.0),
    p("sandbag", 10, -10, 1.2, 5, 1.0),
    p("barrier", -6, 6, 3.4, 0.7, 1.0),
    p("barrier", 6, 6, 3.4, 0.7, 1.0),
    p("crate", -12, -20, 1.6, 1.6, 1.4),
    p("crate", 12, -20, 1.6, 1.6, 1.4),
    p("crateStack", 0, 10, 2.6, 2.6, 2.8),
    p("truck", -6, -26, 2.6, 6.5, 2.8),
    p("car", 8, -2, 2, 4.4, 1.5),
    p("pillar", -14, 2, 1.2, 1.2, 5),
    p("pillar", 14, 2, 1.2, 1.2, 5),
  ];
  return {
    id: 5,
    name: "Night Garrison",
    objective: "Hold the garrison at night. Kill the captain and his guards.",
    newGun: 5,
    size: { x: 66, z: 66 },
    props,
    fires: [
      { x: -16, z: -14, r: 1.6 },
      { x: 16, z: 0, r: 1.6 },
    ],
    barrels: [
      { x: -4, z: -20 },
      { x: 6, z: -12 },
      { x: -10, z: 4 },
      { x: 14, z: -18 },
    ],
    gates: [
      { x: -26, z: -32 },
      { x: 26, z: -32 },
      { x: 0, z: -32 },
      { x: -26, z: -14 },
      { x: 26, z: -14 },
    ],
    playerStart: { x: 0, z: 20, yaw: 0 },
    waves: [
      { groups: [{ type: "rifleman", count: 3 }, { type: "rusher", count: 1 }] },
      { groups: [{ type: "heavy", count: 2 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "rifleman", count: 3 }, { type: "rusher", count: 3 }] },
      { groups: [{ type: "heavy", count: 2 }, { type: "rifleman", count: 2 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "captain", count: 1 }, { type: "heavy", count: 2 }, { type: "rifleman", count: 2 }] },
    ],
    hpMult: 2.15,
    damageMult: 1.32,
    sky: NIGHT,
    ground: {
      base: "#39414E",
      accent: "#2F3642",
      lanes: [
        { x: 0, z: -6, w: 60, d: 58, color: "#444C5A" },
        { x: 0, z: -6, w: 8, d: 58, color: "#4E5666" },
      ],
      stencil: "GARRISON 05",
    },
  };
}

function citadel(): LevelDef {
  const props: Prop[] = [
    p("wall", 0, -42, 72, 1.4, 8),
    p("wall", -35, -6, 1.4, 72, 8),
    p("wall", 35, -6, 1.4, 72, 8),
    p("wall", 0, 30, 72, 1.4, 8),
    p("building", -22, -28, 12, 12, 7),
    p("building", 22, -28, 12, 12, 7),
    p("building", 0, -32, 10, 8, 9),
    p("platform", -24, -6, 10, 16, 1.4),
    p("platform", 24, -6, 10, 16, 1.4),
    ramp(-27, 2, -21, 6, 1.4),
    ramp(21, 2, 27, 6, 1.4),
    p("pillar", -8, -20, 1.6, 1.6, 9),
    p("pillar", 8, -20, 1.6, 1.6, 9),
    p("pillar", -8, -6, 1.6, 1.6, 9),
    p("pillar", 8, -6, 1.6, 1.6, 9),
    p("sandbag", 0, -14, 7, 1.2, 1.0),
    p("sandbag", 0, 0, 7, 1.2, 1.0),
    p("barrier", -14, -14, 1, 4, 1.0),
    p("barrier", 14, -14, 1, 4, 1.0),
    p("crateStack", -6, 8, 2.6, 2.6, 2.8),
    p("crateStack", 6, 8, 2.6, 2.6, 2.8),
    p("car", -16, 10, 2, 4.4, 1.5),
    p("truck", 16, 12, 2.6, 6.5, 2.8),
    p("crate", 0, -24, 1.6, 1.6, 1.4),
  ];
  return {
    id: 6,
    name: "Citadel Command",
    objective: "Break the citadel. Captains lead the last assault.",
    newGun: 6,
    size: { x: 72, z: 74 },
    props,
    fires: [
      { x: -12, z: -22, r: 1.8 },
      { x: 12, z: -22, r: 1.8 },
      { x: 0, z: -8, r: 1.5 },
    ],
    barrels: [
      { x: -10, z: -16 },
      { x: 10, z: -16 },
      { x: -18, z: 2 },
      { x: 18, z: 2 },
      { x: 0, z: 14 },
    ],
    gates: [
      { x: -30, z: -34 },
      { x: 30, z: -34 },
      { x: 0, z: -38 },
      { x: -30, z: -18 },
      { x: 30, z: -18 },
      { x: -30, z: 0 },
      { x: 30, z: 0 },
    ],
    playerStart: { x: 0, z: 24, yaw: 0 },
    waves: [
      { groups: [{ type: "rifleman", count: 3 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "heavy", count: 2 }, { type: "rusher", count: 3 }] },
      { groups: [{ type: "rifleman", count: 4 }, { type: "heavy", count: 1 }] },
      { groups: [{ type: "captain", count: 1 }, { type: "rifleman", count: 3 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "heavy", count: 2 }, { type: "rusher", count: 3 }, { type: "rifleman", count: 2 }] },
      { groups: [{ type: "captain", count: 2 }, { type: "heavy", count: 2 }, { type: "rifleman", count: 3 }] },
    ],
    hpMult: 2.5,
    damageMult: 1.4,
    sky: STORM,
    ground: {
      base: "#5A4E4A",
      accent: "#4C413E",
      lanes: [
        { x: 0, z: -6, w: 66, d: 68, color: "#665952" },
        { x: 0, z: -6, w: 10, d: 68, color: "#72645C" },
      ],
      stencil: "CITADEL 06",
    },
  };
}

const CAMPAIGN: LevelDef[] = [outpost(), dockyard(), crossroads(), foundry(), garrison(), citadel()];
const TRAINING = training();
/** Chaos Mode reuses the citadel arena; its waves are generated, never authored. */
const CHAOS: LevelDef = {
  ...citadel(),
  id: "chaos",
  name: "Chaos Mode",
  objective: "Endless escalating waves. Every clear refills health, armour and explosives.",
  newGun: null,
  waves: [],
  hpMult: 1,
  damageMult: 1,
  ground: { ...citadel().ground, stencil: "CHAOS 00" },
};

export const CAMPAIGN_LEVELS = CAMPAIGN;
export const TRAINING_LEVEL = TRAINING;
export const CHAOS_LEVEL = CHAOS;

export function getLevel(id: number | "demo" | "chaos"): LevelDef {
  if (id === "demo") return TRAINING;
  if (id === "chaos") return CHAOS;
  const lv = CAMPAIGN[id - 1];
  if (!lv) throw new Error(`no level ${id}`);
  return lv;
}

export const MAX_LEVEL = 6;
