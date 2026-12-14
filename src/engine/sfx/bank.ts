import { RECIPES, type Recipe } from './recipes';
import { Synth, noiseBuffers, seeded } from './synth';

export interface SfxSample {
  /** Direct sound (mono, full rate). */
  dry: AudioBuffer;
  /** Echo of it off the arena (stereo, half rate): mixed in more with distance. */
  tail: AudioBuffer;
  recipe: Recipe;
}

/** Render batches, in order: what you hear first in a fight comes first. */
const BATCHES = [
  ['machinegun', 'autocannon', 'energyRifle', 'assaultRifle', 'smg', 'impactMetal', 'impactGround', 'impactEnergy', 'shotgun', 'rocket', 'missile', 'sniper', 'laser',
    'reload', 'reloadDone', 'empty'],
  ['artillery', 'explosionSmall', 'explosionLarge', 'melee', 'slashLight', 'slashHeavy', 'thrust', 'bladeHit', 'mechDeath', 'step', 'heavyStep', 'land',
    'jump', 'dash', 'boostIgnite', 'hullHit', 'armorHit', 'armorBreak', 'stagger'],
];
/** Length of the generated echo. */
const IR_SECONDS = 2.6;
/** Tails are stored at half rate: they are dark, and it halves their memory and convolution cost. */
const TAIL_DECIMATE = 2;

/**
 * Outdoor/hangar echo: a few discrete early reflections (walls, rock faces) and a diffuse decay whose highs die
 * first (air and soft ground absorb them), decorrelated left/right for width. Generated, not loaded.
 */
function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const ir = ctx.createBuffer(2, n, sr);
  const rnd = seeded(9127);
  const t60 = 1.5;
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    // diffuse decay: noise through a one-pole lowpass that closes from 7 kHz to 1.2 kHz. The passband keeps its level,
    // so the lows decay at t60 and everything above the moving cutoff decays faster
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const fc = 7000 * Math.pow(1200 / 7000, Math.min(1, t / 1.2));
      const a = Math.exp((-2 * Math.PI * fc) / sr);
      lp = lp * a + (rnd() * 2 - 1) * (1 - a);
      d[i] = 0.3 * lp * Math.exp((-6.9 * t) / t60) * Math.min(1, t / 0.035);
    }
    // early reflections, staggered between the ears; and a distant slap off a far wall
    const taps = c === 0 ? [0.017, 0.029, 0.052, 0.083, 0.121, 0.19, 0.43] : [0.021, 0.037, 0.061, 0.097, 0.142, 0.23, 0.52];
    taps.forEach((tap, k) => {
      const at = Math.floor(tap * sr);
      const g = (k === taps.length - 1 ? 0.12 : 0.5 * Math.pow(0.72, k)) * (rnd() < 0.5 ? -1 : 1);
      const smear = Math.floor(sr * (0.002 + k * 0.0012));
      for (let j = 0; j < smear && at + j < n; j++) d[at + j] += g * (1 - j / smear) * (rnd() * 0.6 + 0.4);
    });
    // no rumble: the boom is in the direct sound; a booming echo would only muddy the mix
    highpass(d, sr, 140, 0.6);
    // unit energy, so a recipe's `wet` means the same whatever the decay length
    let e = 0;
    for (let i = 0; i < n; i++) e += d[i] * d[i];
    const k = 1 / Math.sqrt(Math.max(1e-9, e));
    for (let i = 0; i < n; i++) d[i] *= k;
  }
  return ir;
}

interface Job { kind: string; recipe: Recipe; seed: number; variant: number }

/**
 * The build's main-thread work (building graphs, filtering, copying) runs in slices of about 8 ms, handing the thread
 * back between them so the page never stutters. A message channel rather than setTimeout: no clamping or throttling.
 */
let sliceStart = 0;
let channel: MessageChannel | null = null;
const waiting: (() => void)[] = [];
async function breathe(): Promise<void> {
  if (performance.now() - sliceStart < 8) return;
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => waiting.shift()?.();
  }
  const port = channel.port2;
  await new Promise<void>((resolve) => {
    waiting.push(resolve);
    port.postMessage(0);
  });
  sliceStart = performance.now();
}

/** An OfflineAudioContext with as many channels as the browser allows, up to `want`. */
function wideContext(want: number, length: number, sampleRate: number): OfflineAudioContext {
  for (let n = want; ; n = Math.max(1, n >> 1)) {
    try {
      return new OfflineAudioContext(n, length, sampleRate);
    } catch (e) {
      if (n === 1) throw e;
    }
  }
}

/**
 * Render the direct sound of each job, many at once: every job gets its own output channel of one wide offline
 * context, all starting at t = 0. Contexts are costly to start, so this keeps their number to a handful.
 */
