import type { PartDef } from '../mech/types';
import type { MaterialId } from '../expedition/crafting';

/**
 * Garage progression (expedition and bounties; duels ignore it):
 *  - Refits: every owned part can be refitted Mk I → Mk V with credits and expedition materials.
 *  - Frame Cores: earned from bosses, champions and complete echo-log sets, spent in a three-branch tree.
 */

export const REFIT_MAX = 4;
export const REFIT_NAMES = ['Mk I', 'Mk II', 'Mk III', 'Mk IV', 'Mk V'];

/** Materials for each refit step (index = level being bought − 1). Later steps need later regions' materials. */
const REFIT_MATS: Partial<Record<MaterialId, number>>[] = [
  { alloy: 4 },
  { alloy: 3, cinder: 3 },
  { cinder: 2, glass: 3, core: 2 },
  { frost: 2, volt: 2, pearl: 2 },
];

export function refitCost(p: PartDef, level: number): { credits: number; materials: Partial<Record<MaterialId, number>> } {
  const credits = Math.round(Math.max(500, p.price * 0.18 + 900) * (level + 1) / 50) * 50;
  return { credits, materials: REFIT_MATS[level] ?? {} };
}

/** Per refit level, how much each stat improves (fractions; accuracy and lock time shrink). */
export const REFIT_STEP = {
  structure: 0.07, armorPoints: 0.07, power: 0.05, cooling: 0.06, speed: 0.025, capacity: 0.04,
  energyCapacity: 0.06, energyRegen: 0.06, sensorRange: 0.05, accuracy: -0.03, lockTime: -0.05, boostThrust: 0.03, resist: 0.08,
};

/** A part with its refit applied. */
export function refitPart(p: PartDef, level: number): PartDef {
  if (!level) return p;
  const k = (f: number) => 1 + f * level;
  const st = { ...p.stats } as Record<string, unknown>;
  for (const [key, f] of Object.entries(REFIT_STEP)) {
    if (key === 'structure' || typeof st[key] !== 'number') continue;
    st[key] = (st[key] as number) * k(f);
  }
  return { ...p, structure: Math.round(p.structure * k(REFIT_STEP.structure)), stats: st as PartDef['stats'] };
}

/** One line describing what a refit step does for this part. */
export function refitSummary(p: PartDef): string {
  const s = p.stats as Record<string, unknown>;
  const out: string[] = [];
  if (p.structure) out.push('+7% structure');
  if (typeof s.armorPoints === 'number') out.push('+7% armour');
  if (typeof s.power === 'number') out.push('+5% power, +6% cooling');
  if (typeof s.speed === 'number') out.push('+2.5% speed, +4% carry');
  if (typeof s.energyCapacity === 'number') out.push('+6% energy');
  if (typeof s.sensorRange === 'number') out.push('tighter aim, faster lock');
  if (typeof s.cooling === 'number' && typeof s.power !== 'number') out.push('+6% cooling');
  return out.join(', ') || 'Small all-round gains';
}

/* ───────── Frame Cores ───────── */

export type CoreId =
  | 'hull' | 'plating' | 'kits' | 'resolve'
  | 'servos' | 'thrusters' | 'radiators' | 'reactor'
  | 'calibrate' | 'autoload' | 'alchemy' | 'scavenger';

export interface CoreNode { id: CoreId; branch: 'bulwark' | 'drive' | 'arsenal'; name: string; per: string; max: number; requires?: CoreId }

export const CORE_BRANCHES = [
  { id: 'bulwark', name: 'BULWARK', text: 'Toughness and recovery' },
  { id: 'drive', name: 'DRIVE', text: 'Speed, heat and energy' },
  { id: 'arsenal', name: 'ARSENAL', text: 'Damage and the field economy' },
] as const;

export const CORE_NODES: CoreNode[] = [
  { id: 'hull', branch: 'bulwark', name: 'Reinforced Hull', per: '+5% structure', max: 3 },
  { id: 'plating', branch: 'bulwark', name: 'Layered Plating', per: '+6% armour', max: 3, requires: 'hull' },
  { id: 'kits', branch: 'bulwark', name: 'Field Medic', per: '+1 repair kit', max: 2, requires: 'plating' },
  { id: 'resolve', branch: 'bulwark', name: 'Last Stand', per: 'Take 6% less damage below 35% structure', max: 3, requires: 'kits' },
  { id: 'servos', branch: 'drive', name: 'Tuned Servos', per: '+3% speed', max: 3 },
  { id: 'thrusters', branch: 'drive', name: 'Efficient Thrusters', per: '−8% boost energy cost', max: 3, requires: 'servos' },
  { id: 'radiators', branch: 'drive', name: 'Radiator Fins', per: '+8% cooling', max: 3, requires: 'thrusters' },
  { id: 'reactor', branch: 'drive', name: 'Overclocked Reactor', per: '+8% energy regen', max: 3, requires: 'radiators' },
  { id: 'calibrate', branch: 'arsenal', name: 'Calibrated Mounts', per: '+4% weapon damage', max: 3 },
  { id: 'autoload', branch: 'arsenal', name: 'Autoloader Drills', per: '−6% reload time', max: 3, requires: 'calibrate' },
  { id: 'alchemy', branch: 'arsenal', name: 'Field Chemist', per: 'Items 20% stronger and longer', max: 3, requires: 'autoload' },
  { id: 'scavenger', branch: 'arsenal', name: 'Scavenger', per: '+12% scrap, more material drops', max: 3, requires: 'alchemy' },
];

export type CoreRanks = Partial<Record<CoreId, number>>;

export const coreRank = (c: CoreRanks | undefined, id: CoreId) => c?.[id] ?? 0;
export const coresSpent = (c: CoreRanks) => Object.values(c).reduce((a, n) => a + (n ?? 0), 0);

export function canRaise(c: CoreRanks, id: CoreId, available: number): boolean {
  const n = CORE_NODES.find((x) => x.id === id)!;
  if (available <= 0 || coreRank(c, id) >= n.max) return false;
  return !n.requires || coreRank(c, n.requires) >= 1;
}

/** Frame Cores a pilot has earned: 2 per boss defeated, 1 per complete echo-log set, 1 per champion. */
export function coresEarned(p: { regionsCleared: string[]; champions?: string[]; expedition: { logs: string[] } }, logSets: number): number {
  return p.regionsCleared.length * 2 + (p.champions?.length ?? 0) + logSets;
}
