/**
 * MechForge's procedural soundtrack. Everything is synthesised live with the Web Audio API: no audio files.
 *
 * Each track is a small composition, not a random loop:
 *  - a key, a mode and a chord progression in two sections (A and B),
 *  - a theme (motif) generated once from the track's seed and developed through the form (A A' B A''),
 *  - its own instruments (pads, bells, plucks, brass, choir), bass style and drum kit.
 * Tracks play in layers that follow the action: exploring is pad, bass drone and the theme; combat brings in the
 * drums, the bass line and the arpeggios. Bosses get their own track. Changing track crossfades on the beat.
 */

type PadKind = 'warm' | 'glass' | 'choir' | 'dark' | 'dust' | 'organ';
type LeadKind = 'brass' | 'bell' | 'pluck' | 'flute' | 'saw' | 'oud' | 'glass';
type BassKind = 'pulse' | 'sub' | 'gallop' | 'drone' | 'octave';
type DrumKind = 'industrial' | 'taiko' | 'hand' | 'march' | 'sparse' | 'drive' | 'pulse' | 'forge' | 'boss' | 'soft';

export interface TrackDef {
  id: string;
  bpm: number;
  /** MIDI note of the tonic. */
  root: number;
  scale: number[];
  /** Chord roots as scale degrees, one per bar: section A then B (8 bars each). */
  progA: number[];
  progB: number[];
  pad: PadKind;
  lead: LeadKind;
  /** Arpeggio instrument in combat (null = none). */
  arp: LeadKind | null;
  bass: BassKind;
  drums: DrumKind;
  /** Anvil/metal clangs on the downbeats (industrial regions). */
  clang?: boolean;
  /** Sonar pings / water drips / wind: ambient colour. */
  ambience?: 'wind' | 'sonar' | 'sparks' | 'storm' | 'none';
  swing?: number;
  reverb: number;
  /** Lowpass ceiling for the whole track (Hz). */
  bright: number;
  seed: number;
  /** Always play with this intensity floor (menu theme plays its full arrangement quietly). */
  minIntensity?: number;
}

const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10];
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];
const HIJAZ = [0, 1, 4, 5, 7, 8, 10];
const HARMONIC = [0, 2, 3, 5, 7, 8, 11];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];

