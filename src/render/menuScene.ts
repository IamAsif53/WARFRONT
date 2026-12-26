// Live 3D warzone lobby. One self-contained Three.js scene that lives behind the
// React menu and is torn down completely before gameplay starts.
//
// Everything here is procedural: the sky is a GLSL gradient, the hero reuses the
// articulated soldier rig, the props reuse the map prop library, and the embers
// are a fixed pool. No image, model or audio file is loaded.

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { GunSlot, Prop, PropKind } from "../sim/types";
import { buildProp, makePropTextures } from "./props";
import { buildSoldier, poseHero, setSoldierWeapon, type SoldierRig } from "./soldiers";
import { buildWeapon, type WeaponModel } from "./weapons";
import { pavingTextures } from "./textures";

export type MenuMood = "campaign" | "training" | "chaos";

/** Camera framing constants, in metres. */
const FOV = 42;
const CAM_POS = new THREE.Vector3(-1.25, 1.02, 7.6);
const CAM_LOOK = new THREE.Vector3(0.35, 1.28, 0);
const PARALLAX_X = 0.45;
const PARALLAX_Y = 0.18;

const EMBERS = 110;
const ASH = 60;
const TRACERS = 6;

/**
 * Software rasterisers cannot afford shadows plus bloom at full resolution, so
 * the menu drops both there, exactly like the in-game renderer. `?hq` forces
 * full quality for screenshots.
 */
function isSoftwareRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
  return /swiftshader|llvmpipe|software/i.test(name);
}

function prop(kind: PropKind, w: number, h: number, d: number, tint = 0): Prop {
  return { kind, box: { x0: -w / 2, y0: 0, z0: -d / 2, x1: w / 2, y1: h, z1: d / 2 }, tint };
}

