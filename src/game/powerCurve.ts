import { computeMechStats, type MechStats } from '../mech/stats';
import { battleLoadout, defaultProfile } from '../save/storage';

/**
 * Enemies keep pace with your frame. A frame's rating compares its toughness (structure + armour) and firepower
 * with the starter frame; Expedition enemies gain structure and damage as the rating climbs, but slower than you do,
 * so every upgrade still pays off while fights stay tense.
 */
let base: { hp: number; dps: number } | null = null;

function baseline(): { hp: number; dps: number } {
  if (!base) {
    const s = computeMechStats(battleLoadout(defaultProfile()));
    base = { hp: Math.max(1, s.structure + s.armor), dps: Math.max(1, s.firepower) };
  }
  return base;
}

/** 1 = the starter frame; 2 = twice as strong overall (geometric mean of toughness and firepower). */
export function frameRating(s: MechStats): number {
  const b = baseline();
  return Math.sqrt(((s.structure + s.armor) / b.hp) * (Math.max(1, s.firepower) / b.dps));
}

/** How much tougher and harder-hitting enemies are for a frame of this rating. Bosses scale at half strength. */
export function enemyScale(rating: number, boss = false): { hp: number; dmg: number } {
  const r = Math.max(0, rating - 1);
  const k = boss ? 0.5 : 1;
  return { hp: Math.min(2.2, 1 + 0.6 * r * k), dmg: Math.min(1.6, 1 + 0.3 * r * k) };
}
