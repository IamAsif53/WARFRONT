// Procedural PBR texture library. Every map is generated on a canvas at
// startup: no image files ship with the game. Each set is albedo + bump +
// roughness so surfaces catch light instead of reading as flat fills.

import * as THREE from "three";

export interface TextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const CACHE = new Map<string, TextureSet>();

function rng(seed: number): () => number {
  let s = seed * 2654435761 >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvas(size: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  return { c, g };
}

function finish(c: HTMLCanvasElement, srgb: boolean, repeat: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Speckle an albedo canvas with grit so no surface is a flat fill. */
function grit(g: CanvasRenderingContext2D, size: number, r: () => number, count: number, dark: string, light: string): void {
  for (let i = 0; i < count; i++) {
    g.fillStyle = r() > 0.5 ? dark : light;
    g.globalAlpha = 0.05 + r() * 0.12;
    const w = 1 + r() * 3;
    g.fillRect(r() * size, r() * size, w, w);
  }
  g.globalAlpha = 1;
}

/** Soft blotches of tonal variation, drawn wrapped so the tile stays seamless. */
function blotches(g: CanvasRenderingContext2D, size: number, r: () => number, count: number, color: string, maxR: number): void {
  for (let i = 0; i < count; i++) {
    const x = r() * size;
    const y = r() * size;
    const rad = 20 + r() * maxR;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
        grad.addColorStop(0, color);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        g.globalAlpha = 0.16;
        g.fillStyle = grad;
        g.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
      }
    }
  }
  g.globalAlpha = 1;
}

/**
 * Build (or fetch) a texture set. `paint` draws into three canvases at once:
 * albedo in colour, bump in greyscale (white = raised), roughness in
 * greyscale (white = rough).
 */
function build(
  key: string,
  size: number,
  repeat: number,
  paint: (a: CanvasRenderingContext2D, b: CanvasRenderingContext2D, ro: CanvasRenderingContext2D, size: number, r: () => number) => void,
  seed: number,
): TextureSet {
  const hit = CACHE.get(key);
  if (hit) return hit;
  const A = canvas(size);
  const B = canvas(size);
  const R = canvas(size);
  paint(A.g, B.g, R.g, size, rng(seed));
  const set: TextureSet = {
    map: finish(A.c, true, repeat),
    bumpMap: finish(B.c, false, repeat),
    roughnessMap: finish(R.c, false, repeat),
  };
  CACHE.set(key, set);
  return set;
}

/** Grey base for bump/roughness canvases. */
function fillGrey(g: CanvasRenderingContext2D, size: number, v: number): void {
  g.fillStyle = `rgb(${v},${v},${v})`;
  g.fillRect(0, 0, size, size);
}

// --------------------------------------------------------------- surfaces

export function pavingTextures(base: string, accent: string, seed = 7): TextureSet {
  return build(`paving:${base}:${accent}:${seed}`, 1024, 1, (a, b, ro, size, r) => {
    a.fillStyle = base;
    a.fillRect(0, 0, size, size);
    fillGrey(b, size, 128);
    fillGrey(ro, size, 215);
    blotches(a, size, r, 26, accent, 150);
    blotches(a, size, r, 14, "rgba(255,255,255,0.5)", 90);
    blotches(a, size, r, 12, "rgba(40,30,20,0.6)", 110);
    grit(a, size, r, 22000, "#3a3028", "#fff6e6");

    // Slab joints: a recessed seam in both the albedo and the bump.
    const slab = size / 8;
    for (let i = 0; i <= 8; i++) {
      const p = i * slab;
      for (const g of [a, b, ro]) {
        g.fillStyle = g === a ? "rgba(30,24,18,0.55)" : g === b ? "rgb(40,40,40)" : "rgb(250,250,250)";
        g.fillRect(p - 2, 0, 4, size);
        g.fillRect(0, p - 2, size, 4);
      }
    }
    // Per-slab tonal shift so the grid never looks mechanical.
    for (let x = 0; x < 8; x++) {
      for (let y = 0; y < 8; y++) {
        a.globalAlpha = 0.05 + r() * 0.12;
        a.fillStyle = r() > 0.5 ? "#ffffff" : "#000000";
        a.fillRect(x * slab + 2, y * slab + 2, slab - 4, slab - 4);
      }
    }
    a.globalAlpha = 1;

    // Tire scuffs.
    a.strokeStyle = "rgba(25,22,20,0.22)";
    for (let i = 0; i < 5; i++) {
      a.lineWidth = 8 + r() * 10;
      a.beginPath();
      const y = r() * size;
      a.moveTo(0, y);
      a.bezierCurveTo(size * 0.3, y + (r() - 0.5) * 200, size * 0.7, y + (r() - 0.5) * 200, size, y);
      a.stroke();
    }
    // Bump grain and pitting.
    for (let i = 0; i < 9000; i++) {
      const v = 110 + Math.floor(r() * 60);
      b.fillStyle = `rgb(${v},${v},${v})`;
      b.fillRect(r() * size, r() * size, 1 + r() * 3, 1 + r() * 3);
    }
    for (let i = 0; i < 400; i++) {
      b.fillStyle = "rgb(70,70,70)";
      b.beginPath();
      b.arc(r() * size, r() * size, 1 + r() * 3, 0, Math.PI * 2);
      b.fill();
    }
  }, seed);
}

