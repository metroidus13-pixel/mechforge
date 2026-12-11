import type { BeaconDef, CoverDef, EnemyDef, GateDef, Rect, RegionDef } from './layout';
import { walkable as regionWalkable } from './layout';
import { REGIONS, WORLD_SCALE, calmNear, scaleCover, scaleEnemy, scaleGate, scaleRect } from './regions';

/**
 * The expedition as one connected world: every region placed at an offset, joined by passages.
 * A passage is sealed until the boss of the region before it falls.
 * Region data stays in local coordinates (regions.ts); this file maps it into world space.
 */

export interface Placed {
  region: RegionDef;
  index: number;
  ox: number;
  oz: number;
  /** World-space bounds of the region's content. */
  bounds: Rect;
}

export interface LinkDef {
  /** The region whose boss opens this passage. */
  from: string;
  to: string;
  name: string;
  rects: Rect[];
  gate: GateDef;
  enemies: EnemyDef[];
  cover: CoverDef[];
}

const OFFSETS: Record<string, [number, number]> = {
  rustgate: [0, 0],
  ashfall: [62, 725],
  mirage: [600, 760],
  citadel: [1060, 460],
  frostline: [1080, 1208],
  tempest: [1062, 2000],
  sunken: [1084, 2750],
  anvil: [1166, 3505],
};

export const PLACED: Placed[] = REGIONS.map((region, index) => {
  const [ox, oz] = OFFSETS[region.id].map((v) => v * WORLD_SCALE);
  const b = region.bounds;
  return { region, index, ox, oz, bounds: { x0: b.x0 + ox, z0: b.z0 + oz, x1: b.x1 + ox, z1: b.z1 + oz } };
});

const P = Math.PI;
const RAW_LINKS: LinkDef[] = [
  {
    from: 'rustgate', to: 'ashfall', name: 'Ash Stair',
    rects: [{ x0: 50, z0: 580, x1: 74, z1: 702 }],
    gate: { id: 'link:rustgate', x: 62, z: 598, w: 24, d: 2, kind: 'link', side: [0, -1], label: 'Sealed until Goliath falls' },
    enemies: [],
    cover: [],
  },
  {
    from: 'ashfall', to: 'mirage', name: 'Cinder Pass',
    rects: [{ x0: 455, z0: 668, x1: 612, z1: 692 }, { x0: 588, z0: 668, x1: 612, z1: 737 }],
    gate: { id: 'link:ashfall', x: 470, z: 680, w: 2, d: 24, kind: 'link', side: [-1, 0], label: 'Sealed until the Ashen Warden falls' },
    enemies: [{ arch: 'raider', x: 560, z: 680, heading: -P / 2, leash: 30, aggro: 50 }],
    cover: [{ x: 520, z: 675, w: 4, d: 4, h: 3, kind: 'crate' }],
  },
  {
    from: 'mirage', to: 'citadel', name: 'Iron Road',
    rects: [{ x0: 705, z0: 376, x1: 1072, z1: 400 }, { x0: 1048, z0: 376, x1: 1072, z1: 437 }],
    gate: { id: 'link:mirage', x: 720, z: 388, w: 2, d: 24, kind: 'link', side: [-1, 0], label: 'Sealed until Nightmare falls' },
    enemies: [
      { arch: 'spotter', x: 860, z: 392, heading: -P / 2, leash: 35, aggro: 60 },
      { arch: 'heavy', x: 960, z: 385, heading: -P / 2, leash: 35, aggro: 50 },
    ],
    cover: [
      { x: 830, z: 382, w: 4, d: 4, h: 3, kind: 'crate' },
      { x: 905, z: 394, w: 8, d: 2, h: 4, kind: 'wall' },
      { x: 1000, z: 380, w: 3, d: 3, h: 10, kind: 'pillar' },
    ],
  },
  {
    from: 'citadel', to: 'frostline', name: 'Deep Line',
    rects: [{ x0: 1068, z0: 1098, x1: 1092, z1: 1190 }],
    gate: { id: 'link:citadel', x: 1080, z: 1116, w: 24, d: 2, kind: 'link', side: [0, -1], label: 'Sealed until the Colossus falls' },
    enemies: [{ arch: 'mimic_rifle', x: 1080, z: 1160, heading: P, leash: 25, aggro: 40 }],
    cover: [{ x: 1074, z: 1145, w: 4, d: 4, h: 3, kind: 'crate' }],
  },
  {
    from: 'frostline', to: 'tempest', name: 'Whiteout Pass',
    rects: [{ x0: 1050, z0: 1880, x1: 1074, z1: 1985 }],
    gate: { id: 'link:frostline', x: 1062, z: 1898, w: 24, d: 2, kind: 'link', side: [0, -1], label: 'Sealed until Hoarfrost falls' },
    enemies: [{ arch: 'mimic_blade', x: 1062, z: 1945, heading: P, leash: 25, aggro: 40 }],
    cover: [{ x: 1056, z: 1925, w: 4, d: 4, h: 3, kind: 'crate' }],
  },
  {
    from: 'tempest', to: 'sunken', name: 'Flooded Stair',
    rects: [{ x0: 1072, z0: 2636, x1: 1096, z1: 2735 }],
    gate: { id: 'link:tempest', x: 1084, z: 2656, w: 24, d: 2, kind: 'link', side: [0, -1], label: 'Sealed until the Herald falls' },
    enemies: [{ arch: 'mimic_templar', x: 1084, z: 2700, heading: P, leash: 25, aggro: 40 }],
    cover: [{ x: 1078, z: 2685, w: 4, d: 4, h: 3, kind: 'crate' }],
  },
  {
    from: 'sunken', to: 'anvil', name: 'Last Descent',
    rects: [{ x0: 1154, z0: 3394, x1: 1178, z1: 3490 }],
    gate: { id: 'link:sunken', x: 1166, z: 3414, w: 24, d: 2, kind: 'link', side: [0, -1], label: 'Sealed until Maelstrom falls' },
    enemies: [{ arch: 'mimic_blade', x: 1166, z: 3455, heading: P, leash: 25, aggro: 40 }],
    cover: [{ x: 1160, z: 3440, w: 4, d: 4, h: 3, kind: 'crate' }],
  },
];

