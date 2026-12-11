import type { ArchetypeId } from '../data/archetypes';

/**
 * Souls-like expedition level "Ashfall Foundry": one linear route (no open world).
 * Walkable space is a union of rectangles plus the boss crucible (a circle); everything else is cliff.
 * Coordinates in metres, x east, z north.
 */
export interface Rect { x0: number; z0: number; x1: number; z1: number }

export interface BeaconDef { id: string; name: string; x: number; z: number; heading: number }
export interface GateDef {
  id: string;
  /** Centre and size of the gate slab. */
  x: number; z: number; w: number; d: number;
  kind: 'shortcut' | 'boss';
  /** Shortcut: the side it opens from (the player must stand where (pos - gate) · side > 0). */
  side?: [number, number];
  label: string;
}
export interface EnemyDef { arch: ArchetypeId; x: number; z: number; heading: number; leash: number; aggro: number; elite?: boolean }
export interface CoverDef { x: number; z: number; w: number; d: number; h: number; rot?: number; kind: 'pillar' | 'wall' | 'crate' }

export const ZONE_RECTS: Rect[] = [
  { x0: -25, z0: -25, x1: 25, z1: 245 }, // I · Slag Road (north)
  { x0: -25, z0: 200, x1: 145, z1: 245 }, // turn east along the furnace wall
  { x0: 95, z0: -70, x1: 145, z1: 245 }, // II · Furnace Halls (south)
  { x0: 25, z0: 8, x1: 95, z1: 32 }, // shortcut passage back to the Gatehouse
  { x0: 95, z0: -70, x1: 285, z1: -20 }, // III · Crucible Approach (east)
  { x0: 280, z0: -60, x1: 305, z1: -30 }, // crucible mouth
];
export const CRUCIBLE = { x: 350, z: -45, r: 50 };

export const ZONES: { name: string; rect: Rect }[] = [
  { name: 'Slag Road', rect: ZONE_RECTS[0] },
  { name: 'Furnace Halls', rect: ZONE_RECTS[2] },
  { name: 'Crucible Approach', rect: ZONE_RECTS[4] },
  { name: 'The Crucible', rect: { x0: 300, z0: -95, x1: 400, z1: 5 } },
];

export const START: { x: number; z: number; heading: number } = { x: 0, z: -8, heading: 0 };

export const BEACONS: BeaconDef[] = [
  { id: 'gatehouse', name: 'Gatehouse Beacon', x: 0, z: 2, heading: 0 },
  { id: 'cinder', name: 'Cinder Hall Beacon', x: 120, z: 222, heading: Math.PI },
  { id: 'lastlamp', name: 'Last Lamp Beacon', x: 258, z: -45, heading: Math.PI / 2 },
];

export const GATES: GateDef[] = [
  // opened from the Furnace Halls side, it links the halls back to the Gatehouse beacon
  { id: 'sc_gatehouse', x: 92, z: 20, w: 2, d: 24, kind: 'shortcut', side: [1, 0], label: 'Open shortcut gate' },
  { id: 'boss', x: 292, z: -45, w: 2, d: 30, kind: 'boss', label: 'Enter the Crucible' },
];

export const ENEMIES: EnemyDef[] = [
  // I · Slag Road: one at a time, teaching the basics
  { arch: 'scout', x: 0, z: 65, heading: Math.PI, leash: 45, aggro: 75 },
  { arch: 'brawler', x: 12, z: 120, heading: Math.PI, leash: 45, aggro: 65 },
  { arch: 'sniper', x: -12, z: 185, heading: Math.PI, leash: 35, aggro: 110 },
  { arch: 'tactical', x: 55, z: 222, heading: -Math.PI / 2, leash: 40, aggro: 70 },
  // II · Furnace Halls: tighter, with an elite heavy guarding the middle
  { arch: 'raider', x: 112, z: 170, heading: Math.PI, leash: 45, aggro: 70 },
  { arch: 'heavy', x: 125, z: 110, heading: Math.PI, leash: 40, aggro: 70, elite: true },
  { arch: 'scout', x: 108, z: 95, heading: Math.PI, leash: 40, aggro: 70 },
  { arch: 'spotter', x: 132, z: 35, heading: Math.PI, leash: 35, aggro: 100 },
  { arch: 'brawler', x: 112, z: -40, heading: 0, leash: 40, aggro: 65 },
  // III · Crucible Approach: the new frames, ending with an elite Ravager
  { arch: 'reaver', x: 165, z: -45, heading: -Math.PI / 2, leash: 45, aggro: 70 },
  { arch: 'lancer', x: 215, z: -62, heading: -Math.PI / 2, leash: 30, aggro: 110 },
  { arch: 'rampart', x: 205, z: -30, heading: -Math.PI / 2, leash: 35, aggro: 80 },
  { arch: 'ravager', x: 240, z: -45, heading: -Math.PI / 2, leash: 35, aggro: 70, elite: true },
];

