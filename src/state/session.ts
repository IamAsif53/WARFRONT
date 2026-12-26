// Fixed 60 Hz simulation decoupled from rendering, with a smooth camera.
// The session owns the world, the renderer, the input and the audio, and
// reports a HUD snapshot to React. It never mutates simulation state itself.

import { Renderer } from "../render/renderer";
import { SoundEngine } from "../audio/sound";
import { getLevel } from "../sim/levels";
import { World, emptyInput } from "../sim/world";
import type { GunSlot, HudOverlay, HudSnapshot, LevelId, Settings } from "../sim/types";
import { InputController } from "./input";

export const SIM_HZ = 60;
const STEP = 1 / SIM_HZ;
// The simulation is cheap next to rendering, so it keeps real time even when
// frames are slow: 0.15 s of catch-up covers a 7 fps renderer without the
// spiral of death that a larger window would allow.
/** Clamp a long frame to 0.1s so a stall can never fast-forward the match. */
const MAX_FRAME_SEC = 0.1;
const MAX_STEPS = 6;
const HUD_INTERVAL = 1 / 30;
const HIT_MARKER_SECONDS = 0.18;
const DAMAGE_ARC_SECONDS = 1.1;
/** How long the wave call-out stays on screen before clearing the sightline. */
const BANNER_SECONDS = 2.2;
/** How long a kill or style row stays in the feed. */
const FEED_SECONDS = 3.2;
const FEED_ROWS = 5;

export interface SessionHost {
  onHud(snap: HudSnapshot, overlay: HudOverlay): void;
  onLevelClear(world: World): void;
  onDefeat(world: World): void;
  onMute(muted: boolean): void;
}

export class Session {
  world: World;
  readonly renderer: Renderer;
  /** Shared with the menus so one user gesture unlocks audio for the whole app. */
  readonly sound: SoundEngine;

  private readonly input: InputController;
  private readonly host: SessionHost;
  private readonly levelId: LevelId;
  private readonly cleared: number;
  private muted: boolean;

  private raf = 0;
  private last = 0;
  private acc = 0;
  private running = false;
  private hudTimer = 0;
  private paused = false;
  private locked = false;
  /** No mouse: the match runs from the keyboard alone. */
  private keyboardMode = false;
  private lockLostAt = -1;
  private frameTime = 0;
  private hitMarker: HudOverlay["hitMarker"] = "none";
  private hitMarkerTime = 0;
  private damageAngle: number | null = null;
  private damageAngleTime = 0;
  /** Wave the transient banner was raised for, and how long it has been up. */
  private bannerWave = -1;
  private bannerTime = 0;
  private feed: HudOverlay["feed"] = [];
  private nextFeedId = 1;

  constructor(
    canvas: HTMLCanvasElement,
    levelId: LevelId,
    cleared: number,
    muted: boolean,
    settings: Settings,
    sound: SoundEngine,
    host: SessionHost,
  ) {
    this.levelId = levelId;
    this.cleared = cleared;
    this.muted = muted;
    this.host = host;
    this.sound = sound;
    this.sound.setMuted(muted);
    this.sound.setVolume(settings.volume);
    this.world = new World(getLevel(levelId), cleared);
    this.renderer = new Renderer(canvas);
    this.renderer.setWorld(this.world);
    this.renderer.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
    this.input = new InputController(
      canvas,
      (action) => {
        if (action === "pause") this.togglePause();
        else if (action === "mute") this.toggleMute();
        else if (action === "keyboard") this.enableKeyboardMode();
      },
      (locked) => this.onLockChange(locked),
    );
    this.input.sensitivity = settings.sensitivity;
    this.input.invertY = settings.invertY;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    // The context was created by the click that opened this level; make sure
    // the browser has not left it suspended.
    this.sound.unlock();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.input.dispose();
    this.renderer.dispose();
  }

  resize(w: number, h: number): void {
    this.renderer.resize(w, h);
  }

  restart(): void {
    this.world = new World(getLevel(this.levelId), this.cleared);
    this.renderer.setWorld(this.world);
    this.paused = false;
    this.hitMarker = "none";
    this.damageAngle = null;
    this.bannerWave = -1;
    this.bannerTime = 0;
    this.feed = [];
    this.world.held = false;
    this.pushHud();
  }

  /** Ask the browser for mouse capture. Must run inside a user gesture. */
  requestLock(): void {
    this.sound.unlock();
    this.keyboardMode = false;
    this.input.requestLock();
    this.updateHold();
    this.pushHud();
  }

  /** Start playing without a mouse. Safe to call repeatedly. */
  enableKeyboardMode(): void {
    this.sound.unlock();
    if (this.keyboardMode) return;
    this.keyboardMode = true;
    this.updateHold();
    this.pushHud();
  }

  /** A user gesture that asks the browser to let audio run again. */
  resumeSound(): void {
    this.sound.unlock();
    this.pushHud();
  }