export const TRACKS: Record<string, TrackDef> = {
  // The main theme: heroic minor, brass melody over a slow march
  menu: { id: 'menu', bpm: 76, root: 45, scale: AEOLIAN, progA: [0, 5, 2, 6, 0, 5, 3, 4], progB: [5, 6, 0, 4, 5, 3, 6, 4], pad: 'warm', lead: 'brass', arp: 'pluck', bass: 'drone', drums: 'soft', reverb: 0.5, bright: 5200, seed: 7, minIntensity: 0.35, ambience: 'none' },
  // Rustgate Yards: grimy dorian groove, clanking metal percussion
  rustgate: { id: 'rustgate', bpm: 92, root: 38, scale: DORIAN, progA: [0, 0, 3, 3, 6, 6, 4, 4], progB: [5, 3, 0, 6, 5, 3, 4, 4], pad: 'dust', lead: 'pluck', arp: 'pluck', bass: 'pulse', drums: 'industrial', clang: true, ambience: 'wind', swing: 0.12, reverb: 0.35, bright: 4200, seed: 11 },
  // Ashfall Foundry: phrygian, huge taiko drums, forge hits
  ashfall: { id: 'ashfall', bpm: 84, root: 36, scale: PHRYGIAN, progA: [0, 1, 0, 6, 0, 1, 5, 6], progB: [3, 1, 0, 0, 5, 6, 1, 0], pad: 'dark', lead: 'saw', arp: 'pluck', bass: 'octave', drums: 'taiko', clang: true, ambience: 'sparks', reverb: 0.55, bright: 3600, seed: 23 },
  // Mirage Canyon: hijaz scale, hand drums, an oud-like pluck
  mirage: { id: 'mirage', bpm: 98, root: 40, scale: HIJAZ, progA: [0, 1, 0, 1, 6, 5, 1, 0], progB: [3, 2, 1, 0, 5, 6, 1, 1], pad: 'glass', lead: 'oud', arp: 'oud', bass: 'gallop', drums: 'hand', ambience: 'wind', swing: 0.08, reverb: 0.5, bright: 5600, seed: 37 },
  // The Iron Citadel: martial B minor, snare march and brass
  citadel: { id: 'citadel', bpm: 104, root: 47, scale: HARMONIC, progA: [0, 5, 3, 4, 0, 5, 1, 4], progB: [5, 3, 0, 4, 5, 6, 4, 4], pad: 'organ', lead: 'brass', arp: 'saw', bass: 'gallop', drums: 'march', ambience: 'none', reverb: 0.6, bright: 4800, seed: 41 },
  // Frostline Reservoir: slow and glassy, bells and air
  frostline: { id: 'frostline', bpm: 72, root: 42, scale: AEOLIAN, progA: [0, 5, 2, 6, 0, 3, 5, 4], progB: [3, 4, 5, 5, 3, 4, 6, 6], pad: 'glass', lead: 'bell', arp: 'glass', bass: 'sub', drums: 'sparse', ambience: 'wind', reverb: 0.8, bright: 6500, seed: 53 },
  // Tempest Spires: driving synth arpeggios and a fast pulse
  tempest: { id: 'tempest', bpm: 128, root: 45, scale: DORIAN, progA: [0, 6, 5, 6, 0, 6, 3, 4], progB: [3, 4, 0, 6, 3, 4, 5, 4], pad: 'warm', lead: 'saw', arp: 'saw', bass: 'pulse', drums: 'drive', ambience: 'storm', reverb: 0.45, bright: 7000, seed: 67 },
  // The Sunken Works: underwater dorian, sonar pings, slow pulse
  sunken: { id: 'sunken', bpm: 70, root: 39, scale: DORIAN, progA: [0, 3, 0, 4, 0, 3, 6, 4], progB: [5, 3, 4, 0, 5, 3, 6, 6], pad: 'glass', lead: 'flute', arp: 'bell', bass: 'sub', drums: 'pulse', ambience: 'sonar', reverb: 0.85, bright: 2600, seed: 79 },
  // The Anvil: dark choir and forge hammers
  anvil: { id: 'anvil', bpm: 108, root: 36, scale: HARMONIC, progA: [0, 5, 1, 4, 0, 5, 3, 4], progB: [5, 1, 4, 0, 5, 6, 4, 4], pad: 'choir', lead: 'brass', arp: 'saw', bass: 'octave', drums: 'forge', clang: true, ambience: 'sparks', reverb: 0.7, bright: 4600, seed: 97 },
  // Duels and bounty contracts
  arena: { id: 'arena', bpm: 116, root: 40, scale: AEOLIAN, progA: [0, 5, 6, 4, 0, 5, 3, 4], progB: [5, 6, 0, 4, 5, 3, 6, 4], pad: 'warm', lead: 'saw', arp: 'pluck', bass: 'pulse', drums: 'drive', reverb: 0.4, bright: 6000, seed: 101, minIntensity: 1 },
  // The epilogue and credits: the main theme in a major key, at peace
  swarm: { id: 'swarm', bpm: 134, root: 38, scale: PHRYGIAN, progA: [0, 1, 0, 6, 0, 1, 3, 4], progB: [5, 6, 1, 0, 5, 3, 4, 4], pad: 'dark', lead: 'saw', arp: 'saw', bass: 'octave', drums: 'drive', clang: true, ambience: 'sparks', reverb: 0.35, bright: 6400, seed: 131, minIntensity: 0.6 },
  ending: { id: 'ending', bpm: 70, root: 50, scale: LYDIAN, progA: [0, 4, 5, 3, 0, 4, 1, 4], progB: [3, 4, 5, 2, 3, 1, 4, 4], pad: 'warm', lead: 'flute', arp: 'bell', bass: 'drone', drums: 'soft', reverb: 0.8, bright: 6000, seed: 7, minIntensity: 0.5, ambience: 'none' },
};

