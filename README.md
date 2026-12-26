# WARFRONT

> **BREACH · BLAST · SURVIVE** — A browser-based 3D first-person wave-survival shooter built completely from scratch with **React 19, TypeScript, and Three.js**. Zero external images, 3D model files, or audio files: every texture, soldier, weapon, explosion, sky, and sound is generated procedurally in code.

---

## Features

- **6 Campaign Levels + Training Ground + Chaos Mode**
  - `Level 1` — **Outpost Courtyard** *(daylight desert base)*
  - `Level 2` — **Cargo Dockyard** *(overcast harbor vista with gantry cranes & ships)*
  - `Level 3` — **Desert Crossroads** *(late-afternoon compound)*
  - `Level 4` — **Industrial Foundry** *(molten dusk facility)*
  - `Level 5` — **Night Garrison** *(moonlit stealth-lit outpost)*
  - `Level 6` — **Citadel Command** *(storm-crimson final assault)*
  - **Training Ground** *(guided controls & target range)* · **Chaos Mode** *(sandbox mayhem)*
- **8 Combat / Weapon Slots (`0`–`7`)**
  - `0` **Fists** — alternating jab-cross combo + hold right-click charged uppercut
  - `1` **Pistol** · `2` **SMG** · `3` **Shotgun** · `4` **AK-47** · `5` **Marksman** *(scoped sniper)* · `6` **Plasma Rifle** *(pierces enemies)*
  - `7` **Bombs** — arcing explosive thrown to the crosshair point
- **Tactical Chaos Mechanics**
  - **Quick-Kick (`F`)** — high-knockback boot strike usable with any weapon
  - **Frag Grenades (`G` / `L`)** — tap to lob or hold to cook and release (start with 3)
  - **Sticky C4 (`Q` / `U`)** — sticks to surfaces or enemies and panics them; press again to detonate (start with 2)
  - **Automatic Reload** — empty magazines reload automatically
  - **Exploding Barrels**, **helmet knock-offs**, **tumbling death bodies**, **combo kill-feed**, and **4 enemy types** (`Rifleman`, `Rusher`, `Heavy`, `Captain`)
- **100% Procedural Visuals & Audio**
  - Runtime canvas-generated **PBR textures** (albedo, bump, roughness)
  - **Bloom post-processing** (`EffectComposer` + `UnrealBloomPass`, toggleable in-place from Settings without resetting the level)
  - Synthesized **Web Audio API** sound effects with distance attenuation and a built-in `DynamicsCompressor` limiter (no `.mp3`/`.wav` assets)
  - Bundled offline fonts (`@fontsource-variable/inter` and `@fontsource-variable/jetbrains-mono`)
- **Playable With Mouse OR Keyboard-Only**
  - Full pointer-lock FPS look plus keyboard turning/aiming (`ArrowLeft/Right`, `I/O`, `V`, `K`)
- **Persistent Saves**
  - Stored locally in `localStorage` under `warfront.v1` (auto-migrates legacy `ironline.v1` saves)

---

## Simple Architecture

WARFRONT uses a **4-layer decoupled architecture** where the simulation runs purely in TypeScript and the renderer/HUD only read snapshots:

```text
┌──────────────────────────────────────────────────────────────────────┐
│                         src/ui/  (React 19)                          │
│   MainMenu · LevelSelect · Hud (radar, ammo, feed) · Settings · Pause│
└───────────────────▲────────────────────────────────┬─────────────────┘
                    │ HudSnapshot (30 Hz)            │ User Actions
┌───────────────────┴────────────────────────────────▼─────────────────┐
│                       src/state/  (Glue Layer)                       │
│     session.ts (60 Hz fixed-timestep loop, frame clamp 0.1 s)        │
│     input.ts (pointer lock + keyboard) · save.ts (warfront.v1)       │
└──────────────┬─────────────────────────────────┬─────────────────────┘
               │ step(dt, input)                 │ read state & events
               ▼                                 ▼
┌──────────────────────────────┐  ┌────────────────────────────────────┐
│  src/sim/  (Pure TS Brain)   │  │  src/render/ & src/audio/ (I/O)    │
│  • ZERO Three.js / DOM       │  │  • Three.js 3D world, sky & vista  │
│  • Movement, recoil, AI      │  │  • Procedural PBR canvas textures  │
│  • Waves, grenades, C4, fists│  │  • Articulated soldiers & weapons  │
│  • Headless Vitest tested    │  │  • Bloom, tracers, shells, decals  │
│    (83 / 83 tests passing)   │  │  • Web Audio synth + limiter       │
└──────────────────────────────┘  └────────────────────────────────────┘
```

### Folder Layout

```text
src/
├── sim/      # Pure headless simulation (types, math, nav, guns, enemies, levels, world)
├── state/    # 60 Hz session loop, keyboard/mouse input controller, localStorage saves
├── render/   # Three.js renderer, skies/vistas, procedural textures, props, soldiers, weapons
├── audio/    # Procedural Web Audio synthesizer + limiter + distance attenuation
├── ui/       # React menus, HUD, minimap radar, overlays, settings, controls list
├── App.tsx   # Top-level screen router & session lifecycle
└── main.tsx  # Entry point & bundled font imports
tests/
└── game.test.ts  # 83 headless simulation & save tests (Vitest)
```

---

## Controls

| Key / Input | Action |
| :--- | :--- |
| `W A S D` | Move (diagonal speed normalized) |
| `Mouse` / `ArrowLeft, ArrowRight` + `I, O` | Look (click canvas for mouse capture; `Esc` releases) |
| `LMB` or `V` | Fire (or throw Bomb when slot `7` is active) |
| `RMB` or `K` | Aim down sights (scope on Marksman; hold RMB with Fists for uppercut) |
| `0`–`7`, Mouse Wheel, `E` | Select slot (`0` Fists, `1–6` Guns, `7` Bombs) |
| `F` | Quick-kick (uses sprint stamina) |
| `G` or `L` | Frag grenade (tap to lob, hold to cook & release) |
| `Q` or `U` | Throw sticky C4 (press again to detonate placed charges) |
| `Space` | Jump / mantle low cover |
| `C` or `Ctrl` | Crouch |
| `Shift` | Sprint |
| `M` | Mute / unmute sound |
| `Esc` or `P` | Pause |

---

## Tech Stack

- **Core:** TypeScript 5.9 (`strict`), React 19, Three.js 0.180, Tailwind CSS v4, `lucide-react`
- **Audio:** Native Web Audio API (procedural synthesis)
- **Build & Tooling:** Vite 6 (`base: "./"`), ESLint 9, Prettier
- **Testing & CI:** Vitest 3 (`83` passing tests), Playwright QA scripts (`qa/`), GitHub Actions (`.github/workflows/ci.yml`)

---

## Local Development

```powershell
npm install          # install dependencies
npm run dev          # start Vite dev server
npm run typecheck    # strict TypeScript check
npm run lint         # ESLint check
npm test -- --run    # run 83 headless simulation tests
npm run build        # production build -> dist/
npm run preview      # preview built dist/ locally
```

---

## Deployment (Vercel)

Static SPA — zero backend, zero environment variables required:
- **Framework Preset:** `Vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
