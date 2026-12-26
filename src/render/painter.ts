// Canvas painters for WARFRONT. Drawing only: no game rules live here.

import { WORLD_H, WORLD_W, clamp } from "../game/geometry";
import { ENEMIES } from "../game/enemies";
import type { Enemy, EnemyType, LevelDef, Obstacle, Player } from "../game/types";
import { BODY_R, World } from "../game/world";

type Ctx = CanvasRenderingContext2D;

// ------------------------------------------------------------------ palette

export const PALETTE = {
  charcoal: "#14181F",
  panel: "#1B212B",
  amber: "#F2A33A",
  teal: "#2FB8A6",
  crimson: "#E0453F",
  bone: "#F1EEE6",
};

const FACTION: Record<EnemyType, { vest: string; trim: string; helmet: string }> = {
  rifleman: { vest: "#5C6B3A", trim: "#7E8F52", helmet: "#3F4A28" },
  rusher: { vest: "#A6482B", trim: "#D06A43", helmet: "#6E2E1B" },
  heavy: { vest: "#3A3F47", trim: "#6B727D", helmet: "#24282E" },
  captain: { vest: "#8E6B1F", trim: "#F0C446", helmet: "#5E4511" },
};

const SKINS = ["#F2C9A0", "#E0AC7E", "#C68A5E", "#9C6A44", "#7A4F33"];

// ------------------------------------------------------------------- ground

function decalColor(kind: LevelDef["decals"][number]["kind"], theme: LevelDef["theme"]): string {
  switch (kind) {
    case "dirt":
      return theme.road;
    case "paved":
      return theme.paved;
    case "asphalt":
      return theme.road;
    case "grass":
      return theme.grass;
    case "plank":
      return "#8E6F4E";
    case "concrete":
      return theme.paved;
  }
}

