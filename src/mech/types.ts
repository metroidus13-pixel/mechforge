// Core type definitions shared by data, mech construction, combat and UI.

export type SlotId =
  | 'head'
  | 'torso'
  | 'armL'
  | 'armR'
  | 'shoulderL'
  | 'shoulderR'
  | 'legs'
  | 'feet'
  | 'engine'
  | 'power'
  | 'armor'
  | 'utility';

/** Part categories: left/right arms and shoulders share one catalogue. */
export type PartCategory =
  | 'head'
  | 'torso'
  | 'arm'
  | 'shoulder'
  | 'legs'
  | 'feet'
  | 'engine'
  | 'power'
  | 'armor'
  | 'utility';

export const SLOT_CATEGORY: Record<SlotId, PartCategory> = {
  head: 'head',
  torso: 'torso',
  armL: 'arm',
  armR: 'arm',
  shoulderL: 'shoulder',
  shoulderR: 'shoulder',
  legs: 'legs',
  feet: 'feet',
  engine: 'engine',
  power: 'power',
  armor: 'armor',
  utility: 'utility',
};

export type HardpointSize = 1 | 2 | 3; // light / medium / heavy

export type MobilityMode = 'jump' | 'dash';

export type UtilityEffect = 'none' | 'coolant' | 'repair' | 'shield' | 'targeting' | 'ammo' | 'jammer';

/** Flat, optional stat block. Only fields relevant to a category are set. */
export interface PartStats {
  // legs
  speed?: number; // base walk speed m/s
  capacity?: number; // max carried weight (t)
  mobility?: MobilityMode;
  jumpPower?: number;
  turnRate?: number; // rad/s
  legStyle?: 'biped' | 'reverse' | 'heavy' | 'stalker' | 'pillar' | 'tri' | 'mimic';
  // feet
  traction?: number; // acceleration multiplier
  stability?: number; // recoil/knockback resistance 0..1
  // engine
  power?: number; // engine output, drives speed vs weight
  cooling?: number; // heat dissipated per second
  boostThrust?: number; // boost speed multiplier
  boostCost?: number; // energy/s while boosting
  // power system
  energyCapacity?: number;
  energyRegen?: number;
  // armour
  armorPoints?: number;
  resist?: number; // % reduction while armour holds (0..0.5)
  // head
  sensorRange?: number;
  lockTime?: number; // seconds to lock missiles
  accuracy?: number; // spread multiplier, <1 better
  // arms / shoulders
  hardpoint?: HardpointSize;
  meleeBonus?: number;
  // torso
  twistLimit?: number; // radians
  // utility
  effect?: UtilityEffect;
  effectValue?: number;
}

export interface PartDef {
  id: string;
  category: PartCategory;
  name: string;
  maker: string;
  tier: 1 | 2 | 3 | 4 | 5;
  price: number;
  weight: number; // tonnes
  structure: number; // hit points contributed
  energyDraw: number; // continuous draw, energy/s
  description: string;
  style: string; // visual variant used by the procedural modeller
  stats: PartStats;
  /** Boss reward: cannot be bought, only won. Price is its sell value base. */
  rare?: boolean;
  /** Salvage: dropped by Mimic frames in the Expedition (also rare: not for sale, not in duels). */
  salvage?: boolean;
  /** Lamplighter relic: found in an Expedition cache (also rare: not for sale, not in duels). */
  cache?: boolean;
}

export type WeaponCategory =
  | 'machinegun'
  | 'autocannon'
  | 'shotgun'
  | 'sniper'
  | 'energyRifle'
  | 'laser'
  | 'missile'
  | 'rocket'
  | 'artillery'
  | 'melee'
  | 'assaultRifle'
  | 'smg';

/** Shape and move set of a melee weapon. Hand-held blades swing with the hand; cleaver and lance are forearm-built. */
export type BladeStyle = 'cleaver' | 'lance' | 'katana' | 'sword' | 'greatblade' | 'spear' | 'dagger' | 'longsword';

export type ProjectileKind = 'bullet' | 'shell' | 'pellet' | 'slug' | 'bolt' | 'beam' | 'missile' | 'rocket' | 'artillery' | 'melee';

export type WeaponMount = 'arm' | 'shoulder' | 'any';

export interface WeaponDef {
  id: string;
  category: WeaponCategory;
  name: string;
  maker: string;
  tier: 1 | 2 | 3 | 4 | 5;
  price: number;
  mount: WeaponMount;
  size: HardpointSize;
  weight: number;
  damage: number; // per projectile
  fireRate: number; // shots per second
  range: number; // effective range (m)
  accuracy: number; // 0..1, 1 = perfect
  projectileSpeed: number; // m/s (0 = instant)
  magazine: number; // shots before reload (0 = no magazine, heat/energy only)
  reloadTime: number; // s
  heat: number; // per shot
  energy: number; // per shot
  projectile: ProjectileKind;
  pellets?: number;
  burst?: number; // projectiles per trigger (rocket pods, missile salvo)
  splash?: number; // splash radius
  homing?: number; // turn rate rad/s
  /** Artillery that, with a completed lock, aims at the locked target's predicted position and steers its shells onto it. */
  lockGuided?: boolean;
  /** Light in-flight correction for unguided artillery and rockets when the pilot has a lock (artillery m/s², rockets rad/s). */
  lockAssist?: number;
  description: string;
  color: string; // projectile/glow colour
  /** Boss reward: cannot be bought, only won. */
  rare?: boolean;
  /** Lamplighter relic: found in an Expedition cache. */
  cache?: boolean;
  /**
   * Held in the arm's hand (a gun grip or a hilt). Weapons without it are built into the forearm and replace the hand.
   */
  held?: boolean;
  /** Swung with both hands: takes both arm slots. Stored in one arm slot; the other arm stays empty and grips it too. */
  twoHanded?: boolean;
  /** Melee: blade shape and move set. */
  blade?: BladeStyle;
  /** Melee: half-angle of the strike arc (rad, default 1). */
  arc?: number;
  /** Melee: every enemy in the arc is hit, not only the nearest. */
  cleave?: boolean;
}

export interface Loadout {
  name: string;
  parts: Record<SlotId, string>;
  weapons: {
    armL: string | null;
    armR: string | null;
    shoulderL: string | null;
    shoulderR: string | null;
  };
  paint: { primary: string; secondary: string; glow: string };
  /** Painted emblem and unit number. */
  decal?: import('./decals').Decal;
  /** Per-mount weapon customisation (mods + fire group). Cleared when the weapon changes. */
  tuning?: Partial<Record<'armL' | 'armR' | 'shoulderL' | 'shoulderR', WeaponTuning>>;
  /** Weapon upgrade levels (Mk I = 0 … Mk IV = 3) by weapon id, copied from the pilot profile. */
  levels?: Record<string, number>;
  /** Part refit levels (Mk I = 0 … Mk V = 4) by part id. Not used in duels. */
  partLevels?: Record<string, number>;
  /** Frame Core skill ranks. Not used in duels. */
  cores?: import('../data/garageProgress').CoreRanks;
}

export type ModSlot = 'barrel' | 'core' | 'cooling';

export interface WeaponTuning {
  barrel?: string;
  core?: string;
  cooling?: string;
  group?: 'primary' | 'secondary';
}

export type WeaponSlot = keyof Loadout['weapons'];
export const WEAPON_SLOTS: WeaponSlot[] = ['armL', 'armR', 'shoulderL', 'shoulderR'];
