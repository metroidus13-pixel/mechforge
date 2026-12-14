import * as THREE from 'three';
import { Music } from './Music';
import { SfxBank, type SfxSample } from './sfx/bank';

const _dir = new THREE.Vector3();

/** Sample voices that may sound at once. Past this, a new sound takes the place of the least audible one, or is dropped. */
const MAX_VOICES = 64;

interface Voice { gain: number; start: number; len: number; dry: AudioBufferSourceNode; tail: AudioBufferSourceNode; gd: GainNode; gt: GainNode }

/** Bus compressor (glues the mix) then a fast peak limiter in front of the output, so stacked blasts never clip. */
function masterChain(ctx: BaseAudioContext): AudioNode {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 5;
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = -4;
  lim.knee.value = 0;
  lim.ratio.value = 20;
  lim.attack.value = 0.001;
  lim.release.value = 0.12;
  comp.connect(lim).connect(ctx.destination);
  return comp;
}

export type SfxKind =
  | 'machinegun' | 'autocannon' | 'shotgun' | 'sniper' | 'energyRifle' | 'laser' | 'missile' | 'rocket' | 'artillery' | 'melee'
  | 'assaultRifle' | 'smg' | 'slashLight' | 'slashHeavy' | 'thrust' | 'bladeHit'
  | 'explosionSmall' | 'explosionLarge' | 'mechDeath' | 'impactMetal' | 'impactGround' | 'impactEnergy'
  | 'step' | 'heavyStep' | 'jump' | 'dash' | 'land' | 'reload' | 'reloadDone' | 'overheat' | 'lock' | 'hitmarker' | 'empty' | 'ui'
  | 'hitHull' | 'hitKill' | 'armorBreak' | 'hullHit' | 'armorHit' | 'stagger' | 'boostIgnite' | 'teleCharge' | 'shellWarn';

