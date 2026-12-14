import type { WeaponDef, WeaponMount } from '../mech/types';

// Weapon balance data. Every number here feeds directly into combat.

export const WEAPONS: WeaponDef[] = [
  {
    id: 'mg_chatter', category: 'machinegun', name: 'HMG-7 Chatter', maker: 'Halvard Dynamics', tier: 1, price: 0,
    mount: 'arm', size: 1, weight: 4, damage: 7, fireRate: 11, range: 130, accuracy: 0.86, projectileSpeed: 430,
    magazine: 110, reloadTime: 3.0, heat: 0.75, energy: 0, projectile: 'bullet', color: '#ffc46b',
    description: 'High rate of fire, low damage per round. Shreds armour at close range.',
  },
  {
    id: 'mg_sentry', category: 'machinegun', name: 'SMG-24 Sentry Pod', maker: 'Orrin Armaments', tier: 1, price: 2800,
    mount: 'shoulder', size: 1, weight: 3, damage: 8, fireRate: 10, range: 160, accuracy: 0.88, projectileSpeed: 430,
    magazine: 90, reloadTime: 3.2, heat: 0.6, energy: 0, projectile: 'bullet', color: '#ffd28a',
    description: 'Shoulder-mounted suppression gun.',
  },
  {
    id: 'ac_breaker', category: 'autocannon', name: 'AC-30 Breaker', maker: 'Halvard Dynamics', tier: 1, price: 0,
    mount: 'arm', size: 2, weight: 8, damage: 26, fireRate: 3.2, range: 210, accuracy: 0.92, projectileSpeed: 340,
    magazine: 24, reloadTime: 3.4, heat: 2.8, energy: 0, projectile: 'shell', splash: 1.8, color: '#ffae4a',
    description: 'Explosive cannon rounds with small blast radius.',
  },
  {
    id: 'ac_hammer', category: 'autocannon', name: 'AC-50 Sledge', maker: 'Kessler Heavy Industries', tier: 2, price: 7400,
    mount: 'any', size: 3, weight: 13, damage: 44, fireRate: 2.2, range: 230, accuracy: 0.9, projectileSpeed: 320,
    magazine: 16, reloadTime: 4.0, heat: 4.5, energy: 0, projectile: 'shell', splash: 2.6, color: '#ff9a3a',
    description: 'Heavy-calibre autocannon. Punishing sustained fire.',
  },
  {
    id: 'sg_thunder', category: 'shotgun', name: 'SG-12 Thunderclap', maker: 'Kessler Heavy Industries', tier: 1, price: 3200,
    mount: 'arm', size: 2, weight: 7, damage: 10, pellets: 10, fireRate: 1.3, range: 45, accuracy: 0.6, projectileSpeed: 320,
    magazine: 6, reloadTime: 3.0, heat: 4, energy: 0, projectile: 'pellet', color: '#ffcf7a', held: true,
    description: 'Devastating close-range spread.',
  },
  {
    id: 'sn_longbow', category: 'sniper', name: 'LR-90 Longbow', maker: 'Orrin Armaments', tier: 2, price: 6800,
    mount: 'arm', size: 2, weight: 9, damage: 125, fireRate: 0.55, range: 460, accuracy: 0.995, projectileSpeed: 1150,
    magazine: 5, reloadTime: 4.0, heat: 10, energy: 0, projectile: 'slug', color: '#bfe8ff', held: true,
    description: 'Long-range precision railgun. One shot, one decision.',
  },
  {
    id: 'er_lancet', category: 'energyRifle', name: 'ER-4 Lancet', maker: 'Seraph Systems', tier: 1, price: 3800,
    mount: 'arm', size: 1, weight: 5, damage: 22, fireRate: 3.0, range: 230, accuracy: 0.94, projectileSpeed: 240,
    magazine: 0, reloadTime: 0, heat: 2.6, energy: 8, projectile: 'bolt', color: '#5ff2ff', held: true,
    description: 'Plasma bolts powered by the mech reactor. No ammunition.',
  },
  {
    id: 'er_ion', category: 'energyRifle', name: 'ER-12 Ion Repeater', maker: 'Seraph Systems', tier: 3, price: 9200,
    mount: 'arm', size: 2, weight: 7, damage: 18, fireRate: 6.0, range: 200, accuracy: 0.9, projectileSpeed: 260,
    magazine: 0, reloadTime: 0, heat: 2.0, energy: 6, projectile: 'bolt', color: '#9b7bff', held: true,
    description: 'Rapid ion bolts. Energy hungry.',
  },
  {
    id: 'lz_sunspear', category: 'laser', name: 'LX-9 Sunspear', maker: 'Seraph Systems', tier: 2, price: 8600,
    mount: 'any', size: 3, weight: 11, damage: 90, fireRate: 0.75, range: 320, accuracy: 1, projectileSpeed: 0,
    magazine: 0, reloadTime: 0, heat: 15, energy: 30, projectile: 'beam', color: '#ff4a6e',
    description: 'Instant-hit heavy laser. Massive heat and energy cost.',
  },
  {
    id: 'ms_hornet', category: 'missile', name: 'MS-6 Hornet Swarm', maker: 'Halvard Dynamics', tier: 1, price: 0,
    mount: 'shoulder', size: 2, weight: 7, damage: 20, burst: 6, fireRate: 0.45, range: 320, accuracy: 0.85,
    projectileSpeed: 80, homing: 2.6, splash: 3, magazine: 4, reloadTime: 5.5, heat: 5, energy: 0, projectile: 'missile',
    color: '#ffe7b0', description: 'Six-missile salvo. Homes on a Tab-locked target.',
  },
  {
    id: 'rp_hail', category: 'rocket', name: 'RP-16 Hailstorm', maker: 'Kessler Heavy Industries', tier: 1, price: 2600,
    mount: 'shoulder', size: 2, weight: 6, damage: 34, burst: 8, fireRate: 0.5, range: 240, accuracy: 0.88,
    projectileSpeed: 170, splash: 5, magazine: 3, reloadTime: 4.2, lockAssist: 1.2, heat: 6, energy: 0, projectile: 'rocket',
    color: '#ffb36b', description: 'Dumb-fire rocket barrage. Saturates an area. With a Tab lock it leads the target and the rockets curve slightly toward it.',
  },
  {
    id: 'ha_quake', category: 'artillery', name: 'HA-155 Quake', maker: 'Kessler Heavy Industries', tier: 2, price: 9400,
    mount: 'shoulder', size: 3, weight: 14, damage: 230, fireRate: 0.3, range: 420, accuracy: 0.9,
    projectileSpeed: 80, splash: 12, magazine: 3, reloadTime: 5.0, lockAssist: 40, heat: 12, energy: 0, projectile: 'artillery',
    color: '#ff8a2a', description: 'Ballistic siege shells. Huge blast. With a Tab lock it leads the target and nudges its shells toward it.',
  },
  {
    id: 'ha_colossus', category: 'artillery', name: 'CX-300 Colossus Mortar', maker: 'Red Mesa Warlord', tier: 4, price: 18000, rare: true,
    mount: 'shoulder', size: 3, weight: 13, damage: 200, fireRate: 0.6, range: 460, accuracy: 0.92,
    projectileSpeed: 85, splash: 12, magazine: 5, reloadTime: 4.0, heat: 9, energy: 0, projectile: 'artillery', lockGuided: true,
    color: '#ffd04a', description: 'Pried off the Colossus. The best shoulder weapon: fast-cycling siege mortar with a huge blast. With a Tab lock, its shells steer down onto the target.',
  },
  {
    id: 'ml_ashbrand', category: 'melee', name: 'AB-0 Ashbrand Greatblade', maker: 'Ashfall Crucible', tier: 4, price: 15000, rare: true,
    mount: 'arm', size: 2, weight: 7, damage: 320, fireRate: 0.75, range: 11, accuracy: 1, projectileSpeed: 0,
    magazine: 0, reloadTime: 0, heat: 5, energy: 5, projectile: 'melee', color: '#ff6a1a', held: true, blade: 'greatblade', arc: 1.15,
    description: 'Taken from the Ashen Warden. A white-hot greatblade with long reach and crushing hits.',
  },
  {
    id: 'ml_herald', category: 'melee', name: 'HX-0 Herald\'s Edge', maker: 'Tempest Spires', tier: 4, price: 17000, rare: true,
    mount: 'arm', size: 2, weight: 6, damage: 190, fireRate: 1.0, range: 10, accuracy: 1, projectileSpeed: 0,
    magazine: 0, reloadTime: 0, heat: 4, energy: 6, projectile: 'melee', color: '#8ab8ff', held: true, blade: 'sword',
    description: 'Taken from the Herald. A storm-charged blade: lighter than the Ashbrand and much faster.',
  },
  {
    id: 'er_lantern', category: 'energyRifle', name: 'LL-4 Lantern Beam', maker: 'The Lamplighters', tier: 4, price: 15000, rare: true, cache: true,
    mount: 'arm', size: 2, weight: 6.5, damage: 34, fireRate: 3.6, range: 230, accuracy: 0.94, projectileSpeed: 300,
    magazine: 0, reloadTime: 0, heat: 2.2, energy: 7, projectile: 'bolt', color: '#ffc46a', held: true,
    description: 'A signal lantern rebuilt as a weapon. Amber bolts that fly straight and hit hard. Lamplighter relic.',
  },
  {
    id: 'ml_lamplighter', category: 'melee', name: 'LL-8 Last Light', maker: 'The Lamplighters', tier: 5, price: 20000, rare: true, cache: true,
    mount: 'arm', size: 2, weight: 6, damage: 230, fireRate: 0.95, range: 10, accuracy: 1, projectileSpeed: 0,
    magazine: 0, reloadTime: 0, heat: 4, energy: 5, projectile: 'melee', color: '#ffb347', held: true, blade: 'sword',
    description: 'The blade of the first Lamplighter, kept sealed under the Anvil. Long reach, heavy cuts. Lamplighter relic.',
  },
  {
    id: 'ml_cleaver', category: 'melee', name: 'MB-2 Cleaver', maker: 'Kessler Heavy Industries', tier: 1, price: 2400,
    mount: 'arm', size: 2, weight: 6, damage: 150, fireRate: 0.9, range: 8, accuracy: 1, projectileSpeed: 0,
    magazine: 0, reloadTime: 0, heat: 4, energy: 4, projectile: 'melee', color: '#ff7a3a', blade: 'cleaver',
    description: 'Heated hydraulic blade. Lunges at targets within reach.',
  },
  {
    id: 'ml_lance', category: 'melee', name: 'PL-7 Plasma Lance', maker: 'Seraph Systems', tier: 3, price: 8800,
    mount: 'arm', size: 2, weight: 5, damage: 210, fireRate: 0.7, range: 10, accuracy: 1, projectileSpeed: 0,
    magazine: 0, reloadTime: 0, heat: 8, energy: 14, projectile: 'melee', color: '#7af0ff', blade: 'lance',
    description: 'Plasma-sheathed lance. Long reach, high energy cost.',
  },
  // ── hand-held guns ──
  {
    id: 'ar_vanguard', category: 'assaultRifle', name: 'AR-22 Vanguard', maker: 'Orrin Armaments', tier: 2, price: 4200,
    mount: 'arm', size: 1, weight: 4.5, damage: 11, fireRate: 7.5, range: 220, accuracy: 0.93, projectileSpeed: 520,
    magazine: 36, reloadTime: 2.6, heat: 0.95, energy: 0, projectile: 'bullet', color: '#ffd08a', held: true,
    description: 'Hand-held battle rifle. Accurate automatic fire out to medium range: the all-rounder.',
  },
  {
    id: 'smg_wasp', category: 'smg', name: 'MP-9 Wasp', maker: 'Halvard Dynamics', tier: 1, price: 1800,
    mount: 'arm', size: 1, weight: 2.5, damage: 5, fireRate: 16, range: 95, accuracy: 0.78, projectileSpeed: 400,
    magazine: 64, reloadTime: 1.8, heat: 0.42, energy: 0, projectile: 'bullet', color: '#ffe0a0', held: true,
    description: 'Compact machine pistol. A hail of light rounds up close. Light enough to carry beside a blade.',
  },
  // ── hand-held blades ──
  {
    id: 'ml_katana', category: 'melee', name: 'KT-6 Riven Katana', maker: 'Seraph Systems', tier: 2, price: 6200,
    mount: 'arm', size: 1, weight: 4, damage: 95, fireRate: 1.45, range: 9.5, accuracy: 1, projectileSpeed: 0,
    magazine: 0, reloadTime: 0, heat: 3, energy: 4, projectile: 'melee', color: '#8fe3ff', held: true, blade: 'katana',
    description: 'Mono-edged katana. Fast three-cut combo: two quick slashes and a heavy overhead finisher.',
  },
  {
    id: 'ml_spear', category: 'melee', name: 'SP-9 Harrow Spear', maker: 'Kessler Heavy Industries', tier: 2, price: 5400,
    mount: 'arm', size: 2, weight: 5, damage: 150, fireRate: 0.85, range: 13, accuracy: 1, projectileSpeed: 0,
    magazine: 0, reloadTime: 0, heat: 4, energy: 4, projectile: 'melee', color: '#ffb060', held: true, blade: 'spear', arc: 0.5,
    description: 'Long-hafted spear. The longest reach of any blade: two thrusts, then a driving lunge. Strikes in a narrow line.',
  },
  {
    id: 'ml_dagger', category: 'melee', name: 'DG-2 Twin Fang', maker: 'Halvard Dynamics', tier: 1, price: 2600,
    mount: 'arm', size: 1, weight: 2.5, damage: 46, fireRate: 2.4, range: 6.5, accuracy: 1, projectileSpeed: 0,
    magazine: 0, reloadTime: 0, heat: 1.6, energy: 2, projectile: 'melee', color: '#ff5a5a', held: true, blade: 'dagger', arc: 0.95,
    description: 'Reverse-grip combat dagger. Fit one on each arm and they strike as a pair in an alternating flurry.',
  },
  {
    id: 'ml_longsword', category: 'melee', name: 'GS-12 Bastion Longsword', maker: 'Ashfall Crucible', tier: 3, price: 11800,
    mount: 'arm', size: 2, weight: 9, damage: 340, fireRate: 0.62, range: 12, accuracy: 1, projectileSpeed: 0,
    magazine: 0, reloadTime: 0, heat: 7, energy: 8, projectile: 'melee', color: '#ffd27a', held: true, blade: 'longsword', twoHanded: true, arc: 1.35, cleave: true,
    description: 'Two-handed longsword: takes both arms. Wide cleaving cuts hit every enemy in the arc; the third is an overhead slam.',
  },
];

const WEAPON_MAP = new Map(WEAPONS.map((w) => [w.id, w]));

export function getWeapon(id: string): WeaponDef {
  const w = WEAPON_MAP.get(id);
  if (!w) throw new Error(`Unknown weapon: ${id}`);
  return w;
}

export function hasWeapon(id: string): boolean {
  return WEAPON_MAP.has(id);
}

export function weaponFitsMount(w: WeaponDef, mount: 'arm' | 'shoulder'): boolean {
  const m: WeaponMount = w.mount;
  return m === 'any' || m === mount;
}

/** Damage per second at sustained fire (ignoring heat), used for UI comparisons. */
export function weaponDps(w: WeaponDef): number {
  return w.damage * (w.pellets ?? 1) * (w.burst ?? 1) * w.fireRate;
}
