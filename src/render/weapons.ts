// Six procedural weapon models, built from primitives so each has a real
// silhouette. Shared by the first-person viewmodel and the enemy rigs.

import * as THREE from "three";
import type { GunSlot } from "../sim/types";
import { brushedMetalTextures, polymerTextures, walnutTextures } from "./textures";

interface Mats {
  steel: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  grip: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
}

let mats: Mats | null = null;

/** Shared weapon materials: brushed gunmetal, stippled polymer, oiled walnut. */
function materials(): Mats {
  if (mats) return mats;
  const steelTex = brushedMetalTextures("#4b5057", 61);
  const darkTex = brushedMetalTextures("#2c3036", 63);
  const polyTex = polymerTextures("#3a3d42", 71);
  const woodTex = walnutTextures(81);
  mats = {
    steel: new THREE.MeshStandardMaterial({
      map: steelTex.map,
      bumpMap: steelTex.bumpMap,
      bumpScale: 0.6,
      roughnessMap: steelTex.roughnessMap,
      color: 0x9aa2ad,
      roughness: 0.32,
      metalness: 0.78,
      envMapIntensity: 1.5,
    }),
    dark: new THREE.MeshStandardMaterial({
      map: darkTex.map,
      bumpMap: darkTex.bumpMap,
      bumpScale: 0.6,
      roughnessMap: darkTex.roughnessMap,
      color: 0x808894,
      roughness: 0.42,
      metalness: 0.62,
      envMapIntensity: 1.5,
    }),
    grip: new THREE.MeshStandardMaterial({
      map: polyTex.map,
      bumpMap: polyTex.bumpMap,
      bumpScale: 1.2,
      roughnessMap: polyTex.roughnessMap,
      color: 0x565a61,
      roughness: 0.72,
      metalness: 0.1,
    }),
    wood: new THREE.MeshStandardMaterial({
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.9,
      color: 0xc98a52,
      roughness: 0.48,
      metalness: 0.05,
      envMapIntensity: 0.8,
    }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.3, metalness: 0.95 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.05, metalness: 0.95, envMapIntensity: 2 }),
  };
  return mats;
}

export interface WeaponModel {
  root: THREE.Group;
  /** Local-space point where rounds leave the barrel. */
  muzzle: THREE.Vector3;
  /** Local-space point a shell is ejected from. */
  eject: THREE.Vector3;
  /** Part that slides or pumps during the fire animation. */
  action: THREE.Object3D | null;
  /** How far the action travels, in metres. */
  actionTravel: number;
  /** Emissive material that pulses on the plasma rifle. */
  glow: THREE.MeshStandardMaterial | null;
  /** Height of the sights above the origin, for the ADS pose. */
  sightY: number;
  /** Model-space point the firing hand holds. */
  grip: THREE.Vector3;
  /** Model-space point the support hand holds. */
  foregrip: THREE.Vector3;
  /**
   * Rear-sight aperture, when the weapon has one. `halfGap` is the half-width
   * of the open notch; the front post tip must sit inside it on the sight line.
   */
  notch: { y: number; z: number; halfGap: number } | null;
  /** Tip of the front sight post. */
  frontSight: { y: number; z: number } | null;
}

/**
 * Where the two hands hold each weapon. Shared by the first-person arms and
 * the enemy rig so a hand never floats off the model.
 */
const HOLD: Record<GunSlot, { grip: [number, number, number]; fore: [number, number, number] }> = {
  1: { grip: [0, -0.045, 0.02], fore: [-0.012, -0.055, 0.012] },
  2: { grip: [0, -0.04, 0.04], fore: [0, -0.035, -0.2] },
  3: { grip: [0, -0.04, 0.09], fore: [0, 0.006, -0.2] },
  4: { grip: [0, -0.045, 0.06], fore: [0, 0.012, -0.3] },
  5: { grip: [0, -0.045, 0.07], fore: [0, 0.012, -0.3] },
  6: { grip: [0, -0.045, 0.06], fore: [0, -0.005, -0.26] },
};

