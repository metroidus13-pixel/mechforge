import type { ModSlot, WeaponCategory, WeaponDef, WeaponTuning } from '../mech/types';

/** A weapon modification. Multipliers apply to the base weapon; every field feeds combat directly. */
export interface WeaponModDef {
  id: string;
  slot: ModSlot;
  name: string;
  price: number;
  description: string;
  /** Which weapons accept the mod. */
  fits: (w: WeaponDef) => boolean;
  damage?: number;
  fireRate?: number;
  range?: number;
  accuracy?: number; // additive, clamped to 0.999
  projectileSpeed?: number;
  heat?: number;
  energy?: number;
  reloadTime?: number;
  magazine?: number;
  splash?: number;
  homing?: number;
  weight?: number; // additive tonnes
}

const cats = (...c: WeaponCategory[]) => (w: WeaponDef) => c.includes(w.category);
const NOT_MELEE = (w: WeaponDef) => w.category !== 'melee';

export const WEAPON_MODS: WeaponModDef[] = [
  // ── barrel ──
  {
    id: 'b_extended', slot: 'barrel', name: 'Extended Barrel', price: 1800,
    description: 'Longer barrel: +25% range and tighter grouping, slightly slower cycling.',
    fits: cats('machinegun', 'assaultRifle', 'smg', 'autocannon', 'shotgun', 'sniper', 'energyRifle', 'laser', 'artillery'),
    range: 1.25, accuracy: 0.03, fireRate: 0.92, weight: 1,
  },
  {
    id: 'b_comp', slot: 'barrel', name: 'Recoil Compensator', price: 1500,
    description: 'Muzzle compensator: much tighter spread at a small range cost.',
    fits: cats('machinegun', 'assaultRifle', 'smg', 'autocannon', 'shotgun', 'energyRifle'),
    accuracy: 0.07, range: 0.95,
  },
  {
    id: 'b_rapid', slot: 'barrel', name: 'Rapid Cycler', price: 2400,
    description: '+20% fire rate. Runs hotter and less accurate.',
    fits: NOT_MELEE,
    fireRate: 1.2, heat: 1.15, accuracy: -0.04,
  },
  // ── core / ammunition ──
  {
    id: 'c_ap', slot: 'core', name: 'Armour-Piercing Rounds', price: 2600,
    description: 'Hardened penetrators: +15% damage, faster rounds, more heat.',
    fits: cats('machinegun', 'assaultRifle', 'smg', 'autocannon', 'shotgun', 'sniper'),
    damage: 1.15, projectileSpeed: 1.1, heat: 1.1,
  },
  {
    id: 'c_he', slot: 'core', name: 'High-Explosive Payload', price: 2800,
    description: '+40% blast radius and a little extra damage.',
    fits: cats('autocannon', 'missile', 'rocket', 'artillery'),
    splash: 1.4, damage: 1.05,
  },
  {
    id: 'c_overcharge', slot: 'core', name: 'Overcharged Cells', price: 3000,
    description: '+25% damage for energy weapons and blades. Draws far more energy.',
    fits: (w) => w.energy > 0,
    damage: 1.25, energy: 1.4, heat: 1.15,
  },
  {
    id: 'c_seeker', slot: 'core', name: 'Advanced Seekers', price: 2400,
    description: 'Missiles turn 60% harder and fly faster.',
    fits: cats('missile'),
    homing: 1.6, projectileSpeed: 1.15,
  },
  {
    id: 'c_extmag', slot: 'core', name: 'Extended Magazine', price: 2000,
    description: '+50% magazine size, slightly longer reload.',
    fits: (w) => w.magazine > 0,
    magazine: 1.5, reloadTime: 1.1, weight: 1,
  },
  // ── cooling ──
  {
    id: 'h_sink', slot: 'cooling', name: 'Heat Sink Jacket', price: 2200,
    description: '−25% heat per shot.',
    fits: (w) => w.heat > 0,
    heat: 0.75, weight: 1.5,
  },
  {
    id: 'h_cap', slot: 'cooling', name: 'Efficiency Capacitor', price: 2000,
    description: '−30% energy per shot.',
    fits: (w) => w.energy > 0,
    energy: 0.7,
  },
  {
    id: 'h_loader', slot: 'cooling', name: 'Quick Loader', price: 2200,
    description: '−25% reload time.',
    fits: (w) => w.magazine > 0,
    reloadTime: 0.75,
  },
];

const MOD_MAP = new Map(WEAPON_MODS.map((m) => [m.id, m]));
export const getMod = (id: string): WeaponModDef | undefined => MOD_MAP.get(id);
export const hasMod = (id: string): boolean => MOD_MAP.has(id);
export const modsFor = (w: WeaponDef, slot: ModSlot): WeaponModDef[] => WEAPON_MODS.filter((m) => m.slot === slot && m.fits(w));

export const MAX_LEVEL = 3;
export const LEVEL_NAMES = ['Mk I', 'Mk II', 'Mk III', 'Mk IV'];
/** Cost to go from `level` to `level + 1`. */
export function upgradeCost(w: WeaponDef, level: number): number {
  return Math.max(900 * (level + 1), Math.round((w.price * 0.4 + 1200) * (level + 1) / 100) * 100);
}
/** Missions that must be cleared before buying a level. */
/** Renown needed for a weapon level (Mk II free, Mk III 2, Mk IV 6). */
export const levelRequirement = (level: number): number => (level <= 1 ? 0 : level === 2 ? 2 : 6);

/** The weapon as it fights: base stats with upgrade level and installed mods applied. */
export function effectiveWeapon(base: WeaponDef, tuning: WeaponTuning | undefined, level = 0): WeaponDef {
  const w: WeaponDef = { ...base };
  const lv = Math.max(0, Math.min(MAX_LEVEL, Math.floor(level)));
  w.damage *= 1 + 0.07 * lv;
  w.heat *= 1 - 0.05 * lv;
  w.reloadTime *= 1 - 0.05 * lv;
  for (const id of [tuning?.barrel, tuning?.core, tuning?.cooling]) {
    const m = id ? getMod(id) : undefined;
    if (!m || !m.fits(base)) continue;
    if (m.damage) w.damage *= m.damage;
    if (m.fireRate) w.fireRate *= m.fireRate;
    if (m.range) w.range = Math.round(w.range * m.range);
    if (m.accuracy) w.accuracy = Math.min(0.999, Math.max(0.3, w.accuracy + m.accuracy));
    if (m.projectileSpeed) w.projectileSpeed *= m.projectileSpeed;
    if (m.heat) w.heat *= m.heat;
    if (m.energy) w.energy *= m.energy;
    if (m.reloadTime) w.reloadTime *= m.reloadTime;
    if (m.magazine) w.magazine = Math.ceil(w.magazine * m.magazine);
    if (m.splash && w.splash) w.splash *= m.splash;
    if (m.homing && w.homing) w.homing *= m.homing;
    if (m.weight) w.weight += m.weight;
  }
  w.damage = Math.round(w.damage * 10) / 10;
  w.heat = Math.round(w.heat * 100) / 100;
  w.energy = Math.round(w.energy * 10) / 10;
  return w;
}