export function paintGround(ctx: Ctx, level: LevelDef, time: number): void {
  const { theme } = level;
  ctx.fillStyle = theme.soil;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // Large soft soil blotches so the ground is never a flat field.
  for (let i = 0; i < 90; i++) {
    const x = ((i * 977) % WORLD_W) + 40;
    const y = ((i * 613) % WORLD_H) + 40;
    const r = 60 + ((i * 37) % 120);
    ctx.fillStyle = i % 2 === 0 ? theme.soilDark : theme.soil;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.6, (i % 7) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (const d of level.decals) {
    ctx.fillStyle = decalColor(d.kind, theme);
    ctx.fillRect(d.x, d.y, d.w, d.h);
    ctx.strokeStyle = theme.roadEdge;
    ctx.lineWidth = 6;
    ctx.strokeRect(d.x + 3, d.y + 3, d.w - 6, d.h - 6);

    if (d.kind === "plank") {
      ctx.strokeStyle = "rgba(0,0,0,0.25)";
      ctx.lineWidth = 2;
      for (let y = d.y + 24; y < d.y + d.h; y += 24) {
        ctx.beginPath();
        ctx.moveTo(d.x, y);
        ctx.lineTo(d.x + d.w, y);
        ctx.stroke();
      }
    }
    if (d.kind === "asphalt") {
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 4;
      ctx.setLineDash([36, 30]);
      if (d.w > d.h) {
        ctx.beginPath();
        ctx.moveTo(d.x, d.y + d.h / 2);
        ctx.lineTo(d.x + d.w, d.y + d.h / 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(d.x + d.w / 2, d.y);
        ctx.lineTo(d.x + d.w / 2, d.y + d.h);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
  }

  // Pebbles and tufts for texture.
  for (let i = 0; i < 420; i++) {
    const x = (i * 733) % WORLD_W;
    const y = (i * 451) % WORLD_H;
    ctx.fillStyle = i % 3 === 0 ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.14)";
    ctx.fillRect(x, y, 5, 4);
  }

  // Water edge highlight on the bridge map.
  for (const o of level.obstacles) {
    if (o.kind !== "water") continue;
    ctx.fillStyle = theme.water;
    ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 26; i++) {
      const y = o.y + 20 + ((i * 47) % Math.max(1, o.h - 30));
      const x = o.x + ((i * 191 + Math.sin(time * 0.8 + i) * 20) % Math.max(1, o.w - 60));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 46, y);
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- obstacles

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(((n >> 16) & 255) + amount, 0, 255);
  const g = clamp(((n >> 8) & 255) + amount, 0, 255);
  const b = clamp((n & 255) + amount, 0, 255);
  return `rgb(${r},${g},${b})`;
}

function paintObstacle(ctx: Ctx, o: Obstacle, theme: LevelDef["theme"]): void {
  if (o.kind === "water") return;
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(o.x + 8, o.y + 10, o.w, o.h);

  switch (o.kind) {
    case "house": {
      const base = theme.night > 0.4 ? "#2B3344" : "#B79A78";
      ctx.fillStyle = base;
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.fillStyle = shade(base, -28);
      ctx.fillRect(o.x, o.y, o.w, o.h * 0.5);
      ctx.strokeStyle = shade(base, -60);
      ctx.lineWidth = 4;
      ctx.strokeRect(o.x + 2, o.y + 2, o.w - 4, o.h - 4);
      ctx.beginPath();
      ctx.moveTo(o.x, o.y + o.h / 2);
      ctx.lineTo(o.x + o.w, o.y + o.h / 2);
      ctx.stroke();
      ctx.fillStyle = theme.night > 0.4 ? "#FFD27A" : "#6E4A2E";
      ctx.fillRect(o.x + o.w / 2 - 16, o.y + o.h - 26, 32, 26);
      break;
    }
    case "wall":
    case "container": {
      const base = o.kind === "wall" ? (theme.night > 0.4 ? "#3A4252" : "#8C6B5A") : "#A5573A";
      ctx.fillStyle = base;
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = shade(base, -40);
      ctx.lineWidth = 3;
      ctx.strokeRect(o.x + 1.5, o.y + 1.5, o.w - 3, o.h - 3);
      if (o.kind === "container") {
        ctx.strokeStyle = shade(base, -26);
        ctx.lineWidth = 2;
        for (let x = o.x + 24; x < o.x + o.w; x += 24) {
          ctx.beginPath();
          ctx.moveTo(x, o.y + 4);
          ctx.lineTo(x, o.y + o.h - 4);
          ctx.stroke();
        }
      }
      break;
    }
    case "car": {
      ctx.fillStyle = "#4A5560";
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.fillStyle = "#2C333B";
      ctx.fillRect(o.x + 26, o.y + 10, o.w - 52, o.h - 20);
      ctx.fillStyle = "#7FA8C4";
      ctx.fillRect(o.x + 34, o.y + 14, 30, o.h - 28);
      ctx.fillRect(o.x + o.w - 64, o.y + 14, 30, o.h - 28);
      break;
    }
    case "crate": {
      ctx.fillStyle = "#B98952";
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = "#7A5630";
      ctx.lineWidth = 5;
      ctx.strokeRect(o.x + 3, o.y + 3, o.w - 6, o.h - 6);
      ctx.beginPath();
      ctx.moveTo(o.x + 6, o.y + 6);
      ctx.lineTo(o.x + o.w - 6, o.y + o.h - 6);
      ctx.stroke();
      break;
    }
    case "hay": {
      ctx.fillStyle = "#D8B75A";
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = "#A88A38";
      ctx.lineWidth = 3;
      ctx.strokeRect(o.x + 3, o.y + 3, o.w - 6, o.h - 6);
      break;
    }
    case "fence": {
      ctx.fillStyle = "#7A5C3C";
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.fillStyle = "#5E452B";
      if (o.w > o.h) {
        for (let x = o.x; x < o.x + o.w; x += 34) ctx.fillRect(x, o.y - 4, 10, o.h + 8);
      } else {
        for (let y = o.y; y < o.y + o.h; y += 34) ctx.fillRect(o.x - 4, y, o.w + 8, 10);
      }
      break;
    }
    case "rock": {
      ctx.fillStyle = "#7C838C";
      ctx.beginPath();
      ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#9AA2AC";
      ctx.beginPath();
      ctx.ellipse(o.x + o.w / 2 - 12, o.y + o.h / 2 - 12, o.w / 3, o.h / 3, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "sandbag": {
      ctx.fillStyle = "#A8976E";
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = "#6E5F41";
      ctx.lineWidth = 3;
      const along = o.w > o.h;
      const n = Math.max(2, Math.round((along ? o.w : o.h) / 40));
      for (let i = 0; i < n; i++) {
        const bx = along ? o.x + (i * o.w) / n : o.x;
        const by = along ? o.y : o.y + (i * o.h) / n;
        const bw = along ? o.w / n : o.w;
        const bh = along ? o.h : o.h / n;
        ctx.beginPath();
        ctx.roundRect(bx + 2, by + 2, bw - 4, bh - 4, 10);
        ctx.stroke();
      }
      break;
    }
    case "stall": {
      ctx.fillStyle = "#6E4A2E";
      ctx.fillRect(o.x, o.y, o.w, o.h);
      const colors = ["#D9534F", "#F2A33A", "#3FA796", "#6A8FD8"];
      const stripe = o.w / 5;
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = colors[i % colors.length] ?? "#D9534F";
        ctx.fillRect(o.x + i * stripe, o.y, stripe, o.h * 0.55);
      }
      break;
    }
  }
  ctx.restore();
}

export function paintObstacles(ctx: Ctx, level: LevelDef): void {
  for (const o of level.obstacles) paintObstacle(ctx, o, level.theme);
}

// ------------------------------------------------------------------ fighters

function drawGun(ctx: Ctx, len: number, thick: number, body: string, tip: string): void {
  ctx.fillStyle = "#14161A";
  ctx.fillRect(0, -thick / 2, len, thick);
  ctx.fillStyle = body;
  ctx.fillRect(4, -thick / 2 - 1, len * 0.45, thick + 2);
  ctx.fillStyle = tip;
  ctx.fillRect(len - 6, -thick / 2, 6, thick);
}

/**
 * A readable top-down human: legs, torso, two arms, head with hair, eyes and
 * mouth, and a gun held in the hands pointing along the aim direction.
 */
export function drawFighter(
  ctx: Ctx,
  x: number,
  y: number,
  aim: number,
  walkPhase: number,
  moving: boolean,
  colors: { vest: string; trim: string; helmet: string; skin: string; hair: string },
  gun: { len: number; thick: number; body: string; tip: string },
  opts: { flash?: number; alpha?: number; fall?: number; scale?: number } = {},
): void {
  const scale = opts.scale ?? 1;
  const swing = moving ? Math.sin(walkPhase) : 0;
  const fall = opts.fall ?? 0;

  ctx.save();
  ctx.translate(x, y);
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  // Death: the body tips over sideways.
  ctx.rotate(fall * 1.35);
  ctx.scale(scale * (1 + fall * 0.15), scale);

  // Shadow
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  ctx.beginPath();
  ctx.ellipse(0, 20, 20, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Legs (drawn along the body's forward axis, which is the aim direction)
  ctx.save();
  ctx.rotate(aim);
  const legLen = 20;
  const legW = 9;
  ctx.fillStyle = "#2A2F38";
  // Left leg forward / right leg back, alternating with the walk cycle.
  ctx.fillRect(swing * 9 - 2, -11, legLen, legW);
  ctx.fillRect(-swing * 9 - 2, 2, legLen, legW);
  // Boots
  ctx.fillStyle = "#15171B";
  ctx.fillRect(swing * 9 + legLen - 6, -11, 6, legW);
  ctx.fillRect(-swing * 9 + legLen - 6, 2, 6, legW);
  ctx.restore();

  // Torso
  ctx.fillStyle = colors.vest;
  ctx.beginPath();
  ctx.roundRect(-13, -15, 26, 30, 9);
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.6)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = colors.trim;
  ctx.fillRect(-13, -4, 26, 6);

  // Arms and gun rotate with the aim.
  ctx.save();
  ctx.rotate(aim);
  const reach = 13 + swing * 3;
  ctx.fillStyle = colors.vest;
  ctx.fillRect(0, -16, reach, 8);
  ctx.fillRect(0, 8, reach, 8);
  ctx.fillStyle = colors.skin;
  ctx.beginPath();
  ctx.arc(reach + 1, -12, 4.5, 0, Math.PI * 2);
  ctx.arc(reach + 1, 12, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(4, 0);
  drawGun(ctx, gun.len, gun.thick, gun.body, gun.tip);
  ctx.restore();
  ctx.restore();

  // Head
  ctx.fillStyle = colors.skin;
  ctx.beginPath();
  ctx.arc(0, -6, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.55)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Helmet on the back half, face on the front half.
  ctx.save();
  ctx.translate(0, -6);
  ctx.rotate(aim);
  ctx.fillStyle = colors.helmet;
  ctx.beginPath();
  ctx.arc(-2, 0, 12.5, Math.PI * 0.5, Math.PI * 1.5);
  ctx.fill();
  // Hair line under the helmet
  ctx.fillStyle = colors.hair;
  ctx.beginPath();
  ctx.arc(-1, 0, 11.5, Math.PI * 0.62, Math.PI * 1.38);
  ctx.fill();
  // Eyes
  ctx.fillStyle = "#14161A";
  ctx.beginPath();
  ctx.arc(6, -4.5, 1.9, 0, Math.PI * 2);
  ctx.arc(6, 4.5, 1.9, 0, Math.PI * 2);
  ctx.fill();
  // Mouth
  ctx.strokeStyle = "#5A2E22";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(8.5, -2.6);
  ctx.quadraticCurveTo(10.2, 0, 8.5, 2.6);
  ctx.stroke();
  ctx.restore();

  if (opts.flash && opts.flash > 0) {
    ctx.globalAlpha = Math.min(1, opts.flash * 8);
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(0, -4, 30, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

const PLAYER_GUN = { len: 30, thick: 7, body: "#2FB8A6", tip: "#F2A33A" };

function gunForEnemy(type: EnemyType): { len: number; thick: number; body: string; tip: string } {
  switch (type) {
    case "heavy":
      return { len: 30, thick: 9, body: "#22262C", tip: "#6B727D" };
    case "rusher":
      return { len: 22, thick: 6, body: "#7A3A22", tip: "#D06A43" };
    case "captain":
      return { len: 32, thick: 7, body: "#5E4511", tip: "#F0C446" };
    default:
      return { len: 28, thick: 6, body: "#3F4A28", tip: "#7E8F52" };
  }
}

export function paintPlayer(ctx: Ctx, p: Player, time: number): void {
  const blink = p.invuln > 0 && Math.floor(time * 20) % 2 === 0;
  drawFighter(
    ctx,
    p.x,
    p.y,
    p.aim,
    p.walkPhase,
    p.moving,
    { vest: "#2FB8A6", trim: "#F2A33A", helmet: "#16323A", skin: "#F2C9A0", hair: "#3A2A1E" },
    PLAYER_GUN,
    { flash: p.hurtFlash, alpha: blink ? 0.55 : 1, scale: 1.05 },
  );
}

export function paintEnemy(ctx: Ctx, e: Enemy): void {
  const f = FACTION[e.type];
  const skin = SKINS[e.seed % SKINS.length] ?? "#F2C9A0";
  const fall = e.alive ? 0 : Math.min(1, e.deadFor / 0.35);
  const alpha = e.alive ? 1 : Math.max(0, 1 - Math.max(0, e.deadFor - 0.2) / 0.8);
  drawFighter(
    ctx,
    e.x,
    e.y,
    e.aim,
    e.walkPhase,
    e.moving && e.alive,
    { vest: f.vest, trim: f.trim, helmet: f.helmet, skin, hair: "#241C16" },
    gunForEnemy(e.type),
    { flash: e.hitFlash, alpha, fall, scale: e.type === "heavy" ? 1.15 : e.type === "captain" ? 1.1 : 1 },
  );

  if (e.alive) {
    // Name and health bar so the type is readable at a glance.
    const def = ENEMIES[e.type];
    const w = 46;
    const bx = e.x - w / 2;
    const by = e.y - 44;
    ctx.fillStyle = "rgba(10,12,16,0.85)";
    ctx.fillRect(bx - 1, by - 1, w + 2, 8);
    ctx.fillStyle = e.hp / e.maxHp > 0.4 ? "#E0453F" : "#F2A33A";
    ctx.fillRect(bx, by, w * clamp(e.hp / e.maxHp, 0, 1), 6);
    ctx.font = "600 11px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#F1EEE6";
    ctx.fillText(def.label, e.x, by - 5);
    if (e.state === "cover") {
      ctx.fillStyle = "#F2A33A";
      ctx.fillText("in cover", e.x, by - 18);
    }
  }
}

// -------------------------------------------------------------------- world

export function paintHazards(ctx: Ctx, world: World, time: number): void {
  for (const f of world.level.fires) {
    const g = ctx.createRadialGradient(f.x, f.y, 6, f.x, f.y, f.r);
    g.addColorStop(0, "rgba(255,230,150,0.95)");
    g.addColorStop(0.55, "rgba(255,140,40,0.75)");
    g.addColorStop(1, "rgba(180,40,20,0.15)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fill();
    // Flickering tongues so the danger reads as fire.
    ctx.fillStyle = "#FFE08A";
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + time * 0.9;
      const rr = f.r * (0.35 + 0.3 * Math.sin(time * 5 + i * 2));
      ctx.beginPath();
      ctx.arc(f.x + Math.cos(a) * rr, f.y + Math.sin(a) * rr, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(224,69,63,0.9)";
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  for (const b of world.barrels) {
    if (!b.alive) continue;
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(b.x + 4, b.y + 6, b.r, b.r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#B83A2E";
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#5E1A14";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#F2A33A";
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#14181F";
    ctx.font = "800 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("!", b.x, b.y + 5);
  }

  for (const t of world.targets) {
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(t.x + 4, t.y + 8, t.r, t.r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    const rings = ["#F1EEE6", "#E0453F", "#F1EEE6", "#E0453F"];
    rings.forEach((c, i) => {
      ctx.fillStyle = t.hitFlash > 0 ? "#FFFFFF" : c;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r * (1 - i * 0.25), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = "#14181F";
    ctx.font = "700 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("TARGET", t.x, t.y + t.r + 18);
  }
}

export function paintDemoMarkers(ctx: Ctx, world: World, time: number): void {
  const d = world.demo;
  if (!d) return;
  const pulse = 0.6 + 0.4 * Math.sin(time * 4);
  if (d.step === "sprint" && world.demoCircle) {
    const c = world.demoCircle;
    ctx.strokeStyle = `rgba(242,163,58,${pulse})`;
    ctx.lineWidth = 6;
    ctx.setLineDash([18, 12]);
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(242,163,58,0.18)";
    ctx.fill();
    ctx.fillStyle = "#F2A33A";
    ctx.font = "700 16px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("SPRINT HERE", c.x, c.y + 6);
  }
  if (d.step === "cover" && world.demoCover) {
    const c = world.demoCover;
    ctx.strokeStyle = `rgba(47,184,166,${pulse})`;
    ctx.lineWidth = 5;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(47,184,166,0.16)";
    ctx.fill();
  }
}

export function paintBullets(ctx: Ctx, world: World): void {
  for (const b of world.bullets) {
    const len = 26;
    const sp = Math.hypot(b.vx, b.vy) || 1;
    const tx = b.x - (b.vx / sp) * len;
    const ty = b.y - (b.vy / sp) * len;
    ctx.strokeStyle = b.color;
    ctx.lineWidth = b.kind === 6 ? 6 : 3.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    if (b.kind === 6) {
      ctx.fillStyle = "rgba(122,246,255,0.35)";
      ctx.beginPath();
      ctx.arc(b.x, b.y, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineCap = "butt";
  }
}

export function paintEffects(ctx: Ctx, world: World): void {
  for (const s of world.sparks) {
    const k = 1 - s.age / s.life;
    ctx.globalAlpha = Math.max(0, k);
    ctx.fillStyle = s.color;
    ctx.fillRect(s.x - s.size / 2, s.y - s.size / 2, s.size, s.size);
  }
  ctx.globalAlpha = 1;

  for (const f of world.flashes) {
    const k = 1 - f.age / f.life;
    ctx.save();
    ctx.globalAlpha = Math.max(0, k);
    ctx.translate(f.x, f.y);
    ctx.rotate(f.angle);
    ctx.fillStyle = f.color;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(f.size, -f.size * 0.35);
    ctx.lineTo(f.size * 1.5, 0);
    ctx.lineTo(f.size, f.size * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  for (const t of world.pops) {
    const k = 1 - t.age / t.life;
    ctx.globalAlpha = Math.max(0, k);
    ctx.font = "800 20px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.strokeStyle = "rgba(0,0,0,0.85)";
    ctx.lineWidth = 4;
    ctx.strokeText(t.text, t.x, t.y);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.globalAlpha = 1;
}

/** Night overlay with warm searchlight cones cut back out of it. */
export function paintLighting(
  ctx: Ctx,
  world: World,
  viewW: number,
  viewH: number,
  camX: number,
  camY: number,
): void {
  const { theme, searchlights } = world.level;
  if (theme.night <= 0) {
    ctx.fillStyle = theme.ambient;
    ctx.fillRect(0, 0, viewW, viewH);
    return;
  }
  const canvas = ctx.canvas;
  if (canvas.width !== viewW || canvas.height !== viewH) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = `rgba(6,10,22,${theme.night})`;
  ctx.fillRect(0, 0, viewW, viewH);
  // Cones are world-space, so they stay attached to the map as the camera moves.
  ctx.setTransform(1, 0, 0, 1, -Math.round(camX), -Math.round(camY));
  ctx.globalCompositeOperation = "lighter";
  for (const l of searchlights) {
    const a = l.angle + Math.sin(world.time * l.speed) * l.sweep;
    const g = ctx.createRadialGradient(l.x, l.y, 10, l.x, l.y, l.length);
    g.addColorStop(0, "rgba(255,226,160,0.5)");
    g.addColorStop(1, "rgba(255,226,160,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(l.x, l.y);
    ctx.arc(l.x, l.y, l.length, a - l.spread, a + l.spread);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function bodyRadius(): number {
  return BODY_R;
}
