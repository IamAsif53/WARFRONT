// Every sound in WARFRONT is synthesized with the Web Audio API: gun fire,
// impacts, UI, stings and the kill confirm. No recorded assets are shipped, so
// nothing can 404 and the game is never silent.

import type { EnemyType, GunSlot } from "../sim/types";

export type UiSound = "click" | "hover" | "locked" | "muteOn" | "muteOff" | "pause";

/** Per-gun loudness trim so the six synthesized shots sit at a matching level. */
const GUN_GAIN: Record<GunSlot, number> = { 1: 1.2, 2: 1.9, 3: 1.2, 4: 1.35, 5: 1.2, 6: 1.2 };

/** Distance at which a positional sound has fallen to half its level. */
const ATTEN_HALF = 14;
/** Beyond this a positional sound is not played at all. */
const ATTEN_CUTOFF = 70;

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private analyser: AnalyserNode | null = null;
  /** Long enough (~0.75 s) that a slow frame can never miss a short sound. */
  private probe = new Float32Array(32768);
  private readonly listener = { x: 0, y: 0, z: 0 };
  /** Per-sound loudness trim, applied to every envelope while it is set. */
  private trim = 1;
  private lowHealth = false;
  private heartbeatTimer = 0;
  private muted = false;
  private volume = 0.8;
  private lastStep = 0;
  private lastImpact = 0;
  private lastHit = 0;
  private lastKillVoice = 0;
  private lastBounce = 0;
  private lastBlast = 0;
  private lastBark = 0;

  /** Must be called from a user gesture before anything is audible. */
  unlock(): void {
    if (this.ctx) {
      // "interrupted" happens when the OS takes the audio route away (a call,
      // a Bluetooth headset reconnecting, the tab being backgrounded). Both it
      // and "suspended" need an explicit resume, and only a user gesture is
      // allowed to do that, so this runs on every gesture, not just the first.
      if (this.ctx.state !== "running" && this.ctx.state !== "closed") void this.ctx.resume();
      return;
    }
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.volume;
      // Limiter: stacked gunfire and explosions would otherwise clip the bus.
      // A fast, hard-knee compressor with a high ratio acts as a brick wall.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.08;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      // Tap the master bus so QA can measure that sound is really produced.
      const analyser = ctx.createAnalyser();
      analyser.fftSize = this.probe.length;
      limiter.connect(analyser);

      const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let seed = 987654321;
      for (let i = 0; i < data.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 4294967296) * 2 - 1;
      }
      this.ctx = ctx;
      this.master = master;
      this.noise = buffer;
      this.analyser = analyser;
      if (ctx.state !== "running") void ctx.resume();
      // The OS can suspend the context on its own (headset unplugged, call,
      // tab backgrounded). Nudge it back whenever the browser says it changed.
      ctx.addEventListener("statechange", () => {
        if (ctx.state !== "running" && ctx.state !== "closed") void ctx.resume().catch(() => undefined);
      });
    } catch {
      this.ctx = null;
    }
  }

  /**
   * Run an audio action now, or as soon as a blocked context is allowed to
   * run. A suspended context has a frozen clock, so anything scheduled while
   * it is blocked would otherwise pile up and burst out later (or be dropped).
   */
  private whenRunning(action: () => void): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "closed") return;
    if (ctx.state === "running") {
      action();
      return;
    }
    void ctx
      .resume()
      .then(() => {
        if (this.ctx?.state === "running") action();
      })
      .catch(() => undefined);
  }

  /** Kept for callers that wait on it: synthesized shots are always ready. */
  get gunsLoaded(): boolean {
    return true;
  }

  /** True once a context exists and the browser is letting it run. */
  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === "running";
  }

  get debugState(): { unlocked: boolean; state: string; muted: boolean; volume: number; gain: number } {
    return {
      unlocked: this.ctx !== null,
      state: this.ctx?.state ?? "none",
      muted: this.muted,
      volume: this.volume,
      gain: this.master?.gain.value ?? 0,
    };
  }

  /** Kept for callers that read it: every gun is synthesized, so all six. */
  get loadedGuns(): number[] {
    return [1, 2, 3, 4, 5, 6];
  }

  /** Where the player is, so positional sounds can be attenuated by distance. */
  setListener(x: number, y: number, z: number): void {
    this.listener.x = x;
    this.listener.y = y;
    this.listener.z = z;
  }

  /**
   * Gain for a sound at a world position: full level up close, halving every
   * ATTEN_HALF metres, and silent past ATTEN_CUTOFF. A null position is a sound
   * that belongs to the player (own gun, UI) and is never attenuated.
   */
  private gainAt(at: { x: number; y: number; z: number } | null): number {
    if (!at) return 1;
    const d = Math.hypot(at.x - this.listener.x, at.y - this.listener.y, at.z - this.listener.z);
    if (d >= ATTEN_CUTOFF) return 0;
    return 1 / (1 + d / ATTEN_HALF);
  }

  /** Run a positional sound, dropped entirely when it is too far to hear. */
  private at(pos: { x: number; y: number; z: number } | null, action: () => void): void {
    const gain = this.gainAt(pos);
    if (gain <= 0.02) return;
    if (this.ctx?.state !== "running") {
      // The context is blocked: let whenRunning resume it, but re-check the
      // distance at that moment so a delayed sound is still attenuated.
      void this.ctx?.resume().catch(() => undefined);
      return;
    }
    const prev = this.trim;
    this.trim = prev * gain;
    try {
      action();
    } finally {
      this.trim = prev;
    }
  }

  /**
   * Low-health heartbeat. Called every frame with the player's health; below 30
   * it plays a two-beat thump, faster as health drops.
   */
  setLowHealth(health: number): void {
    const active = health > 0 && health < 30;
    if (!active) {
      this.lowHealth = false;
      return;
    }
    if (!this.lowHealth) {
      this.lowHealth = true;
      this.heartbeatTimer = 0;
    }
    const now = performance.now();
    if (now < this.heartbeatTimer) return;
    const period = 520 + Math.max(0, health) * 14;
    this.heartbeatTimer = now + period;
    this.whenRunning(() => {
      this.tone("sine", 62, 0.16, 0.004, 0.34, 0, 38);
      this.tone("sine", 54, 0.18, 0.004, 0.26, 0.16, 34);
    });
  }

  /** Peak amplitude on the master bus right now, for automated checks. */
  peakLevel(): number {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.probe);
    let peak = 0;
    for (const v of this.probe) peak = Math.max(peak, Math.abs(v));
    return peak;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    this.applyGain();
  }

  private applyGain(): void {
    if (this.ctx && this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  /**
   * A loud, unmistakable two-note check used by the "Test sound" button so a
   * player can confirm their earbuds are on the right output without having to
   * get into a firefight first.
   */
  testTone(): boolean {
    this.unlock();
    if (this.muted || this.volume <= 0) return false;
    this.whenRunning(() => {
      this.tone("triangle", 660, 0.5, 0.005, 0.18);
      this.tone("triangle", 990, 0.5, 0.005, 0.3, 0.2);
      this.noiseHit("bandpass", 1800, 1, 0.2, 0.002, 0.12, 0.02);
    });
    return true;
  }

  // ------------------------------------------------------------ primitives

  private env(node: AudioNode, peak: number, attack: number, decay: number, when = 0): void {
    if (!this.ctx || !this.master) return;
    // A suspended context has a frozen clock: anything scheduled on it is either
    // dropped or bursts out minutes later. Never queue onto one.
    if (this.ctx.state !== "running") return;
    const t = this.ctx.currentTime + when;
    const g = this.ctx.createGain();
    // `trim` carries the distance attenuation for a positional sound.
    const level = Math.max(0.0001, peak * this.trim);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    node.connect(g).connect(this.master);
  }

  private noiseHit(
    type: BiquadFilterType,
    freq: number,
    q: number,
    peak: number,
    attack: number,
    decay: number,
    when = 0,
    sweepTo?: number,
  ): void {
    if (!this.ctx || !this.noise || this.ctx.state !== "running") return;
    const t = this.ctx.currentTime + when;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (sweepTo !== undefined) filter.frequency.exponentialRampToValueAtTime(sweepTo, t + attack + decay);
    filter.Q.value = q;
    src.connect(filter);
    this.env(filter, peak, attack, decay, when);
    src.start(t);
    src.stop(t + attack + decay + 0.05);
  }

  private tone(
    type: OscillatorType,
    freq: number,
    peak: number,
    attack: number,
    decay: number,
    when = 0,
    glideTo?: number,
  ): void {
    if (!this.ctx || this.ctx.state !== "running") return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (glideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, glideTo), t + attack + decay);
    this.env(osc, peak, attack, decay, when);
    osc.start(t);
    osc.stop(t + attack + decay + 0.05);
  }

  // ------------------------------------------------------------------ guns

  shot(slot: GunSlot): void {
    this.unlock();
    this.whenRunning(() => this.playShot(slot));
  }

  private playShot(slot: GunSlot): void {
    const gain = GUN_GAIN[slot];
    switch (slot) {
      case 1:
        // Pistol: short sharp crack.
        this.noiseHit("highpass", 2400, 0.8, 0.55 * gain, 0.001, 0.07);
        this.tone("square", 880, 0.24 * gain, 0.001, 0.05, 0, 320);
        this.tone("triangle", 180, 0.2 * gain, 0.001, 0.06, 0, 90);
        break;
      case 2:
        // SMG: light rapid tick.
        this.noiseHit("bandpass", 3200, 1.4, 0.34 * gain, 0.001, 0.035);
        this.tone("triangle", 1500, 0.12 * gain, 0.001, 0.03, 0, 700);
        this.tone("square", 240, 0.1 * gain, 0.001, 0.03, 0, 120);
        break;
      case 3:
        // Shotgun: wide low boom, then the pump.
        this.noiseHit("lowpass", 900, 0.5, 0.85 * gain, 0.002, 0.32, 0, 180);
        this.tone("sine", 120, 0.6 * gain, 0.002, 0.28, 0, 42);
        this.noiseHit("bandpass", 1800, 2, 0.16, 0.001, 0.05, 0.34);
        this.noiseHit("bandpass", 1400, 2, 0.16, 0.001, 0.06, 0.46);
        break;
      case 4:
        // AK-47: heavier mid bark.
        this.noiseHit("bandpass", 1400, 0.9, 0.6 * gain, 0.001, 0.11);
        this.tone("sawtooth", 240, 0.32 * gain, 0.001, 0.1, 0, 90);
        this.tone("square", 110, 0.18 * gain, 0.001, 0.08, 0, 55);
        break;
      case 5:
        // Marksman: deep single report with a short echo tail.
        this.noiseHit("lowpass", 1600, 0.6, 0.75 * gain, 0.001, 0.16, 0, 300);
        this.tone("sine", 160, 0.62 * gain, 0.001, 0.14, 0, 55);
        this.noiseHit("bandpass", 700, 0.7, 0.24 * gain, 0.02, 0.55, 0.06, 260);
        break;
      case 6:
        // Plasma: rising electric zap over a bass hum.
        this.tone("sawtooth", 320, 0.3 * gain, 0.004, 0.2, 0, 1900);
        this.tone("square", 640, 0.14 * gain, 0.004, 0.18, 0, 2600);
        this.tone("sine", 90, 0.3 * gain, 0.004, 0.22, 0, 60);
        this.noiseHit("highpass", 4200, 1.2, 0.14 * gain, 0.004, 0.16);
        break;
    }
  }

  enemyShot(type: EnemyType, at: { x: number; y: number; z: number } | null = null): void {
    const base = type === "heavy" ? 300 : type === "captain" ? 520 : type === "rusher" ? 1100 : 700;
    this.at(at, () => {
      this.noiseHit("bandpass", base, 1, 0.28, 0.001, 0.07);
      this.tone("square", base / 3, 0.12, 0.001, 0.06, 0, base / 6);
    });
  }

  /** The glint cue that warns an enemy is about to fire. */
  telegraph(): void {
    this.tone("sine", 1700, 0.1, 0.01, 0.16, 0, 2400);
  }

  /** Punch: a short whoosh, and a meaty thwack when it lands. */
  punch(hit: boolean): void {
    this.noiseHit("bandpass", 900, 0.8, 0.2, 0.004, 0.09, 0, 2200);
    if (!hit) return;
    this.noiseHit("lowpass", 520, 1, 0.5, 0.001, 0.09, 0, 140);
    this.tone("sine", 150, 0.42, 0.001, 0.1, 0, 55);
  }

  /** Charged uppercut: the swing is a rising low tone, the landing a thump. */
  uppercut(hit: boolean): void {
    this.tone("sawtooth", 90, 0.3, 0.02, 0.16, 0, 280);
    if (!hit) return;
    this.tone("sine", 110, 0.7, 0.001, 0.24, 0, 38);
    this.noiseHit("lowpass", 900, 0.7, 0.55, 0.001, 0.16, 0, 180);
  }

  /** Boot: a dull thud with a little leather slap. */
  kick(hit: boolean): void {
    this.noiseHit("bandpass", 600, 0.7, 0.18, 0.003, 0.08, 0, 1400);
    if (!hit) return;
    this.tone("sine", 95, 0.65, 0.001, 0.2, 0, 40);
    this.noiseHit("highpass", 2200, 0.6, 0.16, 0.001, 0.05);
  }

  /** A helmet leaving a head: a bright metallic clang. */
  helmetPop(): void {
    this.tone("triangle", 1900, 0.34, 0.001, 0.22, 0, 1250);
    this.tone("sine", 2850, 0.18, 0.001, 0.18);
    this.noiseHit("bandpass", 3200, 3, 0.2, 0.001, 0.07);
  }

  /** A body hitting the ground or a wall. */
  bodyBounce(at: { x: number; y: number; z: number } | null = null): void {
    const now = performance.now();
    if (now - this.lastBounce < 90) return;
    this.lastBounce = now;
    this.at(at, () => {
      this.tone("sine", 82, 0.5, 0.001, 0.16, 0, 38);
      this.noiseHit("lowpass", 420, 0.8, 0.34, 0.001, 0.1, 0, 120);
    });
  }

  /** Style bonus: a quick two-note ding. */
  style(): void {
    this.tone("triangle", 1318, 0.2, 0.002, 0.1);
    this.tone("triangle", 1976, 0.2, 0.002, 0.18, 0.07);
  }

  /** Combo link: each extra kill climbs the same scale. */
  combo(count: number): void {
    const step = Math.min(8, Math.max(1, count - 1));
    const base = 660 * 2 ** (step / 12);
    this.tone("triangle", base, 0.22, 0.002, 0.11);
    this.tone("triangle", base * 1.5, 0.2, 0.002, 0.16, 0.06);
  }

  /** Enemy call-out: a short radio squelch, kept quiet under the gunfire. */
  bark(): void {
    const now = performance.now();
    if (now - this.lastBark < 500) return;
    this.lastBark = now;
    this.noiseHit("bandpass", 2400, 3, 0.09, 0.002, 0.07);
    this.tone("square", 1250, 0.05, 0.002, 0.035, 0.03);
    this.tone("square", 940, 0.05, 0.002, 0.03, 0.09);
  }

  /** Grenade pin: a small bright metallic clink. */
  pinPull(): void {
    this.tone("triangle", 3100, 0.16, 0.001, 0.07, 0, 2500);
    this.noiseHit("bandpass", 4200, 4, 0.14, 0.001, 0.05);
  }

  /** Grenade body hitting the floor. */
  grenadeBounce(at: { x: number; y: number; z: number } | null = null): void {
    const now = performance.now();
    if (now - this.lastBounce < 70) return;
    this.lastBounce = now;
    this.at(at, () => {
      this.tone("triangle", 720, 0.2, 0.001, 0.06, 0, 480);
      this.noiseHit("bandpass", 1800, 2, 0.12, 0.001, 0.04);
    });
  }

  /** Explosion: a sub drop under a wide noise burst. */
  explosion(size = 1, at: { x: number; y: number; z: number } | null = null): void {
    const now = performance.now();
    if (now - this.lastBlast < 60) return;
    this.lastBlast = now;
    this.unlock();
    this.at(at, () => this.playExplosion(size));
  }

  private playExplosion(size: number): void {
    this.tone("sine", 92, 0.95 * size, 0.001, 0.5, 0, 26);
    this.noiseHit("lowpass", 1300, 0.7, 0.75 * size, 0.001, 0.55, 0, 90);
    this.noiseHit("highpass", 2600, 0.5, 0.18 * size, 0.001, 0.12);
  }

  /** Sticky C4 landing: a soft wet slap, then the remote beep. */
  c4Stick(onEnemy: boolean): void {
    this.noiseHit("lowpass", 700, 1, 0.3, 0.002, 0.1, 0, 220);
    if (onEnemy) this.tone("square", 880, 0.14, 0.002, 0.12, 0.09);
  }

  /** Bomb throw: a short arm whoosh. */
  bombThrow(): void {
    this.noiseHit("bandpass", 480, 0.9, 0.5, 0.004, 0.3, 0, 1500);
    this.tone("sine", 150, 0.5, 0.001, 0.24, 0, 52);
  }

  /** Pickup: a rising sparkle. */
  pickup(): void {
    this.tone("triangle", 880, 0.2, 0.002, 0.12, 0, 1320);
    this.tone("triangle", 1320, 0.2, 0.002, 0.14, 0.08, 1980);
  }

  /** Crate planks or a vehicle wreck breaking. */
  propBreak(kind: "crate" | "vehicle"): void {
    this.noiseHit("bandpass", kind === "crate" ? 900 : 320, 1.2, 0.5, 0.001, 0.2, 0, 240);
    this.noiseHit("highpass", 3000, 1, 0.16, 0.001, 0.06);
  }

  // ---------------------------------------------------------------- world

  impact(surface: "wall" | "ground" | "flesh" | "metal", at: { x: number; y: number; z: number } | null = null): void {
    const now = performance.now();
    if (now - this.lastImpact < 35) return;
    this.lastImpact = now;
    this.at(at, () => {
      if (surface === "metal") this.tone("square", 1400, 0.12, 0.001, 0.08, 0, 900);
      else if (surface === "ground") this.noiseHit("lowpass", 900, 1, 0.2, 0.001, 0.06, 0, 300);
      else this.noiseHit("bandpass", 1800, 2.5, 0.22, 0.001, 0.05, 0, 900);
    });
  }

  hitMarker(headshot: boolean): void {
    const now = performance.now();
    if (now - this.lastHit < 25) return;
    this.lastHit = now;
    if (headshot) {
      // Metallic dink.
      this.tone("triangle", 2200, 0.3, 0.001, 0.12, 0, 1600);
      this.tone("sine", 3300, 0.16, 0.001, 0.1);
    } else {
      this.tone("triangle", 900, 0.2, 0.001, 0.045, 0, 600);
    }
  }

  enemyDie(): void {
    this.tone("sawtooth", 300, 0.26, 0.004, 0.32, 0, 60);
    this.noiseHit("lowpass", 700, 0.7, 0.26, 0.004, 0.3, 0, 160);
    this.tone("sine", 880, 0.16, 0.01, 0.14, 0.1, 1320);
  }

  /**
   * Kill confirm: a short punchy stinger plus a spoken "KILL" from the
   * browser's speech synthesiser. Rapid multi-kills only speak once.
   */
  killConfirm(headshot: boolean): void {
    // Stinger: a low thump with a bright rising double-tick.
    this.tone("sine", 140, 0.55, 0.002, 0.22, 0, 45);
    this.noiseHit("bandpass", 1400, 1.2, 0.3, 0.001, 0.09);
    this.tone("triangle", headshot ? 1568 : 1175, 0.26, 0.002, 0.12);
    this.tone("triangle", headshot ? 2093 : 1568, 0.24, 0.002, 0.16, 0.07);

    const now = performance.now();
    if (now - this.lastKillVoice < 900) return;
    this.lastKillVoice = now;
    this.speak("Kill");
  }

  /** Speak a short callout through the browser's speech synthesiser. */
  speak(text: string): void {
    const synth = (window as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") return;
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.15;
      u.pitch = 0.85;
      u.volume = this.muted ? 0 : Math.max(0.2, this.volume);
      synth.speak(u);
    } catch {
      // No speech engine available; the stinger above still plays.
    }
  }

  playerHurt(): void {
    this.tone("sawtooth", 190, 0.4, 0.002, 0.2, 0, 70);
    this.noiseHit("lowpass", 500, 0.8, 0.3, 0.002, 0.16);
  }

  reload(): void {
    this.noiseHit("highpass", 3000, 2, 0.2, 0.001, 0.03);
    this.tone("square", 1200, 0.1, 0.001, 0.03, 0.05);
    this.noiseHit("bandpass", 2200, 2, 0.22, 0.001, 0.04, 0.22);
    this.tone("square", 700, 0.12, 0.001, 0.05, 0.24);
  }

  shell(): void {
    this.tone("sine", 4200, 0.05, 0.001, 0.05, 0, 3000);
  }

  empty(): void {
    this.tone("square", 300, 0.12, 0.001, 0.04);
  }

  switchWeapon(): void {
    this.noiseHit("bandpass", 1200, 1.5, 0.16, 0.002, 0.07, 0, 700);
    this.tone("square", 520, 0.08, 0.002, 0.04, 0.06);
  }

  step(sprint: boolean): void {
    const now = performance.now();
    if (now - this.lastStep < 90) return;
    this.lastStep = now;
    const peak = sprint ? 0.16 : 0.09;
    this.noiseHit("lowpass", sprint ? 520 : 380, 1.2, peak, 0.002, 0.06, 0, 150);
  }

  jump(): void {
    this.noiseHit("lowpass", 600, 1, 0.12, 0.004, 0.08, 0, 240);
  }

  land(): void {
    this.noiseHit("lowpass", 300, 1, 0.26, 0.002, 0.1, 0, 110);
    this.tone("sine", 90, 0.2, 0.002, 0.09, 0, 50);
  }

  targetHit(headshot: boolean): void {
    if (headshot) this.tone("triangle", 2200, 0.24, 0.001, 0.12, 0, 1600);
    else this.tone("triangle", 1250, 0.24, 0.001, 0.09, 0, 880);
  }

  // ----------------------------------------------------------------- sting

  waveStart(): void {
    this.tone("square", 220, 0.16, 0.01, 0.14);
    this.tone("square", 330, 0.16, 0.01, 0.14, 0.12);
    this.tone("sawtooth", 440, 0.2, 0.01, 0.3, 0.24);
  }

  waveClear(): void {
    this.tone("triangle", 660, 0.18, 0.005, 0.12);
    this.tone("triangle", 880, 0.18, 0.005, 0.18, 0.1);
  }

  levelClear(): void {
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => {
      this.tone("triangle", f, 0.24, 0.008, 0.26, i * 0.13);
      this.tone("sine", f * 2, 0.08, 0.008, 0.2, i * 0.13);
    });
    this.tone("sawtooth", 1568, 0.16, 0.01, 0.6, 0.52);
  }

  defeat(): void {
    const notes = [392, 330, 262, 196];
    notes.forEach((f, i) => this.tone("sawtooth", f, 0.22, 0.01, 0.3, i * 0.2));
  }

  gunUnlocked(): void {
    this.tone("triangle", 784, 0.2, 0.005, 0.14);
    this.tone("triangle", 988, 0.2, 0.005, 0.14, 0.1);
    this.tone("triangle", 1319, 0.22, 0.005, 0.3, 0.2);
  }

  demoStep(): void {
    this.tone("sine", 880, 0.16, 0.004, 0.1);
    this.tone("sine", 1175, 0.16, 0.004, 0.16, 0.08);
  }

  // -------------------------------------------------------------------- ui

  ui(kind: UiSound): void {
    switch (kind) {
      case "click":
        this.tone("square", 620, 0.14, 0.001, 0.06, 0, 880);
        break;
      case "hover":
        this.tone("sine", 940, 0.06, 0.002, 0.04);
        break;
      case "locked":
        this.tone("square", 160, 0.14, 0.002, 0.1);
        break;
      case "muteOn":
        this.tone("sine", 520, 0.14, 0.004, 0.1, 0, 260);
        break;
      case "muteOff":
        this.tone("sine", 260, 0.14, 0.004, 0.1, 0, 520);
        break;
      case "pause":
        this.tone("triangle", 480, 0.12, 0.004, 0.08);
        break;
    }
  }
}
