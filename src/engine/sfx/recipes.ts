import type { Synth } from './synth';

/**
 * Sound recipes for the pre-rendered bank. Each gunshot is built like a recorded one, from layers:
 * - crack: the sharp broadband transient you hear first;
 * - body: filtered noise that gives the shot its size and character (this is what carries on small speakers);
 * - boom: a saturated low sine drop you feel;
 * - mechanism: bolts, breeches, pumps, casings;
 * - tail: the echo off the arena (the direct sound through a generated echo; mixed in more with distance at runtime).
 * Every recipe is rendered in a few variants with small random differences, so repeated shots never sound identical.
 * Levels (`peak`, `punch`) are set so each sound sits at a target loudness in the mix; the movement and hit sounds
 * use the same layering.
 */
export interface Recipe {
  variants: number;
  /** Seconds of dry (direct) sound and of echo tail to render. */
  dry: number;
  tail: number;
  /** How strongly the sound excites the echo (0..1.5). */
  wet: number;
  /** Peak level the dry sample is normalised to. */
  peak: number;
  /** dB of gain into a soft clipper before that (default 0): rounds off the transient peaks so the shot sits louder. */
  punch?: number;
  /** Random playback-rate spread at runtime (±fraction). */
  jitter: number;
  /**
   * Level each variant by its loudest 30 ms instead of its sample peak. For noise-like sounds (swishes), whose sample
   * peaks fall at random: peak-levelled, their variants would differ in loudness by 3 dB.
   */
  rms?: boolean;
  build(s: Synth): void;
}

const T = 0.002; // tiny pre-roll so the first transient isn't cut

