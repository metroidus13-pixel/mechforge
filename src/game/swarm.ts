/**
 * Swarm Rush: endless waves on a fixed arena. Each wave is bigger, tougher and better armed than the last.
 * Kills drop materials from the expedition regions you have opened.
 */
import type { ArchetypeId } from '../data/archetypes';
import { MATERIALS, type MaterialId } from '../expedition/crafting';
import { REGIONS } from '../expedition/regions';
import type { ArenaId } from '../data/missions';

export interface SwarmHooks {
  /** Materials you can earn: the ones from regions you have opened. */
  materials: MaterialId[];
  /** Bank materials into the expedition inventory as soon as they drop. */
  loot: (mats: Partial<Record<MaterialId, number>>) => void;
  /** Co-op expedition guest: credits for salvage. */
  bank?: (credits: number) => void;
  best: number;
}

export interface SwarmHud {
  wave: number;
  /** 'fight' while a wave is on, 'break' between waves. */
  state: 'fight' | 'break';
  breakT: number;
  left: number;
  total: number;
  elite: boolean;
  kits: number;
  credits: number;
  best: number;
  mats: Partial<Record<MaterialId, number>>;
}

export interface WaveSpec {
  enemies: ArchetypeId[];
  /** Most enemies on the field at once; the rest arrive as others fall. */
  maxActive: number;
  /** Structure and armour multiplier. */
  hp: number;
  /** Damage multiplier. */
  dmg: number;
  /** Enemy weapon level (0 = Mk I). */
  level: number;
  /** Every fifth wave is led by an elite Alpha. */
  elite: boolean;
}

export const SWARM_ARENAS: { id: ArenaId; name: string; text: string }[] = [
  { id: 'industrial', name: 'Foundry 7', text: 'Tight yards and cover. Waves close in fast.' },
  { id: 'industrial_night', name: 'Foundry 7 · Night', text: 'The same yards after dark, under sodium lamps.' },
  { id: 'mesa', name: 'Red Mesa Quarry', text: 'Open ground. Long sightlines for snipers, both ways.' },
];

/** Archetypes join the pool as the waves climb. */
const POOL: { from: number; arch: ArchetypeId[] }[] = [
  { from: 1, arch: ['scout', 'brawler', 'raider'] },
  { from: 3, arch: ['sniper', 'spotter', 'tactical'] },
  { from: 5, arch: ['heavy', 'reaver', 'lancer', 'mimic_blade', 'mimic_rifle'] },
  { from: 8, arch: ['rampart', 'marshal', 'ravager', 'mimic_templar'] },
];
const ELITE_ARCH: ArchetypeId[] = ['marshal', 'mimic_templar', 'ravager', 'rampart', 'heavy'];

export function waveSpec(n: number, rnd: () => number = Math.random): WaveSpec {
  const pool = POOL.filter((p) => n >= p.from).flatMap((p) => p.arch);
  // the newest arrivals show up a bit more often so each tier is felt
  const fresh = POOL.filter((p) => n >= p.from).at(-1)!.arch;
  const count = Math.min(14, 3 + Math.floor((n - 1) * 0.8));
  const enemies: ArchetypeId[] = [];
  for (let i = 0; i < count; i++) {
    const from = rnd() < 0.35 ? fresh : pool;
    enemies.push(from[Math.floor(rnd() * from.length)]);
  }
  const elite = n % 5 === 0;
  if (elite) enemies.push(ELITE_ARCH[Math.floor(n / 5 - 1) % ELITE_ARCH.length]);
  return {
    enemies,
    maxActive: Math.min(6, 2 + Math.floor(n / 3)),
    hp: Math.min(3.2, 1 + 0.12 * (n - 1)),
    dmg: Math.min(2.2, 1 + 0.06 * (n - 1)),
    level: Math.min(3, Math.floor((n - 1) / 3)),
    elite,
  };
}

/** Materials from every region you have opened (the first one always counts). */
export function swarmMaterials(regionsCleared: string[]): MaterialId[] {
  const open = REGIONS.filter((r, i) => i === 0 || regionsCleared.includes(REGIONS[i - 1].id) || regionsCleared.includes(r.id)).map((r) => r.id);
  return (Object.keys(MATERIALS) as MaterialId[]).filter((m) => open.includes(MATERIALS[m].region));
}

/** What one kill drops. Bigger waves and elites drop more. */
export function rollDrop(mats: MaterialId[], wave: number, elite: boolean, rnd: () => number = Math.random): Partial<Record<MaterialId, number>> {
  const n = 2 + (wave >= 4 ? 1 : 0) + (wave >= 8 ? 1 : 0) + (wave >= 12 ? 1 : 0) + (elite ? 6 : 0);
  return pickMats(mats, n, rnd);
}

/** Clearing a wave drops a crate of materials: bigger every wave, much bigger after an Alpha. */
export function rollWaveBonus(mats: MaterialId[], wave: number, elite: boolean, rnd: () => number = Math.random): Partial<Record<MaterialId, number>> {
  return pickMats(mats, 3 + wave + (elite ? 8 : 0), rnd);
}

function pickMats(mats: MaterialId[], n: number, rnd: () => number): Partial<Record<MaterialId, number>> {
  if (!mats.length) return {};
  const out: Partial<Record<MaterialId, number>> = {};
  for (let i = 0; i < n; i++) {
    // later regions' materials are rarer
    const w = mats.map((_, k) => 1 / (1 + k * 0.35));
    let r = rnd() * w.reduce((a, b) => a + b, 0);
    let k = 0;
    while (k < mats.length - 1 && (r -= w[k]) > 0) k++;
    out[mats[k]] = (out[mats[k]] ?? 0) + 1;
  }
  return out;
}

export const SWARM_BREAK = 8;
export const SWARM_KITS = 2;
/** Clearing a wave regenerates this share of max structure (and all armour) over SWARM_REGEN_TIME seconds. */
export const SWARM_REGEN = 0.7;
export const SWARM_REGEN_TIME = 2.5;