export const BOSS: EnemyDef = { arch: 'boss_warden', x: 365, z: -45, heading: -Math.PI / 2, leash: 999, aggro: 70 };

export const COVER: CoverDef[] = [
  // Slag Road
  { x: -10, z: 40, w: 6, d: 2, h: 5, kind: 'wall' },
  { x: 12, z: 85, w: 3, d: 3, h: 9, kind: 'pillar' },
  { x: -14, z: 100, w: 3, d: 3, h: 9, kind: 'pillar' },
  { x: 6, z: 150, w: 8, d: 2, h: 5, kind: 'wall' },
  { x: -8, z: 165, w: 4, d: 4, h: 3, kind: 'crate' },
  { x: 14, z: 200, w: 4, d: 4, h: 3, kind: 'crate' },
  { x: 40, z: 210, w: 2, d: 8, h: 5, kind: 'wall' },
  { x: 80, z: 232, w: 3, d: 3, h: 9, kind: 'pillar' },
  // Furnace Halls: a colonnade
  ...[200, 165, 130, 95, 60, 25, -10, -45].flatMap((z, i) => [
    { x: 103, z, w: 3, d: 3, h: 11, kind: 'pillar' as const },
    { x: 137, z: z - 10, w: 3, d: 3, h: 11, kind: 'pillar' as const },
    ...(i % 2 ? [{ x: 120, z: z - 5, w: 7, d: 2, h: 5, kind: 'wall' as const }] : []),
  ]),
  // Crucible Approach
  { x: 155, z: -30, w: 4, d: 4, h: 3, kind: 'crate' },
  { x: 180, z: -58, w: 2, d: 8, h: 5, kind: 'wall' },
  { x: 195, z: -40, w: 3, d: 3, h: 10, kind: 'pillar' },
  { x: 225, z: -52, w: 2, d: 8, h: 5, kind: 'wall' },
  { x: 230, z: -28, w: 4, d: 4, h: 3, kind: 'crate' },
  // Crucible: four broken columns
  { x: 335, z: -70, w: 4, d: 4, h: 8, kind: 'pillar' },
  { x: 335, z: -20, w: 4, d: 4, h: 8, kind: 'pillar' },
  { x: 375, z: -70, w: 4, d: 4, h: 8, kind: 'pillar' },
  { x: 375, z: -20, w: 4, d: 4, h: 8, kind: 'pillar' },
];

export const BOUNDS = { x0: -60, z0: -110, x1: 420, z1: 285 };

export function walkable(x: number, z: number, margin = 0): boolean {
  for (const r of ZONE_RECTS) if (x >= r.x0 + margin && x <= r.x1 - margin && z >= r.z0 + margin && z <= r.z1 - margin) return true;
  return Math.hypot(x - CRUCIBLE.x, z - CRUCIBLE.z) <= CRUCIBLE.r - margin;
}

export function zoneAt(x: number, z: number): string {
  if (Math.hypot(x - CRUCIBLE.x, z - CRUCIBLE.z) <= CRUCIBLE.r) return 'The Crucible';
  for (const zn of ZONES) { const r = zn.rect; if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return zn.name; }
  return '';
}