/** Each region's boss gets a heavier version of its own theme: same key and motif, double the drums. */
export function bossTrack(region: string): TrackDef {
  const base = TRACKS[region] ?? TRACKS.arena;
  return {
    ...base, id: `boss:${region}`, bpm: Math.round(Math.min(150, base.bpm * 1.18)), drums: 'boss', bass: base.bass === 'sub' || base.bass === 'drone' ? 'octave' : base.bass,
    arp: base.arp ?? 'saw', lead: base.lead === 'bell' || base.lead === 'flute' ? 'brass' : base.lead, clang: true, minIntensity: 1, bright: base.bright + 1500,
    progA: base.progA.map((d, i) => (i % 2 ? base.progA[(i + 3) % 8] : d)),
  };
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** A two-bar phrase: [step, length, degree] triples (16 steps per bar). */
type Phrase = [number, number, number][];

function makePhrase(rand: () => number, density: number, start: number): Phrase {
  const out: Phrase = [];
  let s = 0;
  let deg = start;
  const lens = density > 0.6 ? [2, 2, 2, 4, 4, 3, 1] : [4, 4, 6, 8, 2, 4, 12];
  while (s < 32) {
    let len = lens[Math.floor(rand() * lens.length)];
    if (s + len > 32) len = 32 - s;
    // rests give the theme room to breathe
    if (rand() < 0.16 && s > 0) { s += len; continue; }
    out.push([s, len, deg]);
    const r = rand();
    deg += r < 0.35 ? 1 : r < 0.7 ? -1 : r < 0.82 ? 2 : r < 0.92 ? -2 : r < 0.96 ? 4 : -3;
    deg = Math.max(-2, Math.min(9, deg));
    s += len;
  }
  // phrases come home to the tonic
  if (out.length) out[out.length - 1][2] = Math.round(out[out.length - 1][2] / 7) * 7;
  return out;
}

interface Theme { a: Phrase; a2: Phrase; b: Phrase; arpShape: number[] }

function makeTheme(t: TrackDef): Theme {
  const rand = rng(t.seed * 7919 + 13);
  const dense = t.bpm < 85 ? 0.3 : 0.7;
  const a = makePhrase(rand, dense, 4);
  // A' is A with its tail rewritten (call and answer)
  const tail = makePhrase(rand, dense, a.length ? a[Math.floor(a.length / 2)][2] : 2);
  const a2: Phrase = [...a.filter((n) => n[0] < 16), ...tail.filter((n) => n[0] >= 16)];
  const b = makePhrase(rand, Math.min(1, dense + 0.2), 6);
  const shapes = [[0, 2, 4, 7, 4, 2], [0, 4, 7, 9, 7, 4], [0, 2, 4, 2, 7, 4, 2, 4], [0, 7, 4, 9, 2, 7, 4, 11]];
  return { a, a2, b, arpShape: shapes[Math.floor(rand() * shapes.length)] };
}

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** One playing track: its own bus, layer gains and theme. */
class Voice {
  readonly bus: GainNode;
  readonly tone: BiquadFilterNode;
  readonly send: GainNode;
  readonly layers: Record<'pad' | 'lead' | 'bass' | 'drums' | 'arp' | 'amb', GainNode>;
  readonly theme: Theme;
  step = 0;
  next = 0;
  intensity = 0;
  stopping = false;
  dead = false;
  private stopAt = 0;

  constructor(readonly ctx: AudioContext, readonly def: TrackDef, out: AudioNode, reverb: AudioNode, start: number) {
    this.bus = ctx.createGain();
    this.bus.gain.setValueAtTime(0, start);
    this.bus.gain.linearRampToValueAtTime(1, start + 2.5);
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = def.bright;
    this.tone.Q.value = 0.4;
    this.send = ctx.createGain();
    this.send.gain.value = def.reverb;
    this.bus.connect(this.tone);
    this.tone.connect(out);
    this.tone.connect(this.send).connect(reverb);
    const mk = (v: number) => { const g = ctx.createGain(); g.gain.value = v; g.connect(this.bus); return g; };
    this.layers = { pad: mk(0.9), lead: mk(0.8), bass: mk(0.6), drums: mk(0), arp: mk(0), amb: mk(0.7) };
    this.theme = makeTheme(def);
    this.next = start;
  }

  /** Bring layers in and out (0 explore, 1 combat). */
  setIntensity(v: number): void {
    const lv = Math.max(v, this.def.minIntensity ?? 0);
    if (Math.abs(lv - this.intensity) < 0.01) return;
    this.intensity = lv;
    const t = this.ctx.currentTime;
    const L = this.layers;
    L.drums.gain.setTargetAtTime(this.def.drums === 'soft' ? 0.5 + lv * 0.3 : lv * 0.95, t, 1.2);
    L.arp.gain.setTargetAtTime(lv * 0.55, t, 1.5);
    L.bass.gain.setTargetAtTime(0.45 + lv * 0.4, t, 1.0);
    L.pad.gain.setTargetAtTime(0.9 - lv * 0.25, t, 2);
    L.lead.gain.setTargetAtTime(0.65 + lv * 0.25, t, 1.5);
    L.amb.gain.setTargetAtTime(0.7 - lv * 0.5, t, 2);
    this.tone.frequency.setTargetAtTime(this.def.bright * (0.7 + lv * 0.3), t, 2);
  }

  fadeOut(t: number, dur: number): void {
    this.stopping = true;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setValueAtTime(this.bus.gain.value, t);
    this.bus.gain.linearRampToValueAtTime(0, t + dur);
    this.stopAt = t + dur + 0.5;
  }

  checkDead(now: number): boolean {
    if (this.stopping && now > this.stopAt) {
      this.dead = true;
      this.bus.disconnect();
      this.tone.disconnect();
      this.send.disconnect();
    }
    return this.dead;
  }
}

export class Music {
  private out: GainNode;
  private reverb: ConvolverNode;
  private voices: Voice[] = [];
  private current: Voice | null = null;
  private timer = 0;
  private noise: AudioBuffer;
  private wantTrack = '';
  private combat = 0;
  private combatHold = 0;
  private lastTick = 0;

  constructor(private ctx: AudioContext, dest: AudioNode, noise: AudioBuffer) {
    this.noise = noise;
    this.out = ctx.createGain();
    this.out.gain.value = 0.9;
    this.out.connect(dest);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(3.2, 2.4);
    const rg = ctx.createGain();
    rg.gain.value = 0.55;
    this.reverb.connect(rg).connect(this.out);
  }

  /** A stereo noise tail for the hall reverb. */
  private impulse(seconds: number, decay: number): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * (i < rate * 0.01 ? i / (rate * 0.01) : 1);
    }
    return buf;
  }

  get trackId(): string { return this.current?.def.id ?? ''; }

  /** Play a track (crossfades from the current one on the next bar). '' stops the music. */
  play(id: string): void {
    if (id === this.wantTrack) return;
    this.wantTrack = id;
    const def = id.startsWith('boss:') ? bossTrack(id.slice(5)) : TRACKS[id];
    const now = this.ctx.currentTime;
    if (this.current) this.current.fadeOut(now, 3);
    this.current = null;
    if (!def) return;
    const v = new Voice(this.ctx, def, this.out, this.reverb, now + 0.6);
    v.setIntensity(this.combat);
    this.voices.push(v);
    this.current = v;
    if (!this.timer) this.timer = window.setInterval(() => this.tick(), 25);
  }

  /** Exploring (false) or fighting (true). Combat lingers for a few seconds so the music doesn't flap. */
  setCombat(on: boolean): void {
    const now = this.ctx.currentTime;
    if (on) { this.combatHold = now + 7; if (this.combat !== 1) { this.combat = 1; this.current?.setIntensity(1); } }
    else if (this.combat !== 0 && now > this.combatHold) { this.combat = 0; this.current?.setIntensity(0); }
  }

  stop(): void {
    this.play('');
  }

  private tick(): void {
    const ctx = this.ctx;
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // a stalled tab: skip ahead instead of firing a burst of old notes
    if (now - this.lastTick > 1) for (const v of this.voices) if (v.next < now) v.next = now + 0.05;
    this.lastTick = now;
    for (const v of this.voices) {
      if (v.checkDead(now)) continue;
      const stepDur = 60 / v.def.bpm / 4;
      while (v.next < now + 0.16) {
        const swing = v.step % 2 === 1 ? (v.def.swing ?? 0) * stepDur : 0;
        this.playStep(v, v.step, v.next + swing, stepDur);
        v.step++;
        v.next += stepDur;
      }
    }
    this.voices = this.voices.filter((v) => !v.dead);
    if (!this.voices.length) { window.clearInterval(this.timer); this.timer = 0; }
  }

  /* ───────── composition ───────── */

  private degreeMidi(def: TrackDef, deg: number, octave = 0): number {
    const n = def.scale.length;
    const o = Math.floor(deg / n);
    const i = ((deg % n) + n) % n;
    return def.root + def.scale[i] + 12 * (o + octave);
  }

  private chordTones(rootDeg: number): number[] {
    return [rootDeg, rootDeg + 2, rootDeg + 4];
  }

  private playStep(v: Voice, step: number, t: number, sd: number): void {
    const def = v.def;
    const s16 = step % 16;
    const bar = Math.floor(step / 16);
    const section = Math.floor(bar / 8) % 4; // A A' B A
    const prog = section === 2 ? def.progB : def.progA;
    const chord = prog[bar % 8];
    const tones = this.chordTones(chord);
    const L = v.layers;
    const I = v.intensity;
    const barDur = sd * 16;

    // ── pad: one chord per bar (held two bars in slow tracks) ──
    const padEvery = def.bpm < 90 ? 2 : 1;
    if (s16 === 0 && bar % padEvery === 0) {
      const notes = [...tones.map((d) => this.degreeMidi(def, d, 0)), this.degreeMidi(def, chord + 7, 0)];
      if (def.pad === 'choir' || def.pad === 'organ') notes.push(this.degreeMidi(def, chord + 4, 1));
      this.pad(L.pad, t, barDur * padEvery, notes, def.pad);
    }

    // ── bass ──
    const bassMidi = this.degreeMidi(def, chord, -2);
    this.bassStep(L.bass, def, s16, t, sd, bassMidi, I, bar);

    // ── drums ──
    if (I > 0.05 || def.drums === 'soft') this.drumStep(L.drums, def, s16, bar, t, I);
    if (def.clang && s16 === 0 && bar % 2 === 0 && (I > 0.3 || bar % 4 === 0)) this.clang(L.drums, t, this.degreeMidi(def, chord, 1), I > 0.3 ? 0.11 : 0.06);

    // ── theme: the motif across the form; sparser when exploring ──
    const pIdx = bar % 8;
    const phrase = section === 2 ? v.theme.b : section === 1 && pIdx >= 4 ? v.theme.a2 : section === 3 && pIdx >= 4 ? v.theme.a2 : v.theme.a;
    const inPhrase = (bar % 2) * 16 + s16;
    // exploring: the theme plays every other phrase, leaving room for silence
    const leadOn = I > 0.5 || (def.minIntensity ?? 0) > 0 || Math.floor(bar / 2) % 2 === 0;
    if (leadOn) {
      for (const [st, len, deg] of phrase) {
        if (st !== inPhrase) continue;
        let d = deg;
        // strong beats land on chord tones
        if (st % 8 === 0) d = this.nearestChordTone(d, tones, def.scale.length);
        this.lead(L.lead, def.lead, t, sd * len * 0.95, mtof(this.degreeMidi(def, d, 1)), 0.11);
      }
    }

    // ── arpeggio (combat layer) ──
    if (def.arp && I > 0.2) {
      const rate = def.bpm >= 110 ? 1 : 2;
      if (s16 % rate === 0) {
        const shape = v.theme.arpShape;
        const k = (s16 / rate) % shape.length;
        this.lead(L.arp, def.arp, t, sd * rate * 0.9, mtof(this.degreeMidi(def, chord + shape[k], 1)), 0.05, true);
      }
    }

    // ── ambience ──
    if (s16 === 0 && def.ambience && def.ambience !== 'none') this.ambience(L.amb, def.ambience, t, barDur, bar);
  }

  private nearestChordTone(d: number, tones: number[], n: number): number {
    let best = d, bd = 99;
    for (const c of tones) for (const o of [-n, 0, n]) { const x = c + o; if (Math.abs(x - d) < bd) { bd = Math.abs(x - d); best = x; } }
    return best;
  }

  /* ───────── instruments ───────── */

  private env(g: GainNode, t: number, a: number, peak: number, d: number, sus: number, rel: number, dur: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setTargetAtTime(peak * sus, t + a, d / 3);
    g.gain.setTargetAtTime(0.0001, t + Math.max(a, dur), rel / 4);
  }

  private osc(type: OscillatorType, f: number, t: number, end: number, detune = 0): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.detune.value = detune;
    o.start(t);
    o.stop(end);
    return o;
  }

  private pad(out: AudioNode, t: number, dur: number, notes: number[], kind: PadKind): void {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = kind === 'choir' ? 'bandpass' : 'lowpass';
    const base = kind === 'glass' ? 2400 : kind === 'dark' ? 600 : kind === 'dust' ? 900 : kind === 'choir' ? 900 : kind === 'organ' ? 1800 : 1200;
    lp.frequency.setValueAtTime(base * 0.6, t);
    lp.frequency.linearRampToValueAtTime(base, t + dur * 0.5);
    lp.frequency.linearRampToValueAtTime(base * 0.7, t + dur);
    lp.Q.value = kind === 'choir' ? 1.2 : 0.7;
    const vol = (kind === 'glass' ? 0.022 : kind === 'organ' ? 0.024 : 0.03) / Math.sqrt(notes.length);
    this.env(g, t, Math.min(1.6, dur * 0.3), vol, 1, 0.85, Math.min(2.5, dur * 0.4), dur);
    lp.connect(g).connect(out);
    const end = t + dur + 1.5;
    for (const m of notes) {
      const f = mtof(m);
      const types: OscillatorType[] = kind === 'glass' ? ['sine', 'triangle'] : kind === 'organ' ? ['square', 'sine'] : ['sawtooth', 'sawtooth'];
      for (let i = 0; i < types.length; i++) {
        const o = this.osc(types[i], f * (kind === 'organ' && i === 1 ? 2 : 1), t, end, (i ? 7 : -7) + (Math.random() - 0.5) * 4);
        // slow vibrato for the choir
        if (kind === 'choir') {
          const lfo = this.osc('sine', 4.5 + Math.random(), t, end);
          const lg = ctx.createGain();
          lg.gain.value = 6;
          lfo.connect(lg).connect(o.detune);
        }
        o.connect(lp);
      }
    }
    if (kind === 'choir') {
      // a second formant band so it reads as "ahh"
      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.value = 1300;
      f2.Q.value = 1.5;
      const g2 = ctx.createGain();
      this.env(g2, t, Math.min(1.6, dur * 0.3), vol * 0.7, 1, 0.85, 2, dur);
      f2.connect(g2).connect(out);
      for (const m of notes) this.osc('sawtooth', mtof(m), t, end, 4).connect(f2);
    }
  }

  private lead(out: AudioNode, kind: LeadKind, t: number, dur: number, f: number, vol: number, short = false): void {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const end = t + dur + 2.5;
    const pan = ctx.createStereoPanner();
    pan.pan.value = short ? (Math.random() - 0.5) * 0.6 : 0.1;
    g.connect(pan).connect(out);
    if (kind === 'bell' || kind === 'glass') {
      // FM bell: bright attack, long shimmering tail
      const car = this.osc('sine', f, t, end);
      const mod = this.osc('sine', f * (kind === 'bell' ? 3.5 : 2.01), t, end);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(f * (kind === 'bell' ? 2.2 : 1.2), t);
      mg.gain.exponentialRampToValueAtTime(f * 0.05, t + 1.2);
      mod.connect(mg).connect(car.frequency);
      g.gain.setValueAtTime(vol * 1.1, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + (short ? 0.9 : 2.2));
      car.connect(g);
      return;
    }
    if (kind === 'pluck' || kind === 'oud') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(kind === 'oud' ? 3200 : 2600, t);
      lp.frequency.exponentialRampToValueAtTime(kind === 'oud' ? 500 : 350, t + 0.35);
      lp.Q.value = kind === 'oud' ? 4 : 1;
      const o = this.osc(kind === 'oud' ? 'sawtooth' : 'triangle', f, t, end);
      const o2 = this.osc('square', f * (kind === 'oud' ? 1.003 : 2), t, end);
      const g2 = ctx.createGain();
      g2.gain.value = 0.25;
      o.connect(lp); o2.connect(g2).connect(lp);
      lp.connect(g);
      g.gain.setValueAtTime(vol * 1.2, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + Math.min(1.2, 0.25 + dur));
      return;
    }
    if (kind === 'flute') {
      const o = this.osc('sine', f, t, end);
      const o2 = this.osc('triangle', f * 2, t, end);
      const g2 = ctx.createGain();
      g2.gain.value = 0.15;
      o2.connect(g2).connect(g);
      // breath
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * 2;
      bp.Q.value = 6;
      const ng = ctx.createGain();
      ng.gain.value = 0.25;
      n.connect(bp).connect(ng).connect(g);
      n.start(t, Math.random()); n.stop(end);
      const vib = this.osc('sine', 5, t + 0.25, end);
      const vg = ctx.createGain();
      vg.gain.value = f * 0.006;
      vib.connect(vg).connect(o.frequency);
      o.connect(g);
      this.env(g, t, 0.08, vol, 0.3, 0.8, 0.5, dur);
      return;
    }
    // brass / saw: filter swell, vibrato on long notes
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    const peak = kind === 'brass' ? 2200 : 3400;
    lp.frequency.setValueAtTime(peak * 0.25, t);
    lp.frequency.linearRampToValueAtTime(peak, t + (kind === 'brass' ? 0.12 : 0.03));
    lp.frequency.setTargetAtTime(peak * 0.55, t + 0.15, 0.3);
    lp.Q.value = kind === 'saw' ? 3 : 1.2;
    const o1 = this.osc('sawtooth', f, t, end, -5);
    const o2 = this.osc(kind === 'brass' ? 'sawtooth' : 'square', f, t, end, 6);
    if (dur > 0.35) {
      const vib = this.osc('sine', 5.5, t + 0.3, end);
      const vg = ctx.createGain();
      vg.gain.value = 9;
      vib.connect(vg); vg.connect(o1.detune); vg.connect(o2.detune);
    }
    o1.connect(lp); o2.connect(lp);
    lp.connect(g);
    this.env(g, t, kind === 'brass' ? 0.06 : 0.01, vol * (short ? 0.9 : 0.8), 0.25, short ? 0.3 : 0.7, short ? 0.15 : 0.35, dur);
  }

  private bassStep(out: AudioNode, def: TrackDef, s: number, t: number, sd: number, midi: number, I: number, bar: number): void {
    const f = mtof(midi);
    const hit = (len: number, vol: number, mult = 1) => this.bassNote(out, t, sd * len, f * mult, vol, def.bass === 'sub');
    switch (def.bass) {
      case 'drone':
        if (s === 0 && bar % 2 === 0) hit(32, 0.16);
        break;
      case 'sub':
        if (s === 0) hit(14, 0.18);
        if (I > 0.5 && s === 10) hit(4, 0.12);
        break;
      case 'pulse':
        if (I > 0.5) { if (s % 2 === 0) hit(1.8, 0.13, s === 6 || s === 14 ? 1.5 : 1); }
        else if (s === 0 || s === 8) hit(7, 0.13);
        break;
      case 'gallop':
        if (I > 0.5) { if ([0, 3, 4, 8, 11, 12].includes(s)) hit(s % 4 === 0 ? 2.5 : 1, 0.13, s === 12 ? 1.5 : 1); }
        else if (s === 0 || s === 8) hit(6, 0.12);
        break;
      case 'octave':
        if (I > 0.5) { if (s % 2 === 0) hit(1.6, 0.13, s % 4 === 2 ? 2 : 1); }
        else if (s === 0) hit(12, 0.15);
        break;
    }
  }

  private bassNote(out: AudioNode, t: number, dur: number, f: number, vol: number, pure: boolean): void {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(pure ? 300 : 1100, t);
    lp.frequency.exponentialRampToValueAtTime(pure ? 160 : 220, t + Math.min(0.5, dur));
    lp.Q.value = 2;
    const end = t + dur + 0.4;
    this.osc('sine', f, t, end).connect(g);
    if (!pure) this.osc('sawtooth', f, t, end, 4).connect(lp);
    lp.connect(g);
    g.connect(out);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.setTargetAtTime(vol * 0.6, t + 0.05, 0.15);
    g.gain.setTargetAtTime(0.0001, t + dur, 0.06);
  }

  /* ───────── drums ───────── */

  private drumStep(out: AudioNode, def: TrackDef, s: number, bar: number, t: number, I: number): void {
    const full = I > 0.5;
    const fill = bar % 8 === 7 && s >= 12;
    switch (def.drums) {
      case 'soft':
        if (s === 0) this.kick(out, t, 0.25);
        if (s === 8) this.taiko(out, t, 0.12, 90);
        if (full && s % 4 === 2) this.hat(out, t, 0.02);
        break;
      case 'industrial':
        if (s === 0 || s === 10) this.kick(out, t, 0.42);
        if (s === 4 || s === 12) this.snare(out, t, 0.22);
        if (s % 2 === 1) this.hat(out, t, 0.035);
        if (s === 7 || s === 15) this.metalTick(out, t, 0.05);
        if (fill) this.snare(out, t, 0.12);
        break;
      case 'taiko':
        if (s === 0 || s === 6) this.taiko(out, t, 0.5, 62);
        if (s === 8) this.taiko(out, t, 0.35, 80);
        if (s === 12 || s === 14) this.taiko(out, t, 0.28, 95);
        if (full && s % 4 === 2) this.hat(out, t, 0.03);
        if (fill) this.taiko(out, t, 0.3, 110 + s * 3);
        break;
      case 'hand':
        if (s === 0 || s === 7 || s === 10) this.taiko(out, t, 0.32, 85);
        if (s === 4 || s === 12) this.handClap(out, t, 0.16);
        if (s % 2 === 1) this.shaker(out, t, 0.04);
        if ([3, 6, 14].includes(s)) this.taiko(out, t, 0.14, 210);
        break;
      case 'march':
        if (s === 0 || s === 8) this.kick(out, t, 0.4);
        if (s === 4 || s === 12) this.snare(out, t, 0.24);
        if ([2, 3, 6, 10, 11, 14].includes(s)) this.snare(out, t, 0.07);
        if (fill) this.snare(out, t, 0.14);
        if (s % 4 === 0) this.hat(out, t, 0.02);
        break;
      case 'sparse':
        if (s === 0) this.taiko(out, t, 0.3, 55);
        if (full && s === 8) this.taiko(out, t, 0.22, 70);
        if (full && s === 12) this.snare(out, t, 0.08);
        if (s % 4 === 2) this.metalTick(out, t, 0.02);
        break;
      case 'drive':
        if (s % 4 === 0) this.kick(out, t, 0.45);
        if (s === 4 || s === 12) this.snare(out, t, 0.24);
        if (s % 2 === 1) this.hat(out, t, 0.05);
        if (full && s % 2 === 0) this.hat(out, t, 0.022);
        if (fill) this.snare(out, t, 0.14);
        break;
      case 'pulse':
        if (s === 0 || s === 8) this.kick(out, t, 0.35);
        if (s === 12) this.handClap(out, t, 0.1);
        if (full && s % 2 === 1) this.shaker(out, t, 0.025);
        break;
      case 'forge':
        if (s === 0 || s === 3 || s === 8 || s === 11) this.kick(out, t, 0.45);
        if (s === 4 || s === 12) { this.snare(out, t, 0.24); this.taiko(out, t, 0.25, 70); }
        if (s % 2 === 1) this.hat(out, t, 0.035);
        if (s === 14) this.metalTick(out, t, 0.07);
        if (fill) this.taiko(out, t, 0.3, 90 + s * 4);
        break;
      case 'boss':
        if (s % 4 === 0 || s === 10) this.kick(out, t, 0.5);
        if (s === 4 || s === 12) { this.snare(out, t, 0.26); this.taiko(out, t, 0.3, 65); }
        this.hat(out, t, s % 2 ? 0.05 : 0.025);
        if (s === 0 && bar % 2 === 0) this.crash(out, t, 0.08);
        if (fill) this.snare(out, t, 0.16);
        break;
    }
  }

  private noiseHit(out: AudioNode, t: number, dur: number, type: BiquadFilterType, freq: number, q: number, vol: number): void {
    const ctx = this.ctx;
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    n.connect(f).connect(g).connect(out);
    n.start(t, Math.random() * 1.5);
    n.stop(t + dur + 0.05);
  }

  private kick(out: AudioNode, t: number, vol: number): void {
    const ctx = this.ctx;
    const o = this.osc('sine', 150, t, t + 0.45);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.42);
    o.connect(g).connect(out);
    this.noiseHit(out, t, 0.015, 'highpass', 3000, 0.5, vol * 0.15);
  }

  private snare(out: AudioNode, t: number, vol: number): void {
    this.noiseHit(out, t, 0.18, 'bandpass', 1900, 0.8, vol);
    const o = this.osc('triangle', 190, t, t + 0.15);
    o.frequency.exponentialRampToValueAtTime(120, t + 0.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol * 0.6, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
    o.connect(g).connect(out);
  }

  private hat(out: AudioNode, t: number, vol: number): void { this.noiseHit(out, t, 0.045, 'highpass', 7500, 0.7, vol); }
  private shaker(out: AudioNode, t: number, vol: number): void { this.noiseHit(out, t, 0.07, 'bandpass', 5200, 1.5, vol); }
  private crash(out: AudioNode, t: number, vol: number): void { this.noiseHit(out, t, 1.4, 'highpass', 4500, 0.4, vol); }
  private handClap(out: AudioNode, t: number, vol: number): void {
    for (const d of [0, 0.011, 0.023]) this.noiseHit(out, t + d, 0.09, 'bandpass', 1200, 1.2, vol);
  }

  private taiko(out: AudioNode, t: number, vol: number, f: number): void {
    const ctx = this.ctx;
    const o = this.osc('sine', f * 1.6, t, t + 0.9);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.8);
    o.connect(g).connect(out);
    this.noiseHit(out, t, 0.06, 'lowpass', 900, 0.7, vol * 0.4);
  }

  /** Inharmonic FM strike: an anvil ringing. */
  private clang(out: AudioNode, t: number, midi: number, vol: number): void {
    const ctx = this.ctx;
    const f = mtof(midi);
    const end = t + 2.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 2.2);
    const bp = ctx.createBiquadFilter();
    bp.type = 'highpass';
    bp.frequency.value = 300;
    for (const [r, a] of [[1, 1], [2.76, 0.5], [5.4, 0.25]] as const) {
      const car = this.osc('sine', f * r, t, end);
      const mod = this.osc('sine', f * r * 1.41, t, end);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(f * r * 0.8, t);
      mg.gain.exponentialRampToValueAtTime(f * 0.02, t + 0.6);
      mod.connect(mg).connect(car.frequency);
      const ag = ctx.createGain();
      ag.gain.value = a * 0.5;
      car.connect(ag).connect(bp);
    }
    bp.connect(g).connect(out);
  }

  private metalTick(out: AudioNode, t: number, vol: number): void {
    const ctx = this.ctx;
    const o = this.osc('square', 1650, t, t + 0.12);
    const o2 = this.osc('square', 2390, t, t + 0.12);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200;
    bp.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.1);
    o.connect(bp); o2.connect(bp);
    bp.connect(g).connect(out);
  }

  private ambience(out: AudioNode, kind: 'wind' | 'sonar' | 'sparks' | 'storm', t: number, barDur: number, bar: number): void {
    const ctx = this.ctx;
    if (kind === 'wind' || kind === 'storm') {
      if (bar % 2) return;
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      n.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 2.5;
      bp.frequency.setValueAtTime(300 + Math.random() * 200, t);
      bp.frequency.linearRampToValueAtTime(700 + Math.random() * 500, t + barDur);
      bp.frequency.linearRampToValueAtTime(320, t + barDur * 2);
      const g = ctx.createGain();
      const v = kind === 'storm' ? 0.022 : 0.013;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v, t + barDur * 0.8);
      g.gain.linearRampToValueAtTime(0.0001, t + barDur * 2.1);
      n.connect(bp).connect(g).connect(out);
      n.start(t, Math.random()); n.stop(t + barDur * 2.2);
      if (kind === 'storm' && bar % 8 === 4) this.noiseHit(out, t + barDur * 0.5, 2.5, 'lowpass', 220, 0.5, 0.12); // distant thunder
    } else if (kind === 'sonar') {
      if (bar % 4 !== 1) return;
      const o = this.osc('sine', 1180, t, t + 3);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.045, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 2.6);
      o.connect(g).connect(out);
    } else if (kind === 'sparks') {
      for (let i = 0; i < 3; i++) if (Math.random() < 0.5) this.noiseHit(out, t + Math.random() * barDur, 0.03, 'highpass', 6000, 1, 0.025);
    }
  }
}