function part(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function cyl(r: number, len: number, mat: THREE.Material, x: number, y: number, z: number, segs = 14): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, segs), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

/** A Picatinny rail: a base strip with evenly spaced cross slots. */
function rail(len: number, m: THREE.Material, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.add(part(0.026, 0.008, len, m, 0, y, z));
  const slots = Math.max(2, Math.round(len / 0.014));
  for (let i = 0; i < slots; i++) {
    const t = -len / 2 + (i + 0.5) * (len / slots);
    g.add(part(0.03, 0.008, len / slots / 2, m, 0, y + 0.007, z + t));
  }
  return g;
}

/**
 * Tritium-style sight dot. Deliberately tiny and dim: a 7 mm emissive cube
 * read as a flat white block sitting on top of the gun in first person.
 */
function sightDot(color: number, x: number, y: number, z: number, size = 0.0035): THREE.Mesh {
  return part(
    size,
    size,
    size,
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.4 }),
    x,
    y,
    z,
  );
}

/**
 * Open U-notch rear sight: two shoulders either side of a real gap, on a thin
 * leaf. Built as three separate pieces rather than one solid block, because a
 * block has no aperture and hides the front post completely in ADS.
 */
function notchSight(y: number, z: number, mat: THREE.Material, gap: number, width: number): THREE.Group {
  const g = new THREE.Group();
  const shoulder = (width - gap) / 2;
  // Base leaf under the notch. Kept thin: a thick leaf fills the lower half of
  // the sight picture and hides the target.
  g.add(part(width, 0.004, 0.008, mat, 0, y - 0.004, z));
  for (const s of [-1, 1]) {
    g.add(part(shoulder, 0.014, 0.008, mat, s * (gap / 2 + shoulder / 2), y + 0.003, z));
  }
  return g;
}

/** Front sight: a dark blade on a post with a tiny tritium tip. */
function frontPost(y: number, z: number, mat: THREE.Material, dot: number): THREE.Group {
  const g = new THREE.Group();
  g.add(part(0.006, 0.03, 0.006, mat, 0, y - 0.015, z));
  g.add(part(0.022, 0.006, 0.008, mat, 0, y - 0.03, z));
  g.add(sightDot(dot, 0, y + 0.001, z, 0.003));
  return g;
}

/** Muzzle brake: a slotted collar on the end of the barrel. */
function brake(r: number, len: number, m: THREE.Material, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.add(cyl(r, len, m, x, y, z, 12));
  for (let i = 0; i < 3; i++) {
    g.add(part(r * 2.2, r * 0.35, len * 0.18, m, x, y, z - len / 2 + (i + 0.5) * (len / 3)));
  }
  return g;
}

/** Holographic optic frame with an emissive reticle, centred on the sight line. */
function optic(y: number, z: number, reticle: number, glass: THREE.Material, dark: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.add(part(0.04, 0.008, 0.06, dark, 0, y, z));
  g.add(part(0.006, 0.036, 0.006, dark, -0.018, y + 0.02, z - 0.02));
  g.add(part(0.006, 0.036, 0.006, dark, 0.018, y + 0.02, z - 0.02));
  g.add(part(0.042, 0.006, 0.006, dark, 0, y + 0.038, z - 0.02));
  g.add(part(0.03, 0.03, 0.002, glass, 0, y + 0.02, z - 0.02));
  g.add(sightDot(reticle, 0, y + 0.02, z - 0.018));
  return g;
}

/**
 * All weapons point down -Z, with +Y up and +X to the shooter's right.
 * Origin sits at the grip, so the same model works in the hand or on a rig.
 */
