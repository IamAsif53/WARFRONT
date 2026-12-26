// Procedural prop library. Every map is built from these, so the seven levels
// share one art pipeline and differ by layout, lighting and palette.
// Collision is unchanged: each prop is still exactly its simulation AABB.

import * as THREE from "three";
import type { Prop } from "../sim/types";
import { barrierTextures, corrugatedTextures, crateTextures, sandbagTextures, wallTextures, type TextureSet } from "./textures";

export interface PropTextures {
  concrete: TextureSet;
  metal: TextureSet;
  wood: TextureSet;
  sand: TextureSet;
  barrier: TextureSet;
}

/**
 * Build the shared prop texture set. `stencil` is the wall marking for this
 * level, so no two levels repeat the same painted designation.
 */
export function makePropTextures(stencil = "SECTOR 01"): PropTextures {
  return {
    concrete: wallTextures("#8D9096", 11, stencil),
    metal: corrugatedTextures("#8a9098", 23),
    wood: crateTextures("#A9793F", 37),
    sand: sandbagTextures("#B09A6C", 51),
    barrier: barrierTextures("#A9ACB1", 41),
  };
}

function tintOf(base: number, tint: number, amount: number): number {
  const c = new THREE.Color(base);
  c.offsetHSL(0, 0, (tint - 1) * amount);
  return c.getHex();
}

/** Standard material from a procedural PBR texture set. */
function pbr(set: TextureSet, color: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: set.map,
    bumpMap: set.bumpMap,
    bumpScale: 1.4,
    roughnessMap: set.roughnessMap,
    color,
    roughness,
    metalness,
  });
}

function boxMesh(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// Windows read as a dark cavity you cannot see into. A bright pane looked
// like a flat white square pasted on the wall. High metalness made the pane
// mirror the daytime sky and blow out at grazing angles, so it is kept a
// mostly diffuse dark surface with only a faint sheen.
const glassMat = (): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color: 0x10161d, roughness: 0.32, metalness: 0.35, envMapIntensity: 0.5 });

/**
 * Soft radial darkening laid on the ground under a prop. The directional
 * shadow map only darkens the side away from the sun, so without this the
 * lit edge of a crate or vehicle looks like it hovers above the paving.
 */
let AO_TEXTURE: THREE.CanvasTexture | null = null;
function aoTexture(): THREE.CanvasTexture {
  if (AO_TEXTURE) return AO_TEXTURE;
  const size = 128;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  // A feathered rectangle rather than a radial gradient: the plane is
  // stretched to each prop's aspect ratio, and a circle would leave the ends
  // of a long wall ungrounded while over-darkening its middle.
  const steps = 22;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const inset = size * (0.06 + t * 0.22);
    g.fillStyle = `rgba(0,0,0,${0.05 * (1 - t)})`;
    g.fillRect(inset, inset, size - inset * 2, size - inset * 2);
  }
  AO_TEXTURE = new THREE.CanvasTexture(c);
  return AO_TEXTURE;
}

const AO_MATERIAL = new THREE.MeshBasicMaterial({
  map: aoTexture(),
  transparent: true,
  depthWrite: false,
  opacity: 0.85,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
});

/** Build a contact shadow under a footprint of w x d metres centred on the origin. */
function contactShadow(w: number, d: number): THREE.Mesh {
  const pad = Math.min(1.6, 0.35 + Math.max(w, d) * 0.18);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w + pad, d + pad), AO_MATERIAL);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.015;
  m.renderOrder = 1;
  return m;
}

const lampMat = (color = 0xffd9a0, intensity = 2.4): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.3 });

/** A plain slab from a prop's bounding box, used for walls and buildings. */
function slab(box: Prop["box"], mat: THREE.Material, trim?: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const d = box.z1 - box.z0;
  g.add(boxMesh(w, h, d, mat, 0, h / 2, 0));
  if (trim) {
    g.add(boxMesh(w + 0.16, 0.18, d + 0.16, trim, 0, h + 0.09, 0));
    g.add(boxMesh(w + 0.1, 0.3, d + 0.1, trim, 0, 0.15, 0));
  }
  return g;
}

