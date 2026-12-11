import { CHAMPIONS, type ChampionDef } from './champions';
import { LINKS, PLACED, WORLD_BEACONS, WORLD_GATES, worldWalkable } from './world';

/**
 * Where the optional content sits: worked out once from the world layout, the same for every player.
 *  - A champion stands in the most out-of-the-way open ground of its region: far from beacons, gates, the boss arena and other enemies.
 *  - Caches hide against the cliffs, far from beacons and from each other.
 */
export interface ChampionSpot { def: ChampionDef; x: number; z: number; heading: number }
export interface CacheSpot { id: string; region: string; slot: 0 | 1; x: number; z: number; heading: number }

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

let cache: { champions: ChampionSpot[]; caches: CacheSpot[] } | null = null;

const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

/** Is there a cliff within r metres (checked in 12 directions)? Returns the direction toward open ground. */
function wallNear(x: number, z: number, r: number): number | null {
  let wall = false, ox = 0, oz = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const dx = Math.sin(a), dz = Math.cos(a);
    if (!worldWalkable(x + dx * r, z + dz * r)) wall = true;
    else { ox += dx; oz += dz; }
  }
  return wall ? Math.atan2(ox, oz) : null;
}

export function optionalSpots(): { champions: ChampionSpot[]; caches: CacheSpot[] } {
  if (cache) return cache;
  const champions: ChampionSpot[] = [];
  const caches: CacheSpot[] = [];
  const gates = [...WORLD_GATES.map((g) => ({ x: g.x, z: g.z })), ...LINKS.map((l) => ({ x: l.gate.x, z: l.gate.z }))];
  for (const P of PLACED) {
    const R = P.region;
    const A = { x: R.arena.x + P.ox, z: R.arena.z + P.oz, r: R.arena.r };
    const beacons = WORLD_BEACONS.filter((b) => b.region === R.id);
    const foes = [...R.enemies.map((e) => ({ x: e.x + P.ox, z: e.z + P.oz })), ...LINKS.filter((l) => l.to === R.id).flatMap((l) => l.enemies)];
    const inside = (x: number, z: number) => !(dist(x, z, A.x, A.z) < A.r + 25);
    // champion: best open ground
    const def = CHAMPIONS.find((c) => c.region === R.id);
    let best: ChampionSpot | null = null, bestScore = -1;
    const b = P.bounds;
    for (let x = b.x0 + 6; x < b.x1 - 6; x += 5) {
      for (let z = b.z0 + 6; z < b.z1 - 6; z += 5) {
        if (!worldWalkable(x, z, 8) || !inside(x, z)) continue;
        const dB = Math.min(...beacons.map((q) => dist(x, z, q.x, q.z)), 1e4);
        const dG = Math.min(...gates.map((q) => dist(x, z, q.x, q.z)), 1e4);
        const dF = Math.min(...foes.map((q) => dist(x, z, q.x, q.z)), 1e4);
        if (dB < 80 || dG < 35 || dF < 22) continue;
        const score = Math.min(dB * 0.5, dF, dG, dist(x, z, A.x, A.z) - A.r);
        if (score > bestScore) { bestScore = score; best = def ? { def, x, z, heading: 0 } : null; }
      }
    }
    if (best) {
      const B0 = beacons[0];
      best.heading = B0 ? Math.atan2(B0.x - best.x, B0.z - best.z) : 0;
      champions.push(best);
    }
    // caches: against the cliffs
    const rand = rng(4242 + P.index * 131);
    const cand: { x: number; z: number; heading: number; score: number }[] = [];
    for (let x = b.x0 + 4; x < b.x1 - 4; x += 4) {
      for (let z = b.z0 + 4; z < b.z1 - 4; z += 4) {
        if (!worldWalkable(x, z, 3.5) || !inside(x, z)) continue;
        const open = wallNear(x, z, 6);
        if (open === null) continue;
        const dB = Math.min(...beacons.map((q) => dist(x, z, q.x, q.z)), 1e4);
        const dG = Math.min(...gates.map((q) => dist(x, z, q.x, q.z)), 1e4);
        if (dB < 45 || dG < 25) continue;
        if (best && dist(x, z, best.x, best.z) < 40) continue;
        cand.push({ x, z, heading: open, score: Math.min(dB, 160) + rand() * 60 });
      }
    }
    cand.sort((p, q) => q.score - p.score);
    const picked: typeof cand = [];
    for (const c of cand) {
      if (picked.length >= 2) break;
      if (picked.some((p) => dist(p.x, p.z, c.x, c.z) < 110)) continue;
      picked.push(c);
    }
    picked.forEach((c, i) => caches.push({ id: `${R.id}:${i}`, region: R.id, slot: i as 0 | 1, x: c.x, z: c.z, heading: c.heading }));
  }
  cache = { champions, caches };
  return cache;
}