async function renderDry(jobs: Job[], sampleRate: number): Promise<Map<Job, Float32Array>> {
  const out = new Map<Job, Float32Array>();
  // longest first, so the sounds sharing a context are of similar length and none renders long stretches of silence
  const queue = [...jobs].sort((a, b) => b.recipe.dry - a.recipe.dry);
  while (queue.length) {
    const seconds = queue[0].recipe.dry;
    const ctx = wideContext(Math.min(32, queue.length), Math.ceil(seconds * sampleRate), sampleRate);
    const group = queue.splice(0, ctx.destination.channelCount);
    ctx.destination.channelInterpretation = 'discrete';
    const merge = ctx.createChannelMerger(group.length);
    merge.connect(ctx.destination);
    const noise = noiseBuffers(ctx, seeded(33));
    for (let i = 0; i < group.length; i++) {
      await breathe();
      // DC / rumble guard on everything a recipe writes
      const bus = ctx.createBiquadFilter();
      bus.type = 'highpass';
      bus.frequency.value = 24;
      bus.Q.value = 0.6;
      bus.connect(merge, 0, i);
      group[i].recipe.build(new Synth(ctx, bus, seeded(group[i].seed), noise));
    }
    const buf = await ctx.startRendering();
    group.forEach((j, i) => out.set(j, buf.getChannelData(i).slice(0, Math.round(j.recipe.dry * sampleRate))));
    await breathe();
  }
  return out;
}

/** Biquad (RBJ cookbook) low- or highpass, run in place. */
function biquad(d: Float32Array, sampleRate: number, freq: number, q: number, high: boolean): void {
  const w = (2 * Math.PI * freq) / sampleRate;
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const b0 = (high ? (1 + cos) / 2 : (1 - cos) / 2) / a0, b1 = (high ? -(1 + cos) : 1 - cos) / a0, b2 = b0;
  const a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    d[i] = y;
  }
}
const lowpass = (d: Float32Array, sr: number, f: number, q: number) => biquad(d, sr, f, q, false);
const highpass = (d: Float32Array, sr: number, f: number, q: number) => biquad(d, sr, f, q, true);

/** Halve the rate of a signal: an 8th-order Butterworth lowpass well under the new Nyquist, then every other sample. */
function decimate(src: Float32Array, sampleRate: number): Float32Array {
  const d = src.slice();
  for (const q of [0.5098, 0.6013, 0.9, 2.5629]) lowpass(d, sampleRate, sampleRate * 0.1875, q);
  const out = new Float32Array(Math.floor(d.length / TAIL_DECIMATE));
  for (let i = 0; i < out.length; i++) out[i] = d[i * TAIL_DECIMATE];
  return out;
}

/**
 * Render the echo of each finished direct sound: they play one after another through a single convolver, spaced so
 * no echo runs into the next sound. Returns the stereo tail of each, already at the tail rate.
 */
async function renderTails(items: { job: Job; dry: Float32Array }[], tailRate: number, ir: AudioBuffer): Promise<Map<Job, AudioBuffer>> {
  const at: number[] = [];
  let t = 0.01;
  for (const it of items) {
    at.push(t);
    t += Math.max(it.job.recipe.tail, it.job.recipe.dry + IR_SECONDS) + 0.1;
  }
  const ctx = new OfflineAudioContext(2, Math.ceil(t * tailRate), tailRate);
  const conv = ctx.createConvolver();
  conv.normalize = false;
  conv.buffer = ir;
  conv.connect(ctx.destination);
  for (let k = 0; k < items.length; k++) {
    await breathe();
    const it = items[k];
    const src = ctx.createBufferSource();
    const low = decimate(it.dry, tailRate * TAIL_DECIMATE);
    const b = ctx.createBuffer(1, low.length, tailRate);
    b.copyToChannel(low as Float32Array<ArrayBuffer>, 0);
    src.buffer = b;
    const g = ctx.createGain();
    // how much the sound excites the space
    g.gain.value = it.job.recipe.wet;
    src.connect(g).connect(conv);
    src.start(at[k]);
  }
  const line = await ctx.startRendering();
  const out = new Map<Job, AudioBuffer>();
  items.forEach((it, k) => out.set(it.job, slice(line, at[k], it.job.recipe.tail)));
  return out;
}

/** Copy `seconds` from `at` of a rendered timeline into its own buffer. */
function slice(src: AudioBuffer, at: number, seconds: number): AudioBuffer {
  const from = Math.round(at * src.sampleRate);
  const len = Math.min(Math.round(seconds * src.sampleRate), src.length - from);
  const out = new AudioBuffer({ numberOfChannels: src.numberOfChannels, length: len, sampleRate: src.sampleRate });
  for (let c = 0; c < src.numberOfChannels; c++) out.copyToChannel(src.getChannelData(c).subarray(from, from + len), c);
  return out;
}

/** Loudest 30 ms of a sound (RMS), times a typical crest factor of 3 so it lands near the sample peak it replaces. */
function rmsPeakOf(d: Float32Array, sampleRate: number): number {
  const w = Math.max(1, Math.round(sampleRate * 0.03)), hop = Math.max(1, Math.round(sampleRate * 0.005));
  let best = 0;
  for (let a = 0; a + w <= d.length; a += hop) {
    let e = 0;
    for (let i = a; i < a + w; i++) e += d[i] * d[i];
    if (e > best) best = e;
  }
  return Math.sqrt(best / w) * 3;
}

