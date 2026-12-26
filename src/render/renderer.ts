// Three.js renderer. Reads the simulation, never writes to it.

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { gunOf } from "../sim/guns";
import type { Enemy, GunSlot, LevelDef, WorldEvent } from "../sim/types";
import type { World } from "../sim/world";
import { EYE_CROUCH, EYE_STAND } from "../sim/world";
import { buildProp, buildBarrel, buildTarget, makePropTextures, type PropTextures } from "./props";
import { buildSoldier, poseSoldier, type SoldierRig } from "./soldiers";
import { buildArms, buildBoom, buildFists, buildWeapon, type BoomModel, type FistsModel, type WeaponModel } from "./weapons";
import { pavingTextures } from "./textures";
import { Sky, Vista } from "./sky";

const BASE_FOV = 78;
const VIEWMODEL_FOV = 58;

/**
 * Software rasterisers (headless Chromium, a blocked GPU) cannot fill a
 * full-resolution frame with shadows at a playable rate. Dropping the render
 * scale keeps the simulation in real time without changing any game rules.
 */
function isSoftwareRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
  return /swiftshader|llvmpipe|software/i.test(name);
}

interface Tracer {
  mesh: THREE.Mesh;
  life: number;
  max: number;
}

interface Spark {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  gravity: number;
}

interface Flash {
  mesh: THREE.Mesh;
  life: number;
  max: number;
}

interface Decal {
  mesh: THREE.Mesh;
  life: number;
}

interface Shell {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  rz: number;
  life: number;
}

interface NumberPop {
  mesh: THREE.Sprite;
  life: number;
  max: number;
  vy: number;
}

/** A knocked-off helmet or a body bouncing: a spinning prop with gravity. */
interface Tumble {
  mesh: THREE.Object3D;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  rz: number;
  life: number;
}

