/**
 * Offline synthesis toolkit for the sound bank (sfx/bank.ts). Recipes describe a sound as layers scheduled from t = 0
 * in an OfflineAudioContext; the bank renders them once into AudioBuffers, so the game only plays samples.
 * Everything is driven by a seeded random source, so a variant renders the same every time (dry and tail passes match).
 */

/** Small fast seeded PRNG (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOISE_SECONDS = 3;

export type NoiseBank = Record<'white' | 'pink' | 'brown', AudioBuffer>;

/** White, pink and brown noise buffers, shared by every sound rendered in one context. */
export function noiseBuffers(ctx: BaseAudioContext, rnd: () => number): NoiseBank {
  const n = Math.floor(ctx.sampleRate * NOISE_SECONDS);
  const white = ctx.createBuffer(1, n, ctx.sampleRate);
  const pink = ctx.createBuffer(1, n, ctx.sampleRate);
  const brown = ctx.createBuffer(1, n, ctx.sampleRate);
  const w = white.getChannelData(0), p = pink.getChannelData(0), b = brown.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
  for (let i = 0; i < n; i++) {
    const x = rnd() * 2 - 1;
    w[i] = x;
    // Paul Kellet's pink filter
    b0 = 0.99886 * b0 + x * 0.0555179; b1 = 0.99332 * b1 + x * 0.0750759; b2 = 0.969 * b2 + x * 0.153852;
    b3 = 0.8665 * b3 + x * 0.3104856; b4 = 0.55 * b4 + x * 0.5329522; b5 = -0.7616 * b5 - x * 0.016898;
    p[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11;
    b6 = x * 0.115926;
    br = (br + 0.02 * x) / 1.02;
    b[i] = br * 3.5;
  }
  return { white, pink, brown };
}

const curves = new Map<number, Float32Array<ArrayBuffer>>();
/** Symmetric tanh saturation curve (no DC), normalised so full scale stays full scale. */
function driveCurve(k: number): Float32Array<ArrayBuffer> {
  const key = Math.round(k * 10);
  let c = curves.get(key);
  if (!c) {
    c = new Float32Array(2048);
    const norm = Math.tanh(k);
    for (let i = 0; i < c.length; i++) { const x = (i / (c.length - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / norm; }
    curves.set(key, c);
  }
  return c;
}

export type NoiseColor = 'white' | 'pink' | 'brown';

export interface NoiseOpts {
  color?: NoiseColor;
  filter?: BiquadFilterType;
  /** Filter frequency at the start, and optionally where it sweeps to (exponentially) over `sweep` seconds (default: the whole sound). */
  f0: number;
  f1?: number;
  sweep?: number;
  q?: number;
  /** Second filter in series (e.g. a highpass under a lowpass). */
  hp?: number;
  attack?: number;
  /** Seconds to hold full level before the decay starts. */
  hold?: number;
  drive?: number;
}

export interface OscOpts {
  attack?: number;
  hold?: number;
  drive?: number;
  /** Frequency modulation: modulator at ratio × carrier, index (in carrier multiples) going from i0 to i1. */
  fm?: { ratio: number; i0: number; i1: number };
  /** Pitch glide shape: time for the frequency to reach f1 (default: the whole duration). */
  glide?: number;
  detune?: number;
}

/** Synthesis helpers for one sound, writing into `out`. Recipes schedule from t = 0. */
export class Synth {
  constructor(readonly ctx: BaseAudioContext, readonly out: AudioNode, readonly rnd: () => number, private noise: NoiseBank) {}

  /** Random value in [a, b). */
  r(a: number, b: number): number {
    return a + (b - a) * this.rnd();
  }

  /** Multiply by a random factor of ±`spread` (variation between variants). */
  v(x: number, spread = 0.08): number {
    return x * (1 + (this.rnd() * 2 - 1) * spread);
  }

  /** An exponential attack/hold/decay envelope on a fresh gain node. */
  private env(t: number, dur: number, vol: number, attack: number, hold: number): GainNode {
    const g = this.ctx.createGain();
    const a = Math.max(0.0005, attack);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    if (hold > 0) g.gain.setValueAtTime(vol, t + a + hold);
    g.gain.exponentialRampToValueAtTime(Math.max(1e-5, vol * 1e-4), t + a + hold + Math.max(0.002, dur));
    g.gain.setValueAtTime(0, t + a + hold + dur + 0.001);
    return g;
  }

  private shaper(drive: number | undefined, into: AudioNode): AudioNode {
    if (!drive || drive <= 1) return into;
    const ws = this.ctx.createWaveShaper();
    ws.curve = driveCurve(drive);
    ws.oversample = '4x';
    ws.connect(into);
    return ws;
  }

  /** Filtered noise burst with an exponential decay of `dur` seconds. */
  noiseBurst(t: number, dur: number, vol: number, o: NoiseOpts, out: AudioNode = this.out): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise[o.color ?? 'white'];
    const attack = o.attack ?? 0.001, hold = o.hold ?? 0;
    const g = this.env(t, dur, vol, attack, hold);
    let head: AudioNode = this.shaper(o.drive, g);
    if (o.hp) { const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = o.hp; hp.Q.value = 0.7; hp.connect(head); head = hp; }
    const f = ctx.createBiquadFilter();
    f.type = o.filter ?? 'lowpass';
    f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + (o.sweep ?? attack + hold + dur));
    f.connect(head);
    g.connect(out);
    src.connect(f);
    const len = attack + hold + dur + 0.01;
    src.loop = len > NOISE_SECONDS - 0.1;
    src.start(t, this.rnd() * Math.max(0, NOISE_SECONDS - len - 0.05));
    src.stop(t + len);
  }

  /** Oscillator with a pitch glide f0 → f1, optional FM and saturation. */
  osc(type: OscillatorType, t: number, dur: number, f0: number, f1: number, vol: number, o: OscOpts = {}, out: AudioNode = this.out): void {
    const ctx = this.ctx;
    const attack = o.attack ?? 0.002, hold = o.hold ?? 0;
    const len = attack + hold + dur;
    const g = this.env(t, dur, vol, attack, hold);
    const head = this.shaper(o.drive, g);
    const osc = ctx.createOscillator();
    osc.type = type;
    if (o.detune) osc.detune.value = o.detune;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(5, f1), t + (o.glide ?? len));
    if (o.fm) {
      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(f0 * o.fm.ratio, t);
      mod.frequency.exponentialRampToValueAtTime(Math.max(5, f1 * o.fm.ratio), t + (o.glide ?? len));
      const mi = ctx.createGain();
      mi.gain.setValueAtTime(f0 * o.fm.i0, t);
      mi.gain.exponentialRampToValueAtTime(Math.max(1, f1 * o.fm.i1), t + len);
      mod.connect(mi).connect(osc.frequency);
      mod.start(t);
      mod.stop(t + len + 0.01);
    }
    osc.connect(head);
    g.connect(out);
    osc.start(t);
    osc.stop(t + len + 0.01);
  }

  /** A low pressure thump: a sine dropping in pitch, saturated so small speakers still carry its harmonics. */
  thump(t: number, dur: number, f0: number, f1: number, vol: number, drive = 3): void {
    this.osc('sine', t, dur, f0, f1, vol, { attack: 0.0015, drive, glide: dur * 0.6 });
  }

  /** A sharp broadband transient (the crack of a shot or an impact). */
  crack(t: number, vol: number, hp = 1800, dur = 0.006, drive = 2.5): void {
    this.noiseBurst(t, dur, vol, { filter: 'highpass', f0: hp, q: 0.5, attack: 0.0003, drive });
  }

  /** Struck metal: decaying sine partials (inharmonic ratios), with a short noise strike to excite them. */
  ring(t: number, base: number, ratios: number[], decay: number, vol: number, out: AudioNode = this.out): void {
    for (let i = 0; i < ratios.length; i++) {
      const f = base * ratios[i] * this.v(1, 0.015);
      const d = decay / (1 + i * 0.45) * this.v(1, 0.15);
      this.osc('sine', t, d, f, f * 0.998, vol / (1 + i * 0.6), { attack: 0.0006 }, out);
    }
    this.noiseBurst(t, 0.004, vol * 0.7, { filter: 'bandpass', f0: base * 2, q: 1.2, attack: 0.0003 }, out);
  }

  /** Sparse random ticks (debris, crumbling dirt, fire): `count` impulses over `dur` seconds, thinning out. */
  crackle(t: number, dur: number, count: number, f: number, q: number, vol: number): void {
    for (let i = 0; i < count; i++) {
      const at = t + dur * Math.pow(this.rnd(), 1.8);
      const fall = 1 - (at - t) / dur;
      this.noiseBurst(at, this.r(0.004, 0.02), vol * this.r(0.3, 1) * (0.25 + 0.75 * fall), { filter: 'bandpass', f0: f * this.r(0.6, 1.6), q, attack: 0.0004 });
    }
  }

  /** A mechanical click (bolt, latch, trigger). */
  click(t: number, freq: number, vol: number, ringFreq = 0): void {
    this.noiseBurst(t, 0.006, vol, { filter: 'bandpass', f0: freq, q: 2.5, attack: 0.0003, drive: 2 });
    if (ringFreq) this.ring(t, ringFreq, [1, 2.71, 4.93], 0.035, vol * 0.35);
  }
}