export function buildWeapon(slot: GunSlot): WeaponModel {
  const root = new THREE.Group();
  const { steel, dark, grip, wood, brass, glass } = materials();
  let action: THREE.Object3D | null = null;
  let actionTravel = 0;
  let glow: THREE.MeshStandardMaterial | null = null;
  let muzzle = new THREE.Vector3(0, 0.04, -0.3);
  let eject = new THREE.Vector3(0.03, 0.06, -0.05);
  let sightY = 0.08;
  let notch: WeaponModel["notch"] = null;
  let front: WeaponModel["frontSight"] = null;

  switch (slot) {
    case 1: {
      // Pistol: machined slide over an angled grip, accessory rail, trigger.
      const slide = new THREE.Group();
      slide.position.set(0, 0.05, -0.06);
      slide.add(part(0.036, 0.04, 0.22, steel, 0, 0, 0));
      for (let i = 0; i < 5; i++) slide.add(part(0.038, 0.03, 0.006, dark, 0, 0.002, 0.05 + i * 0.012));
      slide.add(part(0.02, 0.012, 0.06, dark, 0, 0.02, -0.06));
      slide.add(part(0.02, 0.014, 0.008, dark, 0, 0.026, 0.098));
      slide.add(sightDot(0x4aff8a, 0, 0.036, 0.098));
      slide.add(part(0.008, 0.014, 0.008, dark, 0, 0.026, -0.098));
      slide.add(sightDot(0x4aff8a, 0, 0.036, -0.098));
      root.add(slide);
      action = slide;
      actionTravel = 0.035;
      root.add(part(0.034, 0.028, 0.18, dark, 0, 0.018, -0.05));
      root.add(brake(0.011, 0.04, steel, 0, 0.05, -0.19));
      root.add(rail(0.08, dark, 0.002, -0.07));
      root.add(part(0.006, 0.012, 0.012, steel, 0.02, 0.012, 0.02));
      const handle = part(0.034, 0.12, 0.05, grip, 0, -0.04, 0.02);
      handle.rotation.x = 0.2;
      root.add(handle);
      root.add(part(0.03, 0.012, 0.045, steel, 0, -0.105, 0.045));
      root.add(part(0.01, 0.012, 0.07, dark, 0, -0.005, -0.02));
      const trigger = part(0.006, 0.02, 0.008, steel, 0, -0.004, -0.005);
      trigger.rotation.x = 0.3;
      root.add(trigger);
      muzzle = new THREE.Vector3(0, 0.05, -0.21);
      eject = new THREE.Vector3(0.025, 0.07, -0.02);
      sightY = 0.086;
      break;
    }
    case 2: {
      // SMG: boxy receiver, ribbed stick magazine, holo sight, foregrip.
      root.add(part(0.05, 0.07, 0.34, steel, 0, 0.04, -0.1));
      root.add(rail(0.26, dark, 0.079, -0.1));
      root.add(cyl(0.016, 0.14, dark, 0, 0.05, -0.33));
      root.add(brake(0.024, 0.07, steel, 0, 0.05, -0.39));
      for (let i = 0; i < 3; i++) root.add(part(0.04, 0.012, 0.02, dark, 0, 0.05, -0.3 - i * 0.03));
      const mag = new THREE.Group();
      mag.position.set(0, -0.09, -0.1);
      mag.add(part(0.034, 0.2, 0.045, dark, 0, 0, 0));
      for (let i = 0; i < 4; i++) mag.add(part(0.038, 0.006, 0.047, steel, 0, -0.07 + i * 0.045, 0));
      mag.add(part(0.04, 0.012, 0.05, steel, 0, -0.102, 0));
      root.add(mag);
      const handle = part(0.036, 0.11, 0.05, grip, 0, -0.035, 0.04);
      handle.rotation.x = 0.25;
      root.add(handle);
      root.add(part(0.012, 0.012, 0.26, dark, 0, 0.06, 0.2));
      root.add(part(0.012, 0.09, 0.012, dark, 0, 0.02, 0.32));
      root.add(part(0.05, 0.03, 0.12, dark, 0, 0.0, -0.2));
      root.add(part(0.03, 0.07, 0.035, grip, 0, -0.03, -0.2));
      const bolt = part(0.016, 0.016, 0.05, dark, 0.03, 0.055, -0.06);
      root.add(bolt);
      action = bolt;
      actionTravel = 0.04;
      root.add(optic(0.088, -0.04, 0xff3b30, glass, dark));
      root.add(part(0.01, 0.02, 0.01, dark, 0, 0.095, -0.26));
      root.add(sightDot(0x4aff8a, 0, 0.108, -0.26));
      muzzle = new THREE.Vector3(0, 0.05, -0.43);
      eject = new THREE.Vector3(0.035, 0.06, -0.06);
      sightY = 0.108;
      break;
    }
    case 3: {
      // Shotgun: heat-shielded barrel over a tube, ribbed pump, ghost ring.
      root.add(cyl(0.022, 0.62, steel, 0, 0.05, -0.32));
      root.add(cyl(0.019, 0.5, dark, 0, 0.012, -0.27));
      root.add(rail(0.2, dark, 0.07, 0.02));
      root.add(part(0.05, 0.01, 0.34, dark, 0, 0.076, -0.34));
      for (let i = 0; i < 6; i++) root.add(part(0.052, 0.014, 0.012, steel, 0, 0.068, -0.48 + i * 0.055));
      root.add(part(0.05, 0.07, 0.24, steel, 0, 0.03, 0.02));
      const pump = part(0.056, 0.056, 0.16, grip, 0, 0.012, -0.2);
      root.add(pump);
      for (let i = 0; i < 5; i++) root.add(part(0.06, 0.06, 0.012, dark, 0, 0.012, -0.26 + i * 0.03));
      action = pump;
      actionTravel = 0.09;
      root.add(part(0.044, 0.09, 0.26, grip, 0, -0.01, 0.26));
      root.add(part(0.036, 0.1, 0.05, grip, 0, -0.04, 0.09));
      root.add(part(0.024, 0.024, 0.008, dark, 0, 0.09, 0.08));
      root.add(part(0.008, 0.016, 0.008, dark, 0, 0.086, -0.6));
      root.add(sightDot(0xff5a1a, 0, 0.098, -0.6));
      for (let i = 0; i < 4; i++) root.add(cyl(0.008, 0.03, brass, 0.03, 0.04, -0.04 + i * 0.024));
      muzzle = new THREE.Vector3(0, 0.05, -0.64);
      eject = new THREE.Vector3(0.04, 0.04, 0.0);
      sightY = 0.098;
      break;
    }
    case 4: {
      // AK-47: curved magazine, walnut furniture, gas tube, slotted brake.
      root.add(part(0.046, 0.07, 0.36, steel, 0, 0.04, -0.1));
      root.add(part(0.05, 0.02, 0.3, dark, 0, 0.078, -0.1));
      root.add(rail(0.16, dark, 0.09, -0.06));
      root.add(cyl(0.014, 0.42, dark, 0, 0.055, -0.46));
      root.add(cyl(0.008, 0.3, steel, 0, 0.085, -0.42));
      root.add(part(0.03, 0.03, 0.07, dark, 0, 0.085, -0.3));
      root.add(brake(0.016, 0.05, steel, 0, 0.055, -0.68));
      root.add(part(0.05, 0.05, 0.22, wood, 0, 0.02, -0.3));
      for (let i = 0; i < 3; i++) root.add(part(0.052, 0.012, 0.03, dark, 0, 0.03, -0.36 + i * 0.05));
      root.add(part(0.042, 0.085, 0.28, wood, 0, -0.005, 0.24));
      root.add(part(0.034, 0.1, 0.05, wood, 0, -0.04, 0.06));
      for (let i = 0; i < 4; i++) {
        const seg = part(0.034, 0.07, 0.06, dark, 0, -0.03 - i * 0.058, -0.1 - i * 0.024);
        seg.rotation.x = -0.32 - i * 0.08;
        root.add(seg);
        const band = part(0.038, 0.008, 0.062, steel, 0, -0.03 - i * 0.058, -0.1 - i * 0.024);
        band.rotation.x = -0.32 - i * 0.08;
        root.add(band);
      }
      // Rear sight: an open U-notch on a thin leaf. The solid block it replaces
      // had no aperture, so aiming put a flat plate across the sight line.
      root.add(notchSight(0.118, 0.04, dark, 0.018, 0.04));
      root.add(part(0.01, 0.016, 0.03, dark, 0, 0.085, 0.02));
      // Front post: dark blade with a tiny tritium tip.
      root.add(frontPost(0.118, -0.6, dark, 0x4aff8a));
      const bolt = part(0.014, 0.02, 0.08, dark, 0.03, 0.06, -0.06);
      root.add(bolt);
      action = bolt;
      actionTravel = 0.05;
      muzzle = new THREE.Vector3(0, 0.055, -0.71);
      eject = new THREE.Vector3(0.035, 0.06, -0.06);
      sightY = 0.118;
      notch = { y: 0.118, z: 0.04, halfGap: 0.009 };
      front = { y: 0.118, z: -0.6 };
      break;
    }
    case 5: {
      // Marksman: fluted barrel, scope with turrets, folded bipod.
      const stock = new THREE.MeshStandardMaterial({ color: 0x4a5a48, roughness: 0.75 });
      root.add(part(0.044, 0.065, 0.4, steel, 0, 0.04, -0.1));
      root.add(rail(0.3, dark, 0.076, -0.1));
      root.add(cyl(0.012, 0.7, dark, 0, 0.05, -0.64));
      for (let i = 0; i < 6; i++) root.add(part(0.026, 0.006, 0.05, steel, 0, 0.05, -0.36 - i * 0.09));
      root.add(cyl(0.02, 0.09, dark, 0, 0.05, -1.0));
      root.add(brake(0.026, 0.1, steel, 0, 0.05, -1.03));
      for (const sx of [-1, 1]) root.add(cyl(0.006, 0.24, steel, sx * 0.016, 0.0, -0.42));
      root.add(part(0.04, 0.05, 0.22, stock, 0, 0.02, -0.3));
      root.add(part(0.04, 0.085, 0.3, stock, 0, -0.005, 0.26));
      root.add(part(0.046, 0.1, 0.05, dark, 0, -0.02, 0.4));
      root.add(part(0.036, 0.1, 0.045, grip, 0, -0.045, 0.07));
      root.add(cyl(0.022, 0.26, dark, 0, 0.115, -0.1));
      root.add(cyl(0.03, 0.05, dark, 0, 0.115, -0.24));
      root.add(cyl(0.026, 0.04, dark, 0, 0.115, 0.04));
      root.add(cyl(0.031, 0.012, steel, 0, 0.115, -0.265));
      const elev = cyl(0.012, 0.02, steel, 0, 0.145, -0.1);
      elev.rotation.x = 0;
      root.add(elev);
      const windage = cyl(0.012, 0.02, steel, 0.03, 0.115, -0.1);
      windage.rotation.z = Math.PI / 2;
      root.add(windage);
      root.add(part(0.02, 0.03, 0.02, dark, 0, 0.085, -0.17));
      root.add(part(0.02, 0.03, 0.02, dark, 0, 0.085, -0.03));
      // Ocular lens: dark coated glass, recessed so it never reads as a lamp.
      root.add(
        cyl(
          0.019,
          0.004,
          new THREE.MeshStandardMaterial({ color: 0x0b1118, roughness: 0.05, metalness: 0.95, envMapIntensity: 0.6 }),
          0,
          0.115,
          0.056,
        ),
      );
      muzzle = new THREE.Vector3(0, 0.05, -1.09);
      eject = new THREE.Vector3(0.035, 0.06, -0.05);
      sightY = 0.115;
      break;
    }
    case 6: {
      // Plasma Rifle: chassis, energy cell, glowing coils, ammo strip, optic.
      const shell = new THREE.MeshStandardMaterial({ map: dark.map, color: 0x5c6b7c, roughness: 0.35, metalness: 0.7, envMapIntensity: 1.4 });
      glow = new THREE.MeshStandardMaterial({ color: 0x4af2ff, emissive: 0x4af2ff, emissiveIntensity: 1.4, roughness: 0.2 });
      root.add(part(0.07, 0.1, 0.44, shell, 0, 0.04, -0.12));
      root.add(rail(0.3, dark, 0.094, -0.12));
      root.add(part(0.05, 0.03, 0.2, dark, 0, 0.1, -0.08));
      root.add(part(0.036, 0.11, 0.05, grip, 0, -0.045, 0.06));
      root.add(part(0.05, 0.09, 0.24, shell, 0, 0.01, 0.24));
      root.add(part(0.056, 0.1, 0.04, dark, 0, 0.01, 0.37));
      root.add(part(0.04, 0.08, 0.07, dark, 0, -0.06, -0.08));
      root.add(part(0.042, 0.04, 0.03, glow, 0, -0.06, -0.08));
      for (let i = 0; i < 5; i++) root.add(part(0.004, 0.008, 0.014, glow, 0.036, 0.06, -0.2 + i * 0.022));
      root.add(cyl(0.024, 0.34, dark, 0, 0.05, -0.5));
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.009, 8, 20), glow);
        ring.position.set(0, 0.05, -0.4 - i * 0.09);
        root.add(ring);
      }
      root.add(cyl(0.03, 0.02, glow, 0, 0.05, -0.68));
      for (let i = 0; i < 4; i++) root.add(part(0.08, 0.035, 0.014, dark, 0, 0.11, -0.26 + i * 0.05));
      root.add(optic(0.104, 0.0, 0x4af2ff, glass, dark));
      muzzle = new THREE.Vector3(0, 0.05, -0.7);
      eject = new THREE.Vector3(0.04, 0.06, -0.1);
      sightY = 0.124;
      break;
    }
  }

  const hold = HOLD[slot];
  return {
    root,
    muzzle,
    eject,
    action,
    actionTravel,
    glow,
    sightY,
    grip: new THREE.Vector3(...hold.grip),
    foregrip: new THREE.Vector3(...hold.fore),
    notch,
    frontSight: front,
  };
}

