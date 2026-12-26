// Campaign levels and the Training Ground. Every map is hand-laid so spawn
// points stay open and every enemy can be reached on foot.

import type {
  GroundDecal,
  LevelDef,
  LevelId,
  Obstacle,
  ObstacleKind,
  Searchlight,
  Theme,
  WaveDef,
} from "./types";
import { WORLD_H, WORLD_W } from "./geometry";

function o(kind: ObstacleKind, x: number, y: number, w: number, h: number): Obstacle {
  return { kind, x, y, w, h };
}

function d(kind: GroundDecal["kind"], x: number, y: number, w: number, h: number): GroundDecal {
  return { kind, x, y, w, h };
}

/** A ring of open spawn gates along the map edges, clear of all obstacles. */
const EDGE_GATES: { x: number; y: number }[] = [
  { x: 150, y: 150 },
  { x: 1200, y: 110 },
  { x: 2250, y: 150 },
  { x: 2300, y: 800 },
  { x: 2250, y: 1450 },
  { x: 1200, y: 1490 },
  { x: 150, y: 1450 },
  { x: 100, y: 800 },
];

const VILLAGE: Theme = {
  soil: "#8B6B45",
  soilDark: "#7A5C39",
  grass: "#6E8B45",
  road: "#C9A671",
  roadEdge: "#A98657",
  paved: "#B9A88A",
  ambient: "rgba(255,236,190,0.10)",
  night: 0,
  water: "#3E6E8E",
};

const MARKET: Theme = {
  soil: "#9A8A72",
  soilDark: "#877761",
  grass: "#5F8A52",
  road: "#D8C7A3",
  roadEdge: "#B7A480",
  paved: "#C6B79A",
  ambient: "rgba(255,214,170,0.12)",
  night: 0,
  water: "#3E6E8E",
};

const BRIDGE: Theme = {
  soil: "#7F8790",
  soilDark: "#6C747D",
  grass: "#5C7A5A",
  road: "#A7AEB6",
  roadEdge: "#8A929B",
  paved: "#B7BEC5",
  ambient: "rgba(200,225,255,0.12)",
  night: 0,
  water: "#2E6F9E",
};

const CITY: Theme = {
  soil: "#767C85",
  soilDark: "#646A73",
  grass: "#4F6B4E",
  road: "#474C55",
  roadEdge: "#3A3F47",
  paved: "#8C939C",
  ambient: "rgba(255,200,170,0.10)",
  night: 0.12,
  water: "#2E6F9E",
};

const DEPOT: Theme = {
  soil: "#7C5A44",
  soilDark: "#6A4B38",
  grass: "#59603F",
  road: "#8E8679",
  roadEdge: "#746D61",
  paved: "#9A9184",
  ambient: "rgba(255,196,140,0.14)",
  night: 0.18,
  water: "#2E6F9E",
};

const NIGHT: Theme = {
  soil: "#1F2A3C",
  soilDark: "#18212F",
  grass: "#1E3338",
  road: "#2C3A4E",
  roadEdge: "#222E3F",
  paved: "#36465C",
  ambient: "rgba(120,170,255,0.10)",
  night: 0.62,
  water: "#15304A",
};