// --------------------------------------------------------------------- sky

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 0.0);
  gl_Position = projectionMatrix * vec4(p.xyz, 1.0);
  gl_Position.z = gl_Position.w;
}
`;

const SKY_FRAG = /* glsl */ `
uniform float uTime;
uniform float uHot;
varying vec3 vDir;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.3, 1.0);
  float up = max(h, 0.0);

  // Gunmetal smoke-indigo at the zenith, smouldering amber at the horizon.
  vec3 zenith = mix(vec3(0.045, 0.058, 0.090), vec3(0.100, 0.045, 0.065), uHot);
  vec3 middle = mix(vec3(0.135, 0.150, 0.190), vec3(0.230, 0.105, 0.110), uHot);
  vec3 horizon = mix(vec3(0.800, 0.400, 0.150), vec3(0.980, 0.300, 0.110), uHot);

  float t = pow(1.0 - up, 2.6);
  vec3 col = mix(zenith, middle, smoothstep(0.0, 0.55, t));
  col = mix(col, horizon, smoothstep(0.45, 1.0, t));
  // Firelight haze hugging the horizon line.
  col += horizon * 0.55 * pow(1.0 - up, 9.0);

  // Slow-moving dark smoke bands, flattened toward the horizon.
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.22) * 1.3;
    uv.x += uTime * 0.014;
    float band = fbm(uv * vec2(0.8, 2.4));
    float cover = smoothstep(0.42, 0.85, band);
    float fade = smoothstep(0.02, 0.35, h);
    vec3 smoke = mix(vec3(0.028, 0.032, 0.042), vec3(0.150, 0.085, 0.070), smoothstep(0.6, 0.95, band));
    col = mix(col, smoke, cover * fade * 0.82);
  }

  col = mix(col, horizon * 0.55, smoothstep(0.0, -0.18, d.y));
  gl_FragColor = vec4(col, 1.0);
}
`;

// ------------------------------------------------------------------ particles

interface Ember {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Individual speed factor so the pool does not move as one sheet. */
  k: number;
  wobble: number;
}

interface Tracer {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  apex: number;
  life: number;
  span: number;
  active: boolean;
}

/** Deterministic PRNG so the lobby looks identical on every boot. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class MenuScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 400);
  private composer: EffectComposer | null = null;
  private readonly software: boolean;

  private readonly skyUniforms = { uTime: { value: 0 }, uHot: { value: 0 } };
  private readonly sky: THREE.Mesh;

  private readonly rig: SoldierRig;
  private readonly weapons: Partial<Record<GunSlot, WeaponModel>> = {};
  private mood: MenuMood = "campaign";
  private shownWeapon: GunSlot | null = null;

  private readonly embers: Ember[] = [];
  private readonly emberPoints: THREE.Points;
  private readonly emberPos: Float32Array;
  private readonly ash: Ember[] = [];
  private readonly ashPoints: THREE.Points;
  private readonly ashPos: Float32Array;

  private readonly tracers: Tracer[] = [];
  private nextTracerAt = 1.2;
  private readonly flashes: THREE.Mesh[] = [];
  private readonly beams: THREE.Mesh[] = [];
  private readonly fireLight: THREE.PointLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly headLights: THREE.SpotLight[] = [];

  private raf = 0;
  private running = false;
  private startedAt = 0;
  private last = 0;
  private elapsed = 0;

  /** Normalised cursor position, -1..1 on both axes. */
  private pointerX = 0;
  private pointerY = 0;
  private camX = 0;
  private camY = 0;
  /** 0..1 blend toward the hovered mood, damped every frame. */
  private hot = 0;
  private tight = 0;
  /** 0..1 during the 0.35 s deploy push-in. */
  private push = 0;
  private pushing = false;
  private readonly rand = rng(20260626);

  private readonly onPointerMove = (e: PointerEvent): void => {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    this.pointerX = (e.clientX / w) * 2 - 1;
    this.pointerY = (e.clientY / h) * 2 - 1;
  };

  private readonly onResize = (): void => {
    this.resize(window.innerWidth, window.innerHeight);
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    const forced = new URLSearchParams(window.location.search).has("hq");
    this.software = isSoftwareRenderer(this.renderer.getContext()) && !forced;
    this.renderer.setPixelRatio(this.software ? 0.5 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.software;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera.position.copy(CAM_POS);
    this.camera.lookAt(CAM_LOOK);

    // Burnt-orange / slate haze: heavy enough to swallow the far silhouettes.
    this.scene.fog = new THREE.FogExp2(0x2b211f, 0.021);

    // --- sky dome
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 24),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: this.skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    // --- lighting: a cool moonlit key, a warm bounce, and the barrel fire.
    this.hemi = new THREE.HemisphereLight(0x6d7f9c, 0x3a2a20, 0.55);
    this.scene.add(this.hemi);
    this.keyLight = new THREE.DirectionalLight(0xa9c1ff, 1.35);
    this.keyLight.position.set(-6, 9, 6);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    const cam = this.keyLight.shadow.camera;
    cam.left = -14;
    cam.right = 14;
    cam.top = 14;
    cam.bottom = -14;
    cam.near = 1;
    cam.far = 40;
    cam.updateProjectionMatrix();
    this.scene.add(this.keyLight, this.keyLight.target);

    // --- ground: cracked concrete, repeated so the slab joints stay crisp.
    const paving = pavingTextures("#4a4844", "#3a3836", 91);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshStandardMaterial({
        map: paving.map,
        bumpMap: paving.bumpMap,
        bumpScale: 1.6,
        roughnessMap: paving.roughnessMap,
        roughness: 0.93,
        metalness: 0,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // --- props
    const tex = makePropTextures("SECTOR 00");
    const place = (p: Prop, x: number, z: number, rotY = 0): THREE.Group => {
      const wrap = new THREE.Group();
      wrap.add(buildProp(p, tex));
      wrap.position.set(x, 0, z);
      wrap.rotation.y = rotY;
      this.scene.add(wrap);
      return wrap;
    };

    // Jersey barriers and sandbags form a low arc in front of the soldier.
    place(prop("barrier", 3.2, 1.0, 0.6), 3.9, 2.5, 0.18);
    place(prop("barrier", 3.2, 1.0, 0.6), -0.4, 3.3, -0.12);
    place(prop("sandbag", 3.4, 0.95, 1.0), 0.75, 2.2, 0.08);
    place(prop("sandbag", 3.0, 0.95, 1.0), 5.2, 1.4, -0.3);
    place(prop("crate", 1.5, 1.3, 1.5), 3.55, 0.9, 0.5);
    place(prop("crate", 1.2, 1.0, 1.2), 4.6, 0.35, -0.2);
    place(prop("crateStack", 2.4, 2.6, 2.4), 6.1, 0.6, 0.35);

    // Tactical vehicle, parked at 35 degrees behind the soldier.
    const truck = place(prop("truck", 2.5, 2.3, 6.6), 4.6, -4.4, THREE.MathUtils.degToRad(35));
    this.buildHeadlights(truck, 6.6, 2.3);

    // Perimeter wall with razor wire, and a guard tower on the right.
    place(prop("wall", 60, 4.4, 1.2), 8, -17);
    place(prop("wall", 1.2, 4.4, 34), -16, -6);
    place(prop("tower", 3.6, 9, 3.6), 10.5, -13.5, 0.3);

    this.buildHorizon();

    // Punctured, burning hazard barrel beside the soldier's boots.
    const barrel = new THREE.Group();
    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.34, 1, 20),
      new THREE.MeshStandardMaterial({ color: 0x9b2a22, roughness: 0.55, metalness: 0.4 }),
    );
    drum.position.y = 0.5;
    drum.castShadow = true;
    drum.receiveShadow = true;
    barrel.add(drum);
    for (const y of [0.14, 0.5, 0.86]) {
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(0.36, 0.36, 0.06, 20),
        new THREE.MeshStandardMaterial({ color: 0x3d120e, roughness: 0.5, metalness: 0.7 }),
      );
      ring.position.y = y;
      barrel.add(ring);
    }
    const hole = new THREE.Mesh(
      new THREE.CircleGeometry(0.11, 14),
      new THREE.MeshBasicMaterial({ color: 0xffb347, fog: false }),
    );
    hole.position.set(0.22, 0.62, 0.27);
    hole.lookAt(1.2, 0.62, 1.4);
    barrel.add(hole);
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.2, 0.62, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xff8a2a,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    flame.position.y = 1.24;
    barrel.add(flame);
    barrel.position.set(2.75, 0, 1.15);
    this.scene.add(barrel);
    this.fireLight = new THREE.PointLight(0xff7a2a, 9, 9, 1.8);
    this.fireLight.position.set(2.75, 1.25, 1.15);
    this.scene.add(this.fireLight);

    // --- hero soldier, right of centre, angled toward the camera's left.
    this.rig = buildSoldier("rifleman", { rim: false });
    this.rig.root.position.set(1.9, 0, 0.1);
    this.rig.root.rotation.y = -0.42;
    this.scene.add(this.rig.root);
    // Real PBR weapon models: the rig's default is flat gunmetal.
    for (const slot of [4, 5] as GunSlot[]) this.weapons[slot] = buildWeapon(slot);
    this.applyWeapon(4);

    // --- particles
    this.emberPos = new Float32Array(EMBERS * 3);
    this.emberPoints = this.buildPoints(this.emberPos, 0xffa23a, 0.06, true);
    this.ashPos = new Float32Array(ASH * 3);
    this.ashPoints = this.buildPoints(this.ashPos, 0x1a1614, 0.05, false);
    this.seedParticles();

    // --- distant combat life
    this.buildTracers();
    this.buildFlashes();
    this.buildBeams();

    this.buildEnvironment();
    this.buildComposer();

    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("resize", this.onResize);
    this.resize(window.innerWidth, window.innerHeight);
  }

  // -------------------------------------------------------------- building

  private buildHeadlights(truck: THREE.Group, len: number, h: number): void {
    const lens = new THREE.MeshStandardMaterial({
      color: 0xfff4d6,
      emissive: 0xfff0c0,
      emissiveIntensity: 4,
      roughness: 0.3,
      fog: false,
    });
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xffe6b0,
      transparent: true,
      opacity: 0.085,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    // The truck's front faces -Z in its own frame.
    for (const sx of [-1, 1]) {
      const x = sx * 0.82;
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), lens);
      lamp.position.set(x, h * 0.4, -len / 2 - 0.04);
      truck.add(lamp);

      // A soft additive cone reads as light scattering through dust.
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.5, 9, 20, 1, true), coneMat);
      cone.rotation.x = Math.PI / 2;
      cone.position.set(x, h * 0.36, -len / 2 - 4.6);
      truck.add(cone);

      const spot = new THREE.SpotLight(0xfff0c8, 26, 26, 0.5, 0.6, 1.6);
      spot.position.set(x, h * 0.4, -len / 2);
      spot.target.position.set(x, 0.2, -len / 2 - 12);
      truck.add(spot, spot.target);
      this.headLights.push(spot);
    }
  }

  /** Layered ruined and industrial silhouettes swallowed by the fog. */
  private buildHorizon(): void {
    const r = rng(771);
    const mats = [
      new THREE.MeshBasicMaterial({ color: 0x1c1614, fog: true }),
      new THREE.MeshBasicMaterial({ color: 0x251c19, fog: true }),
    ];
    for (let i = 0; i < 26; i++) {
      const far = i % 2 === 0;
      const w = 6 + r() * 16;
      const h = (far ? 9 : 5) + r() * (far ? 20 : 12);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 6 + r() * 8), mats[far ? 0 : 1] ?? mats[0]);
      const angle = -0.35 + (i / 26) * 1.9;
      const dist = (far ? 62 : 44) + r() * 12;
      mesh.position.set(Math.cos(angle) * dist + 10, h / 2 - 0.5, -Math.sin(angle) * dist - 12);
      mesh.rotation.y = r() * 0.6;
      this.scene.add(mesh);

      // A broken upper storey gives the ruin a jagged, shelled profile.
      if (r() > 0.45) {
        const stub = new THREE.Mesh(
          new THREE.BoxGeometry(w * (0.25 + r() * 0.3), h * 0.3, 5),
          mats[far ? 0 : 1] ?? mats[0],
        );
        stub.position.set(mesh.position.x + (r() - 0.5) * w * 0.5, h + h * 0.12, mesh.position.z);
        stub.rotation.y = mesh.rotation.y;
        this.scene.add(stub);
      }
    }
  }

  private buildPoints(pos: Float32Array, color: number, size: number, additive: boolean): THREE.Points {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color,
        size,
        transparent: true,
        opacity: additive ? 0.95 : 0.6,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        fog: false,
      }),
    );
    points.frustumCulled = false;
    this.scene.add(points);
    return points;
  }

  private seedParticles(): void {
    const r = rng(4411);
    const fill = (list: Ember[], count: number, speed: number): void => {
      for (let i = 0; i < count; i++) {
        list.push({
          x: -9 + r() * 20,
          y: r() * 7,
          z: -6 + r() * 13,
          vx: -(0.25 + r() * 0.55) * speed,
          vy: (0.1 + r() * 0.4) * speed,
          vz: (r() - 0.5) * 0.25,
          k: 0.6 + r() * 0.8,
          wobble: r() * Math.PI * 2,
        });
      }
    };
    fill(this.embers, EMBERS, 1);
    fill(this.ash, ASH, 0.55);
  }

  private buildTracers(): void {
    const geo = new THREE.BoxGeometry(0.14, 0.14, 1);
    for (let i = 0; i < TRACERS; i++) {
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0xff5a3a : 0xffb04a,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        }),
      );
      mesh.visible = false;
      this.scene.add(mesh);
      this.tracers.push({
        mesh,
        from: new THREE.Vector3(),
        to: new THREE.Vector3(),
        apex: 0,
        life: 0,
        span: 1,
        active: false,
      });
    }
  }

  private buildFlashes(): void {
    for (let i = 0; i < 3; i++) {
      const mesh = new THREE.Mesh(
        new THREE.CircleGeometry(9, 20),
        new THREE.MeshBasicMaterial({
          color: 0xff8a3a,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        }),
      );
      mesh.position.set(-18 + i * 22, 5, -88);
      mesh.visible = false;
      this.scene.add(mesh);
      this.flashes.push(mesh);
    }
  }

  /** Searchlight cones sweeping the mist from the far towers. */
  private buildBeams(): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xcfe0ff,
      transparent: true,
      opacity: 0.06,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const origins: [number, number, number][] = [
      [10.5, 8.6, -13.5],
      [-14, 9, -34],
    ];
    for (const [x, y, z] of origins) {
      const beam = new THREE.Mesh(new THREE.ConeGeometry(5.5, 46, 18, 1, true), mat);
      // Pivot at the apex so the whole cone sweeps from the lamp.
      beam.geometry.translate(0, -23, 0);
      beam.position.set(x, y, z);
      beam.rotation.z = Math.PI;
      this.scene.add(beam);
      this.beams.push(beam);
    }
  }

  /** Image-based lighting from the menu sky, so metal and armour reflect it. */
  private buildEnvironment(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = new THREE.Scene();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(50, 32, 16),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: { uTime: { value: 0 }, uHot: { value: 0 } },
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    env.add(dome);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.MeshBasicMaterial({ color: 0x2a201c }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2;
    env.add(floor);
    const rt = pmrem.fromScene(env, 0.04, 0.1, 200);
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.55;
    dome.geometry.dispose();
    (dome.material as THREE.Material).dispose();
    floor.geometry.dispose();
    (floor.material as THREE.Material).dispose();
    pmrem.dispose();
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
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.5, 0.55, 0.82));
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  private applyWeapon(slot: GunSlot): void {
    if (this.shownWeapon === slot) return;
    const model = this.weapons[slot];
    if (!model) return;
    const old = this.rig.weapon;
    setSoldierWeapon(this.rig, model);
    if (this.shownWeapon !== null) {
      // Geometries only: weapon materials are shared module-wide.
      old.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
    }
    this.shownWeapon = slot;
  }

  // ------------------------------------------------------------- lifecycle

  start(): void {
    if (this.running) return;
    this.running = true;
    this.startedAt = performance.now();
    this.last = this.startedAt;
    this.raf = requestAnimationFrame(this.tick);
  }

  setMood(mood: MenuMood): void {
    this.mood = mood;
  }

  /** Push the camera in for 0.35 s, then resolve so the caller can wipe. */
  deploy(): Promise<void> {
    if (this.pushing) return Promise.resolve();
    this.pushing = true;
    return new Promise((resolve) => {
      window.setTimeout(() => resolve(), 350);
    });
  }

  resize(w: number, h: number): void {
    const width = Math.max(1, w);
    const height = Math.max(1, h);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.composer.setSize(size.x, size.y);
    }
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.elapsed += dt;
    this.update(dt);
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.tick);
  };

  private update(dt: number): void {
    const t = this.elapsed;
    const damp = (cur: number, target: number, rate: number): number =>
      cur + (target - cur) * (1 - Math.exp(-rate * dt));

    // --- mood blends
    const chaos = this.mood === "chaos" ? 1 : 0;
    this.hot = damp(this.hot, chaos, 3.2);
    this.tight = damp(this.tight, this.mood === "training" ? 1 : 0, 3.2);
    this.skyUniforms.uTime.value = t;
    this.skyUniforms.uHot.value = this.hot;

    if (this.mood === "chaos") this.applyWeapon(4);
    else if (this.mood === "training") this.applyWeapon(5);
    else this.applyWeapon(4);

    // --- camera: parallax, handheld breathing, and the deploy push-in
    this.camX = damp(this.camX, this.pointerX * PARALLAX_X, 3.5);
    this.camY = damp(this.camY, -this.pointerY * PARALLAX_Y, 3.5);
    if (this.pushing) this.push = Math.min(1, this.push + dt / 0.35);
    const ease = this.push * this.push * (3 - 2 * this.push);
    const breathX = Math.sin(t * 0.41) * 0.05;
    const breathY = Math.sin(t * 0.67 + 1.3) * 0.022;
    const zoom = 1 - this.tight * 0.12 - ease * 0.55;

    this.camera.position.set(
      CAM_POS.x + this.camX + breathX,
      CAM_POS.y + this.camY + breathY,
      CAM_POS.z * zoom,
    );
    this.camera.lookAt(
      CAM_LOOK.x + this.camX * 0.35,
      CAM_LOOK.y + this.camY * 0.35 + ease * 0.1,
      CAM_LOOK.z,
    );

    // --- lighting shifts hotter under Chaos
    this.fireLight.intensity = (8 + Math.sin(t * 9.1) * 1.6 + Math.sin(t * 23.7) * 0.9) * (1 + this.hot * 0.9);
    this.fireLight.color.setRGB(1, 0.48 - this.hot * 0.2, 0.16 - this.hot * 0.06);
    this.keyLight.color.setRGB(0.66 + this.hot * 0.3, 0.76 - this.hot * 0.3, 1 - this.hot * 0.55);
    this.hemi.color.setRGB(0.43 + this.hot * 0.4, 0.5 - this.hot * 0.15, 0.61 - this.hot * 0.3);
    for (const s of this.headLights) s.intensity = 26 * (1 - this.hot * 0.35);

    // --- hero idle: breathing, head scan, weapon sway
    poseHero(this.rig, t, {
      raise: this.mood === "training" ? -0.06 : 0,
      cant: this.mood === "training" ? 0.12 : 0.58,
      headYaw: Math.sin(t * 0.37) * 0.24 + (chaos ? -0.2 : 0),
      headPitch: Math.sin(t * 0.23 + 0.6) * 0.05,
      fists: this.mood === "chaos",
    });

    // --- embers and ash, drifting diagonally across the lens
    const speed = 1 + this.hot * 0.6;
    this.stepParticles(this.embers, this.emberPos, this.emberPoints, dt, speed, true);
    this.stepParticles(this.ash, this.ashPos, this.ashPoints, dt, speed, false);

    // --- searchlights
    this.beams.forEach((b, i) => {
      b.rotation.z = Math.PI + Math.sin(t * (0.16 + i * 0.07) + i * 2.1) * 0.6;
      b.rotation.x = Math.sin(t * 0.11 + i) * 0.22;
    });

    this.stepTracers(dt);
    this.stepFlashes();
  }

  private stepParticles(list: Ember[], pos: Float32Array, points: THREE.Points, dt: number, speed: number, glow: boolean): void {
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p) continue;
      const k = p.k * speed;
      p.x += p.vx * k * dt;
      p.y += (p.vy * k + Math.sin(this.elapsed * 1.7 + p.wobble) * 0.12) * dt;
      p.z += p.vz * k * dt;
      // Wrap so the pool never empties.
      if (p.x < -11) p.x += 22;
      if (p.y > 7.5) p.y -= 7.5;
      if (p.z < -7) p.z += 14;
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
    }
    const attr = points.geometry.getAttribute("position");
    attr.needsUpdate = true;
    (points.material as THREE.PointsMaterial).opacity = glow ? 0.95 : 0.6;
  }

  private stepTracers(dt: number): void {
    if (this.elapsed >= this.nextTracerAt) {
      this.nextTracerAt = this.elapsed + 2 + this.rand() * 2;
      const free = this.tracers.find((x) => !x.active);
      if (free) {
        const dir = this.rand() > 0.5 ? 1 : -1;
        free.from.set(-40 + this.rand() * 20, 6 + this.rand() * 8, -70 - this.rand() * 14);
        free.to.set(free.from.x + dir * (50 + this.rand() * 40), 2 + this.rand() * 5, free.from.z + (this.rand() - 0.5) * 10);
        free.apex = 14 + this.rand() * 12;
        free.span = 0.9 + this.rand() * 0.7;
        free.life = 0;
        free.active = true;
        free.mesh.visible = true;
      }
    }
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (const tr of this.tracers) {
      if (!tr.active) continue;
      tr.life += dt;
      const u = tr.life / tr.span;
      if (u >= 1) {
        tr.active = false;
        tr.mesh.visible = false;
        continue;
      }
      const head = Math.min(1, u + 0.06);
      const tail = Math.max(0, u - 0.06);
      const at = (v: number, out: THREE.Vector3): THREE.Vector3 =>
        out.lerpVectors(tr.from, tr.to, v).setY(THREE.MathUtils.lerp(tr.from.y, tr.to.y, v) + Math.sin(v * Math.PI) * tr.apex);
      at(head, a);
      at(tail, b);
      tr.mesh.position.copy(b);
      tr.mesh.lookAt(a);
      tr.mesh.scale.set(1, 1, Math.max(0.5, a.distanceTo(b)));
      (tr.mesh.material as THREE.MeshBasicMaterial).opacity = Math.sin(u * Math.PI) * 0.95;
    }
  }

  private stepFlashes(): void {
    for (let i = 0; i < this.flashes.length; i++) {
      const f = this.flashes[i];
      if (!f) continue;
      // Each flash fires on its own slow, irregular cycle.
      const cycle = (this.elapsed * 0.35 + i * 1.7) % 4.2;
      const on = cycle < 0.16;
      f.visible = on;
      if (on) {
        (f.material as THREE.MeshBasicMaterial).opacity = (1 - cycle / 0.16) * 0.5;
        f.lookAt(this.camera.position);
      }
    }
  }

  /** Tear everything down: loop, listeners, geometries, materials, targets. */
  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("resize", this.onResize);

    this.composer?.dispose();
    this.composer = null;

    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh && !(o as THREE.Points).isPoints) return;
      mesh.geometry?.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
    // Textures are module-cached and shared with the game renderer, so they
    // are deliberately left alone here.
    this.scene.environment?.dispose();
    this.renderer.dispose();
    void this.canvas;
  }
}