/**
 * One gloved hand on a hold point, with its forearm running back toward an
 * elbow off-screen. The whole arm is oriented as a unit so the sleeve, cuff
 * and hand always line up, instead of being rotated independently and drifting
 * apart the way fixed Euler angles did.
 */
function buildArm(
  hold: THREE.Vector3,
  elbow: THREE.Vector3,
  mats: { sleeve: THREE.Material; cuff: THREE.Material; glove: THREE.Material; pad: THREE.Material },
  mirrored: boolean,
): THREE.Group {
  const a = new THREE.Group();
  a.position.copy(hold);
  // Point the group's +Z from the hand toward the elbow.
  const dir = new THREE.Vector3().subVectors(elbow, hold).normalize();
  a.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);

  const len = hold.distanceTo(elbow);
  const side = mirrored ? -1 : 1;

  // Tapered sleeve: a rounded cylinder rather than a box, so it does not read
  // as a flat teal wedge.
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.062, len - 0.06, 14), mats.sleeve);
  sleeve.rotation.x = Math.PI / 2;
  sleeve.position.z = (len - 0.06) / 2 + 0.06;
  a.add(sleeve);

  // Cuff: a wider band with a velcro strap tab.
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.05, 14), mats.cuff);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.z = 0.085;
  a.add(cuff);
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.036), mats.pad);
  strap.position.set(0, 0.054, 0.085);
  a.add(strap);

  // Palm.
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.058, 0.1), mats.glove);
  palm.position.set(0, 0, 0.02);
  a.add(palm);
  const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.018, 0.056), mats.pad);
  knuckle.position.set(0, 0.032, 0.008);
  a.add(knuckle);

  // Fingers: two segments each, curled around the hold point.
  for (let i = 0; i < 4; i++) {
    const x = (-0.03 + i * 0.02) * side;
    const proximal = new THREE.Mesh(new THREE.BoxGeometry(0.017, 0.02, 0.05), mats.glove);
    proximal.position.set(x, -0.006, -0.045);
    proximal.rotation.x = 0.5;
    a.add(proximal);
    const distal = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.018, 0.04), mats.glove);
    distal.position.set(x, -0.03, -0.07);
    distal.rotation.x = 1.25;
    a.add(distal);
  }

  // Thumb wraps over the top on the inside edge.
  const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.062), mats.glove);
  thumb.position.set(0.042 * side, 0.02, -0.02);
  thumb.rotation.set(0.3, -0.5 * side, 0);
  a.add(thumb);

  return a;
}