function village(): LevelDef {
  const obstacles: Obstacle[] = [
    o("house", 260, 260, 300, 220),
    o("house", 1780, 240, 320, 230),
    o("house", 300, 1120, 320, 230),
    o("house", 1760, 1130, 320, 230),
    o("fence", 700, 300, 380, 22),
    o("fence", 700, 322, 22, 150),
    o("fence", 1320, 300, 380, 22),
    o("fence", 1678, 322, 22, 150),
    o("fence", 700, 1160, 380, 22),
    o("fence", 1320, 1160, 380, 22),
    o("hay", 880, 520, 90, 70),
    o("hay", 1430, 520, 90, 70),
    o("hay", 880, 1010, 90, 70),
    o("hay", 1430, 1010, 90, 70),
    o("crate", 1020, 660, 90, 90),
    o("crate", 1320, 900, 90, 90),
    o("rock", 560, 700, 110, 100),
    o("rock", 1730, 760, 120, 110),
    o("car", 1060, 380, 190, 90),
  ];
  return {
    id: 1,
    name: "Village Road",
    objective: "Hold the dirt road. Clear every wave with your pistol.",
    newGun: null,
    theme: VILLAGE,
    decals: [
      d("grass", 40, 40, WORLD_W - 80, WORLD_H - 80),
      d("dirt", 0, 690, WORLD_W, 220),
      d("dirt", 1090, 0, 220, WORLD_H),
      d("paved", 560, 420, 180, 120),
    ],
    obstacles,
    fires: [],
    barrels: [
      { x: 1020, y: 640, r: 20 },
      { x: 1380, y: 960, r: 20 },
    ],
    searchlights: [],
    playerStart: { x: 1200, y: 800 },
    gates: EDGE_GATES,
    waves: [{ groups: [{ type: "rifleman", count: 1 }] }, { groups: [{ type: "rifleman", count: 2 }] }, { groups: [{ type: "rifleman", count: 3 }] }],
    hpMult: 1.0,
    damageMult: 1.0,
  };
}

function market(): LevelDef {
  const stalls = (x: number, y: number): Obstacle[] => [
    o("stall", x, y, 150, 90),
    o("crate", x + 20, y + 100, 60, 60),
  ];
  const obstacles: Obstacle[] = [
    ...stalls(300, 260),
    ...stalls(640, 260),
    ...stalls(980, 260),
    ...stalls(1320, 260),
    ...stalls(1660, 260),
    ...stalls(2000, 260),
    ...stalls(300, 1220),
    ...stalls(640, 1220),
    ...stalls(980, 1220),
    ...stalls(1320, 1220),
    ...stalls(1660, 1220),
    ...stalls(2000, 1220),
    o("wall", 1000, 560, 400, 40),
    o("wall", 1000, 1000, 400, 40),
    o("crate", 520, 720, 90, 90),
    o("crate", 620, 800, 90, 90),
    o("crate", 1700, 720, 90, 90),
    o("crate", 1800, 800, 90, 90),
    o("car", 1500, 760, 190, 90),
    o("fence", 200, 620, 180, 22),
    o("fence", 2020, 960, 180, 22),
  ];
  return {
    id: 2,
    name: "Market Street",
    objective: "Fight through the stalls. Rushers close fast — keep moving.",
    newGun: 2,
    theme: MARKET,
    decals: [
      d("paved", 0, 640, WORLD_W, 320),
      d("paved", 1000, 0, 400, WORLD_H),
      d("dirt", 200, 520, 2000, 120),
    ],
    obstacles,
    fires: [],
    barrels: [
      { x: 760, y: 560, r: 20 },
      { x: 1640, y: 1040, r: 20 },
      { x: 1180, y: 520, r: 20 },
    ],
    searchlights: [],
    playerStart: { x: 1200, y: 800 },
    gates: EDGE_GATES,
    waves: [
      { groups: [{ type: "rifleman", count: 2 }] },
      { groups: [{ type: "rusher", count: 2 }, { type: "rifleman", count: 1 }] },
      { groups: [{ type: "rifleman", count: 2 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "rusher", count: 3 }, { type: "rifleman", count: 2 }] },
    ],
    hpMult: 1.25,
    damageMult: 1.08,
  };
}