/** Passages, scaled with the world. */
export const LINKS: LinkDef[] = RAW_LINKS.map((l) => ({
  ...l,
  rects: l.rects.map(scaleRect),
  gate: scaleGate(l.gate),
  enemies: l.enemies.map((e) => calmNear(scaleEnemy(e), PLACED.flatMap((p) => p.region.beacons.map((b) => ({ x: b.x + p.ox, z: b.z + p.oz }))))),
  cover: l.cover.map(scaleCover),
}));

export const WORLD_BOUNDS: Rect = {
  x0: Math.min(...PLACED.map((p) => p.bounds.x0)) - 20,
  z0: Math.min(...PLACED.map((p) => p.bounds.z0)) - 20,
  x1: Math.max(...PLACED.map((p) => p.bounds.x1)) + 20,
  z1: Math.max(...PLACED.map((p) => p.bounds.z1)) + 20,
};

export const placedOf = (id: string): Placed => PLACED.find((p) => p.region.id === id)!;

/** Walkable anywhere in the world (regions and passages). */
export function worldWalkable(x: number, z: number, margin = 0): boolean {
  for (const p of PLACED) {
    const b = p.bounds;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    if (regionWalkable(p.region, x - p.ox, z - p.oz, margin)) return true;
  }
  for (const l of LINKS) for (const r of l.rects) if (x >= r.x0 + margin && x <= r.x1 - margin && z >= r.z0 + margin && z <= r.z1 - margin) return true;
  return false;
}

/** The region a point belongs to: inside its walkable area, else the nearest region by bounds. Passages belong to the region they leave. */
export function regionAt(x: number, z: number): Placed {
  for (const p of PLACED) if (regionWalkable(p.region, x - p.ox, z - p.oz)) return p;
  for (const l of LINKS) for (const r of l.rects) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return placedOf(l.from);
  let best = PLACED[0], bd = Infinity;
  for (const p of PLACED) {
    const b = p.bounds;
    const dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1);
    const d = Math.hypot(dx, dz);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

/** World-space beacons with global ids ("region:beacon"). */
export interface WorldBeacon extends BeaconDef { region: string; gid: string }
export const WORLD_BEACONS: WorldBeacon[] = PLACED.flatMap((p) => p.region.beacons.map((b) => ({ ...b, x: b.x + p.ox, z: b.z + p.oz, region: p.region.id, gid: `${p.region.id}:${b.id}` })));

export interface WorldGate extends GateDef { region: string; gid: string; link?: LinkDef }
export const WORLD_GATES: WorldGate[] = [
  ...PLACED.flatMap((p) => p.region.gates.map((g) => ({ ...g, x: g.x + p.ox, z: g.z + p.oz, region: p.region.id, gid: `${p.region.id}:${g.id}` }))),
  ...LINKS.map((l) => ({ ...l.gate, region: l.from, gid: l.gate.id, link: l })),
];

export function zoneAtWorld(x: number, z: number): string {
  for (const p of PLACED) {
    const r = p.region, lx = x - p.ox, lz = z - p.oz;
    if (Math.hypot(lx - r.arena.x, lz - r.arena.z) <= r.arena.r) return r.arena.name;
    for (const zn of r.zones) { const q = zn.rect; if (lx >= q.x0 && lx <= q.x1 && lz >= q.z0 && lz <= q.z1) return zn.name; }
  }
  for (const l of LINKS) for (const r of l.rects) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return l.name;
  return '';
}

/** The first beacon of the first region: where a fresh expedition begins. */
export const WORLD_START = { x: PLACED[0].region.start.x + PLACED[0].ox, z: PLACED[0].region.start.z + PLACED[0].oz, heading: PLACED[0].region.start.heading };
