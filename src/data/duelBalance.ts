import type { PartDef } from '../mech/types';

/**
 * 1v1 duel balance (mete's request): in duels every part is a sidegrade, not an upgrade.
 * Expedition numbers live in parts.ts; these overrides apply only while duel rules are on
 * (duel lobby, duel builder, duel battles). Both pilots run the same table, so a duel stays fair.
 *
 * Style per family: Halvard = all-round, Orrin = light and fast, Kessler = heavy and tough,
 * Seraph = sensors, cooling and energy, Vertex = a mid-weight blend (no longer best at everything).
 */
type Override = Partial<Pick<PartDef, 'weight' | 'structure' | 'energyDraw'>> & { stats?: PartDef['stats']; duelNote?: string };

export const DUEL_PARTS: Record<string, Override> = {
  // heads: lock time, grouping and toughness trade against each other
  head_vx1: { structure: 75, stats: { sensorRange: 280, lockTime: 1.3, accuracy: 0.95 }, duelNote: 'All-round' },
  head_cyclops: { structure: 50, stats: { sensorRange: 320, lockTime: 1.5, accuracy: 0.76 }, duelNote: 'Best grouping, fragile' },
  head_oracle: { structure: 60, stats: { sensorRange: 450, lockTime: 0.75, accuracy: 1.02 }, duelNote: 'Missile lock' },
  head_bulwark: { structure: 140, stats: { sensorRange: 260, lockTime: 1.8, accuracy: 1.02 }, duelNote: 'Toughest head' },
  head_raptor: { structure: 55, stats: { sensorRange: 300, lockTime: 1.05, accuracy: 0.86 }, duelNote: 'Quick lock and tight aim, fragile' },
  head_argus: { structure: 60, stats: { sensorRange: 420, lockTime: 0.7, accuracy: 1.05 }, duelNote: 'Fastest lock, loose aim' },
  head_breakwater: { structure: 110, stats: { sensorRange: 300, lockTime: 1.3, accuracy: 0.98 }, duelNote: 'Tough helm' },
  head_vertex: { weight: 3, structure: 80, energyDraw: 3, stats: { sensorRange: 360, lockTime: 1.1, accuracy: 0.9 }, duelNote: 'Balanced, high draw' },

  // torsos: structure vs weight vs cooling vs twist
  torso_t40: { structure: 450, stats: { twistLimit: 1.9, cooling: 8 }, duelNote: 'All-round' },
  torso_wasp: { structure: 320, stats: { twistLimit: 2.6, cooling: 9 }, duelNote: 'Lightest' },
  torso_titan: { structure: 700, stats: { twistLimit: 1.2, cooling: 5 }, duelNote: 'Most structure, runs hot' },
  torso_aegis: { structure: 450, energyDraw: 4, stats: { twistLimit: 2.0, cooling: 13 }, duelNote: 'Coolest, high draw' },
  torso_halo: { structure: 390, stats: { twistLimit: 2.4, cooling: 10 }, duelNote: 'Light and cool' },
  torso_raptor: { structure: 410, stats: { twistLimit: 2.5, cooling: 8 }, duelNote: 'Wide twist' },
  torso_bastille: { structure: 610, stats: { twistLimit: 1.6, cooling: 7 }, duelNote: 'Heavy, tough' },
  torso_breakwater: { structure: 620, stats: { twistLimit: 1.6, cooling: 8 }, duelNote: 'Heavy brawler' },
  torso_apex: { weight: 17, structure: 500, energyDraw: 3, stats: { twistLimit: 2.1, cooling: 10 }, duelNote: 'Mid-weight blend' },

  // arms: hardpoint size vs accuracy vs melee
  arm_a10: { stats: { hardpoint: 2, accuracy: 1.0, meleeBonus: 1.05 } },
  arm_finch: { structure: 110, stats: { hardpoint: 1, accuracy: 0.76, meleeBonus: 0.7 }, duelNote: 'Light guns, sharpest aim' },
  arm_crusher: { stats: { hardpoint: 3, accuracy: 1.1, meleeBonus: 1.35 }, duelNote: 'Big guns' },
  arm_viper: { stats: { hardpoint: 2, accuracy: 0.86, meleeBonus: 1.05 }, duelNote: 'Accurate mid guns' },
  arm_breakwater: { stats: { hardpoint: 3, accuracy: 1.1, meleeBonus: 1.5 }, duelNote: 'Big guns, heavy fists' },
  arm_vertex: { weight: 7, structure: 180, energyDraw: 1.5, stats: { hardpoint: 2, accuracy: 0.95, meleeBonus: 1.55 }, duelNote: 'Melee specialist' },

  // legs: speed vs carry weight vs structure vs mobility
  legs_strider: { structure: 320, stats: { speed: 11.5, capacity: 108, mobility: 'jump', jumpPower: 13, turnRate: 2.5, legStyle: 'biped' }, duelNote: 'All-round, high jump' },
  legs_kestrel: { structure: 220, stats: { speed: 15, capacity: 86, mobility: 'dash', jumpPower: 9, turnRate: 3.4, legStyle: 'reverse' }, duelNote: 'Fast skirmisher' },
  legs_stalker: { structure: 190, stats: { speed: 16.5, capacity: 80, mobility: 'dash', jumpPower: 10, turnRate: 3.6, legStyle: 'stalker' }, duelNote: 'Fastest, carries least' },
  legs_vanguard: { structure: 270, stats: { speed: 13, capacity: 110, mobility: 'dash', jumpPower: 11, turnRate: 3.0, legStyle: 'reverse' }, duelNote: 'Mid dash' },
  legs_pillar: { structure: 450, stats: { speed: 9.8, capacity: 160, mobility: 'jump', jumpPower: 9, turnRate: 1.9, legStyle: 'pillar' }, duelNote: 'Heavy carrier' },
  legs_bastion: { structure: 500, stats: { speed: 8.5, capacity: 175, mobility: 'jump', jumpPower: 8, turnRate: 1.7, legStyle: 'heavy' }, duelNote: 'Heaviest carrier' },
  legs_vertex: { weight: 17, structure: 330, energyDraw: 2.5, stats: { speed: 12.2, capacity: 128, mobility: 'dash', jumpPower: 10, turnRate: 2.7, legStyle: 'tri' }, duelNote: 'Mid-weight dash' },

  // feet: traction (acceleration, turning) vs stability
  feet_std: { stats: { traction: 1.05, stability: 0.4 } },
  feet_vertex: { weight: 3.5, structure: 70, stats: { traction: 1.12, stability: 0.45 } },
  feet_tripod: { stats: { traction: 1.2, stability: 0.4 } },
};

let duelRules = false;
/** Turn the duel table on or off (the app does this from the screen it shows). */
export function setDuelRules(on: boolean): void { duelRules = on; }
export function isDuelRules(): boolean { return duelRules; }

const cache = new Map<string, PartDef>();
/** A part as it plays in duels. */
export function duelPart(p: PartDef): PartDef {
  const o = DUEL_PARTS[p.id];
  if (!o) return p;
  let d = cache.get(p.id);
  if (!d) {
    const { stats, duelNote, ...rest } = o;
    d = { ...p, ...rest, stats: { ...p.stats, ...stats }, description: duelNote ? `${p.description} Duel role: ${duelNote}.` : p.description };
    cache.set(p.id, d);
  }
  return d;
}
