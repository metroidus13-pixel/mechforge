import type { Loadout } from '../mech/types';
import { DEFAULT_PLAYER_LOADOUT } from '../data/archetypes';
import { hasPart, PARTS } from '../data/parts';
import { hasWeapon, WEAPONS } from '../data/weapons';
import { hasMod, MAX_LEVEL } from '../data/weaponMods';
import { validContract } from '../data/contracts';
import { validDecal } from '../mech/decals';
import type { MissionDef } from '../data/missions';

const KEY = 'mechforge.profile';
export const SAVE_VERSION = 4;
export const MAX_DESIGNS = 8;

/** Items every pilot starts with: all zero-cost parts and weapons. */
export function starterItems(): string[] {
  return [...PARTS.filter((p) => p.price === 0).map((p) => p.id), ...WEAPONS.filter((w) => w.price === 0).map((w) => w.id)];
}

export interface Profile {
  version: number;
  credits: number;
  completed: string[];
  wins: number;
  losses: number;
  kills: number;
  loadout: Loadout;
  owned: string[];
  designs: Loadout[];
  weaponLevels: Record<string, number>;
  /** Pilot experience; rank is derived from it. */
  xp: number;
  /** Bounty board contracts (generated, repeatable). */
  contracts: MissionDef[];
  /** Fastest victory per mission id, in seconds. */
  bestTimes: Record<string, number>;
  duelWins: number;
  duelLosses: number;
  settings: Settings;
}

export type Quality = 'low' | 'medium' | 'high';

export interface Settings {
  sensitivity: number;
  volume: number;
  music: number;
  bloom: boolean;
  quality: Quality;
  invertY: boolean;
  shake: boolean;
  /** Set once the first-deploy controls briefing has been dismissed. */
  tutorialSeen: boolean;
}

export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, volume: 0.7, music: 0.5, bloom: true, quality: 'high', invertY: false, shake: true, tutorialSeen: false };

function validSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const num = (v: unknown, def: number, lo: number, hi: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
  return {
    sensitivity: num(s.sensitivity, d.sensitivity, 0.3, 2.5),
    volume: num(s.volume, d.volume, 0, 1),
    music: num(s.music, d.music, 0, 1),
    bloom: typeof s.bloom === 'boolean' ? s.bloom : d.bloom,
    quality: s.quality === 'low' || s.quality === 'medium' || s.quality === 'high' ? s.quality : d.quality,
    invertY: s.invertY === true,
    shake: s.shake !== false,
    tutorialSeen: s.tutorialSeen === true,
  };
}

export function defaultProfile(): Profile {
  return {
    version: SAVE_VERSION,
    credits: 3000,
    completed: [],
    wins: 0,
    losses: 0,
    kills: 0,
    loadout: structuredClone(DEFAULT_PLAYER_LOADOUT),
    owned: starterItems(),
    designs: [],
    weaponLevels: {},
    xp: 0,
    contracts: [],
    bestTimes: {},
    duelWins: 0,
    duelLosses: 0,
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function validLoadout(l: unknown): l is Loadout {
  if (!l || typeof l !== 'object') return false;
  const x = l as Loadout;
  if (!x.parts || !x.weapons || !x.paint) return false;
  for (const id of Object.values(x.parts)) if (typeof id !== 'string' || !hasPart(id)) return false;
  for (const id of Object.values(x.weapons)) if (id !== null && (typeof id !== 'string' || !hasWeapon(id))) return false;
  if (!Object.keys(DEFAULT_PLAYER_LOADOUT.parts).every((k) => k in x.parts)) return false;
  // drop unknown mods rather than rejecting the whole design
  if (x.tuning && typeof x.tuning === 'object') {
    for (const t of Object.values(x.tuning)) {
      if (!t) continue;
      for (const k of ['barrel', 'core', 'cooling'] as const) if (t[k] && !hasMod(t[k]!)) delete t[k];
      if (t.group && t.group !== 'primary' && t.group !== 'secondary') delete t.group;
    }
  } else delete x.tuning;
  const d = validDecal(x.decal);
  if (d) x.decal = d; else delete x.decal;
  return true;
}

/** The loadout with the pilot's weapon upgrade levels attached, as used for stats, preview and combat. */
export function battleLoadout(p: Profile, l: Loadout = p.loadout): Loadout {
  return { ...l, levels: p.weaponLevels };
}

/** Load and validate the saved profile, falling back to defaults for anything missing or invalid. */
export function loadProfile(): Profile {
  const def = defaultProfile();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return def;
    const data = JSON.parse(raw) as Partial<Profile>;
    if (typeof data !== 'object' || !data) return def;
    return {
      version: SAVE_VERSION,
      credits: typeof data.credits === 'number' && isFinite(data.credits) ? Math.max(0, Math.floor(data.credits)) : def.credits,
      completed: Array.isArray(data.completed) ? data.completed.filter((s) => typeof s === 'string') : [],
      wins: Number(data.wins) || 0,
      losses: Number(data.losses) || 0,
      kills: Number(data.kills) || 0,
      loadout: validLoadout(data.loadout) ? data.loadout : def.loadout,
      // v1 saves had no inventory: start them with the starter set
      owned: Array.from(new Set([...starterItems(), ...(Array.isArray(data.owned) ? data.owned.filter((id) => typeof id === 'string' && (hasPart(id) || hasWeapon(id) || hasMod(id))) : [])])),
      weaponLevels: Object.fromEntries(Object.entries(data.weaponLevels ?? {}).filter(([k, v]) => hasWeapon(k) && typeof v === 'number').map(([k, v]) => [k, Math.max(0, Math.min(MAX_LEVEL, Math.floor(v as number)))])),
      designs: Array.isArray(data.designs) ? data.designs.filter(validLoadout).slice(0, MAX_DESIGNS) : [],
      xp: typeof data.xp === 'number' && isFinite(data.xp) ? Math.max(0, Math.floor(data.xp)) : 0,
      contracts: Array.isArray(data.contracts) ? data.contracts.filter(validContract).slice(0, 3) : [],
      bestTimes: Object.fromEntries(Object.entries(data.bestTimes ?? {}).filter(([k, v]) => typeof k === 'string' && typeof v === 'number' && isFinite(v) && v > 0)),
      duelWins: Number(data.duelWins) || 0,
      duelLosses: Number(data.duelLosses) || 0,
      settings: validSettings(data.settings),
    };
  } catch {
    return def;
  }
}

/** Tier gating: tier 2 after one cleared operation, tier 3 after three, tier 4 after all five. */
export function tierUnlocked(tier: number, completed: number): boolean {
  return tier <= 1 || (tier === 2 && completed >= 1) || (tier === 3 && completed >= 3) || (tier === 4 && completed >= 5);
}

export function tierRequirement(tier: number): number {
  return tier <= 1 ? 0 : tier === 2 ? 1 : tier === 3 ? 3 : 5;
}

export function saveProfile(p: Profile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or disabled: progress stays in memory */
  }
}
