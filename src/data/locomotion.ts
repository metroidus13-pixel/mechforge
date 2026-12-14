import type { PartDef } from '../mech/types';

/**
 * Handling character per leg style. Top speed, boost speed and turn rate still come from the parts (so duel balance
 * and the garage numbers are unchanged); these shape how a frame gets there: how it digs in, stops, carries momentum
 * through a turn, lights its boosters and absorbs a landing.
 */
export interface LocoProfile {
  /** Multiplier on the build's acceleration while speeding up along the move direction. */
  accel: number;
  /** Multiplier on the build's acceleration while slowing down, reversing or cancelling sideways drift. */
  brake: number;
  /** Air control, multiplier on the base 25% of ground acceleration. */
  air: number;
  /** Boost ignition: share of the gap to boost speed added at once when the boosters light. */
  ignition: number;
  /** Hard landing: top speed multiplier while recovering, and the recovery time at a 10 m/s impact. */
  landSlow: number;
  landTime: number;
  /** Leg yaw speed multiplier (how quickly the hips swing round to a new heading). */
  turn: number;
  /** Poise: how much of a hit's force the frame shrugs off before it staggers (higher = steadier). */
  poise: number;
}

export const LOCOMOTION: Record<NonNullable<PartDef['stats']['legStyle']>, LocoProfile> = {
  // standard two-joint biped: honest all-rounder
  biped: { accel: 1.0, brake: 1.75, air: 1.0, ignition: 0.35, landSlow: 0.6, landTime: 0.26, turn: 1.0, poise: 1.0 },
  // reverse-joint runners: quick off the line, grip hard, light on landing
  reverse: { accel: 1.15, brake: 2.0, air: 1.3, ignition: 0.45, landSlow: 0.78, landTime: 0.16, turn: 1.15, poise: 0.85 },
  // spring-damper stalker legs: the most agile, soaks landings in the dampers
  stalker: { accel: 1.2, brake: 2.1, air: 1.4, ignition: 0.5, landSlow: 0.85, landTime: 0.12, turn: 1.2, poise: 0.8 },
  // tracked-foot heavy legs: slow to wind up, short controlled stops, heavy landings
  heavy: { accel: 0.85, brake: 1.4, air: 0.7, ignition: 0.25, landSlow: 0.45, landTime: 0.38, turn: 0.9, poise: 1.45 },
  // armoured columns: planted, hardest to knock about
  pillar: { accel: 0.8, brake: 1.35, air: 0.6, ignition: 0.22, landSlow: 0.45, landTime: 0.4, turn: 0.9, poise: 1.6 },
  // tripod: pivots well and grips, average take-off
  tri: { accel: 1.05, brake: 1.95, air: 1.0, ignition: 0.4, landSlow: 0.7, landTime: 0.2, turn: 1.25, poise: 1.1 },
  // humanoid Mimic frames: athletic
  mimic: { accel: 1.25, brake: 2.2, air: 1.3, ignition: 0.5, landSlow: 0.85, landTime: 0.12, turn: 1.3, poise: 0.9 },
};

export function locoProfile(style: PartDef['stats']['legStyle'] | undefined): LocoProfile {
  return LOCOMOTION[style ?? 'biped'] ?? LOCOMOTION.biped;
}
