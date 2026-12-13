import type { WeaponCategory } from '../mech/types';

/**
 * Enemy wind-up tells. AI frames charge these weapon families before releasing them, so a heavy hit is
 * always announced (sight line, muzzle glint, rising whine). The wind-up starts while the weapon is still
 * cooling down, so the rate of fire stays the same; only the first shot of an engagement comes later.
 */
export interface TellSpec {
  /** Seconds from the first sign of the tell to the shot. */
  windup: number;
  /** The last part of the wind-up during which the aim is locked (the shot can be side-stepped). */
  commit: number;
  /** Draw a sight line from the muzzle to the aim point. */
  sight: boolean;
  /** Movement scale while winding up (the frame plants itself). */
  brace: number;
}

export const TELLS: Partial<Record<WeaponCategory, TellSpec>> = {
  sniper: { windup: 0.85, commit: 0.24, sight: true, brace: 0.25 },
  laser: { windup: 0.7, commit: 0.2, sight: true, brace: 0.45 },
  artillery: { windup: 0.5, commit: 0, sight: false, brace: 0.3 },
};

/** Melee lunge: a short crouch with a glowing blade, then a boosted rush. */
export const LUNGE = {
  windup: 0.42,
  /** Distance band (m, between hulls) the lunge starts from. */
  min: 9,
  max: 30,
  /** Forward impulse at release. */
  push: 11,
  /** Seconds before the same frame may lunge again. */
  cooldown: 4.5,
  /** The rush gives up after this long. */
  rush: 0.9,
};

/** How many frames may wind up a heavy shot or lunge at the same target at once (bosses are exempt). */
export const TOKEN_CAP = 2;