  togglePause(): void {
    if (this.world.phase !== "playing" && this.world.phase !== "paused") return;
    // The Esc that breaks pointer lock can also arrive as a key press; the
    // second one must not immediately un-pause the game.
    if (this.paused && this.frameTime - this.lockLostAt < 0.3) return;
    this.paused = !this.paused;
    this.world.phase = this.paused ? "paused" : "playing";
    if (this.paused) {
      this.input.reset();
      this.input.releaseLock();
    } else {
      if (this.keyboardMode) this.sound.unlock();
      else this.input.requestLock();
    }
    this.sound.ui("pause");
    this.updateHold();
    this.pushHud();
  }

  toggleMute(): void {
    this.muted = !this.muted;
    this.sound.setMuted(this.muted);
    this.sound.ui(this.muted ? "muteOn" : "muteOff");
    this.host.onMute(this.muted);
    this.pushHud();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.sound.setMuted(muted);
    this.pushHud();
  }

  applySettings(settings: Settings): void {
    this.input.sensitivity = settings.sensitivity;
    this.input.invertY = settings.invertY;
    this.sound.setVolume(settings.volume);
  }

  /** Graphics toggle: bloom and the post-processing chain on or off. */
  setPostProcessing(enabled: boolean): void {
    this.renderer.setPostProcessing(enabled);
  }

  get isMuted(): boolean {
    return this.muted;
  }

  private onLockChange(locked: boolean): void {
    this.locked = locked;
    this.updateHold();
    if (locked || this.paused) return;
    if (this.world.phase !== "playing") return;
    // Keyboard mode never depended on the mouse, so losing capture is harmless.
    if (this.keyboardMode) return;
    // Losing the mouse mid-fight means the player alt-tabbed or hit Esc.
    this.paused = true;
    this.world.phase = "paused";
    this.lockLostAt = this.frameTime;
    this.input.reset();
    this.sound.ui("pause");
    this.pushHud();
  }