/**
 * Procedural sound effects synthesised with the Web Audio API.
 * No external audio files: every sound is built from oscillators and filtered noise.
 * Weapons, impacts, explosions and gun handling come from a bank rendered once at start-up (sfx/bank.ts): layered,
 * with variants and an echo tail, played back with distance muffling. The rest (and anything not rendered yet) is
 * synthesised live.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private listenerPos = new THREE.Vector3();
  private listenerRight = new THREE.Vector3(1, 0, 0);
  private boostGain: GainNode | null = null;
  private boostFilter: BiquadFilterNode | null = null;
  private lastPlay = new Map<string, number>();
  volume = 0.7;
  private musicGain: GainNode | null = null;
  private musicMode: 'off' | 'menu' | 'battle' = 'off';
  private wantMode: 'off' | 'menu' | 'battle' = 'off';
  private musicEngine: Music | null = null;
  private wantTrack = '';
  private _musicVol = 0.5;
  private bank = new SfxBank();
  /** Sample voices currently sounding (capped, so big fights neither turn to mush nor load the audio thread). */
  private active = new Set<Voice>();

  /** Must be called from a user gesture. */
  resume(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(masterChain(this.ctx));
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.setupBoostLoop();
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this._musicVol * 0.6;
      this.musicGain.connect(this.master);
      // render the sound bank in the background (audio thread); live synth covers anything not ready yet. Never above
      // 48 kHz: a 96/192 kHz device would only multiply its memory, and playback resamples it anyway
      void this.bank.build(Math.min(48000, this.ctx.sampleRate));
    }
    if (this.musicMode !== this.wantMode) this.startMusic(this.wantMode);
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setListener(pos: THREE.Vector3, right: THREE.Vector3): void {
    this.listenerPos.copy(pos);
    this.listenerRight.copy(right);
  }

  setBoost(level: number): void {
    if (!this.ctx || !this.boostGain || !this.boostFilter) return;
    const t = this.ctx.currentTime;
    this.boostGain.gain.setTargetAtTime(level * 0.16, t, 0.08);
    this.boostFilter.frequency.setTargetAtTime(400 + level * 1400, t, 0.1);
  }

  /**
   * `rate` shifts a sample's pitch and speed (a heavier or lighter weapon of the same family); `delay` (s) schedules it
   * a little ahead, e.g. a blade's swish timed to land with the strike.
   */
  play(kind: SfxKind, pos?: THREE.Vector3, vol = 1, rate = 1, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    // Throttle identical sounds so rapid-fire weapons don't stack into noise.
    const now = ctx.currentTime;
    const key = kind + (pos ? Math.round(pos.x / 8) + ',' + Math.round(pos.z / 8) : '');
    const last = this.lastPlay.get(key) ?? -1;
    if (now - last < 0.035) return;
    this.lastPlay.set(key, now);

    let gain = vol;
    let pan = 0;
    let dist = 0;
    if (pos) {
      dist = pos.distanceTo(this.listenerPos);
      gain *= 1 / (1 + dist * 0.025);
      if (gain < 0.02) return;
      const dir = _dir.subVectors(pos, this.listenerPos).normalize();
      pan = THREE.MathUtils.clamp(dir.dot(this.listenerRight), -1, 1) * 0.8;
    }
    const sample = this.bank.pick(kind);
    if (sample) {
      if (this.active.size >= MAX_VOICES && !this.steal(ctx, gain)) { this.voiceStats.dropped++; return; }
      this.voice(ctx, this.master, sample, now + delay, gain, pan, dist, rate, true);
      return;
    }
    const out = ctx.createGain();
    out.gain.value = gain;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    out.connect(panner).connect(this.master);
    this.synth(kind, out, now + delay);
  }

  /**
   * One sample voice: the dry hit and its echo share a distance lowpass and a panner. Far away, the direct sound
   * thins and dulls while the echo carries, the way a distant gun sounds.
   */
  private voice(ctx: BaseAudioContext, dest: AudioNode, s: SfxSample, t: number, gain: number, pan: number, dist: number, rate: number, track: boolean): void {
    const r = rate * (1 + (Math.random() * 2 - 1) * s.recipe.jitter);
    // the shared end of the voice: a panner if it is off to one side, a distance lowpass in front if it is far enough to dull
    let lp: AudioNode = dest;
    if (Math.abs(pan) > 0.01) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      panner.connect(lp);
      lp = panner;
    }
    const cutoff = 20000 / (1 + dist / 50);
    if (cutoff < 16000) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = Math.max(1400, cutoff);
      f.Q.value = 0.5;
      f.connect(lp);
      lp = f;
    }
    const dry = ctx.createBufferSource();
    dry.buffer = s.dry;
    dry.playbackRate.value = r;
    const gd = ctx.createGain();
    gd.gain.value = gain / (1 + dist / 300);
    dry.connect(gd).connect(lp);
    const tail = ctx.createBufferSource();
    tail.buffer = s.tail;
    tail.playbackRate.value = r;
    const gt = ctx.createGain();
    gt.gain.value = gain * (1 + Math.min(1, dist / 200));
    tail.connect(gt).connect(lp);
    dry.start(t);
    tail.start(t);
    if (track) {
      const v: Voice = { gain, start: t, len: s.tail.duration / r, dry, tail, gd, gt };
      this.active.add(v);
      tail.onended = () => { this.active.delete(v); };
    }
  }

  /**
   * At the voice cap: fade out the least audible voice (by its level and how far into its decay it is) if the new
   * sound would be louder than it is now. False if the new sound should be dropped instead.
   */
  private steal(ctx: BaseAudioContext, gain: number): boolean {
    const now = ctx.currentTime;
    let worst: Voice | null = null;
    let worstP = Infinity;
    for (const v of this.active) {
      const p = v.gain * Math.max(0.02, 1 - (now - v.start) / v.len);
      if (p < worstP) { worstP = p; worst = v; }
    }
    if (!worst || worstP >= gain) return false;
    for (const g of [worst.gd.gain, worst.gt.gain]) {
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + 0.03);
    }
    worst.dry.stop(now + 0.035);
    worst.tail.stop(now + 0.035);
    this.active.delete(worst);
    this.voiceStats.stolen++;
    return true;
  }

  /** How often the voice cap dropped a new sound or cut an old one short (diagnostics). */
  readonly voiceStats = { dropped: 0, stolen: 0 };
  /** Sample voices sounding now (diagnostics). */
  get voiceCount(): number { return this.active.size; }

  /**
   * Test hook: render a list of sound events into an OfflineAudioContext through the same voice path and master
   * chain the game uses. `dist` in metres, `pan` -1..1, `vol` as passed to play(). False if a sound is not in the bank.
   */
  async renderEvents(ctx: OfflineAudioContext, events: { kind: SfxKind; t: number; dist?: number; pan?: number; vol?: number; rate?: number }[]): Promise<boolean> {
    await this.bank.build(Math.min(48000, ctx.sampleRate));
    const master = ctx.createGain();
    master.gain.value = this.volume;
    master.connect(masterChain(ctx));
    for (const e of events) {
      const s = this.bank.pick(e.kind);
      if (!s) return false;
      const dist = e.dist ?? 8;
      this.voice(ctx, master, s, e.t, (e.vol ?? 1) / (1 + dist * 0.025), e.pan ?? 0, dist, e.rate ?? 1, false);
    }
    return true;
  }

  /** Milliseconds the sound bank took to render (0 until done). */
  get bankBuildMs(): number { return this.bank.buildMs; }
  get bankTimings(): Record<string, number> { return this.bank.timings; }

  private synth(kind: SfxKind, out: AudioNode, t: number): void {
    switch (kind) {
      case 'machinegun':
        this.noiseBurst(out, t, 0.07, 2200, 'bandpass', 0.55, 1.2);
        this.tone(out, t, 0.05, 180, 90, 'square', 0.25);
        break;
      case 'autocannon':
        this.noiseBurst(out, t, 0.22, 900, 'lowpass', 0.9, 0.8);
        this.tone(out, t, 0.18, 120, 40, 'sine', 0.9);
        break;
      case 'shotgun':
        this.noiseBurst(out, t, 0.35, 1400, 'lowpass', 1.0, 0.7);
        this.tone(out, t, 0.25, 90, 35, 'sine', 0.9);
        break;
      case 'sniper':
        this.noiseBurst(out, t, 0.08, 5000, 'highpass', 0.9, 2);
        this.tone(out, t, 0.6, 2400, 300, 'sawtooth', 0.12);
        this.tone(out, t, 0.45, 110, 30, 'sine', 1.0);
        this.noiseBurst(out, t + 0.05, 0.9, 600, 'lowpass', 0.35, 0.5);
        break;
      case 'energyRifle':
        this.tone(out, t, 0.16, 1400, 220, 'square', 0.18);
        this.tone(out, t, 0.12, 700, 160, 'sawtooth', 0.15);
        break;
      case 'laser':
        this.tone(out, t, 0.5, 900, 120, 'sawtooth', 0.28);
        this.tone(out, t, 0.5, 1800, 600, 'square', 0.08);
        this.noiseBurst(out, t, 0.4, 3000, 'bandpass', 0.3, 3);
        break;
      case 'missile':
        this.noiseBurst(out, t, 0.6, 1200, 'bandpass', 0.5, 1.5, 3000);
        break;
      case 'rocket':
        this.noiseBurst(out, t, 0.35, 900, 'bandpass', 0.55, 1.2, 2200);
        this.tone(out, t, 0.1, 160, 60, 'sine', 0.4);
        break;
      case 'artillery':
        this.noiseBurst(out, t, 0.9, 500, 'lowpass', 1.0, 0.6);
        this.tone(out, t, 0.7, 70, 25, 'sine', 1.2);
        break;
      case 'assaultRifle':
        this.noiseBurst(out, t, 0.09, 1700, 'bandpass', 0.7, 1.1);
        this.tone(out, t, 0.07, 150, 70, 'square', 0.3);
        break;
      case 'smg':
        this.noiseBurst(out, t, 0.05, 2800, 'bandpass', 0.45, 1.3);
        this.tone(out, t, 0.035, 220, 120, 'square', 0.18);
        break;
      case 'slashLight':
        this.noiseBurst(out, t, 0.2, 1200, 'bandpass', 0.45, 1.4, 4200);
        break;
      case 'slashHeavy':
        this.noiseBurst(out, t, 0.32, 500, 'bandpass', 0.6, 1.1, 2000);
        this.tone(out, t, 0.3, 75, 50, 'sine', 0.3);
        break;
      case 'thrust':
        this.noiseBurst(out, t, 0.14, 900, 'bandpass', 0.5, 1.3, 3000);
        break;
      case 'bladeHit':
        this.tone(out, t, 0.25, 2300, 1900, 'triangle', 0.25);
        this.noiseBurst(out, t, 0.18, 3000, 'bandpass', 0.5, 1.2, 1500);
        this.tone(out, t, 0.2, 110, 45, 'sine', 0.7);
        break;
      case 'melee':
        this.noiseBurst(out, t, 0.25, 700, 'bandpass', 0.5, 1, 2400);
        this.tone(out, t + 0.12, 0.3, 520, 380, 'triangle', 0.4);
        this.tone(out, t + 0.12, 0.3, 1310, 900, 'triangle', 0.2);
        break;
      case 'explosionSmall':
        this.noiseBurst(out, t, 0.5, 900, 'lowpass', 0.9, 0.7);
        this.tone(out, t, 0.35, 90, 30, 'sine', 0.8);
        break;
      case 'explosionLarge':
        this.noiseBurst(out, t, 1.4, 700, 'lowpass', 1.2, 0.6);
        this.tone(out, t, 1.0, 60, 18, 'sine', 1.4);
        break;
      case 'mechDeath':
        this.noiseBurst(out, t, 2.2, 600, 'lowpass', 1.4, 0.6);
        this.tone(out, t, 1.6, 55, 15, 'sine', 1.6);
        this.noiseBurst(out, t + 0.3, 1.5, 2500, 'bandpass', 0.4, 1);
        break;
      case 'impactMetal':
        this.tone(out, t, 0.12, 1700 + Math.random() * 600, 900, 'triangle', 0.22);
        this.noiseBurst(out, t, 0.06, 3500, 'highpass', 0.3, 1);
        break;
      case 'impactGround':
        this.noiseBurst(out, t, 0.15, 700, 'lowpass', 0.35, 0.8);
        break;
      case 'impactEnergy':
        this.tone(out, t, 0.18, 900, 2000, 'sine', 0.2);
        this.noiseBurst(out, t, 0.12, 4000, 'highpass', 0.2, 1);
        break;
      case 'step':
        this.tone(out, t, 0.18, 70, 35, 'sine', 0.5);
        this.noiseBurst(out, t, 0.08, 400, 'lowpass', 0.2, 1);
        break;
      case 'heavyStep':
        this.tone(out, t, 0.3, 55, 22, 'sine', 0.9);
        this.noiseBurst(out, t, 0.15, 300, 'lowpass', 0.35, 1);
        break;
      case 'jump':
        this.noiseBurst(out, t, 0.6, 800, 'bandpass', 0.6, 1, 2000);
        break;
      case 'dash':
        this.noiseBurst(out, t, 0.3, 1500, 'bandpass', 0.7, 1.4, 600);
        break;
      case 'land':
        this.tone(out, t, 0.3, 60, 20, 'sine', 1.0);
        this.noiseBurst(out, t, 0.2, 350, 'lowpass', 0.5, 1);
        break;
      case 'reload':
        this.tone(out, t, 0.05, 900, 700, 'square', 0.12);
        this.tone(out, t + 0.12, 0.05, 600, 500, 'square', 0.12);
        break;
      case 'reloadDone':
        this.tone(out, t, 0.06, 500, 500, 'square', 0.12);
        this.tone(out, t + 0.08, 0.08, 1100, 1100, 'square', 0.12);
        break;
      case 'overheat':
        for (let i = 0; i < 3; i++) this.tone(out, t + i * 0.18, 0.12, 880, 880, 'square', 0.12);
        break;
      case 'lock':
        this.tone(out, t, 0.08, 1500, 1500, 'sine', 0.18);
        this.tone(out, t + 0.1, 0.12, 2000, 2000, 'sine', 0.18);
        break;
      case 'hitmarker':
        this.tone(out, t, 0.04, 2600, 2400, 'triangle', 0.08);
        break;
      // your rounds getting through the armour: a lower, meatier tick with a crunch
      case 'hitHull':
        this.tone(out, t, 0.06, 1500, 1100, 'triangle', 0.1);
        this.noiseBurst(out, t, 0.05, 2200, 'bandpass', 0.12, 2);
        break;
      // kill confirm: three rising pings
      case 'hitKill':
        this.tone(out, t, 0.07, 1300, 1300, 'triangle', 0.13);
        this.tone(out, t + 0.07, 0.07, 1700, 1700, 'triangle', 0.13);
        this.tone(out, t + 0.14, 0.16, 2300, 2200, 'triangle', 0.14);
        break;
      // armour plating giving way (on the target you broke, or your own frame)
      case 'armorBreak':
        this.noiseBurst(out, t, 0.35, 1800, 'bandpass', 0.45, 3, 400);
        this.tone(out, t, 0.25, 420, 120, 'sawtooth', 0.12);
        break;
      // you take a hit on bare structure: a deep hull thump you feel more than hear
      case 'hullHit':
        this.tone(out, t, 0.22, 95, 40, 'sine', 0.75);
        this.noiseBurst(out, t, 0.12, 600, 'lowpass', 0.4, 1);
        break;
      // you take a hit on armour: a ringing plate strike
      case 'armorHit':
        this.tone(out, t, 0.16, 520 + Math.random() * 80, 380, 'triangle', 0.16);
        this.noiseBurst(out, t, 0.07, 2600, 'bandpass', 0.22, 1.5);
        break;
      case 'stagger':
        this.tone(out, t, 0.3, 160, 55, 'sawtooth', 0.22);
        this.noiseBurst(out, t, 0.25, 900, 'lowpass', 0.45, 1, 250);
        break;
      case 'boostIgnite':
        this.noiseBurst(out, t, 0.32, 300, 'lowpass', 0.6, 0.8, 1400);
        this.tone(out, t, 0.2, 70, 140, 'sine', 0.35);
        break;
      // an enemy charging a heavy shot: a rising whine
      case 'teleCharge':
        this.tone(out, t, 0.6, 600, 2400, 'sine', 0.12);
        this.tone(out, t, 0.6, 603, 2410, 'sine', 0.08);
        break;
      // incoming shell: a falling whistle
      case 'shellWarn':
        this.tone(out, t, 0.9, 2200, 700, 'sine', 0.1);
        break;
      case 'empty':
        this.tone(out, t, 0.04, 300, 300, 'square', 0.1);
        break;
      case 'ui':
        this.tone(out, t, 0.06, 1200, 1500, 'sine', 0.1);
        break;
    }
  }

  private tone(out: AudioNode, t: number, dur: number, f0: number, f1: number, type: OscillatorType, vol: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noiseBurst(out: AudioNode, t: number, dur: number, freq: number, type: BiquadFilterType, vol: number, q: number, freqEnd?: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  private setupBoostLoop(): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    this.boostFilter = ctx.createBiquadFilter();
    this.boostFilter.type = 'bandpass';
    this.boostFilter.frequency.value = 500;
    this.boostFilter.Q.value = 0.9;
    this.boostGain = ctx.createGain();
    this.boostGain.gain.value = 0;
    src.connect(this.boostFilter).connect(this.boostGain).connect(this.master);
    src.start();
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  set musicVolume(v: number) {
    this._musicVol = v;
    if (this.ctx && this.musicGain) this.musicGain.gain.setTargetAtTime(v * 0.6, this.ctx.currentTime, 0.1);
  }

  /** Switch the soundtrack: the main theme in menus, the arena track in battle (battles then pick their own track). */
  music(mode: 'off' | 'menu' | 'battle'): void {
    this.wantMode = mode;
    if (mode === 'menu') this.wantTrack = 'menu';
    else if (mode === 'battle' && this.wantTrack === 'menu') this.wantTrack = 'arena';
    else if (mode === 'off') this.wantTrack = '';
    if (this.ctx) this.startMusic(mode);
  }

  /** Battles name their track: a region, 'boss:<region>', 'arena' or 'ending'. */
  musicTrack(id: string): void {
    if (this.wantTrack === id) return;
    this.wantTrack = id;
    this.musicEngine?.play(id);
  }

  /** Exploring or fighting: combat layers come in and fade out a few seconds after the last enemy loses you. */
  musicCombat(on: boolean): void { this.musicEngine?.setCombat(on); }

  private startMusic(mode: 'off' | 'menu' | 'battle'): void {
    this.musicMode = mode;
    if (!this.ctx || !this.musicGain) return;
    if (!this.musicEngine) this.musicEngine = new Music(this.ctx, this.musicGain, this.noise);
    this.musicEngine.play(this.wantTrack);
  }

  stopLoops(): void {
    this.setBoost(0);
  }
}

export const audio = new AudioEngine();
