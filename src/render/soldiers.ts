// Procedural articulated soldiers. Four archetypes with distinct silhouettes,
// plus a crimson rim so they read against any wall.
//
// The rig is driven by a small analytic two-bone IK solver rather than fixed
// joint angles: the weapon hangs off a pivot in the torso and is aimed along
// the soldier's facing, and both arms are solved to reach the weapon's grip
// and foregrip anchors. Fixed angles cannot do this, because each archetype
// carries a different gun with its hold points at different depths, which is
// what left the old rig half in a T-pose with the rifle pointing at the sky.

import * as THREE from "three";
import type { EnemyType } from "../sim/types";
import { buildWeapon, type WeaponModel } from "./weapons";

export interface SoldierRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  foreL: THREE.Group;
  foreR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  shinL: THREE.Group;
  shinR: THREE.Group;
  weapon: WeaponModel;
  /** Turn group inside the holder; swapping a weapon swaps its child. */
  weaponInner: THREE.Group;
  /** Aims the weapon; both arms are solved to reach its anchors. */
  weaponHolder: THREE.Group;
  /** Exact world-transform anchor at the muzzle, for the flash and the glint. */
  barrelTip: THREE.Object3D;
  /** True once the weapon has been dropped as a separate prop. */
  dropped: boolean;
  /** Spin applied to the dropped weapon, so it tumbles instead of sliding. */
  dropSpin: { x: number; z: number; vy: number };
  /** Meshes whose emissive pulses white on a hit. */
  flash: THREE.MeshStandardMaterial[];
  glint: THREE.Mesh;
  /** Headgear meshes, hidden when a melee hit knocks the helmet off. */
  helmetGroup: THREE.Group;
  /** Shared rim uniform so the crimson outline can fade out on death. */
  rimStrength: { value: number };
}

interface Palette {
  vest: number;
  vestDark: number;
  cloth: number;
  skin: number;
  helmet: number;
  trim: number;
}

const PALETTES: Record<EnemyType, Palette> = {
  rifleman: { vest: 0x5c6b3a, vestDark: 0x3f4a28, cloth: 0x4b5a35, skin: 0xd9a67c, helmet: 0x3f4a28, trim: 0x8a9a58 },
  rusher: { vest: 0xa6482b, vestDark: 0x6e2e1b, cloth: 0x3a3230, skin: 0x2b2d31, helmet: 0x2b2d31, trim: 0xd06a43 },
  heavy: { vest: 0x3a3f47, vestDark: 0x24282e, cloth: 0x2c3036, skin: 0x3a3f47, helmet: 0x1e2226, trim: 0x8a929e },
  captain: { vest: 0x8e6b1f, vestDark: 0x5e4511, cloth: 0x2e2a26, skin: 0xd9a67c, helmet: 0x5e4511, trim: 0xf0c446 },
};

/** Gun slot each archetype carries, which sets its visible weapon model. */
const WEAPON_OF: Record<EnemyType, 1 | 2 | 3 | 4 | 5> = {
  rifleman: 4,
  rusher: 2,
  heavy: 3,
  captain: 5,
};

/** Upper-arm and forearm lengths in metres; the hand sits at the forearm end. */
const UPPER = 0.32;
const FORE = 0.32;

/** Where the weapon pivot sits in the torso frame, and the rest of the frame. */
const HOLD_POINT = new THREE.Vector3(0.06, 0.34, 0.16);

// Scratch objects reused every frame: no per-frame allocation in the hot loop.
const DOWN = new THREE.Vector3(0, -1, 0);
const vShoulder = new THREE.Vector3();
const vTarget = new THREE.Vector3();
const vElbow = new THREE.Vector3();
const vDir = new THREE.Vector3();
const vPerp = new THREE.Vector3();
const vUpper = new THREE.Vector3();
const vLower = new THREE.Vector3();
const vGrip = new THREE.Vector3();
const vFore = new THREE.Vector3();
const vInv = new THREE.Quaternion();
const qAim = new THREE.Quaternion();
const eAim = new THREE.Euler();

