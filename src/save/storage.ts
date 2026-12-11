import { EMPTY_EXPEDITION, type ExpeditionSave } from '../expedition/Director';
import { BEACONS, GATES } from '../expedition/layout';
import type { Loadout } from '../mech/types';
import { DEFAULT_PLAYER_LOADOUT } from '../data/archetypes';
import { hasPart, PARTS } from '../data/parts';
import { hasWeapon, WEAPONS } from '../data/weapons';
import { hasMod, MAX_LEVEL, WEAPON_MODS } from '../data/weaponMods';
import { MISSIONS } from '../data/missions';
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
  /** Duel-only build, made in the duel garage with every non-boss item unlocked. Separate from the campaign frame. */
  duelLoadout: Loadout | null;
  duelDesigns: Loadout[];
  /** Souls-like expedition progress: last beacon, lit beacons, opened gates, dropped scrap. */
  expedition: ExpeditionSave;
  expeditionClears: number;
  settings: Settings;
}

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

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
  /** "Baby mode": Q toggles a lock-on that keeps the aim on the selected target (for trackpad / no-mouse play). */
  babyMode: boolean;
  /** Optional: F fires primary weapons, G fires secondary (off by default). */
  keyFire: boolean;
}

export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, volume: 0.7, music: 0.5, bloom: true, quality: 'high', invertY: false, shake: true, tutorialSeen: false, babyMode: false, keyFire: false };

function validSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const num = (v: unknown, def: number, lo: number, hi: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
  return {
    sensitivity: num(s.sensitivity, d.sensitivity, 0.3, 2.5),
    volume: num(s.volume, d.volume, 0, 1),
    music: num(s.music, d.music, 0, 1),
    bloom: typeof s.bloom === 'boolean' ? s.bloom : d.bloom,
    quality: s.quality === 'low' || s.quality === 'medium' || s.quality === 'high' || s.quality === 'ultra' ? s.quality : d.quality,
    invertY: s.invertY === true,
    shake: s.shake !== false,
    tutorialSeen: s.tutorialSeen === true,
    babyMode: s.babyMode === true,
    keyFire: s.keyFire === true,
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
    duelLoadout: null,
    duelDesigns: [],
    expedition: structuredClone(EMPTY_EXPEDITION),
    expeditionClears: 0,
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
function validExpedition(e: unknown): ExpeditionSave {
  const out = structuredClone(EMPTY_EXPEDITION);
  if (!e || typeof e !== 'object') return out;
  const x = e as ExpeditionSave;
  const ids = (a: unknown, ok: string[]) => (Array.isArray(a) ? a.filter((s): s is string => typeof s === 'string' && ok.includes(s)) : []);
  const beaconIds = BEACONS.map((b) => b.id), gateIds = GATES.map((g) => g.id);
  out.beacon = typeof x.beacon === 'string' && beaconIds.includes(x.beacon) ? x.beacon : null;
  out.lit = ids(x.lit, beaconIds);
  out.gates = ids(x.gates, gateIds).filter((g) => g !== 'boss' || out.lit.includes('lastlamp'));
  const d = x.drop;
  out.drop = d && typeof d === 'object' && isFinite(d.x) && isFinite(d.z) && isFinite(d.amount) && d.amount > 0 ? { x: d.x, z: d.z, amount: Math.floor(d.amount) } : null;
  return out;
}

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
      duelLoadout: validLoadout(data.duelLoadout) ? stripRare(data.duelLoadout) : null,
      duelDesigns: Array.isArray(data.duelDesigns) ? data.duelDesigns.filter(validLoadout).map(stripRare).slice(0, MAX_DESIGNS) : [],
      expedition: validExpedition(data.expedition),
      expeditionClears: Number(data.expeditionClears) || 0,
      settings: validSettings(data.settings),
    };
  } catch {
    return def;
  }
}

// ---- duel builds: everything unlocked except boss rewards ----

const isRare = (id: string) => PARTS.some((p) => p.id === id && p.rare) || WEAPONS.some((w) => w.id === id && w.rare);

/** Swap boss-reward parts for the stock part and drop boss-reward weapons, so a duel build stays legal. */
export function stripRare(l: Loadout): Loadout {
  const out = structuredClone(l);
  for (const k of Object.keys(out.parts) as (keyof Loadout['parts'])[]) if (isRare(out.parts[k])) out.parts[k] = DEFAULT_PLAYER_LOADOUT.parts[k];
  for (const k of Object.keys(out.weapons) as (keyof Loadout['weapons'])[]) {
    const w = out.weapons[k];
    if (w && isRare(w)) { out.weapons[k] = null; if (out.tuning) delete out.tuning[k]; }
  }
  return out;
}

/** Every weapon at Mk IV, the same for both pilots. */
export const DUEL_LEVELS: Record<string, number> = Object.fromEntries(WEAPONS.map((w) => [w.id, MAX_LEVEL]));

/** The build used in duels: the duel garage's frame, or a copy of the campaign frame until one is made. */
export function duelLoadout(p: Profile): Loadout {
  return { ...(p.duelLoadout ?? stripRare(p.loadout)), levels: DUEL_LEVELS };
}

/**
 * A stand-in profile for the duel garage: every non-boss part, weapon and module owned, every tier open,
 * every weapon at Mk IV. Only its loadout and designs are kept (see fromDuelSandbox).
 */
export function duelSandbox(p: Profile): Profile {
  return {
    ...p,
    credits: 0,
    completed: MISSIONS.map((m) => m.id),
    owned: [...PARTS.filter((x) => !x.rare).map((x) => x.id), ...WEAPONS.filter((x) => !x.rare).map((x) => x.id), ...WEAPON_MODS.map((m) => m.id)],
    weaponLevels: DUEL_LEVELS,
    loadout: p.duelLoadout ?? stripRare(p.loadout),
    designs: p.duelDesigns,
  };
}

export function fromDuelSandbox(p: Profile, sandbox: Profile): Profile {
  return { ...p, duelLoadout: stripRare(sandbox.loadout), duelDesigns: sandbox.designs.map(stripRare) };
}

/** Tier gating: tier 2 after one cleared operation, tier 3 after three, tier 4 after all five. */
export function tierUnlocked(tier: number, completed: number): boolean {
  return tier <= 1 || (tier === 2 && completed >= 1) || (tier === 3 && completed >= 3) || (tier === 4 && completed >= 5) || (tier === 5 && completed >= 10);
}

export function tierRequirement(tier: number): number {
  return tier <= 1 ? 0 : tier === 2 ? 1 : tier === 3 ? 3 : tier === 4 ? 5 : 10;
}

export function saveProfile(p: Profile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or disabled: progress stays in memory */
  }
}