export function wallTextures(base: string, seed = 11, stencil = "SECTOR 01"): TextureSet {
  return build(`wall:${base}:${seed}:${stencil}`, 1024, 1, (a, b, ro, size, r) => {
    a.fillStyle = base;
    a.fillRect(0, 0, size, size);
    fillGrey(b, size, 135);
    fillGrey(ro, size, 205);
    blotches(a, size, r, 20, "rgba(0,0,0,0.5)", 140);
    blotches(a, size, r, 16, "rgba(255,255,255,0.4)", 110);
    grit(a, size, r, 20000, "#2b2b2e", "#e9e9ee");

    // Formwork panel seams with tie holes.
    const panel = size / 4;
    for (let i = 0; i < 4; i++) {
      const p = i * panel;
      a.fillStyle = "rgba(20,20,24,0.5)";
      a.fillRect(p - 2, 0, 4, size);
      a.fillRect(0, p - 2, size, 4);
      b.fillStyle = "rgb(45,45,45)";
      b.fillRect(p - 3, 0, 6, size);
      b.fillRect(0, p - 3, size, 6);
      for (const hx of [0.25, 0.75]) {
        for (const hy of [0.25, 0.75]) {
          const x = p + panel * hx;
          const y = p + panel * hy;
          a.fillStyle = "rgba(15,15,18,0.7)";
          a.beginPath();
          a.arc(x, y, 6, 0, Math.PI * 2);
          a.fill();
          b.fillStyle = "rgb(30,30,30)";
          b.beginPath();
          b.arc(x, y, 7, 0, Math.PI * 2);
          b.fill();
        }
      }
    }
    // Rainwater streaks running down from the top.
    for (let i = 0; i < 60; i++) {
      const x = r() * size;
      const len = 80 + r() * 420;
      const grad = a.createLinearGradient(0, 0, 0, len);
      grad.addColorStop(0, "rgba(30,28,26,0.34)");
      grad.addColorStop(1, "rgba(30,28,26,0)");
      a.fillStyle = grad;
      a.fillRect(x, 0, 3 + r() * 9, len);
    }
    // Base grime.
    const grime = a.createLinearGradient(0, size * 0.72, 0, size);
    grime.addColorStop(0, "rgba(24,20,16,0)");
    grime.addColorStop(1, "rgba(24,20,16,0.6)");
    a.fillStyle = grime;
    a.fillRect(0, size * 0.72, size, size * 0.28);

    // Stencil and hazard band, low on the wall.
    a.font = "900 54px system-ui, sans-serif";
    a.fillStyle = "rgba(240,236,226,0.5)";
    a.fillText(stencil, size * 0.08, size * 0.62);
    a.font = "900 26px system-ui, sans-serif";
    a.fillText("WARFRONT // RESTRICTED", size * 0.08, size * 0.68);
    const bandY = size * 0.78;
    const bandH = size * 0.05;
    a.save();
    a.beginPath();
    a.rect(0, bandY, size, bandH);
    a.clip();
    a.fillStyle = "#e9b02a";
    a.fillRect(0, bandY, size, bandH);
    a.fillStyle = "#16181c";
    for (let x = -bandH; x < size + bandH; x += bandH * 2) {
      a.beginPath();
      a.moveTo(x, bandY + bandH);
      a.lineTo(x + bandH, bandY);
      a.lineTo(x + bandH * 2, bandY);
      a.lineTo(x + bandH, bandY + bandH);
      a.closePath();
      a.fill();
    }
    a.restore();
    a.globalAlpha = 0.25;
    a.fillStyle = base;
    a.fillRect(0, bandY, size, bandH);
    a.globalAlpha = 1;
  }, seed);
}

