import { EMPTY_EXPEDITION, type ExpeditionSave } from '../expedition/Director';
import { REGIONS } from '../expedition/regions';
import { ECHO_LOGS } from '../expedition/story';
import { CORE_NODES, REFIT_MAX, coresEarned, coresSpent, type CoreRanks } from '../data/garageProgress';

/** Echo-log sets completed (all logs of a region found): each is worth a Frame Core. */
export function logSets(p: Profile): number {
  return REGIONS.filter((r) => { const ids = ECHO_LOGS.filter((l) => l.region === r.id).map((l) => l.id); return ids.length > 0 && ids.every((id) => p.expedition.logs.includes(id)); }).length;
}
/** Frame Cores earned and not yet spent. */
export function coresAvailable(p: Profile): number { return coresEarned(p, logSets(p)) - coresSpent(p.cores); }
import { WORLD_BEACONS, WORLD_GATES } from '../expedition/world';
import { ITEMS, MATERIALS, type Inventory } from '../expedition/crafting';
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
  /** Part refit levels by part id (garage progression). */
  partLevels: Record<string, number>;
  /** Frame Core skill ranks. */
  cores: CoreRanks;
  /** Champions defeated (optional expedition elites). */
  champions: string[];
  /** Pilot experience; rank is derived from it. */
  xp: number;
  /** Bounty board contracts (generated, repeatable). */
  contracts: MissionDef[];
  /** Fastest victory per mission id, in seconds. */
  bestTimes: Record<string, number>;
  duelWins: number;
  /** Swarm Rush: highest wave cleared, and runs played. */
  swarmBest: number;
  swarmRuns: number;
  duelLosses: number;
  /** Duel-only build, made in the duel garage with every non-boss item unlocked. Separate from the campaign frame. */
  duelLoadout: Loadout | null;
  duelDesigns: Loadout[];
  /** Souls-like expedition progress per region: last beacon, lit beacons, opened gates, dropped scrap. */
  expedition: ExpeditionSave;
  expeditionClears: number;
  /** Regions whose boss has fallen (opens the next region). */
  regionsCleared: string[];
  /** Bounty contracts won (counts toward renown). */
  bountiesWon: number;
  settings: Settings;
}

export type Quality = 'performance' | 'low' | 'medium' | 'high' | 'ultra';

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

export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, volume: 0.7, music: 0.5, bloom: true, quality: 'low', invertY: false, shake: true, tutorialSeen: false, babyMode: false, keyFire: false };

function validSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const num = (v: unknown, def: number, lo: number, hi: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
  return {
    sensitivity: num(s.sensitivity, d.sensitivity, 0.3, 2.5),
    volume: num(s.volume, d.volume, 0, 1),
    music: num(s.music, d.music, 0, 1),
    bloom: typeof s.bloom === 'boolean' ? s.bloom : d.bloom,
    quality: s.quality === 'performance' || s.quality === 'low' || s.quality === 'medium' || s.quality === 'high' || s.quality === 'ultra' ? s.quality : d.quality,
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
    partLevels: {},
    cores: {},
    champions: [],
    xp: 0,
    contracts: [],
    bestTimes: {},
    duelWins: 0,
    swarmBest: 0,
    swarmRuns: 0,
    duelLosses: 0,
    duelLoadout: null,
    duelDesigns: [],
    expedition: structuredClone(EMPTY_EXPEDITION),
    expeditionClears: 0,
    regionsCleared: [],
    bountiesWon: 0,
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
  return { ...l, levels: p.weaponLevels, partLevels: p.partLevels, cores: p.cores };
}

/**
 * The expedition save (one world). Older saves kept one run per region in local ids, or a single
 * Ashfall run at the top level: their lit beacons and opened gates carry over, prefixed with the region.
 */
/** Regions you have set foot in: saved ones, plus any with a lit beacon, plus the first. */
function validExpedition(e: unknown): ExpeditionSave {
  const out = validExpeditionCore(e);
  const saved = e && typeof e === 'object' && Array.isArray((e as { visited?: unknown }).visited) ? (e as { visited: unknown[] }).visited : [];
  const regionIds = REGIONS.map((r) => r.id);
  const v = new Set<string>([regionIds[0], ...out.lit.map((g) => g.split(':')[0]), ...saved.filter((s): s is string => typeof s === 'string')]);
  out.visited = regionIds.filter((id) => v.has(id));
  const x = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>;
  const strs = (a: unknown) => (Array.isArray(a) ? a.filter((t): t is string => typeof t === 'string') : []);
  out.seen = strs(x.seen);
  out.logs = strs(x.logs).filter((id) => ECHO_LOGS.some((l) => l.id === id));
  out.gifts = Array.isArray(x.gifts) ? x.gifts.filter((n): n is number => typeof n === 'number') : [];
  out.talks = Math.max(0, Math.floor(Number(x.talks) || 0));
  out.caches = strs(x.caches);
  out.time = Math.max(0, Number(x.time) || 0);
  return out;
}

function validExpeditionCore(e: unknown): ExpeditionSave {
  const out = structuredClone(EMPTY_EXPEDITION);
  if (!e || typeof e !== 'object') return out;
  const beaconIds = WORLD_BEACONS.map((b) => b.gid), gateIds = WORLD_GATES.map((g) => g.gid);
  const ids = (a: unknown, ok: string[], prefix = '') => (Array.isArray(a) ? a.filter((s): s is string => typeof s === 'string').map((s) => prefix + s).filter((s) => ok.includes(s)) : []);
  const x = e as Partial<ExpeditionSave> & Record<string, unknown>;
  if (!('inv' in x) && !('lit' in x)) {
    // per-region record
    for (const r of REGIONS) {
      const q = x[r.id] as Partial<ExpeditionSave> | undefined;
      if (!q) continue;
      out.lit.push(...ids(q.lit, beaconIds, `${r.id}:`));
      out.gates.push(...ids(q.gates, gateIds, `${r.id}:`));
    }
    return out;
  }
  if (!('inv' in x)) {
    // a single Ashfall run from before regions
    out.lit = ids(x.lit, beaconIds, 'ashfall:');
    out.gates = ids(x.gates, gateIds, 'ashfall:');
    return out;
  }
  out.beacon = typeof x.beacon === 'string' && beaconIds.includes(x.beacon) ? x.beacon : null;
  out.lit = ids(x.lit, beaconIds);
  out.gates = ids(x.gates, gateIds);
  const d = x.drop;
  out.drop = d && typeof d === 'object' && isFinite(d.x) && isFinite(d.z) && isFinite(d.amount) && d.amount > 0 ? { x: d.x, z: d.z, amount: Math.floor(d.amount) } : null;
  out.scrap = Math.max(0, Math.floor(Number(x.scrap) || 0));
  out.taken = Array.isArray(x.taken) ? x.taken.filter((t): t is string => typeof t === 'string') : [];
  const inv = x.inv as Inventory | undefined;
  const count = (o: unknown, keys: string[]) => Object.fromEntries(Object.entries((o && typeof o === 'object' ? o : {}) as Record<string, unknown>).filter(([k, v]) => keys.includes(k) && typeof v === 'number' && v > 0).map(([k, v]) => [k, Math.floor(v as number)]));
  out.inv = { materials: count(inv?.materials, Object.keys(MATERIALS)), items: count(inv?.items, ITEMS.map((i) => i.id)) };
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
      partLevels: Object.fromEntries(Object.entries((data.partLevels ?? {}) as Record<string, unknown>).filter(([k, v]) => hasPart(k) && typeof v === 'number').map(([k, v]) => [k, Math.max(0, Math.min(REFIT_MAX, Math.floor(v as number)))])),
      cores: Object.fromEntries(Object.entries((data.cores ?? {}) as Record<string, unknown>).filter(([k, v]) => CORE_NODES.some((n) => n.id === k) && typeof v === 'number').map(([k, v]) => [k, Math.max(0, Math.min(CORE_NODES.find((n) => n.id === k)!.max, Math.floor(v as number)))])),
      champions: Array.isArray(data.champions) ? data.champions.filter((c: unknown): c is string => typeof c === 'string') : [],
      designs: Array.isArray(data.designs) ? data.designs.filter(validLoadout).slice(0, MAX_DESIGNS) : [],
      xp: typeof data.xp === 'number' && isFinite(data.xp) ? Math.max(0, Math.floor(data.xp)) : 0,
      contracts: Array.isArray(data.contracts) ? data.contracts.filter(validContract).slice(0, 5) : [],
      bestTimes: Object.fromEntries(Object.entries(data.bestTimes ?? {}).filter(([k, v]) => typeof k === 'string' && typeof v === 'number' && isFinite(v) && v > 0)),
      duelWins: Number(data.duelWins) || 0,
      swarmBest: Math.max(0, Math.floor(Number(data.swarmBest) || 0)),
      swarmRuns: Math.max(0, Math.floor(Number(data.swarmRuns) || 0)),
      duelLosses: Number(data.duelLosses) || 0,
      duelLoadout: validLoadout(data.duelLoadout) ? stripRare(data.duelLoadout) : null,
      duelDesigns: Array.isArray(data.duelDesigns) ? data.duelDesigns.filter(validLoadout).map(stripRare).slice(0, MAX_DESIGNS) : [],
      expedition: validExpedition(data.expedition),
      expeditionClears: Number(data.expeditionClears) || 0,
      // saves from before regions: one Ashfall clear counts as clearing Ashfall
      regionsCleared: Array.isArray(data.regionsCleared)
        ? data.regionsCleared.filter((id): id is string => typeof id === 'string' && REGIONS.some((r) => r.id === id))
        : Number(data.expeditionClears) > 0 ? ['ashfall'] : [],
      bountiesWon: Number(data.bountiesWon) || 0,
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
  return { ...(p.duelLoadout ?? stripRare(p.loadout)), levels: DUEL_LEVELS, partLevels: {}, cores: {} };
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
    partLevels: {},
    cores: {},
    loadout: p.duelLoadout ?? stripRare(p.loadout),
    designs: p.duelDesigns,
  };
}

export function fromDuelSandbox(p: Profile, sandbox: Profile): Profile {
  return { ...p, duelLoadout: stripRare(sandbox.loadout), duelDesigns: sandbox.designs.map(stripRare) };
}

/**
 * Renown: how far the pilot has got. Clearing a region is worth 6, each beacon lit 1, each bounty won 1.
 * Operations cleared in the old campaign still count (2 each), so older saves keep their unlocks.
 */
export function renown(p: Profile): number {
  const lit = p.expedition.lit.length;
  return p.completed.length * 2 + p.regionsCleared.length * 6 + lit + p.bountiesWon;
}

/** Tier gating by renown: tier 2 at 2, tier 3 at 6 (first region), tier 4 at 12, tier 5 at 18. */
export function tierUnlocked(tier: number, renownPts: number): boolean {
  return renownPts >= tierRequirement(tier);
}

export function tierRequirement(tier: number): number {
  return tier <= 1 ? 0 : tier === 2 ? 2 : tier === 3 ? 6 : tier === 4 ? 12 : 18;
}

/** A region is open once the one before it is cleared. */
export function regionOpen(p: Profile, index: number): boolean {
  return index === 0 || p.regionsCleared.includes(REGIONS[index - 1].id) || p.regionsCleared.includes(REGIONS[index].id);
}

export function saveProfile(p: Profile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or disabled: progress stays in memory */
  }
}