/** Gloved first-person arms, solved onto each weapon's own hold points. */
export function buildArms(slot: GunSlot, model: WeaponModel): THREE.Group {
  const g = new THREE.Group();
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x26332f, roughness: 0.95 });
  const cuff = new THREE.MeshStandardMaterial({ color: 0x161d1c, roughness: 0.85 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.62 });
  const pad = new THREE.MeshStandardMaterial({ color: 0x3a4047, roughness: 0.45, metalness: 0.35 });
  const mats = { sleeve, cuff, glove, pad };

  // Trigger hand wraps the grip, forearm dropping to the lower right.
  g.add(buildArm(model.grip, new THREE.Vector3(0.24, -0.3, 0.52), mats, false));

  if (slot === 1) {
    // Pistol: the support hand cups the firing hand from below, not the slide.
    const support = model.grip.clone().add(new THREE.Vector3(-0.02, -0.022, 0.012));
    g.add(buildArm(support, new THREE.Vector3(-0.2, -0.28, 0.5), mats, true));
  } else {
    // Long guns: the support hand cradles the foregrip from underneath.
    const support = model.foregrip.clone().add(new THREE.Vector3(0, -0.028, 0));
    g.add(buildArm(support, new THREE.Vector3(-0.3, -0.3, 0.46), mats, true));
  }
  return g;
}

