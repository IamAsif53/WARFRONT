// Every sound in WARFRONT is synthesized with the Web Audio API.
// No audio files. Each gun has its own recipe; no two share one.

import type { EnemyType, GunSlot } from "../game/types";

export type UiSound = "click" | "hover" | "locked" | "muteOn" | "muteOff" | "pause";

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private muted = false;
  private lastStep = 0;
  private lastImpact = 0;
  private lastHit = 0;

  /** Must be called from a user gesture before anything is audible. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.5;
      master.connect(ctx.destination);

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
    } catch {
      this.ctx = null;
    }
  }

  get debugState(): { unlocked: boolean; state: string; muted: boolean } {
    return { unlocked: this.ctx !== null, state: this.ctx?.state ?? "none", muted: this.muted };
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) this.master.gain.value = muted ? 0 : 0.5;
  }

  // ------------------------------------------------------------ primitives

  private env(node: AudioNode, peak: number, attack: number, decay: number, when = 0): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + when;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    node.connect(g).connect(this.master);
    g.gain.setValueAtTime(g.gain.value, t);
  }

  /** Filtered noise burst. */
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
    if (!this.ctx || !this.noise) return;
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

  /** Pitched tone with optional glide. */
  private tone(
    type: OscillatorType,
    freq: number,
    peak: number,
    attack: number,
    decay: number,
    when = 0,
    glideTo?: number,
  ): void {
    if (!this.ctx) return;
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
    switch (slot) {
      case 1:
        // Pistol: short sharp crack.
        this.noiseHit("highpass", 2400, 0.8, 0.5, 0.001, 0.07);
        this.tone("square", 880, 0.22, 0.001, 0.05, 0, 320);
        break;
      case 2:
        // SMG: light rapid tick.
        this.noiseHit("bandpass", 3200, 1.4, 0.32, 0.001, 0.035);
        this.tone("triangle", 1500, 0.12, 0.001, 0.03, 0, 700);
        break;
      case 3:
        // Shotgun: wide low boom.
        this.noiseHit("lowpass", 900, 0.5, 0.75, 0.002, 0.3, 0, 180);
        this.tone("sine", 120, 0.55, 0.002, 0.26, 0, 42);
        break;
      case 4:
        // AK-47: heavier mid bark.
        this.noiseHit("bandpass", 1400, 0.9, 0.55, 0.001, 0.11);
        this.tone("sawtooth", 240, 0.3, 0.001, 0.1, 0, 90);
        break;
      case 5:
        // Marksman: deep single report with a short tail.
        this.noiseHit("lowpass", 1600, 0.6, 0.7, 0.001, 0.16, 0, 300);
        this.tone("sine", 160, 0.6, 0.001, 0.14, 0, 55);
        this.noiseHit("bandpass", 700, 0.7, 0.22, 0.02, 0.5, 0.05, 260);
        break;
      case 6:
        // Plasma: rising electric zap.
        this.tone("sawtooth", 320, 0.3, 0.004, 0.2, 0, 1900);
        this.tone("square", 640, 0.14, 0.004, 0.18, 0, 2600);
        this.noiseHit("highpass", 4200, 1.2, 0.14, 0.004, 0.16);
        break;
    }
  }

  enemyShot(type: EnemyType): void {
    const base = type === "heavy" ? 300 : type === "captain" ? 520 : type === "rusher" ? 1100 : 700;
    this.noiseHit("bandpass", base, 1, 0.26, 0.001, 0.07);
    this.tone("square", base / 3, 0.12, 0.001, 0.06, 0, base / 6);
  }

  // ---------------------------------------------------------------- world

  impact(): void {
    const now = performance.now();
    if (now - this.lastImpact < 40) return;
    this.lastImpact = now;
    this.noiseHit("bandpass", 1800, 2.5, 0.2, 0.001, 0.05, 0, 900);
  }

  enemyHit(): void {
    const now = performance.now();
    if (now - this.lastHit < 30) return;
    this.lastHit = now;
    this.tone("triangle", 420, 0.28, 0.001, 0.07, 0, 210);
    this.noiseHit("bandpass", 2400, 1.5, 0.14, 0.001, 0.04);
  }

  enemyDie(): void {
    this.tone("sawtooth", 300, 0.26, 0.004, 0.32, 0, 60);
    this.noiseHit("lowpass", 700, 0.7, 0.26, 0.004, 0.3, 0, 160);
    this.tone("sine", 880, 0.16, 0.01, 0.14, 0.1, 1320);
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

  empty(): void {
    this.tone("square", 300, 0.12, 0.001, 0.04);
  }

  step(sprint: boolean): void {
    const now = performance.now();
    if (now - this.lastStep < 90) return;
    this.lastStep = now;
    const peak = sprint ? 0.16 : 0.09;
    this.noiseHit("lowpass", sprint ? 520 : 380, 1.2, peak, 0.002, 0.06, 0, 150);
  }

  explosion(): void {
    this.noiseHit("lowpass", 1200, 0.4, 0.9, 0.002, 0.6, 0, 90);
    this.tone("sine", 90, 0.7, 0.002, 0.5, 0, 30);
  }

  targetHit(): void {
    this.tone("triangle", 1250, 0.24, 0.001, 0.09, 0, 880);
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