/** Buttress pillars along a wall so a long slab reads as built structure. */
function buttresses(g: THREE.Group, w: number, h: number, d: number, mat: THREE.Material): void {
  const along = w > d;
  const span = along ? w : d;
  const count = Math.max(2, Math.round(span / 4.5));
  for (let i = 0; i <= count; i++) {
    const t = -span / 2 + (i / count) * span;
    const p = along
      ? boxMesh(0.5, h + 0.25, d + 0.42, mat, t, (h + 0.25) / 2, 0)
      : boxMesh(w + 0.42, h + 0.25, 0.5, mat, 0, (h + 0.25) / 2, t);
    g.add(p);
  }
}

/** Angled razor-wire strands along the top of a wall. */
function razorWire(g: THREE.Group, w: number, h: number, d: number): void {
  const along = w > d;
  const span = along ? w : d;
  const wire = new THREE.MeshStandardMaterial({ color: 0x9aa1a9, roughness: 0.35, metalness: 0.9 });
  for (const dy of [0.3, 0.58]) {
    const strand = new THREE.Mesh(new THREE.BoxGeometry(along ? span : 0.03, 0.03, along ? 0.03 : span), wire);
    strand.position.set(0, h + dy, 0);
    g.add(strand);
  }
  const posts = Math.max(2, Math.round(span / 2.2));
  for (let i = 0; i <= posts; i++) {
    const t = -span / 2 + (i / posts) * span;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.06), wire);
    post.position.set(along ? t : 0, h + 0.34, along ? 0 : t);
    post.rotation.set(along ? 0 : 0.35, 0, along ? 0.35 : 0);
    g.add(post);
  }
}