export function corrugatedTextures(base: string, seed = 23): TextureSet {
  return build(`corrugated:${base}:${seed}`, 512, 1, (a, b, ro, size, r) => {
    a.fillStyle = base;
    a.fillRect(0, 0, size, size);
    fillGrey(b, size, 128);
    fillGrey(ro, size, 150);
    const rib = size / 16;
    for (let i = 0; i < 16; i++) {
      const x = i * rib;
      const g = a.createLinearGradient(x, 0, x + rib, 0);
      g.addColorStop(0, "rgba(0,0,0,0.34)");
      g.addColorStop(0.35, "rgba(255,255,255,0.2)");
      g.addColorStop(0.65, "rgba(255,255,255,0.06)");
      g.addColorStop(1, "rgba(0,0,0,0.34)");
      a.fillStyle = g;
      a.fillRect(x, 0, rib, size);
      const gb = b.createLinearGradient(x, 0, x + rib, 0);
      gb.addColorStop(0, "rgb(40,40,40)");
      gb.addColorStop(0.5, "rgb(235,235,235)");
      gb.addColorStop(1, "rgb(40,40,40)");
      b.fillStyle = gb;
      b.fillRect(x, 0, rib, size);
    }
    blotches(a, size, r, 12, "rgba(120,60,20,0.7)", 90);
    grit(a, size, r, 6000, "#201814", "#ffffff");
    // Chipped paint on the rib crests.
    for (let i = 0; i < 260; i++) {
      a.fillStyle = r() > 0.5 ? "#4a4038" : "#8a8f96";
      a.globalAlpha = 0.5 + r() * 0.4;
      const w = 2 + r() * 6;
      a.fillRect(r() * size, r() * size, w, 1 + r() * 3);
      ro.fillStyle = "rgb(230,230,230)";
      ro.fillRect(r() * size, r() * size, w, 2);
    }
    a.globalAlpha = 1;
    // Roughness follows the ribs so the crest reads glossier than the valley.
    for (let i = 0; i < 16; i++) {
      ro.fillStyle = "rgba(255,255,255,0.35)";
      ro.fillRect(i * rib, 0, rib * 0.22, size);
    }
  }, seed);
}

