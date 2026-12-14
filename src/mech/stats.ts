import { getPart } from '../data/parts';
import { coreRank, refitPart } from '../data/garageProgress';
import { getWeapon, weaponDps, weaponFitsMount } from '../data/weapons';
import { effectiveWeapon } from '../data/weaponMods';
import type { Loadout, MobilityMode, PartDef, SlotId, UtilityEffect, WeaponDef, WeaponSlot } from './types';
import { WEAPON_SLOTS } from './types';

/** Derived, gameplay-ready statistics for a complete mech build. */
export interface MechStats {
  totalWeight: number;
  maxWeight: number;
  structure: number;
  armor: number;
  armorResist: number;
  enginePower: number;
  powerToWeight: number;
  speed: number; // m/s walking
  boostSpeed: number; // m/s
  boostCost: number; // energy/s
  acceleration: number;
  turnRate: number;
  twistLimit: number;
  mobility: MobilityMode;
  jumpPower: number;
  energyCapacity: number;
  energyRegen: number; // net of continuous draw
  energyDraw: number;
  cooling: number; // heat dissipated per second
  heatCapacity: number;
  stability: number;
  sensorRange: number;
  lockTime: number;
  spreadMul: number;
  reloadMul: number;
  repairRate: number;
  shieldFactor: number;
  /** Frame Core bonuses (all 1 / 0 without cores). */
  damageMul: number;
  kitBonus: number;
  lastStand: number;
  itemPower: number;
  scavenge: number;
  /** Chance that a guided missile aimed at this frame loses its lock (ECM jammer). */
  jammerChance: number;
  utility: UtilityEffect;
  firepower: number; // summed DPS (UI only)
  cost: number;
  issues: string[]; // build constraint violations
  overweight: boolean;
}

export function resolveParts(l: Loadout): Record<SlotId, PartDef> {
  const out = {} as Record<SlotId, PartDef>;
  (Object.keys(l.parts) as SlotId[]).forEach((s) => (out[s] = refitPart(getPart(l.parts[s]), l.partLevels?.[l.parts[s]] ?? 0)));
  return out;
}

/** Weapons as they fight: base definitions with the loadout's upgrade levels and mods applied. */
export function resolveWeapons(l: Loadout): Record<WeaponSlot, WeaponDef | null> {
  const one = (s: WeaponSlot) => {
    const id = l.weapons[s];
    return id ? effectiveWeapon(getWeapon(id), l.tuning?.[s], l.levels?.[id] ?? 0) : null;
  };
  return { armL: one('armL'), armR: one('armR'), shoulderL: one('shoulderL'), shoulderR: one('shoulderR') };
}

/** Fire group of a mounted weapon: arms default to primary (LMB), shoulders to secondary (RMB). */
export function fireGroup(l: Loadout, s: WeaponSlot): 'primary' | 'secondary' {
  return l.tuning?.[s]?.group ?? (s.startsWith('arm') ? 'primary' : 'secondary');
}