export const RECIPES: Partial<Record<string, Recipe>> = {
  /* ───────── weapons ───────── */

  // HMG: tight, punchy and fast; a dry mid "chop" with a short low push and a tick from the action
  machinegun: {
    variants: 6, dry: 0.22, tail: 1.1, wet: 0.45, peak: 0.51, punch: 3, jitter: 0.035,
    build(s) {
      s.crack(T, 1, s.v(2600), 0.005, 3);
      s.noiseBurst(T, s.v(0.022), 0.55, { filter: 'bandpass', f0: s.v(2900, 0.12), q: 0.8, attack: 0.0004, drive: 2.5 });
      s.noiseBurst(T, s.v(0.045), 0.8, { filter: 'bandpass', f0: s.v(1150, 0.12), q: 1.1, attack: 0.0006, drive: 2.5 });
      s.noiseBurst(T, s.v(0.07), 0.45, { color: 'pink', filter: 'lowpass', f0: 2400, f1: 600, q: 0.7, attack: 0.0008 });
      s.thump(T, s.v(0.06), s.v(170), 62, 0.55, 3);
      s.click(T + s.v(0.011), s.v(3400), 0.12, s.v(4100));
    },
  },

  // autocannon: a heavy, round blast with a deep push, then the breech cycling and a casing ringing on the deck
  autocannon: {
    variants: 5, dry: 0.55, tail: 1.8, wet: 0.7, peak: 0.68, punch: 4, jitter: 0.03,
    build(s) {
      s.crack(T, 1, s.v(1500), 0.006, 3);
      s.noiseBurst(T, s.v(0.11), 0.95, { color: 'pink', filter: 'lowpass', f0: s.v(2200), f1: 500, q: 0.8, attack: 0.0008, drive: 3 });
      s.noiseBurst(T, s.v(0.04), 0.75, { filter: 'bandpass', f0: s.v(2200), q: 0.8, attack: 0.0004, drive: 2.5 });
      s.noiseBurst(T, s.v(0.085), 0.8, { filter: 'bandpass', f0: s.v(520), q: 1.1, attack: 0.001, drive: 2 });
      s.thump(T, s.v(0.2), s.v(115), 36, 0.7, 4.5);
      s.thump(T, s.v(0.07), s.v(280), 120, 0.55, 3); // punch: the low end that still reads on small speakers
      const breech = T + s.v(0.085, 0.12);
      s.click(breech, s.v(1800), 0.2, s.v(620));
      s.ring(breech + 0.03, s.v(1650), [1, 1.76, 2.92], 0.07, 0.08);
      s.ring(T + s.v(0.32, 0.15), s.v(3900, 0.1), [1, 1.51, 2.63, 3.9], 0.09, 0.05);
    },
  },

  // shotgun: a wide, heavy blast with a long low tail, then the pump racking
  shotgun: {
    variants: 4, dry: 0.75, tail: 2.0, wet: 0.75, peak: 0.855, punch: 4.0, jitter: 0.025,
    build(s) {
      s.crack(T, 1, s.v(1300), 0.009, 3.5);
      s.noiseBurst(T, s.v(0.19), 1, { color: 'pink', filter: 'lowpass', f0: s.v(3200), f1: 420, q: 0.6, attack: 0.001, drive: 3.5 });
      s.noiseBurst(T, s.v(0.05), 0.8, { filter: 'bandpass', f0: s.v(1800), q: 0.8, attack: 0.0004, drive: 2.5 });
      s.noiseBurst(T, s.v(0.1), 0.85, { filter: 'bandpass', f0: s.v(800), q: 0.9, attack: 0.001, drive: 2 });
      s.thump(T, s.v(0.28), s.v(95), 30, 0.75, 5);
      s.thump(T, s.v(0.09), s.v(240), 100, 0.6, 3);
      const pump = T + s.v(0.36, 0.1);
      s.noiseBurst(pump, 0.07, 0.12, { filter: 'bandpass', f0: 1600, f1: 3200, q: 1.5, attack: 0.01 });
      s.click(pump + 0.075, s.v(2100), 0.22, s.v(880));
      s.click(pump + s.v(0.17), s.v(2500), 0.26, s.v(1040));
    },
  },

  // LR-90 Longbow: a supersonic crack, a deep cannon drop and a rail whine, with a long rolling echo
  sniper: {
    variants: 4, dry: 1.0, tail: 3.0, wet: 1.2, peak: 0.707, punch: 6.0, jitter: 0.02,
    build(s) {
      // N-wave crack: a very short, very bright snap
      s.crack(T, 1, 3500, 0.0025, 5);
      s.crack(T + 0.0008, 0.7, 1200, 0.008, 3);
      s.noiseBurst(T, s.v(0.045), 0.8, { filter: 'bandpass', f0: s.v(2500), q: 0.8, attack: 0.0004, drive: 3 });
      s.noiseBurst(T, s.v(0.09), 0.9, { filter: 'bandpass', f0: s.v(1300), q: 0.9, attack: 0.0006, drive: 3 });
      s.noiseBurst(T, s.v(0.3), 0.7, { color: 'pink', filter: 'lowpass', f0: 1800, f1: 260, q: 0.7, attack: 0.001, drive: 2.5 });
      s.thump(T, s.v(0.45), s.v(78), 26, 0.8, 6);
      s.thump(T, s.v(0.08), s.v(300), 130, 0.55, 3);
      // rail capacitor whine falling away
      s.osc('sawtooth', T, s.v(0.55), s.v(3300), 900, 0.05, { attack: 0.004, fm: { ratio: 0.5, i0: 0.3, i1: 0.05 } });
      s.osc('sine', T, 0.6, s.v(6200), 4200, 0.025, { attack: 0.004 });
      // bolt cycling
      const bolt = T + s.v(0.62, 0.08);
      s.click(bolt, 1500, 0.16, s.v(1180));
      s.click(bolt + s.v(0.13), 2300, 0.2, s.v(1420));
    },
  },

  // AR-22 Vanguard: a sharp rifle crack with a fuller body than the HMG, a solid low push and the bolt carrier cycling
  assaultRifle: {
    variants: 6, dry: 0.3, tail: 1.4, wet: 0.55, peak: 0.467, punch: 3.5, jitter: 0.03,
    build(s) {
      s.crack(T, 1, s.v(3000), 0.004, 3.5);
      s.noiseBurst(T, s.v(0.03), 0.6, { filter: 'bandpass', f0: s.v(3400, 0.1), q: 0.9, attack: 0.0004, drive: 2.5 });
      s.noiseBurst(T, s.v(0.06), 0.85, { filter: 'bandpass', f0: s.v(1300, 0.1), q: 1.0, attack: 0.0006, drive: 2.8 });
      s.noiseBurst(T, s.v(0.1), 0.5, { color: 'pink', filter: 'lowpass', f0: 2800, f1: 500, q: 0.7, attack: 0.0008 });
      s.thump(T, s.v(0.09), s.v(150), 55, 0.62, 3.5);
      s.thump(T, s.v(0.04), s.v(330), 160, 0.35, 2.5);
      const bolt = T + s.v(0.022, 0.15);
      s.click(bolt, s.v(2600), 0.16, s.v(1900));
      s.click(bolt + s.v(0.03, 0.2), s.v(3600), 0.1);
    },
  },

  // MP-9 Wasp: a light, snappy pistol-calibre bark, high and short, with a fast-cycling action
  smg: {
    variants: 6, dry: 0.16, tail: 0.9, wet: 0.35, peak: 0.604, punch: 2.5, jitter: 0.045,
    build(s) {
      s.crack(T, 0.9, s.v(3600), 0.003, 3);
      s.noiseBurst(T, s.v(0.018), 0.6, { filter: 'bandpass', f0: s.v(3800, 0.12), q: 1, attack: 0.0003, drive: 2.2 });
      s.noiseBurst(T, s.v(0.035), 0.7, { filter: 'bandpass', f0: s.v(1900, 0.12), q: 1.2, attack: 0.0005, drive: 2.2 });
      s.thump(T, s.v(0.04), s.v(230), 110, 0.35, 2.5);
      s.click(T + s.v(0.012), s.v(4200), 0.1, s.v(5200));
    },
  },

  // energy rifles: a bright plasma snap that drops in pitch, a sizzle and a short sub kick
  energyRifle: {
    variants: 6, dry: 0.32, tail: 1.2, wet: 0.45, peak: 0.5, punch: 2, jitter: 0.04,
    build(s) {
      s.crack(T, 0.55, 4000, 0.003, 2);
      s.osc('sine', T, s.v(0.14), s.v(1250), s.v(290), 0.45, { attack: 0.001, fm: { ratio: s.v(1.5, 0.05), i0: 2.2, i1: 0.2 }, glide: 0.09 });
      s.osc('square', T, s.v(0.07), s.v(2400), 700, 0.06, { attack: 0.001 });
      s.osc('sine', T, s.v(0.09), s.v(230), 80, 0.45, { attack: 0.0015, drive: 2.5 });
      s.noiseBurst(T, s.v(0.09), 0.22, { filter: 'bandpass', f0: s.v(6500), f1: 2500, q: 1.6, attack: 0.0006 });
    },
  },

  // Sunspear: a crackling, buzzing beam discharge with a heavy low hit and a hot tail
  laser: {
    variants: 4, dry: 0.75, tail: 2.2, wet: 0.8, peak: 0.562, punch: 2.0, jitter: 0.03,
    build(s) {
      s.crack(T, 0.9, 2500, 0.005, 4);
      for (const det of [-14, 0, 11]) s.osc('sawtooth', T, s.v(0.42), s.v(190), 95, 0.17, { attack: 0.004, hold: 0.05, detune: det, drive: 2 });
      s.noiseBurst(T, s.v(0.45), 0.5, { filter: 'bandpass', f0: 4200, f1: 900, q: 2.2, attack: 0.003, hold: 0.04, drive: 2 });
      s.noiseBurst(T, s.v(0.25), 0.3, { filter: 'highpass', f0: 7000, q: 0.7, attack: 0.002 });
      s.thump(T, s.v(0.25), s.v(70), 28, 0.45, 4);
      s.osc('sine', T, 0.5, s.v(1900), 420, 0.08, { attack: 0.003, fm: { ratio: 2.01, i0: 1.5, i1: 0.1 } });
      s.crackle(T + 0.02, 0.35, 14, 3500, 3, 0.18);
    },
  },

  // missile pod: an ejection pop, then the motor catching with a rushing hiss that pulls away
  missile: {
    variants: 5, dry: 0.75, tail: 1.6, wet: 0.5, peak: 0.28, jitter: 0.05,
    build(s) {
      s.noiseBurst(T, 0.03, 0.8, { filter: 'lowpass', f0: 1800, q: 0.8, attack: 0.0006, drive: 2.5 });
      s.thump(T, 0.08, s.v(150), 60, 0.5, 2.5);
      const ign = T + s.v(0.035, 0.2);
      s.crack(ign, 0.35, 2500, 0.004, 2);
      s.noiseBurst(ign, s.v(0.55), 0.55, { filter: 'bandpass', f0: s.v(1300), f1: s.v(3800), sweep: 0.12, q: 1.2, attack: 0.02, hold: 0.06 });
      s.noiseBurst(ign, s.v(0.5), 0.3, { color: 'pink', filter: 'lowpass', f0: 900, f1: 300, q: 0.7, attack: 0.015 });
      s.crackle(ign + 0.01, 0.35, 10, 2200, 2.5, 0.12);
    },
  },

  // rockets: a harder, dirtier launch than the missiles, with a short roar
  rocket: {
    variants: 5, dry: 0.6, tail: 1.6, wet: 0.55, peak: 0.384, punch: 2.0, jitter: 0.05,
    build(s) {
      s.crack(T, 0.6, 1600, 0.006, 3);
      s.noiseBurst(T, s.v(0.07), 0.8, { color: 'pink', filter: 'lowpass', f0: 2600, f1: 500, q: 0.8, attack: 0.0008, drive: 3 });
      s.thump(T, s.v(0.12), s.v(130), 45, 0.75, 3.5);
      s.noiseBurst(T + 0.015, s.v(0.38), 0.45, { filter: 'bandpass', f0: s.v(800), f1: s.v(2200), sweep: 0.1, q: 1.1, attack: 0.01, hold: 0.04, drive: 2 });
      s.crackle(T + 0.02, 0.3, 12, 1800, 2.5, 0.16);
    },
  },

  // HA-155 Quake: a huge muzzle blast with a pressure push, a rolling roar and a long canyon echo
  artillery: {
    variants: 3, dry: 1.4, tail: 4.0, wet: 1.4, peak: 0.648, punch: 4.0, jitter: 0.02,
    build(s) {
      s.crack(T, 1, 1200, 0.012, 4);
      s.noiseBurst(T, s.v(0.5), 1, { color: 'pink', filter: 'lowpass', f0: s.v(2200), f1: 180, q: 0.7, attack: 0.0015, drive: 4 });
      s.noiseBurst(T, s.v(0.07), 0.75, { filter: 'bandpass', f0: s.v(1600), q: 0.8, attack: 0.0005, drive: 3 });
      s.noiseBurst(T, s.v(0.16), 0.7, { filter: 'bandpass', f0: s.v(600), q: 0.9, attack: 0.001, drive: 2 });
      s.noiseBurst(T, s.v(0.35), 0.5, { color: 'brown', filter: 'lowpass', f0: 220, q: 0.6, attack: 0.002, drive: 2 });
      s.thump(T, s.v(0.85), s.v(62), 20, 0.95, 7);
      s.thump(T, s.v(0.12), s.v(220), 90, 0.6, 3);
      s.noiseBurst(T + 0.05, s.v(0.9), 0.3, { color: 'pink', filter: 'bandpass', f0: 380, f1: 150, q: 0.8, attack: 0.08 });
      // breech: a heavy block sliding home
      const breech = T + s.v(0.75, 0.08);
      s.noiseBurst(breech, 0.09, 0.1, { filter: 'bandpass', f0: 900, f1: 500, q: 1.3, attack: 0.01 });
      s.click(breech + 0.1, s.v(900), 0.28, s.v(310));
      s.ring(breech + 0.1, s.v(740), [1, 1.93, 3.11], 0.22, 0.07);
    },
  },

  // blade swing: a weighted whoosh past the hull, with a ringing edge
  melee: {
    variants: 5, dry: 0.6, tail: 1.2, wet: 0.3, peak: 0.54, jitter: 0.06,
    build(s) {
      const d = s.v(0.34, 0.1);
      s.noiseBurst(T, d * 0.55, 0.85, { color: 'pink', filter: 'bandpass', f0: s.v(500), f1: s.v(2600), sweep: d * 0.5, q: 1.2, attack: d * 0.45 });
      s.noiseBurst(T + d * 0.5, d * 0.5, 0.7, { color: 'pink', filter: 'bandpass', f0: 2600, f1: 700, q: 1.1, attack: 0.01 });
      s.osc('sine', T, d, s.v(90), 55, 0.12, { attack: d * 0.4, drive: 2 });
      s.ring(T + 0.01, s.v(2150, 0.06), [1, 1.58, 2.61, 3.73], 0.5, 0.06);
    },
  },

  // Hand-held blades. Each swish peaks a fixed time into the sample (0.11 / 0.17 / 0.07 s, SWISH_PEAK in WeaponSystem):
  // it is started early so that moment lands with the strike.

  // a light blade's cut (katana, daggers): a fast swish that sweeps up as the edge passes and drops away behind it, a
  // thin shimmer off the edge and the arm servo spinning up under it
  slashLight: {
    variants: 6, dry: 0.42, tail: 1.0, wet: 0.25, peak: 0.399, punch: 2.0, jitter: 0.06, rms: true,
    build(s) {
      const pk = 0.11;
      s.noiseBurst(T, 0.03, 0.8, { color: 'pink', filter: 'bandpass', f0: s.v(700), f1: s.v(3800), sweep: pk, q: 1.4, attack: pk - T });
      s.noiseBurst(T + pk - 0.015, s.v(0.13), 0.75, { color: 'pink', filter: 'bandpass', f0: s.v(3600), f1: s.v(900), sweep: 0.14, q: 1.2, attack: 0.012 });
      // edge shimmer: soft partials, no strike (a struck ring's click would set the sample's peak at random)
      const sh = s.v(3200, 0.05);
      for (const [k, r] of [[1, 0.05], [1.34, 0.032], [1.87, 0.022]]) s.osc('sine', T + pk - 0.03, 0.2, sh * k, sh * k * 0.985, r, { attack: 0.025 });
      s.osc('sawtooth', T, pk + 0.06, s.v(170), s.v(320), 0.035, { attack: pk * 0.8 });
    },
  },

  // a heavy blade's cut (longsword, greatblade, swords): a deep, weighted whoosh with the air pushed ahead of it, the
  // shoulder actuators straining and the long edge ringing faintly
  slashHeavy: {
    variants: 5, dry: 0.6, tail: 1.3, wet: 0.3, peak: 0.758, punch: 1.5, jitter: 0.05, rms: true,
    build(s) {
      const pk = 0.17;
      s.noiseBurst(T, 0.05, 0.9, { color: 'pink', filter: 'bandpass', f0: s.v(260), f1: s.v(1500), sweep: pk, q: 1.1, attack: pk - T });
      s.noiseBurst(T + pk - 0.02, s.v(0.22), 0.85, { color: 'pink', filter: 'bandpass', f0: s.v(1400), f1: s.v(320), sweep: 0.24, q: 1.0, attack: 0.02 });
      s.osc('sine', T + pk * 0.4, s.v(0.18), s.v(75), 48, 0.35, { attack: pk * 0.6, drive: 2.5 });
      s.ring(T + pk - 0.03, s.v(1850, 0.05), [1, 1.42, 2.13, 2.97], 0.35, 0.05);
      s.osc('sawtooth', T, pk + 0.1, s.v(95), s.v(165), 0.04, { attack: pk * 0.7, fm: { ratio: 0.5, i0: 0.15, i1: 0.05 } });
    },
  },

  // a thrust (spear, dagger stab): a short, sharp "fwip" as the point drives forward, the ram's hiss and its stop
  thrust: {
    variants: 5, dry: 0.32, tail: 0.9, wet: 0.22, peak: 0.611, jitter: 0.06, rms: true,
    build(s) {
      const pk = 0.07;
      s.noiseBurst(T, 0.02, 0.85, { color: 'pink', filter: 'bandpass', f0: s.v(900), f1: s.v(3400), sweep: pk, q: 1.6, attack: pk - T });
      s.noiseBurst(T + pk - 0.01, s.v(0.08), 0.6, { color: 'pink', filter: 'bandpass', f0: s.v(3000), f1: s.v(1100), sweep: 0.09, q: 1.3, attack: 0.008 });
      s.noiseBurst(T, pk, 0.12, { filter: 'highpass', f0: 5000, attack: pk * 0.8 });
      s.click(T + pk + s.v(0.012), s.v(1300), 0.2, s.v(700));
      s.thump(T + pk, s.v(0.07), s.v(160), 70, 0.3, 2.5);
    },
  },

  // a blade biting into armour: a bright strike, the edge shearing through plate, a heavy ringing clang, the edge
  // singing and the knock through the frame
  bladeHit: {
    variants: 6, dry: 0.75, tail: 1.6, wet: 0.6, peak: 0.637, punch: 4.0, jitter: 0.05,
    build(s) {
      s.crack(T, 1, s.v(2200), 0.005, 3.5);
      s.noiseBurst(T, s.v(0.14), 0.6, { filter: 'bandpass', f0: s.v(4200), f1: s.v(2400), q: 1.6, attack: 0.001, hold: 0.03, drive: 3 });
      s.noiseBurst(T, s.v(0.06), 0.7, { filter: 'bandpass', f0: s.v(1500), q: 1.1, attack: 0.0006, drive: 2.5 });
      s.ring(T, s.v(780, 0.12), [1, 2.18, 3.47, 5.11, 6.9], s.v(0.45, 0.2), 0.28);
      s.ring(T + 0.004, s.v(3100, 0.06), [1, 1.31, 1.79], 0.5, 0.06);
      s.thump(T, s.v(0.22), s.v(130), 42, 0.7, 4);
      s.crackle(T + 0.01, 0.25, 7, 5200, 3, 0.12);
    },
  },

  /* ───────── impacts ───────── */

  // rounds striking armour: a hard tick, a clang with inharmonic partials, sometimes a ricochet whine
  impactMetal: {
    variants: 8, dry: 0.45, tail: 1.0, wet: 0.3, peak: 0.387, punch: 2.0, jitter: 0.07,
    build(s) {
      s.crack(T, 0.8, 2500, 0.003, 3);
      s.ring(T, s.v(1350, 0.3), [1, 2.32, 4.25, 6.63], s.v(0.11, 0.3), 0.22);
      s.noiseBurst(T, 0.03, 0.3, { filter: 'bandpass', f0: s.v(3800), q: 1.5, attack: 0.0005 });
      if (s.rnd() < 0.4) s.osc('sine', T + 0.02, s.v(0.22), s.v(3800), s.v(1700), 0.05, { attack: 0.01 });
    },
  },

  // rounds striking the ground: a dull thud and crumbling grit
  impactGround: {
    variants: 6, dry: 0.4, tail: 0.9, wet: 0.25, peak: 0.371, punch: 2.0, jitter: 0.08,
    build(s) {
      s.noiseBurst(T, s.v(0.06), 0.7, { color: 'pink', filter: 'lowpass', f0: s.v(1600), f1: 400, q: 0.8, attack: 0.0008, drive: 2 });
      s.thump(T, 0.07, s.v(110), 50, 0.3, 2);
      s.crackle(T + 0.01, s.v(0.22), 9, 2600, 2, 0.12);
    },
  },

  // bolts splashing on a surface: a plasma pop and a sizzle that cools
  impactEnergy: {
    variants: 6, dry: 0.45, tail: 1.0, wet: 0.3, peak: 0.341, punch: 1.0, jitter: 0.06,
    build(s) {
      s.crack(T, 0.55, 3500, 0.003, 2);
      s.osc('sine', T, s.v(0.09), s.v(700), s.v(1900), 0.25, { attack: 0.001, fm: { ratio: 2.4, i0: 1.6, i1: 0.1 } });
      s.noiseBurst(T, s.v(0.28), 0.25, { filter: 'bandpass', f0: s.v(5200), f1: 2200, q: 1.8, attack: 0.002 });
      s.crackle(T + 0.01, 0.25, 8, 6000, 3, 0.1);
    },
  },

  /* ───────── explosions ───────── */

  explosionSmall: {
    variants: 4, dry: 1.3, tail: 2.6, wet: 1.0, peak: 0.661, punch: 3.0, jitter: 0.05,
    build(s) {
      s.crack(T, 1, 1100, 0.01, 4);
      s.noiseBurst(T, s.v(0.45), 1, { color: 'pink', filter: 'lowpass', f0: s.v(2600), f1: 220, q: 0.7, attack: 0.0015, drive: 4 });
      s.thump(T, s.v(0.4), s.v(85), 26, 0.85, 5);
      s.noiseBurst(T, s.v(0.14), 0.7, { filter: 'bandpass', f0: s.v(900), q: 0.8, attack: 0.001, drive: 3 });
      s.noiseBurst(T + 0.03, s.v(0.7), 0.3, { color: 'brown', filter: 'lowpass', f0: 400, q: 0.6, attack: 0.05, drive: 1.5 });
      s.crackle(T + 0.05, s.v(0.9), 26, 2200, 2, 0.2);
    },
  },

  explosionLarge: {
    variants: 3, dry: 2.4, tail: 4.0, wet: 1.3, peak: 0.773, punch: 3.0, jitter: 0.04,
    build(s) {
      s.crack(T, 1, 900, 0.014, 5);
      s.noiseBurst(T, s.v(0.85), 1, { color: 'pink', filter: 'lowpass', f0: s.v(2200), f1: 140, q: 0.7, attack: 0.002, drive: 5 });
      s.thump(T, s.v(0.9), s.v(58), 18, 1.0, 8);
      s.noiseBurst(T, s.v(0.2), 0.7, { filter: 'bandpass', f0: s.v(750), q: 0.8, attack: 0.001, drive: 3 });
      // the fireball rolling on after the blast
      s.noiseBurst(T + 0.06, s.v(1.4), 0.55, { color: 'brown', filter: 'lowpass', f0: 520, f1: 160, q: 0.6, attack: 0.15, drive: 2 });
      s.noiseBurst(T + 0.1, s.v(1.1), 0.2, { color: 'pink', filter: 'bandpass', f0: 1400, f1: 500, q: 0.8, attack: 0.1 });
      s.crackle(T + 0.08, s.v(1.6), 44, 2000, 2, 0.24);
    },
  },

  // a frame coming apart: the blast, metal tearing and groaning, debris clanging down
  mechDeath: {
    variants: 2, dry: 3.2, tail: 4.5, wet: 1.2, peak: 0.764, punch: 3.0, jitter: 0.03,
    build(s) {
      s.crack(T, 1, 900, 0.014, 5);
      s.noiseBurst(T, s.v(0.9), 1, { color: 'pink', filter: 'lowpass', f0: 2400, f1: 150, q: 0.7, attack: 0.002, drive: 5 });
      s.thump(T, 1.0, s.v(54), 16, 1.05, 8);
      s.noiseBurst(T + 0.05, 1.8, 0.5, { color: 'brown', filter: 'lowpass', f0: 480, f1: 140, q: 0.6, attack: 0.2, drive: 2 });
      // tearing metal: detuned saws through a moving resonance
      s.osc('sawtooth', T + 0.12, s.v(1.1), s.v(96), 41, 0.09, { attack: 0.08, hold: 0.1, drive: 2.5, fm: { ratio: 0.51, i0: 0.4, i1: 0.1 } });
      s.noiseBurst(T + 0.15, 0.9, 0.18, { filter: 'bandpass', f0: 1800, f1: 450, q: 6, attack: 0.1, hold: 0.1 });
      // debris clanging down
      for (let i = 0; i < 7; i++) s.ring(T + 0.35 + s.r(0, 1.9), s.r(450, 1900), [1, 2.32, 4.25], s.r(0.08, 0.25), s.r(0.03, 0.09));
      s.crackle(T + 0.1, 2.4, 60, 1800, 2, 0.2);
    },
  },

  /* ───────── the mech itself ───────── */

  // a light foot coming down: a soft thud, gravel, the ankle joint clanking and a short servo
  step: {
    variants: 8, dry: 0.35, tail: 0.6, wet: 0.12, peak: 0.365, punch: 2.0, jitter: 0.06,
    build(s) {
      s.thump(T, s.v(0.12), s.v(85), 40, 0.55, 3);
      s.noiseBurst(T, s.v(0.07), 0.8, { color: 'pink', filter: 'lowpass', f0: s.v(900), f1: 250, q: 0.7, attack: 0.001, drive: 2 });
      s.crackle(T + 0.005, s.v(0.12), 6, 1800, 2, 0.12);
      s.ring(T + s.v(0.012, 0.3), s.v(620, 0.15), [1, 2.4, 3.9], 0.05, 0.12);
      s.click(T + s.v(0.01, 0.3), s.v(1500), 0.25);
      s.osc('triangle', T + s.v(0.03), s.v(0.12), s.v(220), s.v(180), 0.04, { attack: 0.03 });
    },
  },

  // a heavy frame's foot: a deep impact, the ground giving, the leg ringing and the hydraulics venting
  heavyStep: {
    variants: 8, dry: 0.6, tail: 1.0, wet: 0.25, peak: 0.464, punch: 3.0, jitter: 0.05,
    build(s) {
      s.thump(T, s.v(0.22), s.v(62), 24, 0.75, 4);
      s.thump(T, s.v(0.06), s.v(180), 80, 0.55, 2);
      s.noiseBurst(T, s.v(0.14), 0.8, { color: 'pink', filter: 'lowpass', f0: s.v(700), f1: 180, q: 0.7, attack: 0.001, drive: 2.5 });
      s.crackle(T + 0.01, s.v(0.3), 12, 1400, 2, 0.15);
      s.ring(T + s.v(0.015, 0.3), s.v(380, 0.15), [1, 2.32, 3.7, 5.1], 0.12, 0.09);
      s.noiseBurst(T + 0.04, s.v(0.18), 0.06, { filter: 'bandpass', f0: s.v(5000), q: 1, attack: 0.03 });
    },
  },

  // coming down from a jump: a slam, debris, the suspension hissing and a hydraulic thunk as it catches
  land: {
    variants: 4, dry: 0.9, tail: 1.6, wet: 0.5, peak: 0.572, punch: 3.0, jitter: 0.05,
    build(s) {
      s.thump(T, s.v(0.35), s.v(70), 22, 0.8, 5);
      s.thump(T, 0.08, s.v(200), 80, 0.7, 3);
      s.noiseBurst(T, s.v(0.25), 0.9, { color: 'pink', filter: 'lowpass', f0: s.v(1400), f1: 160, q: 0.7, attack: 0.001, drive: 3 });
      s.crackle(T + 0.01, s.v(0.6), 26, 1600, 2, 0.2);
      s.ring(T + 0.01, s.v(300, 0.1), [1, 2.12, 3.4, 4.9], 0.25, 0.1);
      s.noiseBurst(T + 0.06, s.v(0.3), 0.12, { filter: 'bandpass', f0: s.v(4200), f1: 2500, q: 0.9, attack: 0.04 });
      s.click(T + s.v(0.12), 900, 0.2, 260);
    },
  },

  // jump jets: an ignition pop and a rising roar with flame crackle
  jump: {
    variants: 4, dry: 0.8, tail: 1.4, wet: 0.4, peak: 0.242, punch: 1.0, jitter: 0.05,
    build(s) {
      s.noiseBurst(T, 0.04, 0.6, { filter: 'lowpass', f0: 2500, q: 0.7, attack: 0.0008, drive: 2.5 });
      s.thump(T, 0.12, s.v(110), 45, 0.5, 2.5);
      s.noiseBurst(T, s.v(0.55), 0.7, { color: 'pink', filter: 'bandpass', f0: s.v(500), f1: s.v(1600), sweep: 0.25, q: 0.8, attack: 0.03, hold: 0.1, drive: 2 });
      s.noiseBurst(T, s.v(0.45), 0.25, { filter: 'highpass', f0: 3500, q: 0.7, attack: 0.02, hold: 0.08 });
      s.crackle(T + 0.02, 0.4, 10, 1200, 2, 0.1);
    },
  },

  // a sideways boost: a hard blast of the thrusters that falls away
  dash: {
    variants: 4, dry: 0.6, tail: 1.2, wet: 0.35, peak: 0.323, punch: 1.0, jitter: 0.05,
    build(s) {
      s.noiseBurst(T, 0.03, 0.6, { filter: 'lowpass', f0: 3000, q: 0.7, attack: 0.0008, drive: 2 });
      s.noiseBurst(T, s.v(0.32), 0.8, { color: 'pink', filter: 'bandpass', f0: s.v(1800), f1: s.v(500), q: 0.9, attack: 0.01, hold: 0.05, drive: 2 });
      s.noiseBurst(T, s.v(0.25), 0.3, { filter: 'bandpass', f0: 3000, f1: 900, q: 1.5, attack: 0.02 });
      s.thump(T, 0.1, s.v(120), 50, 0.45, 2.5);
    },
  },

  // boost lighting up: a soft "fwoomp" spooling into the roar (the sustained roar itself is the live boost loop)
  boostIgnite: {
    variants: 3, dry: 0.7, tail: 1.2, wet: 0.35, peak: 0.163, punch: 1.0, jitter: 0.05,
    build(s) {
      s.noiseBurst(T, 0.05, 0.5, { filter: 'lowpass', f0: 1800, q: 0.7, attack: 0.001, drive: 2.5 });
      s.osc('sine', T, 0.25, s.v(70), s.v(150), 0.4, { attack: 0.01, drive: 2 });
      s.noiseBurst(T + 0.01, s.v(0.5), 0.6, { color: 'pink', filter: 'lowpass', f0: 300, f1: s.v(1600), sweep: 0.2, q: 0.9, attack: 0.08, hold: 0.1, drive: 2 });
      s.noiseBurst(T + 0.02, s.v(0.4), 0.15, { filter: 'highpass', f0: 4000, q: 0.7, attack: 0.06 });
    },
  },

  /* ───────── taking hits (heard from inside your own frame) ───────── */

  // a round getting through to bare structure: a crunch, a deep knock through the frame and a creak
  hullHit: {
    variants: 5, dry: 0.6, tail: 1.0, wet: 0.2, peak: 0.722, punch: 3.0, jitter: 0.06,
    build(s) {
      s.crack(T, 0.6, 1500, 0.004, 3);
      s.thump(T, s.v(0.2), s.v(95), 35, 0.65, 4);
      s.noiseBurst(T, s.v(0.09), 1, { color: 'pink', filter: 'bandpass', f0: s.v(900), q: 0.9, attack: 0.0008, drive: 3 });
      s.osc('sawtooth', T + 0.03, s.v(0.18), s.v(140), s.v(90), 0.09, { attack: 0.02, drive: 2 });
      s.ring(T, s.v(240), [1, 2.7, 4.4], 0.18, 0.14);
      s.crackle(T + 0.01, 0.2, 6, 2500, 2, 0.1);
    },
  },

  // a round glancing off your armour: a bright strike and a ringing plate
  armorHit: {
    variants: 6, dry: 0.5, tail: 0.9, wet: 0.2, peak: 0.544, punch: 2.0, jitter: 0.06,
    build(s) {
      s.crack(T, 0.8, 2200, 0.003, 3);
      s.ring(T, s.v(520, 0.12), [1, 2.32, 4.25, 6.63], s.v(0.2), 0.3);
      s.thump(T, 0.08, s.v(160), 70, 0.4, 2);
      s.noiseBurst(T, 0.03, 0.35, { filter: 'bandpass', f0: s.v(3000), q: 1.2, attack: 0.0005 });
    },
  },

  // plating giving way: a crack, tearing metal and fragments clattering off
  armorBreak: {
    variants: 3, dry: 0.9, tail: 1.4, wet: 0.4, peak: 0.565, punch: 3.0, jitter: 0.05,
    build(s) {
      s.crack(T, 1, 1200, 0.008, 4);
      s.thump(T, 0.15, s.v(110), 45, 0.6, 3);
      s.noiseBurst(T, s.v(0.3), 0.7, { filter: 'bandpass', f0: s.v(1800), f1: 400, q: 1.2, attack: 0.001, drive: 3 });
      s.osc('sawtooth', T, s.v(0.25), s.v(420), 120, 0.1, { drive: 2 });
      s.noiseBurst(T + 0.02, s.v(0.35), 0.2, { filter: 'bandpass', f0: 2600, f1: 900, q: 5, attack: 0.02 });
      for (let i = 0; i < 5; i++) s.ring(T + 0.05 + s.r(0, 0.5), s.r(900, 2600), [1, 2.32, 4.25], s.r(0.05, 0.12), s.r(0.03, 0.07));
    },
  },

  // knocked off balance: the frame groaning under the load and the hydraulics venting
  stagger: {
    variants: 3, dry: 0.7, tail: 1.2, wet: 0.3, peak: 0.454, punch: 2.0, jitter: 0.05,
    build(s) {
      s.thump(T, 0.25, s.v(120), 40, 0.5, 3);
      s.osc('sawtooth', T, s.v(0.35), s.v(160), 55, 0.25, { attack: 0.01, drive: 2.5, fm: { ratio: 0.5, i0: 0.3, i1: 0.05 } });
      s.noiseBurst(T, s.v(0.25), 0.5, { color: 'pink', filter: 'lowpass', f0: 900, f1: 250, q: 0.7, attack: 0.002, drive: 2 });
      s.noiseBurst(T + 0.08, s.v(0.3), 0.15, { filter: 'bandpass', f0: s.v(4500), q: 0.8, attack: 0.04 });
      s.click(T + s.v(0.2), 800, 0.2, 300);
    },
  },

  /* ───────── handling ───────── */

  // magazine out: latch, slide, the old mag dropping
  reload: {
    variants: 3, dry: 0.4, tail: 0.6, wet: 0.15, peak: 0.4, jitter: 0.04,
    build(s) {
      s.click(T, 2600, 0.5, s.v(3100));
      s.noiseBurst(T + 0.04, 0.09, 0.22, { filter: 'bandpass', f0: 1500, f1: 3400, q: 1.6, attack: 0.03 });
      s.click(T + s.v(0.16), 1200, 0.45, s.v(640));
      s.thump(T + 0.16, 0.06, 140, 70, 0.2, 2);
    },
  },

  // magazine seated and the action chambered: "ka-chak"
  reloadDone: {
    variants: 3, dry: 0.35, tail: 0.6, wet: 0.15, peak: 0.45, jitter: 0.04,
    build(s) {
      s.click(T, 1800, 0.55, s.v(900));
      s.thump(T, 0.05, 160, 80, 0.22, 2);
      s.noiseBurst(T + 0.05, 0.05, 0.16, { filter: 'bandpass', f0: 2200, f1: 3800, q: 1.4, attack: 0.02 });
      s.click(T + s.v(0.11), 3000, 0.6, s.v(2300));
    },
  },

  // dry fire: a hollow trigger click
  empty: {
    variants: 2, dry: 0.12, tail: 0.3, wet: 0.05, peak: 0.3, jitter: 0.05,
    build(s) {
      s.click(T, 3200, 0.6, s.v(4600));
      s.noiseBurst(T, 0.02, 0.15, { filter: 'bandpass', f0: 900, q: 2, attack: 0.0005 });
    },
  },
};