function bridge(): LevelDef {
  const obstacles: Obstacle[] = [
    o("water", 0, 0, WORLD_W, 520),
    o("water", 0, 1080, WORLD_W, 520),
    o("car", 520, 700, 190, 90),
    o("car", 1620, 820, 190, 90),
    o("car", 980, 620, 190, 90),
    o("crate", 1260, 760, 90, 90),
    o("crate", 260, 800, 90, 90),
    o("crate", 2040, 700, 90, 90),
    o("rock", 760, 900, 120, 110),
    o("rock", 1420, 580, 120, 110),
    o("sandbag", 1150, 540, 140, 50),
    o("sandbag", 1150, 1010, 140, 50),
    o("fence", 1000, 520, 22, 60),
    o("fence", 1400, 1020, 22, 60),
  ];
  return {
    id: 3,
    name: "River Bridge",
    objective: "Cross the bridge. A heavy is coming — your shotgun answers it.",
    newGun: 3,
    theme: BRIDGE,
    decals: [
      d("asphalt", 0, 520, WORLD_W, 560),
      d("plank", 700, 540, 1000, 520),
      d("paved", 1150, 520, 120, 560),
    ],
    obstacles,
    fires: [],
    barrels: [
      { x: 880, y: 820, r: 20 },
      { x: 1520, y: 680, r: 20 },
      { x: 420, y: 640, r: 20 },
    ],
    searchlights: [],
    playerStart: { x: 1200, y: 800 },
    gates: [
      { x: 140, y: 800 },
      { x: 2260, y: 800 },
      { x: 600, y: 620 },
      { x: 1800, y: 620 },
      { x: 600, y: 980 },
      { x: 1800, y: 980 },
      { x: 1200, y: 600 },
      { x: 1200, y: 1000 },
    ],
    waves: [
      { groups: [{ type: "rifleman", count: 2 }] },
      { groups: [{ type: "heavy", count: 1 }, { type: "rifleman", count: 2 }] },
      { groups: [{ type: "rusher", count: 2 }, { type: "heavy", count: 1 }] },
      { groups: [{ type: "rifleman", count: 3 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "heavy", count: 2 }, { type: "rifleman", count: 2 }] },
    ],
    hpMult: 1.5,
    damageMult: 1.16,
  };
}

function city(): LevelDef {
  const obstacles: Obstacle[] = [
    o("house", 160, 140, 420, 320),
    o("house", 960, 140, 480, 300),
    o("house", 1820, 140, 420, 320),
    o("house", 160, 1140, 420, 320),
    o("house", 960, 1160, 480, 300),
    o("house", 1820, 1140, 420, 320),
    o("wall", 640, 520, 420, 40),
    o("wall", 1340, 520, 420, 40),
    o("wall", 640, 1040, 420, 40),
    o("wall", 1340, 1040, 420, 40),
    o("wall", 700, 700, 40, 200),
    o("wall", 1660, 700, 40, 200),
    o("car", 1120, 620, 190, 90),
    o("car", 860, 860, 190, 90),
    o("car", 1420, 600, 190, 90),
    o("crate", 500, 740, 90, 90),
    o("crate", 1830, 780, 90, 90),
    o("sandbag", 1060, 900, 160, 50),
    o("sandbag", 1200, 560, 160, 50),
  ];
  return {
    id: 4,
    name: "City Block",
    objective: "Take the block. Burning wrecks block alleys — do not stand in the fire.",
    newGun: 4,
    theme: CITY,
    decals: [
      d("asphalt", 0, 560, WORLD_W, 480),
      d("asphalt", 640, 0, 420, WORLD_H),
      d("asphalt", 1340, 0, 420, WORLD_H),
      d("concrete", 1060, 560, 300, 480),
    ],
    obstacles,
    fires: [
      { x: 800, y: 620, r: 62 },
      { x: 1500, y: 960, r: 62 },
      { x: 1180, y: 1000, r: 50 },
      { x: 480, y: 900, r: 55 },
    ],
    barrels: [
      { x: 700, y: 640, r: 20 },
      { x: 1720, y: 940, r: 20 },
      { x: 1040, y: 700, r: 20 },
    ],
    searchlights: [],
    playerStart: { x: 1200, y: 800 },
    gates: EDGE_GATES,
    waves: [
      { groups: [{ type: "rifleman", count: 3 }] },
      { groups: [{ type: "rifleman", count: 2 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "heavy", count: 1 }, { type: "rifleman", count: 2 }, { type: "rusher", count: 1 }] },
      { groups: [{ type: "rifleman", count: 3 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "heavy", count: 2 }, { type: "rifleman", count: 2 }, { type: "rusher", count: 1 }] },
    ],
    hpMult: 1.8,
    damageMult: 1.24,
  };
}