export interface FistsModel {
  root: THREE.Group;
  left: THREE.Group;
  right: THREE.Group;
  boot: THREE.Group;
}

/**
 * Slot 0 viewmodel: a boxing guard plus a boot for the quick-kick. The hands
 * are built once and animated by moving the groups, so the render loop never
 * allocates geometry or materials.
 */
export function buildFists(): FistsModel {
  const root = new THREE.Group();
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x26332f, roughness: 0.95 });
  const cuff = new THREE.MeshStandardMaterial({ color: 0x161d1c, roughness: 0.85 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.62 });
  const pad = new THREE.MeshStandardMaterial({ color: 0x3a4047, roughness: 0.45, metalness: 0.35 });
  const mats = { sleeve, cuff, glove, pad };

  const fist = (mirrored: boolean): THREE.Group => {
    const a = new THREE.Group();
    const arm = buildArm(new THREE.Vector3(0, 0, 0), new THREE.Vector3(mirrored ? -0.1 : 0.1, -0.16, 0.5), mats, mirrored);
    a.add(arm);
    return a;
  };

  const left = fist(true);
  left.position.set(-0.19, -0.2, -0.42);
  left.rotation.set(0.5, -0.25, 0.2);
  const right = fist(false);
  right.position.set(0.19, -0.2, -0.42);
  right.rotation.set(0.5, 0.25, -0.2);

  // Combat boot, laid along -Z so it thrusts straight down the view axis.
  const boot = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.42), cuff);
  shaft.position.set(0, 0, 0.26);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.2, 0.12), glove);
  foot.position.set(0, 0.06, 0);
  const sole = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.03), pad);
  sole.position.set(0, 0.06, -0.07);
  boot.add(shaft, foot, sole);
  boot.position.set(0, -0.75, -0.2);
  boot.visible = false;

  root.add(left, right, boot);
  return { root, left, right, boot };
}