export function computeMechStats(l: Loadout): MechStats {
  const p = resolveParts(l);
  const w = resolveWeapons(l);
  const parts = Object.values(p);
  const weapons = WEAPON_SLOTS.map((s) => w[s]).filter((x): x is WeaponDef => !!x);

  const issues: string[] = [];

  const partWeight = parts.reduce((a, x) => a + x.weight, 0);
  const weaponWeight = weapons.reduce((a, x) => a + x.weight, 0);
  const totalWeight = partWeight + weaponWeight;
  const maxWeight = p.legs.stats.capacity ?? 70;
  const overweight = totalWeight > maxWeight;
  if (overweight) issues.push(`Overweight: ${totalWeight.toFixed(1)}t / ${maxWeight}t leg capacity`);

  const structure = parts.reduce((a, x) => a + x.structure, 0);
  const armor = p.armor.stats.armorPoints ?? 0;
  const armorResist = p.armor.stats.resist ?? 0;

  const enginePower = p.engine.stats.power ?? 500;
  const powerToWeight = enginePower / Math.max(1, totalWeight);
  // 7 kW/t is nominal; more power gives a little extra speed, less gives a lot less.
  const pwFactor = Math.min(1.15, Math.max(0.45, powerToWeight / 7));
  const overweightPenalty = overweight ? Math.max(0.35, 1 - (totalWeight - maxWeight) / maxWeight * 2.5) : 1;
  const speed = (p.legs.stats.speed ?? 10) * pwFactor * overweightPenalty;
  const boostSpeed = speed * (p.engine.stats.boostThrust ?? 1.6);
  const boostCost = p.engine.stats.boostCost ?? 22;
  const traction = p.feet.stats.traction ?? 1;
  const acceleration = (18 + 600 / Math.max(20, totalWeight)) * traction;
  const turnRate = (p.legs.stats.turnRate ?? 2.4) * Math.min(1.2, Math.max(0.6, 60 / totalWeight)) * (0.85 + 0.15 * traction);
  const twistLimit = p.torso.stats.twistLimit ?? 1.8;

  const energyDraw = parts.reduce((a, x) => a + x.energyDraw, 0);
  const energyCapacity = p.power.stats.energyCapacity ?? 100;
  const energyRegen = (p.power.stats.energyRegen ?? 20) - energyDraw;
  if (energyRegen <= 2) issues.push(`Power deficit: components draw ${energyDraw.toFixed(1)} of ${(p.power.stats.energyRegen ?? 20)} regen`);

  const utility = p.utility.stats.effect ?? 'none';
  const uv = p.utility.stats.effectValue ?? 0;
  const cooling = (p.engine.stats.cooling ?? 10) + (p.torso.stats.cooling ?? 5) + (utility === 'coolant' ? uv : 0);

  // Weapon compatibility: mount type and hardpoint size.
  for (const s of WEAPON_SLOTS) {
    const wd = w[s];
    if (!wd) continue;
    const mountType = s.startsWith('arm') ? 'arm' : 'shoulder';
    const part = p[s as SlotId];
    if (!weaponFitsMount(wd, mountType)) issues.push(`${wd.name} cannot mount on ${mountType}s`);
    const hp = part.stats.hardpoint ?? 2;
    if (wd.size > hp) issues.push(`${wd.name} (size ${wd.size}) exceeds ${part.name} hardpoint (${hp})`);
  }
  // a two-handed weapon takes both arms: the other arm holds nothing and must carry its size too
  for (const [s, o] of [['armL', 'armR'], ['armR', 'armL']] as const) {
    const wd = w[s];
    if (!wd?.twoHanded) continue;
    if (w[o]) issues.push(`${wd.name} is two-handed: empty the ${o === 'armL' ? 'left' : 'right'} arm`);
    const hp = p[o].stats.hardpoint ?? 2;
    if (wd.size > hp) issues.push(`${wd.name} (size ${wd.size}) is two-handed: ${p[o].name} hardpoint (${hp}) can't carry it`);
  }

  const headAcc = p.head.stats.accuracy ?? 1;
  const spreadMul = headAcc * (utility === 'targeting' ? 1 - uv : 1);
  const lockTime = (p.head.stats.lockTime ?? 1.6) * (utility === 'targeting' ? 0.7 : 1);
  const firepower = weapons.reduce((a, x) => a + weaponDps(x), 0);
  const cost = parts.reduce((a, x) => a + x.price, 0) + weapons.reduce((a, x) => a + x.price, 0);

  const C = (id: Parameters<typeof coreRank>[1]) => coreRank(l.cores, id);
  const regenBase = (p.power.stats.energyRegen ?? 20) * (1 + 0.08 * C('reactor'));
  return {
    totalWeight,
    maxWeight,
    structure: Math.round(structure * (1 + 0.05 * C('hull'))),
    armor: Math.round(armor * (1 + 0.06 * C('plating'))),
    armorResist,
    enginePower,
    powerToWeight,
    speed: speed * (1 + 0.03 * C('servos')),
    boostSpeed: boostSpeed * (1 + 0.03 * C('servos')),
    boostCost: boostCost * (1 - 0.08 * C('thrusters')),
    acceleration,
    turnRate,
    twistLimit,
    mobility: p.legs.stats.mobility ?? 'jump',
    jumpPower: (p.legs.stats.jumpPower ?? 10) * Math.min(1.1, Math.max(0.6, pwFactor)),
    energyCapacity,
    energyRegen: regenBase - energyDraw,
    energyDraw,
    cooling: cooling * (1 + 0.08 * C('radiators')),
    heatCapacity: 100,
    stability: p.feet.stats.stability ?? 0.3,
    sensorRange: p.head.stats.sensorRange ?? 250,
    lockTime,
    spreadMul,
    reloadMul: (utility === 'ammo' ? 1 - uv : 1) * (1 - 0.06 * C('autoload')),
    damageMul: 1 + 0.04 * C('calibrate'),
    kitBonus: C('kits'),
    lastStand: 0.06 * C('resolve'),
    itemPower: 1 + 0.2 * C('alchemy'),
    scavenge: 0.12 * C('scavenger'),
    repairRate: utility === 'repair' ? uv : 0,
    shieldFactor: utility === 'shield' ? uv : 0,
    jammerChance: utility === 'jammer' ? uv : 0,
    utility,
    firepower: firepower * (1 + 0.04 * C('calibrate')),
    cost,
    issues,
    overweight,
  };
}