function depot(): LevelDef {
  const container = (x: number, y: number, w: number, h: number): Obstacle => o("container", x, y, w, h);
  const obstacles: Obstacle[] = [
    container(180, 160, 420, 150),
    container(180, 340, 420, 150),
    container(1800, 160, 420, 150),
    container(1800, 340, 420, 150),
    container(180, 1110, 420, 150),
    container(180, 1290, 420, 150),
    container(1800, 1110, 420, 150),
    container(1800, 1290, 420, 150),
    container(900, 200, 600, 150),
    container(900, 1250, 600, 150),
    container(860, 700, 150, 200),
    container(1390, 700, 150, 200),
    o("crate", 1080, 700, 90, 90),
    o("crate", 1230, 810, 90, 90),
    o("crate", 660, 640, 90, 90),
    o("crate", 1650, 880, 90, 90),
    o("sandbag", 1060, 960, 200, 50),
    o("sandbag", 1140, 590, 200, 50),
    o("car", 460, 760, 190, 90),
    o("car", 1760, 700, 190, 90),
    o("fence", 1000, 520, 400, 22),
    o("fence", 1000, 1058, 400, 22),
  ];
  return {
    id: 5,
    name: "Depot Yard",
    objective: "Break the captain's line. He calls reinforcements — use the marksman.",
    newGun: 5,
    theme: DEPOT,
    decals: [
      d("concrete", 0, 520, WORLD_W, 560),
      d("paved", 1000, 0, 400, WORLD_H),
      d("dirt", 600, 380, 1200, 140),
    ],
    obstacles,
    fires: [],
    barrels: [
      { x: 820, y: 600, r: 20 },
      { x: 1580, y: 1000, r: 20 },
      { x: 1150, y: 480, r: 20 },
      { x: 1250, y: 1120, r: 20 },
    ],
    searchlights: [],
    playerStart: { x: 1200, y: 800 },
    gates: EDGE_GATES,
    waves: [
      { groups: [{ type: "rifleman", count: 3 }] },
      { groups: [{ type: "rusher", count: 3 }, { type: "rifleman", count: 2 }] },
      { groups: [{ type: "heavy", count: 1 }, { type: "rifleman", count: 3 }] },
      { groups: [{ type: "captain", count: 1 }, { type: "rifleman", count: 2 }] },
      { groups: [{ type: "heavy", count: 2 }, { type: "rusher", count: 3 }] },
      { groups: [{ type: "captain", count: 1 }, { type: "heavy", count: 1 }, { type: "rifleman", count: 3 }] },
    ],
    hpMult: 2.15,
    damageMult: 1.32,
  };
}

function night(): LevelDef {
  const obstacles: Obstacle[] = [
    o("sandbag", 900, 560, 220, 50),
    o("sandbag", 900, 610, 50, 120),
    o("sandbag", 1280, 560, 220, 50),
    o("sandbag", 1450, 610, 50, 120),
    o("sandbag", 900, 990, 220, 50),
    o("sandbag", 1280, 990, 220, 50),
    o("sandbag", 1050, 380, 300, 50),
    o("sandbag", 1050, 1170, 300, 50),
    o("house", 140, 160, 380, 260),
    o("house", 1880, 160, 380, 260),
    o("house", 140, 1180, 380, 260),
    o("house", 1880, 1180, 380, 260),
    o("crate", 620, 700, 90, 90),
    o("crate", 1690, 820, 90, 90),
    o("crate", 700, 1000, 90, 90),
    o("crate", 1610, 520, 90, 90),
    o("rock", 380, 720, 130, 120),
    o("rock", 1900, 740, 130, 120),
    o("container", 760, 220, 380, 140),
    o("container", 1260, 1240, 380, 140),
    o("car", 1090, 900, 190, 90),
    o("wall", 200, 520, 320, 40),
    o("wall", 1880, 1040, 320, 40),
  ];
  const lights: Searchlight[] = [
    { x: 560, y: 420, angle: Math.PI * 0.25, spread: 0.34, length: 620, sweep: 0.5, speed: 0.5 },
    { x: 1840, y: 420, angle: Math.PI * 0.75, spread: 0.34, length: 620, sweep: 0.5, speed: 0.42 },
    { x: 560, y: 1180, angle: -Math.PI * 0.25, spread: 0.34, length: 620, sweep: 0.5, speed: 0.46 },
    { x: 1840, y: 1180, angle: -Math.PI * 0.75, spread: 0.34, length: 620, sweep: 0.5, speed: 0.38 },
  ];
  return {
    id: 6,
    name: "Night Outpost",
    objective: "Hold the outpost at night. Kill the captain and his guards.",
    newGun: 6,
    theme: NIGHT,
    decals: [
      d("grass", 40, 40, WORLD_W - 80, WORLD_H - 80),
      d("dirt", 0, 700, WORLD_W, 200),
      d("dirt", 1100, 0, 200, WORLD_H),
      d("paved", 880, 520, 640, 560),
    ],
    obstacles,
    fires: [
      { x: 420, y: 560, r: 50 },
      { x: 1980, y: 1040, r: 50 },
    ],
    barrels: [
      { x: 1000, y: 520, r: 20 },
      { x: 1400, y: 1080, r: 20 },
      { x: 700, y: 820, r: 20 },
      { x: 1700, y: 700, r: 20 },
    ],
    searchlights: lights,
    playerStart: { x: 1200, y: 800 },
    gates: EDGE_GATES,
    waves: [
      { groups: [{ type: "rifleman", count: 3 }, { type: "rusher", count: 1 }] },
      { groups: [{ type: "heavy", count: 2 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "rifleman", count: 3 }, { type: "rusher", count: 3 }] },
      { groups: [{ type: "heavy", count: 2 }, { type: "rifleman", count: 2 }, { type: "rusher", count: 2 }] },
      { groups: [{ type: "captain", count: 1 }, { type: "heavy", count: 2 }, { type: "rifleman", count: 2 }] },
    ],
    hpMult: 2.5,
    damageMult: 1.4,
  };
}

