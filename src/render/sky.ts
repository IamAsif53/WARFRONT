// Procedural sky dome and out-of-bounds horizon vista. Nothing here collides:
// it exists so the player never sees an empty void past the perimeter walls.

import * as THREE from "three";
import type { SkyDef } from "../sim/types";

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 0.0);
  gl_Position = projectionMatrix * vec4(p.xyz, 1.0);
  gl_Position.z = gl_Position.w; // always at the far plane
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform float uDarkness;
uniform float uTime;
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
  float h = clamp(d.y, -0.2, 1.0);

  // Zenith-to-horizon gradient with a soft horizon haze band.
  float t = pow(1.0 - max(h, 0.0), 2.4);
  vec3 col = mix(uTop, uHorizon, t);

  // Sun disk with a wide atmospheric halo.
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  float halo = pow(sd, 6.0) * 0.42 + pow(sd, 48.0) * 0.6;
  float disk = smoothstep(0.9993, 0.9998, sd);
  col += uSun * (halo * (1.0 - uDarkness * 0.55) + disk * 2.2);

  // Layered drifting cloud bands, flattened toward the horizon.
  if (h > 0.01) {
    vec2 uv = d.xz / (h + 0.18) * 1.4;
    uv.x += uTime * 0.012;
    float band = fbm(uv * vec2(0.9, 2.2));
    float cover = smoothstep(0.52, 0.86, band);
    float fade = smoothstep(0.02, 0.3, h);
    vec3 lit = mix(uHorizon, vec3(1.0), 0.55) * (0.85 + 0.4 * pow(sd, 3.0));
    vec3 shade = mix(uTop, uHorizon, 0.45) * 0.82;
    vec3 cloud = mix(shade, lit, smoothstep(0.55, 0.95, band));
    col = mix(col, cloud, cover * fade * (0.72 - uDarkness * 0.28));
  }

  // Stars at night: soft round points of varying size and brightness, not the
  // square cell specks a hard threshold on a hashed grid produces.
  if (uDarkness > 0.4 && h > 0.02) {
    vec2 sp = d.xz / (h + 0.4) * 70.0;
    vec2 cell = floor(sp);
    vec2 f = fract(sp);
    float pick = hash(cell);
    // Only a fraction of cells hold a star, and each is jittered inside it so
    // the field never lines up with the grid.
    if (pick > 0.72) {
      vec2 jitter = vec2(hash(cell + 3.1), hash(cell + 7.7));
      float dist = length(f - (0.2 + 0.6 * jitter));
      float size = 0.035 + 0.05 * hash(cell + 11.3);
      float core = smoothstep(size, 0.0, dist);
      float twinkle = 0.75 + 0.25 * sin(uTime * (1.5 + pick * 3.0) + pick * 40.0);
      vec3 tint = mix(vec3(0.82, 0.9, 1.0), vec3(1.0, 0.93, 0.82), hash(cell + 19.1));
      col += tint * core * core * twinkle * (uDarkness - 0.4) * 1.9 * smoothstep(0.02, 0.3, h);
    }
  }

  // Below the horizon, sink into the fog colour so the ground plane blends.
  col = mix(col, uHorizon * 0.92, smoothstep(0.0, -0.12, d.y));
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Sky {
  readonly mesh: THREE.Mesh;
  private readonly uniforms: {
    uTop: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSun: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uDarkness: { value: number };
    uTime: { value: number };
  };

  constructor() {
    this.uniforms = {
      uTop: { value: new THREE.Color("#5B8FD4") },
      uHorizon: { value: new THREE.Color("#BFD8F2") },
      uSun: { value: new THREE.Color("#FFF2D0") },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
      uDarkness: { value: 0 },
      uTime: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  apply(sky: SkyDef): void {
    this.uniforms.uTop.value.set(sky.top);
    this.uniforms.uHorizon.value.set(sky.horizon);
    this.uniforms.uSun.value.set(sky.sun);
    this.uniforms.uSunDir.value.set(sky.sunDir[0], sky.sunDir[1], sky.sunDir[2]).normalize();
    this.uniforms.uDarkness.value = sky.darkness;
  }

  update(time: number, camera: THREE.Camera): void {
    this.uniforms.uTime.value = time;
    this.mesh.position.copy(camera.position);
    this.mesh.scale.setScalar(350);
  }
}

/**
 * The world outside the walls: layered ridges, silhouettes and blinking
 * beacons. All of it is unlit, fog-tinted geometry far beyond the arena, so it
 * costs a handful of draw calls and never affects gameplay.
 */
export class Vista {
  readonly group = new THREE.Group();
  private readonly beacons: THREE.MeshBasicMaterial[] = [];
  private readonly ridgeMats: THREE.MeshBasicMaterial[] = [];
  private readonly silhouetteMat = new THREE.MeshBasicMaterial({ color: 0x20242c });
  private readonly wireMat = new THREE.MeshBasicMaterial({ color: 0x15181d });

  constructor() {
    this.group.name = "vista";
  }

  /** Rebuild the vista for one level's palette. */
  build(sky: SkyDef, size: { x: number; z: number }, theme: "default" | "harbor" = "default"): void {
    this.group.clear();
    this.beacons.length = 0;
    this.ridgeMats.length = 0;

    const horizon = new THREE.Color(sky.horizon);
    const top = new THREE.Color(sky.top);
    // Ridges sit below the horizon brightness so they read as land, not cloud.
    const ridgeBase = new THREE.Color(sky.fogColor).lerp(new THREE.Color(sky.top), 0.55).multiplyScalar(0.62);
    const reach = Math.max(size.x, size.z) / 2;

    // A harbor has open water to the horizon instead of mountain ridges.
    if (theme === "harbor") {
      const water = new THREE.Mesh(
        new THREE.CircleGeometry(reach + 420, 48),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(sky.fogColor).lerp(new THREE.Color(0x2a4a5c), 0.45),
          fog: false,
        }),
      );
      water.rotation.x = -Math.PI / 2;
      water.position.y = -1.2;
      this.group.add(water);

      // A far breakwater band gives the water a readable horizon line.
      const wall = new THREE.MeshBasicMaterial({ color: ridgeBase.clone().lerp(horizon, 0.5), fog: false });
      const band = new THREE.Mesh(new THREE.CylinderGeometry(reach + 300, reach + 300, 5, 48, 1, true), wall);
      band.position.y = 1.2;
      band.material.side = THREE.BackSide;
      this.group.add(band);
    }

    // --- Layered mountain ridges: nearer layers are darker and less hazed.
    for (let layer = 0; layer < 3; layer++) {
      if (theme === "harbor") break;
      const radius = reach + 90 + layer * 70;
      const height = 26 + layer * 22;
      const segments = 96;
      const geo = new THREE.BufferGeometry();
      const pos: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        // Sum of sines: a ridge line that is jagged but wraps cleanly.
        const ridge =
          0.5 +
          0.28 * Math.sin(a * 3 + layer * 1.7) +
          0.16 * Math.sin(a * 7 + layer * 4.1) +
          0.09 * Math.sin(a * 13 + layer * 2.3) +
          0.05 * Math.sin(a * 29 + layer);
        const h = height * Math.max(0.12, ridge);
        const x = Math.cos(a) * radius;
        const z = Math.sin(a) * radius;
        pos.push(x, -6, z, x, h, z);
        if (i < segments) {
          const b = i * 2;
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      const haze = 0.1 + layer * 0.2;
      const mat = new THREE.MeshBasicMaterial({
        color: ridgeBase.clone().lerp(horizon, haze),
        side: THREE.DoubleSide,
        fog: false,
      });
      this.ridgeMats.push(mat);
      this.group.add(new THREE.Mesh(geo, mat));
    }

    // --- Silhouettes: a ring of towers, warehouses, cranes and poles.
    const sil = new THREE.MeshBasicMaterial({
      color: this.silhouetteMat.color.clone().lerp(horizon, 0.35).lerp(top, 0.1),
      fog: false,
    });
    let seed = Math.round(size.x * 13 + size.z * 7);
    const rnd = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = sil): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      mesh.lookAt(0, y, 0);
      this.group.add(mesh);
      return mesh;
    };

    const count = theme === "harbor" ? 12 : 22;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.2;
      const r = reach + 30 + rnd() * 45;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const kind = i % 5;
      if (theme === "harbor" && i % 3 === 0) {
        // Ship-to-shore gantry crane: two legs, a boom reaching over the water
        // and a cab hanging under the beam.
        const h = 26 + rnd() * 8;
        const legSpan = 9;
        for (const s of [-1, 1]) {
          const lx = x + Math.cos(a + Math.PI / 2) * s * legSpan * 0.5;
          const lz = z + Math.sin(a + Math.PI / 2) * s * legSpan * 0.5;
          box(1.1, h, 1.1, lx, h / 2, lz);
        }
        box(legSpan + 2, 1.4, 2.4, x, h, z);
        // The boom is offset toward the water, away from the arena.
        box(34, 1.2, 1.6, x + Math.cos(a) * 9, h + 0.6, z + Math.sin(a) * 9);
        box(4, 3, 3.4, x + Math.cos(a) * 6, h - 2.2, z + Math.sin(a) * 6);
        const beacon = new THREE.MeshBasicMaterial({ color: 0xff2e44, fog: false });
        this.beacons.push(beacon);
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), beacon);
        lamp.position.set(x, h + 1.6, z);
        this.group.add(lamp);
      } else if (theme === "harbor" && i % 3 === 1) {
        // Cargo ship: a long hull, a superstructure aft and stacked containers.
        const len = 46 + rnd() * 22;
        const hull = box(len, 5, 8, x, 1.6, z);
        hull.lookAt(0, 1.6, 0);
        const sx = x - Math.cos(a + Math.PI / 2) * len * 0.32;
        const sz = z - Math.sin(a + Math.PI / 2) * len * 0.32;
        box(7, 9, 7, sx, 8.5, sz);
        const stackColors = [0x9b3a2b, 0x243b55, 0xc48f2d, 0x2d6a6a];
        for (let k = 0; k < 5; k++) {
          const t = (k - 2) * 7;
          const cx = x + Math.cos(a + Math.PI / 2) * t;
          const cz = z + Math.sin(a + Math.PI / 2) * t;
          const col = stackColors[(i + k) % stackColors.length] as number;
          box(6, 4.5, 7, cx, 6.4, cz, new THREE.MeshBasicMaterial({ color: col, fog: false }));
        }
      } else if (theme === "harbor") {
        // Low quay shed with a pitched roof.
        const w = 18 + rnd() * 10;
        const h = 6 + rnd() * 3;
        box(w, h, 10, x, h / 2, z);
        box(w + 0.8, 0.5, 11, x, h + 0.3, z);
      } else if (i % 5 === 0) {
        // Watchtower with a blinking aircraft beacon.
        const h = 16 + rnd() * 10;
        box(0.5, h, 0.5, x, h / 2, z);
        box(4.2, 2.6, 4.2, x, h + 1.3, z);
        box(5.4, 0.4, 5.4, x, h + 2.9, z);
        const beacon = new THREE.MeshBasicMaterial({ color: 0xff2e44, fog: false });
        this.beacons.push(beacon);
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), beacon);
        lamp.position.set(x, h + 3.5, z);
        this.group.add(lamp);
      } else if (kind === 1) {
        // Warehouse with a pitched roof and a row of lit windows.
        const w = 16 + rnd() * 12;
        const h = 7 + rnd() * 5;
        box(w, h, 10, x, h / 2, z);
        box(w + 0.8, 0.5, 11, x, h + 0.3, z);
        const lit = new THREE.MeshBasicMaterial({ color: 0xffc266, fog: false });
        const row = Math.max(3, Math.round(w / 4));
        for (let k = 0; k < row; k++) {
          const t = (k + 0.5) / row - 0.5;
          const wx = x + Math.cos(a + Math.PI / 2) * t * w;
          const wz = z + Math.sin(a + Math.PI / 2) * t * w;
          const win = box(1.3, 0.8, 0.2, wx * 0.97, h * 0.62, wz * 0.97, lit);
          win.lookAt(0, h * 0.62, 0);
        }
      } else if (kind === 2) {
        // Crane: mast, jib and counter-jib.
        const h = 22 + rnd() * 12;
        box(0.9, h, 0.9, x, h / 2, z);
        box(16, 0.9, 0.9, x, h, z);
        box(3, 1.4, 1.4, x, h - 1.2, z);
        const beacon = new THREE.MeshBasicMaterial({ color: 0xff2e44, fog: false });
        this.beacons.push(beacon);
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.38, 8, 6), beacon);
        lamp.position.set(x, h + 0.9, z);
        this.group.add(lamp);
      } else if (kind === 3) {
        // Communications dish on a mast.
        const h = 12 + rnd() * 8;
        box(0.6, h, 0.6, x, h / 2, z);
        const dish = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 8, 0, Math.PI * 2, 0, 1.0), sil);
        dish.position.set(x, h + 1.4, z);
        dish.rotation.set(2.2, a, 0);
        this.group.add(dish);
      } else {
        // Utility pole with cross-arms; wires are added below.
        const h = 9 + rnd() * 3;
        box(0.3, h, 0.3, x, h / 2, z);
        box(3.2, 0.25, 0.25, x, h - 0.6, z);
      }
    }

    // Utility wires sagging between the poles and masts.
    const wire = new THREE.MeshBasicMaterial({ color: this.wireMat.color.clone().lerp(horizon, 0.3), fog: false });
    for (let i = 0; i < count; i += 5) {
      const a0 = (i / count) * Math.PI * 2;
      const a1 = ((i + 5) / count) * Math.PI * 2;
      const r = reach + 45;
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 12; s++) {
        const t = s / 12;
        const a = a0 + (a1 - a0) * t;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 9 - Math.sin(t * Math.PI) * 2.2, Math.sin(a) * r));
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wire);
      this.group.add(line);
    }
  }

  update(time: number): void {
    // Aircraft warning beacons blink on a slow, slightly offset cycle.
    this.beacons.forEach((m, i) => {
      const on = Math.sin(time * 2.2 + i * 1.9) > 0.35;
      m.color.setHex(on ? 0xff2e44 : 0x3a0d14);
    });
  }
}
