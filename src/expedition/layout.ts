import type { ArchetypeId } from '../data/archetypes';

/**
 * Souls-like expedition regions: each one is a linear route (no open world).
 * Walkable space is a union of rectangles plus the boss arena (a circle); everything else is cliff.
 * Coordinates in metres, x east, z north.
 */
export interface Rect { x0: number; z0: number; x1: number; z1: number }

export interface BeaconDef { id: string; name: string; x: number; z: number; heading: number }
export interface GateDef {
  id: string;
  /** Centre and size of the gate slab. */
  x: number; z: number; w: number; d: number;
  kind: 'shortcut' | 'boss' | 'link';
  /** The side it opens from: the player must stand where (pos - gate) · side > 0. */
  side: [number, number];
  label: string;
}
export interface EnemyDef { arch: ArchetypeId; x: number; z: number; heading: number; leash: number; aggro: number; elite?: boolean; /** Extra structure multiplier (bosses in later regions). */ power?: number }
export interface CoverDef { x: number; z: number; w: number; d: number; h: number; rot?: number; kind: 'pillar' | 'wall' | 'crate' }

export interface RegionTheme {
  sky: [string, string, string];
  sunColor: string;
  sunIntensity: number;
  sunDir: [number, number, number];
  stars?: number;
  background: string;
  fog: [string, number, number];
  hemi: [string, string, number];
  ground: { base: string; dark: string; light: string; crack: string; plates?: boolean };
  rock: { base: string; joint: string; fleck: string; style: 'columns' | 'strata' | 'panels' };
  cover: string;
  crate: string;
  /** Glowing seams at the cliff feet and around the boss floor. */
  glow: string;
  seams: number;
  fire: string;
  atmosphere: 'day' | 'night' | 'mesa' | 'snow' | 'storm' | 'deep';
  /** image-based light strength (default 0.55); dark underground regions turn it down so floors don't glow grey */
  envIntensity?: number;
}

export interface RegionDef {
  id: string;
  name: string;
  /** One line under the name on the expedition screen. */
  tagline: string;
  difficulty: number;
  /** Credits paid out on top of carried scrap when the boss falls. */
  reward: number;
  bossScrap: number;
  theme: RegionTheme;
  rects: Rect[];
  arena: { x: number; z: number; r: number; name: string };
  zones: { name: string; rect: Rect }[];
  start: { x: number; z: number; heading: number };
  beacons: BeaconDef[];
  gates: GateDef[];
  enemies: EnemyDef[];
  boss: EnemyDef;
  cover: CoverDef[];
  bounds: Rect;
  briefing: string;
  tips: string[];
}

export function walkable(r: RegionDef, x: number, z: number, margin = 0): boolean {
  for (const q of r.rects) if (x >= q.x0 + margin && x <= q.x1 - margin && z >= q.z0 + margin && z <= q.z1 - margin) return true;
  return Math.hypot(x - r.arena.x, z - r.arena.z) <= r.arena.r - margin;
}

export function zoneAt(r: RegionDef, x: number, z: number): string {
  if (Math.hypot(x - r.arena.x, z - r.arena.z) <= r.arena.r) return r.arena.name;
  for (const zn of r.zones) { const q = zn.rect; if (x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1) return zn.name; }
  return '';
}