/** Open practice yard for the guided demo. No hazards, nothing to die to. */
function training(): LevelDef {
  const obstacles: Obstacle[] = [
    o("sandbag", 760, 560, 240, 50),
    o("crate", 1500, 620, 90, 90),
    o("crate", 1600, 620, 90, 90),
    o("crate", 1540, 720, 90, 90),
    o("wall", 500, 420, 300, 40),
    o("wall", 1600, 1100, 300, 40),
    o("car", 420, 1000, 190, 90),
    o("rock", 1900, 420, 130, 120),
    o("hay", 880, 1150, 90, 70),
    o("house", 120, 120, 300, 220),
    o("house", 1980, 1260, 300, 220),
  ];
  return {
    id: "demo",
    name: "Training Ground",
    objective: "Follow the captions. Every control, every gun.",
    newGun: null,
    theme: {
      soil: "#7C8A6A",
      soilDark: "#6B785B",
      grass: "#5F8A52",
      road: "#C9B48A",
      roadEdge: "#A8936B",
      paved: "#B4A98F",
      ambient: "rgba(255,240,200,0.10)",
      night: 0,
      water: "#3E6E8E",
    },
    decals: [
      d("grass", 40, 40, WORLD_W - 80, WORLD_H - 80),
      d("dirt", 0, 700, WORLD_W, 200),
      d("paved", 820, 420, 760, 760),
    ],
    obstacles,
    fires: [],
    barrels: [],
    searchlights: [],
    playerStart: { x: 1200, y: 800 },
    gates: [
      { x: 150, y: 800 },
      { x: 2250, y: 800 },
      { x: 1200, y: 150 },
      { x: 1200, y: 1450 },
    ],
    waves: [],
    hpMult: 0.8,
    damageMult: 0.8,
  };
}

const CAMPAIGN: LevelDef[] = [village(), market(), bridge(), city(), depot(), night()];
const TRAINING = training();

export const CAMPAIGN_LEVELS = CAMPAIGN;
export const TRAINING_LEVEL = TRAINING;

export function getLevel(id: LevelId): LevelDef {
  if (id === "demo") return TRAINING;
  const lv = CAMPAIGN[id - 1];
  if (!lv) throw new Error(`no level ${id}`);
  return lv;
}

export const MAX_LEVEL = 6;

export function waveEnemyCount(wave: WaveDef): number {
  return wave.groups.reduce((n, g) => n + g.count, 0);
}