export function buildProp(p: Prop, tex: PropTextures): THREE.Object3D {
  const b = p.box;
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  const d = b.z1 - b.z0;
  const cx = (b.x0 + b.x1) / 2;
  const cz = (b.z0 + b.z1) / 2;
  const tint = p.tint ?? 1;
  const g = new THREE.Group();
  g.position.set(cx, b.y0, cz);

  switch (p.kind) {
    case "wall": {
      const mat = pbr(tex.concrete, tintOf(0xc4c7cd, tint, 0.05), 0.92);
      const trim = new THREE.MeshStandardMaterial({ color: 0x55585e, roughness: 0.85 });
      const pillar = new THREE.MeshStandardMaterial({ color: 0x8b8f96, roughness: 0.9 });
      g.add(slab(b, mat, trim));
      buttresses(g, w, h, d, pillar);
      razorWire(g, w, h + 0.18, d);
      // Long footprints read better with a soft gradient than a hard strip.
      g.add(contactShadow(w, d));
      break;
    }
    case "building": {
      const wallMat = pbr(tex.concrete, tintOf(0xe0ccb2, tint, 0.06), 0.88);
      const trim = new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.85 });
      const base = new THREE.MeshStandardMaterial({ color: 0x6d6a66, roughness: 0.9 });
      g.add(slab(b, wallMat, trim));
      g.add(boxMesh(w + 0.7, 0.16, d + 0.7, trim, 0, h + 0.26, 0));
      g.add(boxMesh(w + 0.12, 0.5, d + 0.12, base, 0, 0.25, 0));
      // Rooftop AC units and an antenna mast.
      const ac = new THREE.MeshStandardMaterial({ color: 0x8f959c, roughness: 0.5, metalness: 0.6 });
      g.add(boxMesh(1.2, 0.7, 0.9, ac, w * 0.22, h + 0.62, d * 0.1));
      g.add(boxMesh(1.0, 0.55, 0.8, ac, -w * 0.25, h + 0.55, -d * 0.12));
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 2.6, 8), ac);
      mast.position.set(-w * 0.35, h + 1.6, d * 0.25);
      g.add(mast);
      // Recessed door.
      const door = new THREE.MeshStandardMaterial({ color: 0x3a2c22, roughness: 0.7 });
      const frame = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.8 });
      g.add(boxMesh(1.5, 2.4, 0.16, frame, 0, 1.2, d / 2 + 0.02));
      g.add(boxMesh(1.1, 2.1, 0.2, door, 0, 1.05, d / 2 + 0.04));
      // Windows with mullions and a sill, on both long faces.
      const glass = glassMat();
      const warm = lampMat(0xffc878, 1.6);
      const winY = Math.min(h - 1.2, 2.7);
      for (const side of [1, -1]) {
        for (const x of [-w / 4, w / 4]) {
          if (Math.abs(x) < 1.3 && side === 1) continue;
          const z = (side * d) / 2 + side * 0.02;
          // Dark recessed cavity, then the pane, then mullions in front of it.
          g.add(boxMesh(1.4, 1.3, 0.14, frame, x, winY, z));
          g.add(boxMesh(1.2, 1.1, 0.16, tint > 1.02 ? warm : glass, x, winY, z + side * 0.01));
          g.add(boxMesh(0.06, 1.1, 0.24, frame, x, winY, z + side * 0.04));
          g.add(boxMesh(1.2, 0.06, 0.24, frame, x, winY, z + side * 0.04));
          g.add(boxMesh(1.5, 0.08, 0.3, trim, x, winY - 0.7, z + side * 0.06));
        }
      }
      // Wall-mounted floodlight above the door.
      g.add(boxMesh(0.5, 0.14, 0.2, trim, 0, 2.75, d / 2 + 0.14));
      g.add(boxMesh(0.4, 0.1, 0.1, lampMat(0xfff0c8, 3.2), 0, 2.66, d / 2 + 0.2));
      break;
    }
    case "crate": {
      const mat = pbr(tex.wood, tintOf(0xe6ba7c, tint, 0.06), 0.82);
      const edge = new THREE.MeshStandardMaterial({ color: 0x6e4a24, roughness: 0.85 });
      const steel = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.4, metalness: 0.85 });
      g.add(boxMesh(w, h, d, mat, 0, h / 2, 0));
      const t = 0.09;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) g.add(boxMesh(t, h + 0.02, t, edge, (sx * (w - t)) / 2, h / 2, (sz * (d - t)) / 2));
      }
      g.add(boxMesh(w + 0.04, t, d + 0.04, edge, 0, h - t / 2, 0));
      g.add(boxMesh(w + 0.04, t, d + 0.04, edge, 0, t / 2, 0));
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          g.add(boxMesh(0.2, 0.06, 0.2, steel, sx * (w / 2 - 0.08), h + 0.02, sz * (d / 2 - 0.08)));
          g.add(boxMesh(0.2, 0.06, 0.2, steel, sx * (w / 2 - 0.08), 0.03, sz * (d / 2 - 0.08)));
        }
      }
      g.add(boxMesh(w + 0.02, 0.08, d + 0.02, steel, 0, h * 0.55, 0));
      break;
    }
    case "crateStack": {
      const mat = pbr(tex.wood, tintOf(0xe6ba7c, tint, 0.06), 0.82);
      const mat2 = pbr(tex.wood, 0xb08a52, 0.82);
      const edge = new THREE.MeshStandardMaterial({ color: 0x5e4020, roughness: 0.85 });
      const steel = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.4, metalness: 0.85 });
      const pallet = new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.9 });
      g.add(boxMesh(w + 0.1, 0.08, d + 0.1, pallet, 0, 0.04, 0));
      g.add(boxMesh(w, h * 0.55, d, mat, 0, h * 0.275, 0));
      g.add(boxMesh(w * 0.62, h * 0.45, d * 0.62, mat2, w * 0.12, h * 0.775, -d * 0.1));
      g.add(boxMesh(w + 0.05, 0.1, d + 0.05, edge, 0, h * 0.55, 0));
      g.add(boxMesh(w + 0.02, 0.08, d + 0.02, steel, 0, h * 0.28, 0));
      break;
    }
    case "container": {
      // Weathered harbor livery: rust red, industrial navy, ochre, faded teal.
      const colors = [0x9b3a2b, 0x243b55, 0xc48f2d, 0x2d6a6a];
      const base = colors[Math.abs(Math.round((tint - 1) * 10)) % colors.length] ?? 0x9b3a2b;
      const mat = pbr(tex.metal, base, 0.62, 0.45);
      const rib = new THREE.MeshStandardMaterial({ color: new THREE.Color(base).multiplyScalar(0.68), roughness: 0.6, metalness: 0.5 });
      const steel = new THREE.MeshStandardMaterial({ color: 0x3c4148, roughness: 0.45, metalness: 0.8 });
      g.add(boxMesh(w, h, d, mat, 0, h / 2, 0));
      const along = w > d;
      const span = along ? w : d;
      const count = Math.max(3, Math.round(span / 0.6));
      for (let i = 0; i < count; i++) {
        const t = -span / 2 + (i + 0.5) * (span / count);
        if (along) g.add(boxMesh(0.14, h - 0.3, d + 0.08, rib, t, h / 2, 0));
        else g.add(boxMesh(w + 0.08, h - 0.3, 0.14, rib, 0, h / 2, t));
      }
      g.add(boxMesh(w + 0.06, 0.16, d + 0.06, rib, 0, h - 0.08, 0));
      g.add(boxMesh(w + 0.06, 0.16, d + 0.06, rib, 0, 0.08, 0));
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          for (const sy of [0, h]) g.add(boxMesh(0.24, 0.2, 0.24, steel, sx * (w / 2 - 0.08), sy === 0 ? 0.1 : h - 0.1, sz * (d / 2 - 0.08)));
        }
      }
      for (const t of [-0.3, 0.3]) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, h * 0.86, 8), steel);
        bar.position.set(along ? w / 2 + 0.05 : t * d * 0.6, h / 2, along ? t * d * 0.6 : d / 2 + 0.05);
        g.add(bar);
      }
      break;
    }
    case "barrier": {
      const mat = pbr(tex.barrier, 0xd0d3d8, 0.9);
      const dark = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.9 });
      g.add(boxMesh(w, h * 0.22, d, mat, 0, h * 0.11, 0));
      g.add(boxMesh(w, h * 0.3, d * 0.8, mat, 0, h * 0.37, 0));
      g.add(boxMesh(w, h * 0.48, d * 0.56, mat, 0, h * 0.76, 0));
      for (const t of [-0.28, 0.28]) g.add(boxMesh(0.36, 0.12, d + 0.04, dark, t * w, 0.08, 0));
      break;
    }
    case "sandbag": {
      const mat = pbr(tex.sand, 0xd0ba8c, 0.95);
      const dark = pbr(tex.sand, 0xa18a5c, 0.95);
      const along = w > d;
      const span = along ? w : d;
      const rows = Math.max(2, Math.round(h / 0.3));
      const cols = Math.max(2, Math.round(span / 0.55));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const t = -span / 2 + (c + 0.5) * (span / cols) + (r % 2 === 0 ? 0 : span / cols / 2);
          if (Math.abs(t) > span / 2) continue;
          const bag = new THREE.Mesh(
            new THREE.BoxGeometry(along ? span / cols - 0.04 : w, h / rows - 0.02, along ? d : span / cols - 0.04),
            r % 2 === 0 ? mat : dark,
          );
          bag.position.set(along ? t : 0, (r + 0.5) * (h / rows), along ? 0 : t);
          bag.castShadow = true;
          bag.receiveShadow = true;
          g.add(bag);
        }
      }
      break;
    }
    case "car": {
      const paint = new THREE.MeshStandardMaterial({ color: tintOf(0x5f7650, tint, 0.1), roughness: 0.4, metalness: 0.6, envMapIntensity: 1.3 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.8 });
      const chrome = new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.12, metalness: 1, envMapIntensity: 1.7 });
      const glass = glassMat();
      const head = lampMat(0xfff4d6, 3.4);
      const tail = lampMat(0xff2e44, 2.6);
      const long = w > d;
      const car = new THREE.Group();
      if (!long) car.rotation.y = Math.PI / 2;
      const len = long ? w : d;
      const wid = long ? d : w;
      car.add(boxMesh(wid, h * 0.34, len, paint, 0, h * 0.36, 0));
      car.add(boxMesh(wid * 0.94, h * 0.1, len * 0.96, dark, 0, h * 0.14, 0));
      car.add(boxMesh(wid * 0.9, h * 0.1, len * 0.28, paint, 0, h * 0.56, -len * 0.34));
      car.add(boxMesh(wid * 0.9, h * 0.08, len * 0.2, paint, 0, h * 0.55, len * 0.38));
      const cabin = new THREE.Mesh(new THREE.CylinderGeometry(wid * 0.4, wid * 0.52, h * 0.34, 4, 1), glass);
      cabin.rotation.y = Math.PI / 4;
      cabin.scale.set(1, 1, (len * 0.46) / (wid * 0.52));
      cabin.position.set(0, h * 0.72, len * 0.04);
      cabin.castShadow = true;
      car.add(cabin);
      car.add(boxMesh(wid * 0.7, 0.06, len * 0.32, paint, 0, h * 0.9, len * 0.04));
      car.add(boxMesh(wid + 0.06, h * 0.12, 0.16, dark, 0, h * 0.24, -len / 2 - 0.04));
      car.add(boxMesh(wid + 0.06, h * 0.12, 0.16, dark, 0, h * 0.24, len / 2 + 0.04));
      car.add(boxMesh(wid * 0.5, h * 0.12, 0.06, chrome, 0, h * 0.38, -len / 2 - 0.03));
      for (const sx of [-1, 1]) {
        car.add(boxMesh(wid * 0.16, h * 0.09, 0.06, head, sx * wid * 0.34, h * 0.4, -len / 2 - 0.03));
        car.add(boxMesh(wid * 0.16, h * 0.08, 0.06, tail, sx * wid * 0.34, h * 0.42, len / 2 + 0.03));
        car.add(boxMesh(0.1, 0.1, 0.16, paint, sx * (wid / 2 + 0.06), h * 0.62, -len * 0.14));
        for (const sz of [-1, 1]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.26, 18), dark);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(sx * (wid / 2 - 0.1), 0.36, sz * (len / 2 - len * 0.22));
          wheel.castShadow = true;
          car.add(wheel);
          const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.28, 12), chrome);
          rim.rotation.z = Math.PI / 2;
          rim.position.copy(wheel.position);
          car.add(rim);
          car.add(boxMesh(0.1, 0.12, 0.86, dark, sx * (wid / 2 - 0.02), 0.66, sz * (len / 2 - len * 0.22)));
        }
      }
      g.add(car);
      break;
    }
    case "truck": {
      const cab = new THREE.MeshStandardMaterial({ color: tintOf(0x6a7a55, tint, 0.08), roughness: 0.5, metalness: 0.45, envMapIntensity: 1.2 });
      const bed = pbr(tex.metal, 0x58606a, 0.65, 0.5);
      const canvas = new THREE.MeshStandardMaterial({ map: tex.sand.map, color: 0x6f7358, roughness: 0.95 });
      const glass = glassMat();
      const tyre = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9 });
      const rim = new THREE.MeshStandardMaterial({ color: 0x9aa1a9, roughness: 0.3, metalness: 0.9 });
      const head = lampMat(0xfff4d6, 3);
      const long = w > d;
      const truck = new THREE.Group();
      if (!long) truck.rotation.y = Math.PI / 2;
      const len = long ? w : d;
      const wid = long ? d : w;
      truck.add(boxMesh(wid, h * 0.14, len * 0.94, bed, 0, h * 0.3, 0));
      truck.add(boxMesh(wid * 0.96, h * 0.5, len * 0.62, canvas, 0, h * 0.62, len * 0.14));
      truck.add(boxMesh(wid * 0.96, h * 0.62, len * 0.28, cab, 0, h * 0.56, -len * 0.35));
      truck.add(boxMesh(wid * 0.9, h * 0.3, 0.08, glass, 0, h * 0.66, -len * 0.5));
      truck.add(boxMesh(wid * 0.94, 0.08, len * 0.26, cab, 0, h * 0.88, -len * 0.35));
      truck.add(boxMesh(wid + 0.04, h * 0.14, 0.16, tyre, 0, h * 0.2, -len / 2 - 0.03));
      for (const sx of [-1, 1]) {
        truck.add(boxMesh(wid * 0.16, h * 0.1, 0.06, head, sx * wid * 0.34, h * 0.4, -len / 2 - 0.02));
        for (const t of [-0.36, 0.1, 0.36]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.3, 18), tyre);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(sx * (wid / 2 - 0.12), 0.48, t * len);
          wheel.castShadow = true;
          truck.add(wheel);
          const r = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.32, 12), rim);
          r.rotation.z = Math.PI / 2;
          r.position.copy(wheel.position);
          truck.add(r);
        }
      }
      g.add(truck);
      break;
    }
    case "pillar": {
      const mat = pbr(tex.concrete, 0xb9bcc1, 0.92);
      const cap = new THREE.MeshStandardMaterial({ color: 0x4f5257, roughness: 0.85 });
      const band = new THREE.MeshStandardMaterial({ color: 0xe9b02a, roughness: 0.6 });
      g.add(boxMesh(w, h, d, mat, 0, h / 2, 0));
      g.add(boxMesh(w + 0.3, 0.25, d + 0.3, cap, 0, h + 0.12, 0));
      g.add(boxMesh(w + 0.3, 0.3, d + 0.3, cap, 0, 0.15, 0));
      g.add(boxMesh(w + 0.02, 0.22, d + 0.02, band, 0, 1.2, 0));
      break;
    }
    case "tower": {
      const frame = pbr(tex.wood, 0x9a7446, 0.88);
      const cab = pbr(tex.wood, 0xb48e60, 0.88);
      const roof = new THREE.MeshStandardMaterial({ color: 0x3b332b, roughness: 0.85 });
      const steel = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.45, metalness: 0.8 });
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) g.add(boxMesh(0.3, h - 2, 0.3, frame, sx * (w / 2 - 0.15), (h - 2) / 2, sz * (d / 2 - 0.15)));
      }
      for (const y of [h * 0.25, h * 0.55]) {
        g.add(boxMesh(w, 0.14, 0.14, steel, 0, y, d / 2 - 0.15));
        g.add(boxMesh(w, 0.14, 0.14, steel, 0, y, -d / 2 + 0.15));
        g.add(boxMesh(0.14, 0.14, d, steel, w / 2 - 0.15, y, 0));
        g.add(boxMesh(0.14, 0.14, d, steel, -w / 2 + 0.15, y, 0));
      }
      g.add(boxMesh(w + 0.4, 0.25, d + 0.4, frame, 0, h - 2, 0));
      g.add(boxMesh(w, 1.5, d, cab, 0, h - 1.2, 0));
      g.add(boxMesh(w + 0.9, 0.2, d + 0.9, roof, 0, h - 0.35, 0));
      g.add(boxMesh(w * 0.7, 0.5, 0.08, lampMat(0xffc266, 1.4), 0, h - 1.1, d / 2 + 0.03));
      for (let y = 0.4; y < h - 2; y += 0.5) g.add(boxMesh(0.5, 0.05, 0.05, steel, 0, y, d / 2 + 0.06));
      break;
    }
    case "booth": {
      const wall = pbr(tex.concrete, 0xd0b48c, 0.88);
      const roof = new THREE.MeshStandardMaterial({ color: 0x2f4a52, roughness: 0.6, metalness: 0.3 });
      const frame = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.8 });
      const glass = glassMat();
      const warm = lampMat(0xffc878, 1.8);
      g.add(boxMesh(w, h, d, wall, 0, h / 2, 0));
      g.add(boxMesh(w + 0.16, 0.3, d + 0.16, frame, 0, 0.15, 0));
      g.add(boxMesh(w + 0.7, 0.22, d + 0.7, roof, 0, h + 0.11, 0));
      for (const side of [1, -1]) {
        const z = (side * d) / 2 + side * 0.02;
        g.add(boxMesh(w * 0.76, h * 0.34, 0.12, frame, 0, h * 0.66, z));
        // The -Z face is the one the player sees on approach: keep it dark so the
        // guardhouse reads as a room, not a lit panel.
        g.add(boxMesh(w * 0.68, h * 0.26, 0.16, side === 1 ? warm : glass, 0, h * 0.66, z + side * 0.01));
        g.add(boxMesh(0.05, h * 0.26, 0.24, frame, 0, h * 0.66, z + side * 0.04));
        g.add(boxMesh(w * 0.68, 0.05, 0.24, frame, 0, h * 0.66, z + side * 0.04));
      }
      g.add(boxMesh(0.34, 0.1, 0.1, lampMat(0xfff0c8, 3), 0, h + 0.28, d / 2 + 0.3));
      break;
    }
    case "furnace": {
      const shell = pbr(tex.metal, 0x5a5f67, 0.55, 0.6);
      const glow = new THREE.MeshStandardMaterial({ color: 0xff7a2a, emissive: 0xff5a1a, emissiveIntensity: 2.4, roughness: 0.4 });
      const steel = new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.4, metalness: 0.85 });
      g.add(boxMesh(w, h, d, shell, 0, h / 2, 0));
      g.add(boxMesh(w * 0.5, h * 0.35, 0.14, glow, 0, h * 0.35, d / 2 + 0.04));
      g.add(boxMesh(w * 0.3, 0.5, 0.14, glow, 0, h * 0.78, d / 2 + 0.04));
      for (let i = -2; i <= 2; i++) g.add(boxMesh(0.06, h * 0.36, 0.06, steel, i * w * 0.1, h * 0.35, d / 2 + 0.12));
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 1.8, 14), shell);
      stack.position.set(w * 0.22, h + 0.9, -d * 0.15);
      stack.castShadow = true;
      g.add(stack);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.12, 14), glow);
      cap.position.set(w * 0.22, h + 1.82, -d * 0.15);
      g.add(cap);
      g.add(boxMesh(w + 0.3, 0.3, d + 0.3, shell, 0, h + 0.15, 0));
      break;
    }
    case "platform": {
      const mat = pbr(tex.concrete, 0xa9adb3, 0.92);
      const edge = new THREE.MeshStandardMaterial({ color: 0x4f5257, roughness: 0.85 });
      const hazard = new THREE.MeshStandardMaterial({ color: 0xe9b02a, roughness: 0.6 });
      g.add(boxMesh(w, h, d, mat, 0, h / 2, 0));
      g.add(boxMesh(w + 0.1, 0.12, d + 0.1, edge, 0, h - 0.02, 0));
      g.add(boxMesh(w + 0.02, 0.1, d + 0.02, hazard, 0, h - 0.14, 0));
      break;
    }
    case "ramp": {
      const mat = pbr(tex.concrete, 0x9da1a7, 0.92);
      const hazard = new THREE.MeshStandardMaterial({ color: 0xe9b02a, roughness: 0.6 });
      const shape = new THREE.Shape();
      shape.moveTo(-d / 2, 0);
      shape.lineTo(d / 2, 0);
      shape.lineTo(-d / 2, h);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
      geo.rotateY(-Math.PI / 2);
      geo.translate(w / 2, 0, 0);
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      const slope = Math.atan2(h, d);
      for (let i = 1; i < 6; i++) {
        const t = i / 6;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, 0.14), hazard);
        strip.position.set(0, h * (1 - t) + 0.02, -d / 2 + d * t);
        strip.rotation.x = slope;
        g.add(strip);
      }
      break;
    }
  }
  // Every prop that stands on the ground gets a soft contact shadow, so the
  // lit edge of a crate, vehicle or wall never looks like it hovers.
  if (p.kind !== "ramp" && p.kind !== "platform" && p.kind !== "wall") g.add(contactShadow(w, d));
  return g;
}