/** Painted lane markings, helipad circle and drain grates drawn over the paving. */
function markingTexture(level: LevelDef): THREE.CanvasTexture {
  const size = 2048;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  if (g) {
    const sx = size / level.size.x;
    const sz = size / level.size.z;
    const ox = level.size.x / 2;
    const oz = level.size.z / 2;
    for (const lane of level.ground.lanes) {
      g.fillStyle = lane.color;
      g.globalAlpha = 0.72;
      g.fillRect((lane.x + ox - lane.w / 2) * sx, (lane.z + oz - lane.d / 2) * sz, lane.w * sx, lane.d * sz);
    }
    g.globalAlpha = 1;

    let s = 99991 + Math.round(level.size.x * 3);
    const rnd = (): number => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    // Perimeter lane lines.
    g.strokeStyle = "rgba(240,236,226,0.55)";
    g.lineWidth = Math.max(3, size * 0.004);
    const inset = size * 0.06;
    g.strokeRect(inset, inset, size - inset * 2, size - inset * 2);
    // Dashed centre line.
    g.setLineDash([size * 0.03, size * 0.03]);
    g.beginPath();
    g.moveTo(size / 2, inset);
    g.lineTo(size / 2, size - inset);
    g.stroke();
    g.setLineDash([]);

    // Helipad circle with an H, at the position the level declares.
    const pad = level.ground.helipad;
    if (pad) {
      const hx = (pad.x + ox) * sx;
      const hz = (pad.z + oz) * sz;
      const hr = pad.r * sx;
      g.strokeStyle = "rgba(242,178,28,0.75)";
      g.lineWidth = size * 0.008;
      g.beginPath();
      g.arc(hx, hz, hr, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = "rgba(242,178,28,0.75)";
      const bw = hr * 0.22;
      g.fillRect(hx - hr * 0.42, hz - hr * 0.5, bw, hr);
      g.fillRect(hx + hr * 0.42 - bw, hz - hr * 0.5, bw, hr);
      g.fillRect(hx - hr * 0.42, hz - bw / 2, hr * 0.84, bw);

      // Zone stencil beside the pad.
      g.font = `900 ${Math.round(size * 0.035)}px system-ui, sans-serif`;
      g.fillStyle = "rgba(240,236,226,0.5)";
      g.fillText(level.ground.stencil ?? `LZ ${String(level.id).padStart(2, "0")}`, hx - hr * 0.7, hz + hr * 1.5);
    }

    // Drain grates and scattered debris.
    for (let i = 0; i < 6; i++) {
      const gx = size * (0.15 + rnd() * 0.7);
      const gz = size * (0.15 + rnd() * 0.7);
      const gw = size * 0.02;
      g.fillStyle = "rgba(18,20,24,0.8)";
      g.fillRect(gx, gz, gw, gw * 0.6);
      g.strokeStyle = "rgba(120,124,130,0.8)";
      g.lineWidth = 2;
      for (let k = 1; k < 5; k++) {
        g.beginPath();
        g.moveTo(gx + (gw * k) / 5, gz);
        g.lineTo(gx + (gw * k) / 5, gz + gw * 0.6);
        g.stroke();
      }
    }
    for (let i = 0; i < 900; i++) {
      g.fillStyle = rnd() > 0.5 ? "rgba(20,18,16,0.3)" : "rgba(255,250,240,0.16)";
      const w = 2 + rnd() * 7;
      g.beginPath();
      g.ellipse(rnd() * size, rnd() * size, w, w * (0.4 + rnd() * 0.5), rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function textSprite(text: string, color: string, size: number): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 96;
  const g = c.getContext("2d");
  if (g) {
    g.font = "900 54px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 12;
    g.strokeStyle = "rgba(0,0,0,0.9)";
    g.strokeText(text, 128, 48);
    g.fillStyle = color;
    g.fillText(text, 128, 48);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.scale.set(size * 2.6, size, 1);
  s.renderOrder = 20;
  return s;
}

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(BASE_FOV, 16 / 9, 0.05, 600);
  /** Second camera for the weapon so it never clips into walls. */
  private readonly vmScene = new THREE.Scene();
  private readonly vmCamera = new THREE.PerspectiveCamera(VIEWMODEL_FOV, 16 / 9, 0.01, 10);

  private world: World | null = null;
  private readonly props = new THREE.Group();
  private readonly dynamic = new THREE.Group();
  private readonly fx = new THREE.Group();
  private readonly vmRoot = new THREE.Group();
  private tex: PropTextures;
  private readonly sky = new Sky();
  private readonly vista = new Vista();
  private readonly dust: THREE.Points;
  private composer: EffectComposer | null = null;
  private postEnabled = true;
  private software = false;

  private rigs = new Map<number, SoldierRig>();
  private barrels: THREE.Group[] = [];
  private targetMeshes: THREE.Group[] = [];
  private markers: THREE.Object3D[] = [];
  private fireMeshes: THREE.Object3D[] = [];

  private viewmodels = new Map<GunSlot, { model: WeaponModel; arms: THREE.Group }>();
  private readonly fists: FistsModel;
  private readonly boom: BoomModel;
  private propMeshes: THREE.Object3D[] = [];
  private readonly projectileMeshes = new Map<number, THREE.Mesh>();
  private readonly pickupMeshes = new Map<number, THREE.Mesh>();
  private readonly helmetPool: THREE.Mesh[] = [];
  private tumbles: Tumble[] = [];
  private shownSlot: GunSlot | null = null;
  private equip = 1;
  private kick = 0;
  private kickRot = 0;
  private bob = 0;
  private swayX = 0;
  private swayY = 0;
  private lagYaw = 0;
  private lagPitch = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  private pump = 0;
  private meleeSwing = 0;
  private meleeSide = 1;
  private meleeKind: "punch" | "uppercut" | "kick" | null = null;
  private shake = 0;

  /** Public so browser QA can confirm effects are actually spawned. */
  tracers: Tracer[] = [];
  sparks: Spark[] = [];
  flashes: Flash[] = [];
  private decals: Decal[] = [];
  private shells: Shell[] = [];
  /** Score at the last kill event, used to compute the pop-up amount. */
  private lastScore = 0;
  private pops: NumberPop[] = [];
  private muzzleFlash: THREE.Group;
  private muzzleLight: THREE.PointLight;

  private key!: THREE.DirectionalLight;
  private rim!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private ground!: THREE.Mesh;
  private markings!: THREE.Mesh;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.software = isSoftwareRenderer(this.renderer.getContext());
    // A software rasteriser cannot afford a full-resolution buffer with
    // shadows and bloom, so it halves the render scale and turns both off. A
    // `?hq` URL forces full quality (used for screenshots) at the cost of fps.
    this.software = this.software && !new URLSearchParams(window.location.search).has("hq");
    this.renderer.setPixelRatio(this.software ? 0.5 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.software;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = false;

    this.tex = makePropTextures();
    this.scene.add(this.props, this.dynamic, this.fx, this.vista.group, this.sky.mesh);

    // Three-point outdoor rig: warm key, sky/ground bounce, cool rim.
    this.hemi = new THREE.HemisphereLight(0x8ec5ff, 0xb89c78, 0.95);
    this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xfff1d6, 2.6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0005;
    this.key.shadow.normalBias = 0.02;
    this.scene.add(this.key, this.key.target);
    this.rim = new THREE.DirectionalLight(0xa9c8ff, 0.65);
    this.scene.add(this.rim, this.rim.target);

    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.94 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    this.markings = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
    );
    this.markings.rotation.x = -Math.PI / 2;
    this.markings.position.y = 0.01;
    this.markings.renderOrder = 1;
    this.scene.add(this.markings);

    // Ambient dust motes drifting through the sun.
    const count = this.software ? 90 : 260;
    const dustPos = new Float32Array(count * 3);
    let seed = 4242;
    const rnd = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      dustPos[i * 3] = (rnd() - 0.5) * 70;
      dustPos[i * 3 + 1] = 0.3 + rnd() * 4.5;
      dustPos[i * 3 + 2] = (rnd() - 0.5) * 70;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
    this.dust = new THREE.Points(
      dustGeo,
      // Small and faint: motes should read as air, not as stars in the sky.
      new THREE.PointsMaterial({ color: 0xffe9b8, size: 0.045, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);

    // Viewmodel layer: lit by the same environment plus a warm key and cool fill.
    const vmKey = new THREE.DirectionalLight(0xfff1d6, 3.4);
    vmKey.position.set(0.7, 1, 0.9);
    const vmFill = new THREE.DirectionalLight(0x9ec4ff, 1.5);
    vmFill.position.set(-0.9, 0.4, 0.6);
    const vmHemi = new THREE.HemisphereLight(0xffffff, 0x6a7078, 1.8);
    this.vmScene.add(vmKey, vmFill, vmHemi, this.vmRoot);

    // Star-shaped muzzle flash: three crossed additive planes.
    this.muzzleFlash = new THREE.Group();
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 3; i++) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.16), flashMat);
      plane.rotation.z = (i / 3) * Math.PI;
      this.muzzleFlash.add(plane);
    }
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), flashMat);
    this.muzzleFlash.add(core);
    this.muzzleLight = new THREE.PointLight(0xffc27a, 0, 16, 2);
    this.vmScene.add(this.muzzleFlash, this.muzzleLight);

    for (let slot = 1 as GunSlot; slot <= 6; slot = (slot + 1) as GunSlot) {
      const model = buildWeapon(slot);
      const arms = buildArms(slot, model);
      const holder = new THREE.Group();
      holder.add(model.root, arms);
      holder.visible = false;
      this.vmRoot.add(holder);
      this.viewmodels.set(slot, { model, arms });
      if (slot === 6) break;
    }

    this.fists = buildFists();
    this.fists.root.visible = false;
    this.vmRoot.add(this.fists.root);
    this.boom = buildBoom();
    this.boom.root.visible = false;
    this.boom.root.position.set(0.2, -0.16, -0.42);
    this.vmRoot.add(this.boom.root);
    // Pooled helmets: knocked-off headgear is recycled, never re-created.
    const helmetGeo = new THREE.SphereGeometry(0.14, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const helmetMat = new THREE.MeshStandardMaterial({ color: 0x3c4a3a, roughness: 0.6, metalness: 0.2 });
    for (let i = 0; i < 12; i++) {
      const mesh = new THREE.Mesh(helmetGeo, helmetMat);
      mesh.visible = false;
      this.fx.add(mesh);
      this.helmetPool.push(mesh);
    }

    this.buildComposer();
  }

  private buildComposer(): void {
    if (this.software) {
      this.composer = null;
      return;
    }
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const composer = new EffectComposer(this.renderer);
    composer.setPixelRatio(1);
    composer.setSize(size.x, size.y);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.35, 0.4, 0.88);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  /** Graphics toggle: bloom on/off. Off falls back to plain rendering. */
  setPostProcessing(enabled: boolean): void {
    this.postEnabled = enabled;
  }

  get postProcessing(): boolean {
    return this.postEnabled && this.composer !== null;
  }

  dispose(): void {
    this.composer?.dispose();
    this.renderer.dispose();
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = w / h;
    this.vmCamera.updateProjectionMatrix();
    if (this.composer) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.composer.setSize(size.x, size.y);
    }
  }

  // ----------------------------------------------------------------- level

  setWorld(world: World): void {
    this.world = world;
    const level = world.level;

    this.props.clear();
    this.dynamic.clear();
    this.fx.clear();
    this.rigs.clear();
    this.tex = makePropTextures(level.ground.stencil ?? `SECTOR ${String(level.id).padStart(2, "0")}`);
    this.barrels = [];
    this.propMeshes = [];
    this.projectileMeshes.clear();
    this.pickupMeshes.clear();
    this.targetMeshes = [];
    this.markers = [];
    this.fireMeshes = [];
    this.tracers = [];
    this.sparks = [];
    this.flashes = [];
    this.decals = [];
    this.shells = [];
    this.pops = [];
    this.lastScore = 0;
    this.shownSlot = null;

    for (const p of level.props) {
      const mesh = buildProp(p, this.tex);
      this.props.add(mesh);
      this.propMeshes.push(mesh);
    }

    for (const b of world.barrels) {
      const m = buildBarrel();
      m.position.set(b.x, 0, b.z);
      this.dynamic.add(m);
      this.barrels.push(m);
    }
    for (const t of world.targets) {
      const m = buildTarget(t.r, t.headOnly);
      m.position.set(t.x, t.y, t.z);
      this.dynamic.add(m);
      this.targetMeshes.push(m);
    }

    for (const f of level.fires) {
      const g = new THREE.Group();
      g.position.set(f.x, 0, f.z);
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(f.r, 24),
        new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.55 }),
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.03;
      g.add(disc);
      for (let i = 0; i < 7; i++) {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(0.28, 1.1, 6),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xffd27a : 0xff8a2a, transparent: true, opacity: 0.85 }),
        );
        const a = (i / 7) * Math.PI * 2;
        cone.position.set(Math.cos(a) * f.r * 0.55, 0.55, Math.sin(a) * f.r * 0.55);
        g.add(cone);
      }
      const light = new THREE.PointLight(0xff8a2a, 6, 12, 2);
      light.position.y = 1;
      g.add(light);
      this.dynamic.add(g);
      this.fireMeshes.push(g);
    }

    if (world.demoCircle) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(world.demoCircle.r - 0.18, world.demoCircle.r, 40),
        new THREE.MeshBasicMaterial({ color: 0xf2a33a, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(world.demoCircle.x, 0.04, world.demoCircle.z);
      ring.visible = false;
      this.dynamic.add(ring);
      this.markers.push(ring);
    }
    if (world.demoCover) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(world.demoCover.r - 0.14, world.demoCover.r, 36),
        new THREE.MeshBasicMaterial({ color: 0x2fb8a6, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(world.demoCover.x, 0.04, world.demoCover.z);
      ring.visible = false;
      this.dynamic.add(ring);
      this.markers.push(ring);
    }

    // Sky, fog, lighting rig and environment reflections from the level palette.
    const s = level.sky;
    this.sky.apply(s);
    this.vista.build(s, level.size, level.vista ?? "default");
    const horizon = new THREE.Color(s.horizon);
    this.scene.fog = new THREE.FogExp2(horizon.clone().lerp(new THREE.Color(s.fogColor), 0.35), 0.0055 + s.darkness * 0.004);
    // The sky bounce plus the environment map already fill the shadows, so the
    // raw preset value is scaled back to keep pale surfaces from blowing out.
    this.hemi.intensity = s.ambient * 0.55 * (1 + s.darkness * 0.9);
    this.hemi.color.set(s.top).lerp(horizon, 0.5);
    this.hemi.groundColor.set(s.fogColor).lerp(new THREE.Color(0xb89c78), 0.4);
    this.key.color.set(s.sun);
    this.key.intensity = s.key * 0.8 * (1 + s.darkness * 0.5);
    this.rim.color.set(s.top).lerp(new THREE.Color(0xffffff), 0.35);
    this.rim.intensity = 0.65;

    const gm = this.ground.material as THREE.MeshStandardMaterial;
    const paving = pavingTextures(level.ground.base, level.ground.accent, 7 + level.size.x);
    gm.map = paving.map;
    gm.bumpMap = paving.bumpMap;
    gm.roughnessMap = paving.roughnessMap;
    gm.needsUpdate = true;
    this.ground.scale.set(level.size.x, level.size.z, 1);
    this.ground.position.set(0, 0, 0);

    const mm = this.markings.material as THREE.MeshBasicMaterial;
    mm.map?.dispose();
    mm.map = markingTexture(level);
    mm.needsUpdate = true;
    this.markings.scale.set(level.size.x, level.size.z, 1);

    this.buildEnvironment(s);

    const cam = this.key.shadow.camera;
    cam.left = -46;
    cam.right = 46;
    cam.top = 46;
    cam.bottom = -46;
    cam.near = 1;
    cam.far = 170;
    cam.updateProjectionMatrix();
  }

  /**
   * Procedural image-based lighting: the sky dome is rendered into a PMREM
   * cube so metal, glass and armour reflect the level's sky instead of going
   * black. Rebuilt once per level, never per frame.
   */
  private buildEnvironment(s: LevelDef["sky"]): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const envSky = new Sky();
    envSky.apply(s);
    envSky.update(0, new THREE.PerspectiveCamera());
    envSky.mesh.scale.setScalar(50);
    envScene.add(envSky.mesh);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(s.fogColor).lerp(new THREE.Color(s.horizon), 0.4) }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -2;
    envScene.add(ground);
    const rt = pmrem.fromScene(envScene, 0.04, 0.1, 200);
    this.scene.environment?.dispose();
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.5 * (1 - s.darkness * 0.25);
    this.vmScene.environment = rt.texture;
    // Kept modest so the sky tint does not wash the gunmetal out to blue, and
    // lifted at night so the viewmodel never falls to a black silhouette.
    this.vmScene.environmentIntensity = 0.75 * (1 + s.darkness * 0.8);
    envSky.mesh.geometry.dispose();
    (envSky.mesh.material as THREE.Material).dispose();
    ground.geometry.dispose();
    (ground.material as THREE.Material).dispose();
    pmrem.dispose();
  }

  // ---------------------------------------------------------------- events

  handleEvents(events: WorldEvent[], world: World): void {
    for (const ev of events) {
      switch (ev.type) {
        case "shot": {
          const gun = gunOf(ev.slot);
          this.kick = Math.min(1.6, this.kick + gun.kick * 9);
          this.kickRot = Math.min(1.2, this.kickRot + gun.kick * 7);
          this.pump = 1;
          this.flashMuzzle(gun.muzzleScale, gun.tracer);
          const vm = this.viewmodels.get(ev.slot);
          if (vm && ev.slot !== 6) this.spawnShell(vm.model);
          break;
        }
        case "enemyShot": {
          // The flash belongs at the muzzle the player can actually see. The
          // rig owns a barrel-tip anchor, so a fixed offset from the event
          // origin (which is the soldier's chest) is only a fallback for the
          // frame in which the rig has not been posed yet.
          const tip = this.barrelTipWorld(ev.enemyId);
          if (tip) this.spawnFlash(tip.x, tip.y, tip.z, ev.dx, ev.dy, ev.dz, 0.42, "#FF8A5A");
          else this.spawnFlash(ev.x + ev.dx * 0.7, ev.y + ev.dy * 0.7, ev.z + ev.dz * 0.7, ev.dx, ev.dy, ev.dz, 0.42, "#FF8A5A");
          this.spawnTracer(ev.x, ev.y, ev.z, ev.dx, ev.dy, ev.dz, 55, "#FF8A5A", 0.05);
          break;
        }
        case "impact": {
          const col = ev.surface === "metal" ? "#FFE7A8" : ev.surface === "ground" ? "#C9B48E" : "#E8E2D6";
          this.spawnSparks(ev.x, ev.y, ev.z, ev.nx, ev.ny, ev.nz, col, 7);
          this.spawnDecal(ev.x, ev.y, ev.z, ev.nx, ev.ny, ev.nz);
          break;
        }
        case "enemyHit": {
          this.spawnSparks(ev.x, ev.y, ev.z, 0, 1, 0, ev.headshot ? "#FFD24A" : "#FF6A5E", ev.headshot ? 12 : 7);
          this.spawnNumber(ev.x, ev.y + 0.35, ev.z, `${Math.round(ev.damage)}`, ev.headshot ? "#FFD24A" : "#F1EEE6", ev.headshot ? 0.62 : 0.4);
          if (ev.headshot) this.spawnNumber(ev.x, ev.y + 0.8, ev.z, "HEADSHOT", "#FFD24A", 0.4);
          if (ev.killed) this.spawnNumber(ev.x, ev.y + 1.15, ev.z, "KILL", "#FF2E44", 0.5);
          // Score pop-up: shows exactly what the kill was worth, so the score
          // counter in the top strip is visibly earned rather than a mystery.
          const gained = world.score - this.lastScore;
          if (gained > 0) this.spawnNumber(ev.x, ev.y + 1.6, ev.z, `+${gained}`, "#7CFFB2", 0.55);
          this.lastScore = world.score;
          break;
        }
        case "targetHit": {
          this.spawnSparks(ev.x, ev.y, ev.z, 0, 1, 0, "#F1EEE6", 6);
          this.spawnNumber(ev.x, ev.y + 0.3, ev.z, ev.headshot ? "HEAD" : "HIT", ev.headshot ? "#FFD24A" : "#F1EEE6", 0.32);
          break;
        }
        case "telegraph": {
          // The glint is drawn by the rig at its own muzzle; this only covers a
          // soldier whose rig has not been built yet.
          if (!this.rigs.has(ev.enemyId)) this.spawnFlash(ev.x, ev.y, ev.z, 0, 0, 1, 0.4, "#FFFFFF");
          break;
        }
        case "explosion": {
          this.spawnSparks(ev.x, 0.8, ev.z, 0, 1, 0, "#FFB347", 26);
          this.spawnFlash(ev.x, 1, ev.z, 0, 1, 0, 4.5, "#FFD27A");
          break;
        }
        case "blast": {
          const scale = ev.radius / 5;
          this.spawnSparks(ev.x, ev.y, ev.z, 0, 1, 0, "#FFB347", 34);
          this.spawnSparks(ev.x, ev.y, ev.z, 0, 1, 0, "#FFE7A8", 18);
          this.spawnFlash(ev.x, ev.y, ev.z, 0, 1, 0, 5.5 * scale, "#FFD27A");
          this.shake = Math.min(1, this.shake + 0.7 / Math.max(1, scale));
          break;
        }
        case "grenadeBounce":
          this.spawnSparks(ev.x, ev.y, ev.z, 0, 1, 0, "#C9B48E", 4);
          break;
        case "bombThrow":
          // The throwing arm swings forward, then settles back.
          this.kick = Math.min(1.6, this.kick + 1.1);
          break;
        case "enemyGrenade": {
          const rig = this.rigs.get(ev.enemyId);
          if (rig) {
            const at = this.barrelTipWorld(ev.enemyId);
            if (at) this.spawnNumber(at.x, at.y + 0.5, at.z, "GRENADE!!", "#FF4A3D", 0.55);
          }
          break;
        }
        case "propBreak": {
          const mesh = this.propMeshes[ev.index];
          if (mesh) mesh.visible = false;
          this.spawnSparks(ev.x, ev.y, ev.z, 0, 1, 0, ev.kind === "crate" ? "#B98A52" : "#3A3A3A", 30);
          if (ev.kind === "vehicle") this.spawnFlash(ev.x, ev.y, ev.z, 0, 1, 0, 8, "#FF8A2A");
          break;
        }
        case "melee": {
          this.meleeKind = ev.kind;
          this.meleeSide = -this.meleeSide;
          this.meleeSwing = 1;
          this.kick = ev.hit ? 0.9 : 0.4;
          if (ev.hit) this.shake = Math.min(1, this.shake + 0.35);
          break;
        }
        case "helmetPop":
          this.spawnHelmet(ev.x, ev.y, ev.z);
          this.spawnNumber(ev.x, ev.y + 0.3, ev.z, "BONK!", "#FFD24A", 0.5);
          break;
        case "bodyBounce":
          this.spawnSparks(ev.x, ev.y, ev.z, 0, 1, 0, "#C9B48E", 8);
          this.shake = Math.min(1, this.shake + 0.12);
          break;
        case "style":
          this.spawnNumber(ev.x, ev.y, ev.z, `${ev.label} +${ev.bonus}`, "#FFD24A", 0.6);
          break;
        case "bark": {
          // Call-outs float above the soldier who shouted them. The simulation
          // rate-limits them, so they never become a wall of text.
          const e = world.enemies.find((o) => o.id === ev.enemyId);
          if (e) this.spawnNumber(e.x, e.y + 2.25, e.z, ev.text, "#F1EEE6", 0.42);
          break;
        }
        case "enemyMelee":
          this.shake = Math.min(1, this.shake + 0.25);
          break;
        default:
          break;
      }
    }
    void world;
  }

  private flashMuzzle(scale: number, color: string): void {
    const vm = this.viewmodels.get(this.shownSlot ?? 1);
    if (!vm) return;
    const m = this.muzzleFlash;
    for (const child of m.children) {
      const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.color.set(color);
      mat.opacity = 1;
    }
    m.scale.setScalar(scale * (0.85 + Math.random() * 0.4));
    m.rotation.z = Math.random() * Math.PI;
    m.position.copy(vm.model.muzzle).add(vm.model.root.position).add(this.vmRoot.position);
    this.muzzleLight.color.set(color);
    this.muzzleLight.intensity = 3.2 * scale;
    this.muzzleLight.position.copy(m.position);
  }

  private spawnTracer(x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number, color: string, width: number): void {
    // Tapered streak: a cone that narrows toward the tail reads as motion.
    const geo = new THREE.CylinderGeometry(width * 0.15, width, len, 6, 1, true);
    geo.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    mesh.position.set(x + dx * len * 0.5, y + dy * len * 0.5, z + dz * len * 0.5);
    mesh.lookAt(x + dx * 10, y + dy * 10, z + dz * 10);
    this.fx.add(mesh);
    this.tracers.push({ mesh, life: 0.08, max: 0.08 });
  }

  private spawnFlash(x: number, y: number, z: number, dx: number, dy: number, dz: number, size: number, color: string): void {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(size, 10, 8),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    mesh.position.set(x, y, z);
    mesh.lookAt(x + dx, y + dy, z + dz);
    this.fx.add(mesh);
    this.flashes.push({ mesh, life: 0.09, max: 0.09 });
  }

  private spawnSparks(x: number, y: number, z: number, nx: number, ny: number, nz: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.05, 0.05),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      mesh.position.set(x, y, z);
      this.fx.add(mesh);
      const s = 2 + Math.random() * 5;
      this.sparks.push({
        mesh,
        vx: nx * s + (Math.random() - 0.5) * 4,
        vy: ny * s + Math.random() * 3,
        vz: nz * s + (Math.random() - 0.5) * 4,
        life: 0.35 + Math.random() * 0.25,
        max: 0.6,
        gravity: 12,
      });
    }
  }

  private spawnDecal(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    const mesh = new THREE.Mesh(
      new THREE.CircleGeometry(0.09, 10),
      new THREE.MeshBasicMaterial({ color: 0x101216, transparent: true, opacity: 0.78, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    mesh.position.set(x + nx * 0.012, y + ny * 0.012, z + nz * 0.012);
    mesh.lookAt(x + nx, y + ny, z + nz);
    this.fx.add(mesh);
    this.decals.push({ mesh, life: 14 });
    if (this.decals.length > 60) {
      const old = this.decals.shift();
      if (old) this.fx.remove(old.mesh);
    }
  }

  private spawnShell(model: WeaponModel): void {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.03, 6),
      new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.3, metalness: 0.9 }),
    );
    mesh.position.copy(model.eject).add(model.root.position).add(this.vmRoot.position);
    this.vmScene.add(mesh);
    this.shells.push({
      mesh,
      vx: 1.1 + Math.random() * 0.6,
      vy: 1.2 + Math.random() * 0.5,
      vz: 0.3 + Math.random() * 0.4,
      rx: Math.random() * 20,
      rz: Math.random() * 20,
      life: 0.6,
    });
  }

  private spawnNumber(x: number, y: number, z: number, text: string, color: string, size: number): void {
    const mesh = textSprite(text, color, size);
    mesh.position.set(x, y, z);
    this.fx.add(mesh);
    this.pops.push({ mesh, life: 0.8, max: 0.8, vy: 1.2 });
  }

  /** Recycle one pooled helmet as a spinning, bouncing prop. */
  private spawnHelmet(x: number, y: number, z: number): void {
    const mesh = this.helmetPool.find((h) => !h.visible) ?? this.helmetPool[0];
    if (!mesh) return;
    mesh.visible = true;
    mesh.position.set(x, y, z);
    mesh.rotation.set(0, 0, 0);
    this.tumbles.push({ mesh, vx: (Math.random() - 0.5) * 2.4, vy: 5.5, vz: (Math.random() - 0.5) * 2.4, rx: 9, rz: 6, life: 3.5 });
  }

  // ----------------------------------------------------------------- frame

  render(dt: number, time: number): void {
    const world = this.world;
    if (!world) return;
    const p = world.player;
    const gun = gunOf(world.slot);

    const eyeY = p.y + EYE_STAND + (EYE_CROUCH - EYE_STAND) * p.crouch;
    this.camera.position.set(p.x, eyeY, p.z);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.set(p.pitch + p.recoilPitch, p.yaw + p.recoilYaw, 0);
    const fov = BASE_FOV + (gun.adsFov - BASE_FOV) * world.ads;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // Sun, rim light and sky follow the player so shadows stay sharp.
    const s = world.level.sky;
    this.key.position.set(p.x + s.sunDir[0] * 60, p.y + s.sunDir[1] * 60, p.z + s.sunDir[2] * 60);
    this.key.target.position.set(p.x, p.y, p.z);
    this.rim.position.set(p.x - s.sunDir[0] * 40, p.y + 25, p.z - s.sunDir[2] * 40);
    this.rim.target.position.set(p.x, p.y, p.z);
    this.sky.update(time, this.camera);
    this.vista.update(time);
    this.dust.position.set(Math.round(p.x / 70) * 70, 0, Math.round(p.z / 70) * 70);
    this.dust.rotation.y = time * 0.01;

    this.updateEnemies(world, time);
    this.updateProps(world, time);
    this.updateFx(dt, world);
    this.updateViewmodel(dt, time, world);

    const scoped = gun.scoped && world.ads > 0.85;
    this.vmRoot.visible = !scoped;

    if (this.postProcessing && this.composer) {
      this.renderer.clear();
      this.composer.render(dt);
      // The viewmodel is drawn after the composer so bloom never washes it.
      this.renderer.clearDepth();
      if (!scoped) this.renderer.render(this.vmScene, this.vmCamera);
    } else {
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.renderer.clearDepth();
      if (!scoped) this.renderer.render(this.vmScene, this.vmCamera);
    }
  }

  private updateEnemies(world: World, time: number): void {
    const seen = new Set<number>();
    for (const e of world.enemies) {
      seen.add(e.id);
      let rig = this.rigs.get(e.id);
      if (!rig) {
        rig = buildSoldier(e.type);
        this.dynamic.add(rig.root);
        this.rigs.set(e.id, rig);
      }
      rig.root.position.set(e.x, e.y, e.z);
      poseSoldier(rig, e, time);
      const fade = e.alive ? 1 : Math.max(0, 1 - Math.max(0, e.deadFor - 0.9) / 0.8);
      rig.root.visible = fade > 0.02;
    }
    for (const [id, rig] of this.rigs) {
      if (!seen.has(id)) {
        this.dynamic.remove(rig.root);
        this.rigs.delete(id);
      }
    }
  }

  private updateProps(world: World, time: number): void {
    world.barrels.forEach((b, i) => {
      const m = this.barrels[i];
      if (m) m.visible = b.alive;
    });
    world.targets.forEach((t, i) => {
      const m = this.targetMeshes[i];
      if (!m) return;
      m.position.x = t.x;
      const k = t.hitFlash > 0 ? 1.25 : 1;
      m.scale.setScalar(k);
    });
    this.fireMeshes.forEach((g, gi) => {
      g.children.forEach((c, ci) => {
        if (ci === 0 || ci === g.children.length - 1) return;
        const cone = c as THREE.Mesh;
        cone.scale.y = 0.75 + 0.35 * Math.sin(time * 9 + ci * 1.7 + gi);
      });
    });
    const d = world.demo;
    const [circle, cover] = this.markers;
    if (circle) circle.visible = !!d && d.step === "sprint";
    if (cover) cover.visible = !!d && d.step === "cover";

    // Projectiles and pickups reuse meshes by id; the simulation owns the
    // lists, so a spent id simply stops matching and its mesh is released.
    const live = new Set<number>();
    for (const p of world.projectiles) {
      live.add(p.id);
      let mesh = this.projectileMeshes.get(p.id);
      if (!mesh) {
        const geo = new THREE.SphereGeometry(p.kind === "c4" ? 0.13 : p.kind === "bomb" ? 0.14 : 0.1, 12, 10);
        const color = p.kind === "c4" ? 0x8a2a22 : p.kind === "bomb" ? 0x1c2024 : 0x2a3324;
        mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.3 }));
        this.fx.add(mesh);
        this.projectileMeshes.set(p.id, mesh);
      }
      mesh.position.set(p.x, p.y, p.z);
      mesh.rotation.x += 0.2;
    }
    for (const [id, mesh] of this.projectileMeshes) {
      if (live.has(id)) continue;
      this.fx.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      this.projectileMeshes.delete(id);
    }

    const picked = new Set<number>();
    for (const k of world.pickups) {
      picked.add(k.id);
      let mesh = this.pickupMeshes.get(k.id);
      if (!mesh) {
        const color = k.kind === "medkit" ? 0x4ad07a : k.kind === "armor" ? 0x4a90d0 : k.kind === "frag" ? 0xd0a24a : 0xd04a4a;
        mesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.3, emissive: color, emissiveIntensity: 0.35 }));
        this.fx.add(mesh);
        this.pickupMeshes.set(k.id, mesh);
      }
      mesh.position.set(k.x, 0.45 + Math.sin(time * 3 + k.id) * 0.1, k.z);
      mesh.rotation.y = time * 2;
    }
    for (const [id, mesh] of this.pickupMeshes) {
      if (picked.has(id)) continue;
      this.fx.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      this.pickupMeshes.delete(id);
    }
  }

  private updateFx(dt: number, world: World): void {
    for (const t of this.tracers) {
      t.life -= dt;
      (t.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, t.life / t.max);
      if (t.life <= 0) this.fx.remove(t.mesh);
    }
    this.tracers = this.tracers.filter((t) => t.life > 0);

    for (const f of this.flashes) {
      f.life -= dt;
      const k = Math.max(0, f.life / f.max);
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = k;
      f.mesh.scale.setScalar(0.6 + k * 0.6);
      if (f.life <= 0) this.fx.remove(f.mesh);
    }
    this.flashes = this.flashes.filter((f) => f.life > 0);

    for (const s of this.sparks) {
      s.life -= dt;
      s.vy -= s.gravity * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      if (s.mesh.position.y < 0.02) {
        s.mesh.position.y = 0.02;
        s.vy *= -0.3;
      }
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, s.life / s.max);
      if (s.life <= 0) this.fx.remove(s.mesh);
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);

    for (const dc of this.decals) {
      dc.life -= dt;
      if (dc.life < 2) (dc.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (dc.life / 2) * 0.78);
      if (dc.life <= 0) this.fx.remove(dc.mesh);
    }
    this.decals = this.decals.filter((d) => d.life > 0);

    for (const n of this.pops) {
      n.life -= dt;
      n.mesh.position.y += n.vy * dt;
      n.vy *= 0.94;
      (n.mesh.material as THREE.SpriteMaterial).opacity = Math.max(0, n.life / n.max);
      if (n.life <= 0) this.fx.remove(n.mesh);
    }
    this.pops = this.pops.filter((n) => n.life > 0);

    for (const sh of this.shells) {
      sh.life -= dt;
      sh.vy -= 9 * dt;
      sh.mesh.position.x += sh.vx * dt;
      sh.mesh.position.y += sh.vy * dt;
      sh.mesh.position.z += sh.vz * dt;
      sh.mesh.rotation.x += sh.rx * dt;
      sh.mesh.rotation.z += sh.rz * dt;
      if (sh.life <= 0) this.vmScene.remove(sh.mesh);
    }
    this.shells = this.shells.filter((s) => s.life > 0);

    for (const t of this.tumbles) {
      t.life -= dt;
      t.vy -= 14 * dt;
      t.mesh.position.x += t.vx * dt;
      t.mesh.position.y += t.vy * dt;
      t.mesh.position.z += t.vz * dt;
      t.mesh.rotation.x += t.rx * dt;
      t.mesh.rotation.z += t.rz * dt;
      if (t.mesh.position.y < 0.08) {
        t.mesh.position.y = 0.08;
        t.vy *= -0.4;
        t.vx *= 0.7;
        t.vz *= 0.7;
      }
      if (t.life <= 0) t.mesh.visible = false;
    }
    this.tumbles = this.tumbles.filter((t) => t.life > 0);

    // Muzzle flash decays over ~50 ms and the light goes with it.
    for (const child of this.muzzleFlash.children) {
      const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, mat.opacity - dt * 20);
    }
    this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 60);

    if (world.bullets.length > 0 && this.tracers.length < 40) {
      for (const b of world.bullets) {
        if (!b.alive || !b.fromPlayer) continue;
        const sp = Math.hypot(b.vx, b.vy, b.vz) || 1;
        const dx = b.vx / sp;
        const dy = b.vy / sp;
        const dz = b.vz / sp;
        const len = Math.min(b.travelled, b.kind === 6 ? 2.2 : 5);
        if (len < 0.4) continue;
        this.spawnTracer(b.x - dx * len, b.y - dy * len, b.z - dz * len, dx, dy, dz, len, gunOf(b.kind).tracer, b.kind === 6 ? 0.08 : 0.04);
      }
    }
  }

  private updateViewmodel(dt: number, time: number, world: World): void {
    const p = world.player;
    const gun = gunOf(world.slot);

    if (this.shownSlot !== world.slot || this.fists.root.visible !== world.fists || this.boom.root.visible !== world.boom) {
      for (const [slot, v] of this.viewmodels) {
        const holder = v.model.root.parent;
        if (holder) holder.visible = !world.fists && !world.boom && slot === world.slot;
      }
      this.fists.root.visible = world.fists;
      this.boom.root.visible = world.boom;
      this.shownSlot = world.slot;
      this.equip = 0;
      this.kick = 0;
      this.lastYaw = p.yaw;
      this.lastPitch = p.pitch;
    }
    this.equip = Math.min(1, this.equip + dt * 4.5);

    // Weapon sway: the gun lags behind the camera turn and settles back.
    let dYaw = p.yaw - this.lastYaw;
    if (dYaw > Math.PI) dYaw -= Math.PI * 2;
    if (dYaw < -Math.PI) dYaw += Math.PI * 2;
    const dPitch = p.pitch - this.lastPitch;
    this.lastYaw = p.yaw;
    this.lastPitch = p.pitch;
    const follow = Math.min(1, dt * 12);
    this.lagYaw += (THREE.MathUtils.clamp(dYaw, -0.2, 0.2) - this.lagYaw) * follow;
    this.lagPitch += (THREE.MathUtils.clamp(dPitch, -0.2, 0.2) - this.lagPitch) * follow;

    const moving = p.moveSpeed > 0.5 && p.onGround;
    this.bob += dt * (p.sprinting ? 13 : 9) * (moving ? 1 : 0);
    const bobAmp = (moving ? 0.014 : 0.002) * (1 - world.ads * 0.85);
    this.kick = Math.max(0, this.kick - dt * 9);
    this.kickRot = Math.max(0, this.kickRot - dt * 7);
    this.pump = Math.max(0, this.pump - dt * 2.4);
    this.meleeSwing = Math.max(0, this.meleeSwing - dt * (this.meleeKind === "kick" ? 2.4 : 3.8));
    this.shake = Math.max(0, this.shake - dt * 3.5);
    this.swayX += (-p.recoilYaw * 0.4 - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (-p.recoilPitch * 0.4 - this.swayY) * Math.min(1, dt * 10);

    const ads = world.ads;
    const hipX = 0.2;
    const hipY = -0.2;
    const hipZ = -0.42;
    const adsX = 0;
    const adsY = -gun.sightY;
    // Far enough back that the rear sight is a small aperture rather than a
    // plate across the screen, and the front post is readable through it.
    const adsZ = -0.4;

    const vm = this.viewmodels.get(world.slot);
    if (!vm) return;
    const equipDrop = (1 - this.equip) * 0.35;
    if (world.fists) {
      this.vmRoot.position.set(Math.sin(time * 2.2) * 0.006, Math.abs(Math.cos(this.bob)) * bobAmp - equipDrop, hipZ);
      this.vmRoot.rotation.set(0, 0, 0);
      const swing = Math.sin(this.meleeSwing * Math.PI);
      const guard = Math.sin(time * 3) * 0.012;
      this.fists.left.position.set(-0.19, -0.2 + guard, -0.42);
      this.fists.right.position.set(0.19, -0.2 - guard, -0.42);
      this.fists.boot.visible = this.meleeKind === "kick" && this.meleeSwing > 0;
      if (this.meleeKind === "kick") {
        this.fists.boot.position.set(0.03, -0.5, -0.25 - swing * 0.75);
        this.fists.boot.rotation.set(0.25 - swing * 0.35, 0, 0);
      } else {
        const hand = this.meleeSide > 0 ? this.fists.right : this.fists.left;
        const other = this.meleeSide > 0 ? this.fists.left : this.fists.right;
        const lift = this.meleeKind === "uppercut" ? swing * 0.22 : 0;
        hand.position.z -= swing * 0.42;
        hand.position.y += lift;
        other.position.y += world.meleeCharge * 0.1;
      }
      return;
    }
    if (world.boom) {
      this.vmRoot.position.set(0.16, -0.1 - equipDrop + Math.abs(Math.cos(this.bob)) * bobAmp, hipZ + this.kick * 0.06);
      this.vmRoot.rotation.set(0, 0, 0);
      // The fuse sparks every frame: the tip flickers, the sparks spray out
      // and die, and the light pulses with them.
      const fuse = this.boom;
      const flicker = 0.65 + 0.35 * Math.sin(time * 47) * Math.sin(time * 31 + 1.3);
      fuse.spark.opacity = Math.min(1, 0.55 + 0.45 * flicker);
      fuse.light.intensity = 0.35 + 0.75 * flicker;
      for (const s of fuse.sparks) {
        const phase = ((time * 3.4 + (s.userData.phase as number)) / (Math.PI * 2)) % 1;
        const seed = s.userData.phase as number;
        const spread = 0.02 + phase * 0.075;
        s.position.set(
          fuse.fuseTip.x + Math.cos(seed * 5.1 + time * 9) * spread,
          fuse.fuseTip.y + 0.012 + phase * 0.055 - phase * phase * 0.05,
          fuse.fuseTip.z + Math.sin(seed * 3.7 + time * 7) * spread,
        );
        s.scale.setScalar(Math.max(0.05, 1.4 * (1 - phase)));
        s.rotation.set(time * 9 + seed, time * 7, seed);
      }
      // A throw swings the arm forward and drops the bomb out of the hand.
      fuse.bomb.position.set(0, -0.06 - this.kick * 0.05, -0.34 - this.kick * 0.12);
      return;
    }
    const reloadDip =
      world.reloading > 0 ? Math.sin((Math.min(1, world.reloadTotal - world.reloading) / world.reloadTotal) * Math.PI) : 0;
    const swayAmt = 1 - ads * 0.75;

    this.vmRoot.position.set(
      hipX + (adsX - hipX) * ads + Math.sin(this.bob) * bobAmp + this.swayX + this.lagYaw * 0.06 * swayAmt,
      hipY + (adsY - hipY) * ads + Math.abs(Math.cos(this.bob)) * bobAmp - this.kick * 0.02 + this.swayY - reloadDip * 0.16 - equipDrop + this.lagPitch * 0.05 * swayAmt,
      hipZ + (adsZ - hipZ) * ads + this.kick * 0.055,
    );
    const sprintTilt = p.sprinting ? 1 : 0;
    this.vmRoot.rotation.set(
      this.kickRot * 0.06 + reloadDip * 0.5 - sprintTilt * 0.25 - this.lagPitch * 0.6 * swayAmt,
      sprintTilt * 0.5 + Math.sin(time * 1.3) * 0.004 + this.lagYaw * 0.8 * swayAmt,
      sprintTilt * 0.25 + reloadDip * 0.35 + this.lagYaw * 0.35 * swayAmt,
    );

    const action = vm.model.action;
    if (action && vm.model.actionTravel > 0) {
      const base = action.userData.baseZ ?? action.position.z;
      action.userData.baseZ = base;
      const t = world.slot === 3 ? Math.sin(this.pump * Math.PI) : Math.min(1, this.kick * 1.4);
      action.position.z = base + t * vm.model.actionTravel;
    }
    if (vm.model.glow) {
      vm.model.glow.emissiveIntensity = 1.1 + 0.5 * Math.sin(time * 7) + this.kick * 2.5;
    }
  }

  /** World position of the weapon muzzle, used by the audio and effects. */
  muzzleWorld(): THREE.Vector3 | null {
    const vm = this.viewmodels.get(this.shownSlot ?? 1);
    if (!vm) return null;
    const v = vm.model.muzzle.clone().add(vm.model.root.position).add(this.vmRoot.position);
    return v.applyMatrix4(this.vmCamera.matrixWorld);
  }

  /**
   * World position of an enemy weapon's muzzle, taken from the rig's own
   * barrel-tip anchor. Null when the soldier has no rig yet.
   */
  barrelTipWorld(enemyId: number): THREE.Vector3 | null {
    const rig = this.rigs.get(enemyId);
    if (!rig) return null;
    rig.barrelTip.updateWorldMatrix(true, false);
    return new THREE.Vector3().setFromMatrixPosition(rig.barrelTip.matrixWorld);
  }

  /** Project a world point to screen pixels for the radar and overlays. */
  project(x: number, y: number, z: number, w: number, h: number): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, visible: v.z < 1 && v.z > -1 };
  }

  enemyRigs(): Map<number, SoldierRig> {
    return this.rigs;
  }
}

export type { Enemy };