export function crateTextures(base: string, seed = 37): TextureSet {
  return build(`crate:${base}:${seed}`, 512, 1, (a, b, ro, size, r) => {
    a.fillStyle = base;
    a.fillRect(0, 0, size, size);
    fillGrey(b, size, 130);
    fillGrey(ro, size, 200);
    const plank = size / 6;
    for (let i = 0; i < 6; i++) {
      const y = i * plank;
      a.globalAlpha = 0.08 + r() * 0.14;
      a.fillStyle = r() > 0.5 ? "#000000" : "#ffffff";
      a.fillRect(0, y, size, plank);
      a.globalAlpha = 1;
      // Wood grain streaks.
      for (let k = 0; k < 46; k++) {
        a.strokeStyle = r() > 0.5 ? "rgba(40,24,10,0.22)" : "rgba(255,230,190,0.14)";
        a.lineWidth = 1 + r() * 2;
        const gy = y + r() * plank;
        a.beginPath();
        a.moveTo(0, gy);
        a.bezierCurveTo(size * 0.3, gy + (r() - 0.5) * 8, size * 0.7, gy + (r() - 0.5) * 8, size, gy);
        a.stroke();
      }
      a.fillStyle = "rgba(20,12,6,0.7)";
      a.fillRect(0, y - 2, size, 4);
      b.fillStyle = "rgb(45,45,45)";
      b.fillRect(0, y - 3, size, 6);
    }
    // Frame and corner brackets.
    const f = size * 0.09;
    a.fillStyle = "rgba(30,20,12,0.5)";
    a.fillRect(0, 0, size, f);
    a.fillRect(0, size - f, size, f);
    a.fillRect(0, 0, f, size);
    a.fillRect(size - f, 0, f, size);
    b.fillStyle = "rgb(215,215,215)";
    b.fillRect(0, 0, size, f);
    b.fillRect(0, size - f, size, f);
    b.fillRect(0, 0, f, size);
    b.fillRect(size - f, 0, f, size);
    const corners: [number, number][] = [
      [0, 0],
      [size - f, 0],
      [0, size - f],
      [size - f, size - f],
    ];
    const bolts: [number, number][] = [
      [0.25, 0.25],
      [0.75, 0.25],
      [0.25, 0.75],
      [0.75, 0.75],
    ];
    for (const [cx, cy] of corners) {
      a.fillStyle = "#3c4046";
      a.fillRect(cx, cy, f, f);
      ro.fillStyle = "rgb(90,90,90)";
      ro.fillRect(cx, cy, f, f);
      a.fillStyle = "#9aa1a9";
      for (const [bx, by] of bolts) {
        a.beginPath();
        a.arc(cx + f * bx, cy + f * by, 3, 0, Math.PI * 2);
        a.fill();
      }
    }
    // Stencil icon.
    a.strokeStyle = "rgba(240,236,226,0.55)";
    a.lineWidth = 8;
    a.beginPath();
    a.arc(size / 2, size / 2, size * 0.13, 0, Math.PI * 2);
    a.moveTo(size / 2 - size * 0.09, size / 2);
    a.lineTo(size / 2 + size * 0.09, size / 2);
    a.moveTo(size / 2, size / 2 - size * 0.09);
    a.lineTo(size / 2, size / 2 + size * 0.09);
    a.stroke();
    grit(a, size, r, 5000, "#20140a", "#fff0d8");
  }, seed);
}

export function barrierTextures(base: string, seed = 41): TextureSet {
  return build(`barrier:${base}:${seed}`, 512, 1, (a, b, ro, size, r) => {
    a.fillStyle = base;
    a.fillRect(0, 0, size, size);
    fillGrey(b, size, 130);
    fillGrey(ro, size, 225);
    blotches(a, size, r, 14, "rgba(0,0,0,0.5)", 90);
    blotches(a, size, r, 10, "rgba(255,255,255,0.4)", 70);
    grit(a, size, r, 14000, "#2a2a2c", "#f0f0f2");
    for (let i = 0; i < 700; i++) {
      const x = r() * size;
      const y = r() * size;
      const rad = 1 + r() * 3;
      a.fillStyle = "rgba(20,20,22,0.5)";
      a.beginPath();
      a.arc(x, y, rad, 0, Math.PI * 2);
      a.fill();
      b.fillStyle = "rgb(55,55,55)";
      b.beginPath();
      b.arc(x, y, rad, 0, Math.PI * 2);
      b.fill();
    }
    // Hazard chevrons along the top lip.
    const bandY = size * 0.06;
    const bandH = size * 0.2;
    a.save();
    a.beginPath();
    a.rect(0, bandY, size, bandH);
    a.clip();
    a.fillStyle = "#f2b21c";
    a.fillRect(0, bandY, size, bandH);
    a.fillStyle = "#17191d";
    for (let x = -bandH; x < size + bandH; x += bandH * 1.6) {
      a.beginPath();
      a.moveTo(x, bandY + bandH);
      a.lineTo(x + bandH, bandY);
      a.lineTo(x + bandH * 1.8, bandY);
      a.lineTo(x + bandH * 0.8, bandY + bandH);
      a.closePath();
      a.fill();
    }
    a.restore();
    ro.fillStyle = "rgb(120,120,120)";
    ro.fillRect(0, bandY, size, bandH);
    // Wear over the paint.
    a.globalAlpha = 0.3;
    a.fillStyle = base;
    for (let i = 0; i < 300; i++) a.fillRect(r() * size, bandY + r() * bandH, 2 + r() * 8, 1 + r() * 3);
    a.globalAlpha = 1;
  }, seed);
}