/** Barrel prop, built separately because it can be destroyed at runtime. */
export function buildBarrel(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ map: barrierTextures("#b83a2e", 43).map, roughness: 0.55, metalness: 0.35 });
  const band = new THREE.MeshStandardMaterial({ color: 0x4a1410, roughness: 0.5, metalness: 0.7 });
  const lid = new THREE.MeshStandardMaterial({ color: 0xf2a33a, emissive: 0xf2a33a, emissiveIntensity: 0.4, roughness: 0.5 });
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 1, 20), body);
  cyl.position.y = 0.5;
  cyl.castShadow = true;
  cyl.receiveShadow = true;
  g.add(cyl);
  for (const y of [0.12, 0.36, 0.64, 0.88]) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.06, 20), band);
    ring.position.y = y;
    ring.castShadow = true;
    g.add(ring);
  }
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.04, 20), lid);
  cap.position.y = 1.02;
  g.add(cap);
  const label = new THREE.Mesh(
    new THREE.CylinderGeometry(0.345, 0.345, 0.24, 20, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xf2c94c, roughness: 0.6, emissive: 0xf2a33a, emissiveIntensity: 0.12 }),
  );
  label.position.y = 0.5;
  g.add(label);
  return g;
}

/** Practice target: a post with a round plate, or a head-only plate. */
export function buildTarget(r: number, headOnly: boolean): THREE.Group {
  const g = new THREE.Group();
  const post = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.6, metalness: 0.6 });
  const rings = [0xf1eee6, 0xe0453f, 0xf1eee6, 0xe0453f];
  if (!headOnly) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), post);
    p.position.y = 0.5;
    p.castShadow = true;
    g.add(p);
  }
  rings.forEach((c, i) => {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(r * (1 - i * 0.24), r * (1 - i * 0.24), 0.05, 28),
      new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, emissive: c, emissiveIntensity: i === 3 ? 0.35 : 0.06 }),
    );
    m.rotation.x = Math.PI / 2;
    m.position.z = i * 0.02;
    m.name = `ring${i}`;
    g.add(m);
  });
  return g;
}