export interface BoomModel {
  root: THREE.Group;
  /** The bomb itself, so the renderer can hide it while a throw is in flight. */
  bomb: THREE.Group;
  /** Tip of the fuse, where the sparks are emitted. */
  fuseTip: THREE.Vector3;
  /** Emissive fuse-tip material: the renderer flickers it every frame. */
  spark: THREE.MeshBasicMaterial;
  /** Small additive spark sprites, animated by the renderer. */
  sparks: THREE.Mesh[];
  /** Point light the burning fuse throws on the hand and the bomb. */
  light: THREE.PointLight;
}

/** How many spark sprites the fuse throws. */
const FUSE_SPARKS = 14;

/**
 * Slot 7 viewmodel: a round iron bomb held in the right hand, with a lit fuse
 * that sparks every frame. Nothing here is animated at build time: the
 * renderer drives the flicker, so the loop never allocates.
 */
export function buildBoom(): BoomModel {
  const root = new THREE.Group();

  const iron = new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 0.55, metalness: 0.65 });
  const band = new THREE.MeshStandardMaterial({ color: 0x8a2a22, roughness: 0.6, metalness: 0.2 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb8893a, roughness: 0.35, metalness: 0.9 });
  const cord = new THREE.MeshStandardMaterial({ color: 0x8d7a58, roughness: 0.95 });

  const bomb = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 16), iron);
  bomb.add(body);
  // Painted danger band so the silhouette reads as a bomb, not a ball.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0755, 0.008, 8, 28), band);
  ring.rotation.x = Math.PI / 2;
  bomb.add(ring);
  // Fuse cap and the cord itself, leaning forward so the tip is visible.
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.026, 12), brass);
  cap.position.y = 0.078;
  bomb.add(cap);
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.06, 8), cord);
  fuse.position.set(0, 0.118, 0.004);
  fuse.rotation.z = 0.25;
  bomb.add(fuse);
  const fuseTip = new THREE.Vector3(-0.008, 0.148, 0.004);

  const spark = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), spark);
  tip.position.copy(fuseTip);
  bomb.add(tip);

  const sparks: THREE.Mesh[] = [];
  const sparkGeo = new THREE.BoxGeometry(0.007, 0.007, 0.007);
  for (let i = 0; i < FUSE_SPARKS; i++) {
    const mesh = new THREE.Mesh(sparkGeo, spark);
    mesh.position.copy(fuseTip);
    mesh.userData.phase = (i / FUSE_SPARKS) * Math.PI * 2;
    bomb.add(mesh);
    sparks.push(mesh);
  }

  const light = new THREE.PointLight(0xffb347, 0.6, 1.2, 2);
  light.position.copy(fuseTip);
  bomb.add(light);

  // Tilted so the fuse points up and slightly toward the screen centre.
  bomb.position.set(0, -0.06, -0.34);
  bomb.rotation.set(0.25, 0, 0.12);
  root.add(bomb);

  const sleeve = new THREE.MeshStandardMaterial({ color: 0x26332f, roughness: 0.95 });
  const cuff = new THREE.MeshStandardMaterial({ color: 0x161d1c, roughness: 0.85 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.62 });
  const pad = new THREE.MeshStandardMaterial({ color: 0x3a4047, roughness: 0.45, metalness: 0.35 });
  const mats = { sleeve, cuff, glove, pad };
  // The throwing hand cups the bomb from below; the other hand steadies it.
  root.add(buildArm(new THREE.Vector3(0, -0.13, -0.34), new THREE.Vector3(0.18, -0.34, 0.3), mats, false));
  root.add(buildArm(new THREE.Vector3(-0.07, -0.11, -0.36), new THREE.Vector3(-0.3, -0.34, 0.3), mats, true));
  return { root, bomb, fuseTip, spark, sparks, light };
}