export function sandbagTextures(base: string, seed = 51): TextureSet {
  return build(`sandbag:${base}:${seed}`, 256, 1, (a, b, ro, size, r) => {
    a.fillStyle = base;
    a.fillRect(0, 0, size, size);
    fillGrey(b, size, 140);
    fillGrey(ro, size, 235);
    blotches(a, size, r, 10, "rgba(60,40,20,0.6)", 50);
    grit(a, size, r, 6000, "#3a2c16", "#fff2d4");
    // Woven burlap cross-hatch.
    for (let i = 0; i < size; i += 4) {
      a.fillStyle = "rgba(50,36,18,0.16)";
      a.fillRect(i, 0, 1, size);
      a.fillRect(0, i, size, 1);
      b.fillStyle = "rgb(105,105,105)";
      b.fillRect(i, 0, 1, size);
      b.fillRect(0, i, size, 1);
    }
  }, seed);
}

export function brushedMetalTextures(base: string, seed = 61): TextureSet {
  return build(`brushed:${base}:${seed}`, 256, 1, (a, b, ro, size, r) => {
    a.fillStyle = base;
    a.fillRect(0, 0, size, size);
    fillGrey(b, size, 128);
    fillGrey(ro, size, 90);
    for (let i = 0; i < 900; i++) {
      const y = r() * size;
      const v = r() > 0.5 ? 255 : 0;
      a.fillStyle = `rgba(${v},${v},${v},${0.04 + r() * 0.07})`;
      a.fillRect(0, y, size, 1);
      const rv = 70 + Math.floor(r() * 70);
      ro.fillStyle = `rgb(${rv},${rv},${rv})`;
      ro.fillRect(0, y, size, 1);
      const bv = 110 + Math.floor(r() * 40);
      b.fillStyle = `rgb(${bv},${bv},${bv})`;
      b.fillRect(0, y, size, 1);
    }
    // Edge wear: brighter scratches.
    for (let i = 0; i < 80; i++) {
      a.fillStyle = "rgba(255,255,255,0.18)";
      a.fillRect(r() * size, r() * size, 10 + r() * 40, 1);
    }
  }, seed);
}

export function polymerTextures(base: string, seed = 71): TextureSet {
  return build(`polymer:${base}:${seed}`, 256, 1, (a, b, ro, size, r) => {
    a.fillStyle = base;
    a.fillRect(0, 0, size, size);
    fillGrey(b, size, 128);
    fillGrey(ro, size, 185);
    // Stippled grip texture.
    for (let i = 0; i < 4000; i++) {
      const x = r() * size;
      const y = r() * size;
      const v = 90 + Math.floor(r() * 120);
      b.fillStyle = `rgb(${v},${v},${v})`;
      b.fillRect(x, y, 2, 2);
      a.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.04})`;
      a.fillRect(x, y, 2, 2);
    }
  }, seed);
}

export function walnutTextures(seed = 81): TextureSet {
  return build(`walnut:${seed}`, 256, 1, (a, b, ro, size, r) => {
    a.fillStyle = "#7a4a22";
    a.fillRect(0, 0, size, size);
    fillGrey(b, size, 128);
    fillGrey(ro, size, 130);
    for (let i = 0; i < 240; i++) {
      const y = r() * size;
      a.strokeStyle = r() > 0.4 ? "rgba(42,20,8,0.35)" : "rgba(220,160,90,0.22)";
      a.lineWidth = 1 + r() * 2.5;
      a.beginPath();
      a.moveTo(0, y);
      a.bezierCurveTo(size * 0.3, y + (r() - 0.5) * 18, size * 0.7, y + (r() - 0.5) * 18, size, y);
      a.stroke();
      b.strokeStyle = "rgba(60,60,60,0.4)";
      b.lineWidth = 1;
      b.beginPath();
      b.moveTo(0, y);
      b.lineTo(size, y);
      b.stroke();
    }
  }, seed);
}

/** Dispose every cached set. Called when the renderer is torn down. */
export function disposeTextures(): void {
  for (const set of CACHE.values()) {
    set.map.dispose();
    set.bumpMap.dispose();
    set.roughnessMap.dispose();
  }
  CACHE.clear();
}