function peakOf(d: Float32Array): number {
  let p = 0;
  for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > p) p = v; }
  return p;
}

/**
 * Gain into a soft-knee clipper, in place: everything under the knee passes untouched, peaks above it are rounded
 * off towards 1. Shaves the few transient samples that set a gunshot's peak, so it can sit louder at the same peak.
 */
function punch(d: Float32Array, gain: number): void {
  const knee = 0.6;
  for (let i = 0; i < d.length; i++) {
    const x = d[i] * gain;
    const a = Math.abs(x);
    d[i] = a <= knee ? x : Math.sign(x) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee)));
  }
}

/** Scale, and fade out the end (the last `fadeShare` of it, at least 12 ms) so a truncated sound never clicks or stops dead. */
function finish(buf: AudioBuffer, scale: number, fadeShare = 0): void {
  const fade = Math.min(buf.length, Math.max(Math.floor(buf.sampleRate * 0.012), Math.floor(buf.length * fadeShare)));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      let v = d[i] * scale;
      if (!Number.isFinite(v)) v = 0;
      d[i] = v;
    }
    for (let i = 0; i < fade; i++) d[d.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
  }
}

/**
 * The pre-rendered sound bank. Rendering runs on the audio threads of a few OfflineAudioContexts, so it never
 * stalls a frame; until a sound is ready, the engine falls back to its live synth.
 */
export class SfxBank {
  private samples = new Map<string, SfxSample[]>();
  private cursor = new Map<string, number>();
  private building: Promise<void> | null = null;
  /** Milliseconds the last full build took, overall and per sound (diagnostics). */
  buildMs = 0;
  timings: Record<string, number> = {};

  has(kind: string): boolean {
    return this.samples.has(kind);
  }

  /** Next variant of a sound (round robin with a random skip, so patterns don't repeat). */
  pick(kind: string): SfxSample | null {
    const list = this.samples.get(kind);
    if (!list) return null;
    let i = ((this.cursor.get(kind) ?? -1) + 1 + (Math.random() < 0.35 ? 1 : 0)) % list.length;
    if (list.length > 2 && i === this.cursor.get(kind)) i = (i + 1) % list.length;
    this.cursor.set(kind, i);
    return list[i];
  }

  build(sampleRate: number): Promise<void> {
    if (!this.building) this.building = this.run(sampleRate);
    return this.building;
  }

  private async run(sampleRate: number): Promise<void> {
    const t0 = performance.now();
    const tailRate = Math.round(sampleRate / TAIL_DECIMATE);
    const ir = makeImpulse(new OfflineAudioContext(2, 1, tailRate), IR_SECONDS);
    for (let b = 0; b < BATCHES.length; b++) {
      const tb = performance.now();
      const jobs: Job[] = [];
      for (const kind of BATCHES[b]) {
        const recipe = RECIPES[kind];
        if (!recipe) continue;
        for (let v = 0; v < recipe.variants; v++) {
          jobs.push({ kind, recipe, variant: v, seed: (kind.length * 7919 + kind.charCodeAt(0) * 31 + v * 104729) | 0 });
        }
      }
      const raw = await renderDry(jobs, sampleRate);
      this.timings['dry' + b] = Math.round(performance.now() - tb);
      // normalise each variant's direct sound to its recipe's peak
      const dry = new Map<Job, AudioBuffer>();
      for (const j of jobs) {
        await breathe();
        const d = raw.get(j)!;
        const peak = j.recipe.rms ? rmsPeakOf(d, sampleRate) : peakOf(d);
        if (peak > 1e-6) punch(d, (1 / peak) * Math.pow(10, (j.recipe.punch ?? 0) / 20));
        const buf = new AudioBuffer({ numberOfChannels: 1, length: d.length, sampleRate });
        buf.copyToChannel(d as Float32Array<ArrayBuffer>, 0);
        finish(buf, peak > 1e-6 ? j.recipe.peak : 0);
        dry.set(j, buf);
      }
      // two echoes per sound are plenty: variants share them
      const tailJobs = jobs.filter((j) => j.variant < 2);
      const tails = await renderTails(tailJobs.map((j) => ({ job: j, dry: dry.get(j)!.getChannelData(0) })), tailRate, ir);
      const tailsOf = new Map<string, AudioBuffer[]>();
      for (const j of tailJobs) {
        await breathe();
        const t = tails.get(j)!;
        finish(t, 1, 0.35);
        tailsOf.set(j.kind, [...(tailsOf.get(j.kind) ?? []), t]);
      }
      const byKind = new Map<string, SfxSample[]>();
      for (const j of jobs) {
        const tl = tailsOf.get(j.kind)!;
        byKind.set(j.kind, [...(byKind.get(j.kind) ?? []), { dry: dry.get(j)!, tail: tl[j.variant % tl.length], recipe: j.recipe }]);
      }
      for (const [k, list] of byKind) this.samples.set(k, list);
      this.timings['batch' + b] = Math.round(performance.now() - tb);
    }
    this.buildMs = performance.now() - t0;
  }
}