/** Crimson Fresnel rim so a living enemy silhouette pops against any backdrop. */
function addRim(m: THREE.MeshStandardMaterial, strength: { value: number }): void {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = strength;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uRim;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float rimF = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.6);
        totalEmissiveRadiance += vec3(1.0, 0.18, 0.27) * rimF * uRim;`,
      );
  };
  m.customProgramCacheKey = () => "enemy-rim";
}

function mat(color: number, rough = 0.8, metal = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
}

function limb(w: number, h: number, d: number, m: THREE.Material, y: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.y = y;
  mesh.castShadow = true;
  return mesh;
}

/**
 * Point a limb group (whose geometry hangs down -Y) from `from` to `to`, both
 * given in the parent's space. The forearm is a child of the upper arm, so its
 * direction is first rotated into the arm's local frame.
 */
function aimLimb(group: THREE.Group, from: THREE.Vector3, to: THREE.Vector3, parentInverse?: THREE.Quaternion): void {
  vLower.copy(to).sub(from).normalize();
  if (parentInverse) vLower.applyQuaternion(parentInverse);
  group.quaternion.setFromUnitVectors(DOWN, vLower);
}

/**
 * Analytic two-bone IK. `hint` is the direction the elbow should bulge toward;
 * it is orthogonalised against the shoulder-to-target axis, so any roughly
 * downward hint gives a natural hanging elbow.
 */
function solveArm(arm: THREE.Group, fore: THREE.Group, shoulder: THREE.Vector3, target: THREE.Vector3, hintX: number): void {
  vDir.copy(target).sub(shoulder);
  const raw = vDir.length();
  const reach = THREE.MathUtils.clamp(raw, Math.abs(UPPER - FORE) + 0.02, UPPER + FORE - 0.01);
  vDir.normalize();

  // Distance along the shoulder-target axis to the elbow's projection, and the
  // perpendicular offset that satisfies both bone lengths.
  const along = (UPPER * UPPER - FORE * FORE + reach * reach) / (2 * reach);
  const off = Math.sqrt(Math.max(0, UPPER * UPPER - along * along));

  vPerp.set(hintX, -1, -0.35);
  vPerp.addScaledVector(vDir, -vPerp.dot(vDir));
  if (vPerp.lengthSq() < 1e-6) vPerp.set(0, -1, 0);
  vPerp.normalize();

  vElbow.copy(shoulder).addScaledVector(vDir, along).addScaledVector(vPerp, off);
  vTarget.copy(shoulder).addScaledVector(vDir, reach);

  vUpper.copy(vElbow).sub(shoulder).normalize();
  arm.quaternion.setFromUnitVectors(DOWN, vUpper);
  vInv.copy(arm.quaternion).invert();
  aimLimb(fore, vElbow, vTarget, vInv);
}

/**
 * The soldier faces +Z in local space so `rotation.y = yaw` points it at the
 * player. Feet sit at y = 0; total standing height is about 1.8 m.
 */
export function buildSoldier(type: EnemyType, opts: { rim?: boolean } = {}): SoldierRig {
  const p = PALETTES[type];
  const flash: THREE.MeshStandardMaterial[] = [];
  const withRim = opts.rim !== false;
  const rimStrength = { value: withRim ? 1 : 0 };
  const reg = (m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
    if (withRim) addRim(m, rimStrength);
    flash.push(m);
    return m;
  };

  const vest = reg(mat(p.vest, 0.75));
  const vestDark = reg(mat(p.vestDark, 0.8));
  const cloth = reg(mat(p.cloth, 0.9));
  const skin = reg(mat(p.skin, 0.7));
  const helmet = reg(mat(p.helmet, 0.6, 0.2));
  const trim = reg(mat(p.trim, 0.5, 0.4));
  const boot = reg(mat(0x15171a, 0.9));
  const gunMetal = reg(mat(0x1b1d21, 0.5, 0.6));

  const bulky = type === "heavy" ? 1.28 : type === "captain" ? 1.08 : type === "rusher" ? 0.9 : 1;
  const root = new THREE.Group();

  const hips = new THREE.Group();
  hips.position.y = 0.95;
  root.add(hips);
  hips.add(limb(0.36 * bulky, 0.2, 0.24 * bulky, cloth, 0));

  // Legs: thigh then shin, each a pivot so the walk cycle swings them.
  const mkLeg = (side: number): { leg: THREE.Group; shin: THREE.Group } => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.11 * bulky, -0.05, 0);
    leg.add(limb(0.16 * bulky, 0.44, 0.18 * bulky, cloth, -0.22));
    const shin = new THREE.Group();
    shin.position.y = -0.44;
    shin.add(limb(0.14 * bulky, 0.42, 0.16 * bulky, cloth, -0.21));
    const b = limb(0.16 * bulky, 0.1, 0.26 * bulky, boot, -0.44);
    b.position.z = 0.04;
    shin.add(b);
    leg.add(shin);
    hips.add(leg);
    return { leg, shin };
  };
  const left = mkLeg(-1);
  const right = mkLeg(1);

  const torso = new THREE.Group();
  torso.position.y = 0.1;
  hips.add(torso);
  torso.add(limb(0.44 * bulky, 0.5, 0.26 * bulky, vest, 0.27));
  // Chest rig: pouches and a plate so the front is not a flat slab.
  torso.add(limb(0.38 * bulky, 0.16, 0.06, vestDark, 0.16));
  for (const x of [-0.11, 0, 0.11]) {
    const pouch = limb(0.085, 0.12, 0.06, vestDark, 0.14);
    pouch.position.set(x * bulky, 0.14, 0.16 * bulky);
    torso.add(pouch);
  }
  torso.add(limb(0.3 * bulky, 0.2, 0.05, vestDark, 0.42));

  // Shoulder silhouette: this is what separates the four types at a distance.
  if (type === "heavy") {
    for (const s of [-1, 1]) torso.add(limb(0.26, 0.14, 0.3, trim, 0.5).translateX(s * 0.32));
  } else if (type === "captain") {
    for (const s of [-1, 1]) torso.add(limb(0.14, 0.05, 0.26, trim, 0.5).translateX(s * 0.27));
    // Long coat tails.
    const coat = limb(0.46, 0.5, 0.08, cloth, -0.2);
    coat.position.z = -0.14;
    torso.add(coat);
  } else if (type === "rusher") {
    torso.add(limb(0.3, 0.08, 0.2, vestDark, 0.48));
  } else {
    for (const s of [-1, 1]) torso.add(limb(0.12, 0.08, 0.22, vestDark, 0.48).translateX(s * 0.26));
  }

  const head = new THREE.Group();
  head.position.y = 0.62;
  torso.add(head);
  head.add(limb(0.2, 0.24, 0.22, skin, 0.06));
  // Face detail: eyes and a brow so the head reads as a head.
  const eye = mat(0x101214, 0.4);
  if (type === "rusher") {
    // Balaclava: only an eye slit shows skin.
    head.add(limb(0.215, 0.07, 0.235, skin, 0.1));
  } else if (type === "heavy") {
    // Armoured faceplate with a visor.
    const plate = limb(0.215, 0.2, 0.06, trim, 0.06);
    plate.position.z = 0.11;
    head.add(plate);
  } else {
    for (const s of [-1, 1]) {
      const e = limb(0.035, 0.03, 0.02, eye, 0.1);
      e.position.set(s * 0.05, 0.1, 0.115);
      head.add(e);
    }
    const mouth = limb(0.07, 0.015, 0.02, mat(0x5a2e22, 0.6), 0);
    mouth.position.set(0, 0.02, 0.115);
    head.add(mouth);
  }

  // Headgear. Kept in its own group so a melee hit can knock it off.
  const helmetGroup = new THREE.Group();
  head.add(helmetGroup);
  if (type === "captain") {
    helmetGroup.add(limb(0.26, 0.06, 0.28, helmet, 0.2));
    const peak = limb(0.22, 0.02, 0.1, helmet, 0.17);
    peak.position.z = 0.17;
    helmetGroup.add(peak);
    const badge = limb(0.1, 0.035, 0.02, trim, 0.22);
    badge.position.set(0, 0.22, 0.145);
    helmetGroup.add(badge);
  } else if (type === "rusher") {
    helmetGroup.add(limb(0.21, 0.1, 0.23, helmet, 0.16));
  } else if (type === "heavy") {
    helmetGroup.add(limb(0.25, 0.2, 0.27, helmet, 0.12));
    helmetGroup.add(limb(0.27, 0.04, 0.29, trim, 0.04));
  } else {
    helmetGroup.add(limb(0.24, 0.13, 0.26, helmet, 0.17));
    helmetGroup.add(limb(0.26, 0.03, 0.28, vestDark, 0.11));
  }

  // Arms: upper arm and forearm, both pivoting at the shoulder and elbow. The
  // geometry hangs down -Y so the IK can point each bone directly.
  const mkArm = (side: number): { arm: THREE.Group; fore: THREE.Group } => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.27 * bulky, 0.46, 0);
    arm.add(limb(0.13 * bulky, UPPER, 0.15 * bulky, cloth, -UPPER / 2));
    const fore = new THREE.Group();
    fore.position.y = -UPPER;
    fore.add(limb(0.11 * bulky, FORE - 0.06, 0.13 * bulky, cloth, -(FORE - 0.06) / 2));
    // Glove, so the hand on the weapon is not a bare box.
    fore.add(limb(0.1 * bulky, 0.1, 0.12 * bulky, boot, -FORE + 0.04));
    arm.add(fore);
    torso.add(arm);
    return { arm, fore };
  };
  const aL = mkArm(-1);
  const aR = mkArm(1);

  // The weapon hangs off a pivot in the torso, not off a forearm. The holder's
  // +Z is the aim axis; the inner group turns the model (which points down -Z)
  // to face along it.
  const weapon = buildWeapon(WEAPON_OF[type]);
  weapon.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = gunMetal;
  });
  const inner = new THREE.Group();
  inner.rotation.y = Math.PI;
  inner.add(weapon.root);
  const weaponHolder = new THREE.Group();
  weaponHolder.position.copy(HOLD_POINT);
  weaponHolder.add(inner);
  torso.add(weaponHolder);

  // Muzzle anchor: the flash and the telegraph glint are both parented here, so
  // they can never appear over the shoulder the way a fixed offset did.
  const barrelTip = new THREE.Object3D();
  barrelTip.position.copy(weapon.muzzle);
  weapon.root.add(barrelTip);

  const glint = new THREE.Mesh(
    new THREE.CircleGeometry(0.13, 16),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false }),
  );
  glint.renderOrder = 10;
  barrelTip.add(glint);

  // Crimson rim: a slightly larger back-face shell around the torso and head,
  // which is what makes the silhouette pop against dark walls.
  const rim = new THREE.MeshBasicMaterial({ color: 0xff2e44, side: THREE.BackSide, transparent: true, opacity: 0.9 });
  const addShell = (target: THREE.Object3D, w: number, h: number, d: number, y: number): void => {
    if (!withRim) return;
    const shell = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), rim);
    shell.position.y = y;
    shell.userData.rim = true;
    target.add(shell);
  };
  addShell(torso, 0.44 * bulky + 0.06, 0.5 + 0.06, 0.26 * bulky + 0.06, 0.27);
  addShell(head, 0.27, 0.3, 0.29, 0.08);

  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !m.userData.rim) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });

  return {
    root,
    hips,
    torso,
    head,
    armL: aL.arm,
    armR: aR.arm,
    foreL: aL.fore,
    foreR: aR.fore,
    legL: left.leg,
    legR: right.leg,
    shinL: left.shin,
    shinR: right.shin,
    weapon,
    weaponInner: inner,
    weaponHolder,
    barrelTip,
    dropped: false,
    dropSpin: { x: 0, z: 0, vy: 0 },
    flash,
    glint,
    helmetGroup,
    rimStrength,
  };
}

/** A model-space hold point expressed in the holder's frame. */
function anchorInHolder(model: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  // The inner group turns the model half a revolution about Y, so x and z flip.
  return out.set(-model.x, model.y, -model.z);
}

/**
 * Swap the model a soldier carries. The muzzle anchor and the arms are
 * re-solved by the next pose call, so a menu hero can change weapon without
 * rebuilding the rig.
 */
export function setSoldierWeapon(rig: SoldierRig, model: WeaponModel): void {
  rig.weaponInner.remove(rig.weapon.root);
  rig.weapon = model;
  rig.weaponInner.add(model.root);
  rig.barrelTip.removeFromParent();
  rig.barrelTip.position.copy(model.muzzle);
  model.root.add(rig.barrelTip);
}

export interface HeroPose {
  /** Barrel elevation in radians; positive raises the muzzle. */
  raise: number;
  /** Sideways cant across the chest, in radians. */
  cant: number;
  /** Head turn in radians; positive looks to the soldier's left. */
  headYaw: number;
  /** Head tilt in radians; positive looks up. */
  headPitch: number;
  /** Raised fists instead of a weapon. */
  fists: boolean;
}

/**
 * Combat-ready idle for the menu hero: feet apart, knees soft, weapon held
 * across the chest with both arms solved onto its anchors. Unlike the enemy
 * pose this never aims at a target, so the silhouette stays stable.
 */
export function poseHero(rig: SoldierRig, time: number, p: HeroPose): void {
  const { hips, torso, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR, weaponHolder } = rig;
  const breathe = Math.sin(time * 1.55);
  const sway = Math.sin(time * 0.83) * 0.02;

  rig.rimStrength.value = 0;
  rig.helmetGroup.visible = true;
  rig.glint.visible = false;
  hips.position.y = 0.95 + breathe * 0.008;
  legL.rotation.set(-0.16, 0, -0.1);
  legR.rotation.set(0.12, 0, 0.1);
  shinL.rotation.x = 0.2;
  shinR.rotation.x = 0.14;
  torso.rotation.set(0.05 + breathe * 0.014, sway * 0.5, 0);
  head.rotation.set(-p.headPitch, p.headYaw + sway * 0.6, 0);

  if (p.fists) {
    weaponHolder.visible = false;
    armL.rotation.set(-1.25, 0, -0.32);
    foreL.rotation.x = -1.6;
    armR.rotation.set(-1.25, 0, 0.32);
    foreR.rotation.x = -1.6;
    return;
  }

  weaponHolder.visible = true;
  eAim.set(-(p.raise + breathe * 0.012), p.cant + sway, 0);
  qAim.setFromEuler(eAim);
  weaponHolder.quaternion.copy(qAim);
  weaponHolder.position.copy(HOLD_POINT);
  weaponHolder.position.y += 0.03;

  vShoulder.copy(armR.position);
  anchorInHolder(rig.weapon.grip, vGrip);
  vGrip.applyQuaternion(qAim).add(weaponHolder.position);
  solveArm(armR, foreR, vShoulder, vGrip, 0.55);

  vShoulder.copy(armL.position);
  anchorInHolder(rig.weapon.foregrip, vFore);
  vFore.applyQuaternion(qAim).add(weaponHolder.position);
  solveArm(armL, foreL, vShoulder, vFore, -0.55);

  for (const m of rig.flash) {
    m.emissive.setRGB(0, 0, 0);
    m.emissiveIntensity = 0;
  }
}

/** Apply one frame of animation from the simulation's enemy state. */
export function poseSoldier(
  rig: SoldierRig,
  e: {
    walkPhase: number;
    moving: boolean;
    alive: boolean;
    deadFor: number;
    hitFlash: number;
    telegraph: number;
    yaw: number;
    pitch: number;
    type: EnemyType;
    launched: boolean;
    stagger: number;
    dizzy: number;
    helmet: boolean;
    meleeWindup: number;
  },
  time: number,
): void {
  const { root, hips, torso, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR } = rig;

  root.rotation.y = e.yaw;
  rig.helmetGroup.visible = e.helmet;

  // A launched body tumbles through the air; a landed one lies flat.
  if (e.launched) {
    root.rotation.x = e.deadFor * 0 + time * 7;
    root.rotation.z = time * 4;
    armL.rotation.set(-2.2, 0, -0.9);
    armR.rotation.set(-2.2, 0, 0.9);
    foreL.rotation.x = -0.5;
    foreR.rotation.x = -0.5;
    legL.rotation.x = Math.sin(time * 13) * 0.8;
    legR.rotation.x = -Math.sin(time * 13) * 0.8;
    (rig.glint.material as THREE.MeshBasicMaterial).opacity = 0;
    return;
  }

  if (!e.alive) {
    // Death: the body tips over backwards and settles, and the weapon is
    // detached once so it can drop and spin on its own instead of standing
    // rigidly upright over the corpse.
    const t = Math.min(1, e.deadFor / 0.45);
    const ease = 1 - (1 - t) * (1 - t);
    rig.rimStrength.value = Math.max(0, 1 - e.deadFor * 6);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.userData.rim) (m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - e.deadFor * 6);
    });
    root.rotation.x = -ease * 1.5;
    root.rotation.z = 0;
    root.position.y = ease * 0.18;

    if (!rig.dropped) {
      // Re-parent to the root, preserving the world transform it had in the
      // hands, then let it fall. The muzzle anchor goes with it, so the flash
      // can never be left behind over the corpse.
      root.attach(rig.weapon.root);
      rig.dropped = true;
      rig.dropSpin.vy = 1.6;
      rig.dropSpin.x = 4.5;
      rig.dropSpin.z = 2.2;
    }
    const wr = rig.weapon.root;
    rig.dropSpin.vy -= 9.8 * (1 / 60);
    wr.position.y = Math.max(0.05, wr.position.y + rig.dropSpin.vy * (1 / 60));
    if (wr.position.y <= 0.05) {
      rig.dropSpin.vy = 0;
      rig.dropSpin.x *= 0.6;
      rig.dropSpin.z *= 0.6;
    }
    wr.rotation.x += rig.dropSpin.x * (1 / 60);
    wr.rotation.z += rig.dropSpin.z * (1 / 60);

    armL.rotation.set(-0.4 - ease * 0.8, 0, -0.5);
    armR.rotation.set(-0.4 - ease * 0.8, 0, 0.5);
    foreL.rotation.x = -0.3;
    foreR.rotation.x = -0.3;
    legL.rotation.x = ease * 0.35;
    legR.rotation.x = -ease * 0.25;
    (rig.glint.material as THREE.MeshBasicMaterial).opacity = 0;
    return;
  }

  root.rotation.x = 0;
  root.rotation.z = 0;
  root.position.y = 0;
  rig.rimStrength.value = 1;

  const swing = e.moving ? Math.sin(e.walkPhase) : 0;
  const bob = e.moving ? Math.abs(Math.cos(e.walkPhase)) * 0.04 : 0;
  hips.position.y = 0.95 + bob;

  // Legs swing, and the knees bend on the forward stroke.
  legL.rotation.x = swing * 0.7;
  legR.rotation.x = -swing * 0.7;
  shinL.rotation.x = swing > 0 ? swing * 0.9 : 0;
  shinR.rotation.x = swing < 0 ? -swing * 0.9 : 0;

  // The torso leans into a run, and the head and weapon share the aim pitch.
  const tele = e.telegraph > 0 ? 1 - e.telegraph / 0.35 : 0;
  const aiming = e.telegraph > 0 || !e.moving ? 1 : 0.55;
  // Clamp so a soldier on high ground never bends the rifle through its chest.
  const aimPitch = THREE.MathUtils.clamp(-e.pitch, -0.75, 0.75);
  // Low-ready carry while running: the barrel drops and the weapon cants in.
  const carry = e.moving && e.telegraph <= 0 ? 0.42 : 0;

  torso.rotation.x = aimPitch * 0.35 + (e.moving ? 0.1 : 0);
  head.rotation.x = aimPitch * 0.5;

  // Stagger and helmet dizziness read as a loose, wobbling torso.
  if (e.stagger > 0) {
    torso.rotation.x -= 0.35;
    head.rotation.z = Math.sin(time * 18) * 0.12;
  } else if (e.dizzy > 0) {
    torso.rotation.z = Math.sin(time * 9) * 0.16;
    head.rotation.z = Math.cos(time * 9) * 0.3;
  } else {
    torso.rotation.z = 0;
    head.rotation.z = 0;
  }
  if (e.meleeWindup > 0) {
    // Raised right arm: the windup a player can read and step away from.
    armR.rotation.set(-2.5, 0, 0.35);
    foreR.rotation.x = -0.9;
    (rig.glint.material as THREE.MeshBasicMaterial).opacity = 0;
    return;
  }

  // Aim the weapon: pitch about X, plus a slight inward yaw while carrying.
  eAim.set(-(aimPitch + carry) * (aiming > 0.9 ? 1 : 0.8), -carry * 0.5, 0);
  qAim.setFromEuler(eAim);
  rig.weaponHolder.quaternion.copy(qAim);
  rig.weaponHolder.position.copy(HOLD_POINT);
  rig.weaponHolder.position.y -= carry * 0.08;

  // Solve both arms onto the weapon's hold anchors, in the torso frame.
  vShoulder.copy(armR.position);
  anchorInHolder(rig.weapon.grip, vGrip);
  vGrip.applyQuaternion(qAim).add(rig.weaponHolder.position);
  solveArm(armR, foreR, vShoulder, vGrip, 0.55);

  vShoulder.copy(armL.position);
  anchorInHolder(rig.weapon.foregrip, vFore);
  vFore.applyQuaternion(qAim).add(rig.weaponHolder.position);
  solveArm(armL, foreL, vShoulder, vFore, -0.55);

  // Telegraph: the glint sits on the muzzle, so it is where the shot will come
  // from rather than floating over the shoulder.
  const glint = rig.glint.material as THREE.MeshBasicMaterial;
  glint.opacity = e.telegraph > 0 ? 0.35 + 0.65 * Math.sin(tele * Math.PI) : 0;
  rig.glint.scale.setScalar(0.6 + tele * 1.1);

  // Hit flash: every body material goes white for a moment.
  const f = e.hitFlash;
  for (const m of rig.flash) {
    m.emissive.setRGB(f, f, f);
    m.emissiveIntensity = f > 0 ? 1 : 0;
  }
  void time;
}