  /**
   * Hold the match whenever the player does not have the mouse. Resuming is
   * automatic: the first click captures the mouse and the world runs again.
   */
  private updateHold(): void {
    this.world.held = this.world.phase === "playing" && !this.locked && !this.keyboardMode;
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    const rawSec = Math.min(MAX_FRAME_SEC, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.acc = Math.min(this.acc + rawSec, MAX_FRAME_SEC);
    this.frameTime += rawSec;

    let steps = 0;
    // Re-evaluated every frame: the phase changes on its own (title -> playing),
    // so a one-off check on lock events would miss the first seconds of play.
    this.updateHold();
    while (this.acc >= STEP && steps < MAX_STEPS) {
      const frame = this.input.sample();
      if (!this.paused) this.world.step(STEP, frame);
      this.acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;

    // Positional sounds are attenuated from where the player is standing.
    const pl = this.world.player;
    this.sound.setListener(pl.x, pl.y + pl.height * 0.9, pl.z);
    this.sound.setLowHealth(this.world.phase === "playing" ? pl.hp : 100);

    this.drainEvents();
    this.renderer.render(rawSec, this.world.time);
    this.ageOverlay(rawSec);

    this.hudTimer += rawSec;
    if (this.hudTimer >= HUD_INTERVAL) {
      this.hudTimer = 0;
      this.pushHud();
    }

    this.raf = requestAnimationFrame(this.tick);
  };

  private ageOverlay(dt: number): void {
    if (this.hitMarkerTime > 0) {
      this.hitMarkerTime = Math.max(0, this.hitMarkerTime - dt);
      if (this.hitMarkerTime === 0) this.hitMarker = "none";
    }
    if (this.damageAngleTime > 0) {
      this.damageAngleTime = Math.max(0, this.damageAngleTime - dt);
      if (this.damageAngleTime === 0) this.damageAngle = null;
    }
    if (this.bannerWave >= 0) {
      this.bannerTime += dt;
      if (this.bannerTime > BANNER_SECONDS) this.bannerWave = -1;
    }
    if (this.feed.length > 0) {
      for (const row of this.feed) row.life -= dt;
      this.feed = this.feed.filter((row) => row.life > 0);
    }
  }

  /** Newest first, capped so the feed never grows into the sightline. */
  private addFeed(label: string, bonus: number, kind: "kill" | "style"): void {
    this.feed.unshift({ id: this.nextFeedId++, label, bonus, life: FEED_SECONDS, kind });
    if (this.feed.length > FEED_ROWS) this.feed.length = FEED_ROWS;
  }

  private drainEvents(): void {
    const w = this.world;
    const sound = this.sound;
    for (const ev of w.events) {
      switch (ev.type) {
        case "shot":
          sound.shot(ev.slot);
          break;
        case "enemyShot":
          sound.enemyShot(ev.enemyType, ev);
          break;
        case "impact":
          sound.impact(ev.surface, ev);
          break;
        case "enemyHit":
          sound.hitMarker(ev.headshot);
          if (ev.killed) {
            sound.enemyDie();
            sound.killConfirm(ev.headshot);
          }
          this.hitMarker = ev.killed ? "kill" : ev.headshot ? "head" : "body";
          this.hitMarkerTime = HIT_MARKER_SECONDS;
          break;
        case "targetHit":
          sound.targetHit(ev.headshot);
          this.hitMarker = ev.headshot ? "head" : "body";
          this.hitMarkerTime = HIT_MARKER_SECONDS;
          break;
        case "playerHit":
          sound.playerHurt();
          this.damageAngle = this.angleTo(ev.fromX, ev.fromZ);
          this.damageAngleTime = DAMAGE_ARC_SECONDS;
          break;
        case "telegraph":
          sound.telegraph();
          break;
        case "melee":
          if (ev.kind === "punch") sound.punch(ev.hit);
          else if (ev.kind === "uppercut") sound.uppercut(ev.hit);
          else sound.kick(ev.hit);
          break;
        case "helmetPop":
          sound.helmetPop();
          break;
        case "bodyBounce":
          sound.bodyBounce(ev);
          break;
        case "style":
          sound.style();
          this.addFeed(ev.label, ev.bonus, "style");
          break;
        case "kill":
          if (ev.combo > 1) sound.combo(ev.combo);
          this.addFeed(
            `${ev.headshot ? "HEADSHOT " : ""}${ev.enemyType.toUpperCase()} DOWN`,
            ev.bonus,
            "kill",
          );
          break;
        case "bark":
          sound.bark();
          break;
        case "pinPull":
          sound.pinPull();
          break;
        case "enemyGrenade":
          sound.pinPull();
          break;
        case "grenadeBounce":
          sound.grenadeBounce(ev);
          break;
        case "blast":
          sound.explosion(ev.radius / 6.5, ev);
          break;
        case "c4Stick":
          sound.c4Stick(ev.onEnemy);
          break;
        case "bombThrow":
          sound.bombThrow();
          break;
        case "pickup":
          sound.pickup();
          break;
        case "propBreak":
          sound.propBreak(ev.kind);
          break;
        case "explosion":
          sound.explosion();
          break;
        case "reloadStart":
          sound.reload();
          break;
        case "reloadEnd":
          sound.shell();
          break;
        case "empty":
          sound.empty();
          break;
        case "switch":
          sound.switchWeapon();
          break;
        case "jump":
          sound.jump();
          break;
        case "land":
          sound.land();
          break;
        case "step":
          sound.step(ev.sprint);
          break;
        case "waveStart":
          sound.waveStart();
          this.bannerWave = ev.wave;
          this.bannerTime = 0;
          break;
        case "waveClear":
          sound.waveClear();
          break;
        case "victory":
          // The run is over: hand the mouse back so the summary buttons work.
          this.input.reset();
          this.input.releaseLock();
          sound.levelClear();
          this.host.onLevelClear(w);
          break;
        case "defeat":
          this.input.reset();
          this.input.releaseLock();
          sound.defeat();
          this.host.onDefeat(w);
          break;
        case "demoStep":
          sound.demoStep();
          break;
      }
    }
    this.renderer.handleEvents(w.events, w);
    w.events.length = 0;
  }

  /** Angle from the view direction to a world point; 0 is dead ahead. */
  private angleTo(x: number, z: number): number {
    const p = this.world.player;
    const dx = x - p.x;
    const dz = z - p.z;
    const forward = dx * -Math.sin(p.yaw) + dz * -Math.cos(p.yaw);
    const right = dx * Math.cos(p.yaw) + dz * -Math.sin(p.yaw);
    return Math.atan2(right, forward);
  }

  /** Live HUD numbers, read straight from the simulation. */
  pushHud(): void {
    const snap = this.world.hud();
    snap.muted = this.muted;
    // The wave banner is a transient call-out: it appears at wave start and is
    // gone after 2.2 s so the centre sightline stays clear during combat. The
    // enemy count lives in the top match strip, not in the banner.
    if (this.bannerWave < 0 || snap.wave !== this.bannerWave || this.bannerTime > BANNER_SECONDS) {
      snap.banner = null;
      snap.bannerSub = null;
    } else {
      const n = snap.enemiesLeft;
      snap.banner = snap.chaos ? `WAVE ${snap.wave} / ∞` : `WAVE ${snap.wave} / ${snap.waveCount}`;
      snap.bannerSub = `${n} ${n === 1 ? "enemy" : "enemies"} left`;
    }
    const overlay: HudOverlay = {
      hitMarker: this.hitMarker,
      hurtFlash: this.world.player.hurtFlash,
      damageAngle: this.damageAngle,
      locked: this.locked,
      keyboardMode: this.keyboardMode,
      soundBlocked: !this.muted && !this.sound.ready,
      radar: this.world.radar(),
      feed: this.feed,
    };
    this.host.onHud(snap, overlay);
  }

  /** Opt-in handle for automated browser QA; absent in normal play. */
  exposeForQa(): void {
    (window as unknown as { __ironline?: Session }).__ironline = this;
  }

  /** Sim-step helper for QA: advance the world without waiting for frames. */
  stepForQa(frames: number, input: Partial<ReturnType<typeof emptyInput>> = {}): void {
    for (let i = 0; i < frames; i++) {
      this.world.step(STEP, { ...emptyInput(), ...input });
    }
    this.world.events.length = 0;
  }
}

export type { GunSlot };
