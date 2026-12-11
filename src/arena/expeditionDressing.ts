import * as THREE from 'three';
import type { Physics } from '../physics/Physics';
import { canvasTexture, glowMaterial, mats } from '../engine/materials';
import { Detailer, groundGrime } from './props';
import { walkable, type RegionDef } from '../expedition/layout';

/**
 * Visual dressing for expedition regions: rugged cliff geometry, a skyline, and themed set pieces.
 * Big set pieces (containers, crane legs, arches, buttresses) exist on every quality tier and may collide;
 * small clutter is High/Ultra only and never collides.
 */

// ── deterministic value noise ──
function hash(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fade = (t: number) => t * t * (3 - 2 * t);
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash(xi + dx, yi + dy, zi + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), xf), l(c(0, 1, 0), c(1, 1, 0), xf), yf),
    l(l(c(0, 0, 1), c(1, 0, 1), xf), l(c(0, 1, 1), c(1, 1, 1), xf), yf),
    zf,
  ) * 2 - 1;
}
const fbm = (x: number, y: number, z: number) => noise3(x, y, z) * 0.65 + noise3(x * 2.1 + 7, y * 2.1, z * 2.1 - 3) * 0.35;

/**
 * A cliff block whose surface is broken up by noise in world space (so neighbouring blocks line up),
 * flat-shaded for a chiselled look. Style decides the character: basalt columns, sandstone ledges or plain walls.
 */
export function ruggedBlock(w: number, h: number, d: number, cx: number, cz: number, style: 'columns' | 'strata' | 'panels', fine: boolean): THREE.BufferGeometry {
  const seg = fine ? 3.2 : 6.5;
  const geo = new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w / seg)), Math.max(2, Math.round(h / seg)), Math.max(1, Math.round(d / seg)));
  if (style === 'panels') return geo;
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const lx = p.getX(i), ly = p.getY(i), lz = p.getZ(i);
    const x = cx + lx, y = ly + h / 2, z = cz + lz;
    let dx: number, dz: number, dy = 0;
    if (style === 'columns') {
      // vertical basalt columns: displacement mostly constant up the height
      dx = noise3(x * 0.33, 0.5, z * 0.33) * 1.3 + noise3(x * 0.1, y * 0.15, z * 0.1) * 0.6;
      dz = noise3(x * 0.33 + 9, 1.5, z * 0.33) * 1.3 + noise3(x * 0.1 + 4, y * 0.15, z * 0.1) * 0.6;
    } else {
      // sandstone: horizontal ledges that step in and out
      const band = Math.floor(y / 2.6);
      const ledge = noise3(x * 0.05, band * 0.9, z * 0.05) * 1.4;
      dx = ledge + noise3(x * 0.25, y * 0.5, z * 0.25) * 0.35;
      dz = ledge * 0.7 + noise3(x * 0.25 + 5, y * 0.5, z * 0.25) * 0.35;
    }
    if (ly > h / 2 - 0.01) dy = fbm(x * 0.12, 3, z * 0.12) * 3.2;
    p.setXYZ(i, lx + dx, Math.max(-h / 2, ly + dy), lz + dz);
  }
  const flat = geo.toNonIndexed();
  geo.dispose();
  flat.computeVertexNormals();
  return flat;
}

/** Tangent-space normal map from a canvas texture's brightness (dark = low), same tiling as the source. */
export function normalFromTexture(src: THREE.Texture, strength = 2): THREE.Texture {
  const img = src.image as HTMLCanvasElement;
  const w = img.width, h = img.height;
  const data = img.getContext('2d')!.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const out = g.createImageData(w, h);
  const L = (x: number, y: number) => lum[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (L(x + 1, y) - L(x - 1, y)) * strength, dy = (L(x, y + 1) - L(x, y - 1)) * strength;
    const n = 1 / Math.hypot(dx, dy, 1);
    const o = (y * w + x) * 4;
    out.data[o] = (-dx * n * 0.5 + 0.5) * 255;
    out.data[o + 1] = (dy * n * 0.5 + 0.5) * 255;
    out.data[o + 2] = (n * 0.5 + 0.5) * 255;
    out.data[o + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.copy(src.repeat);
  t.anisotropy = 4;
  return t;
}

/** Points along the route edges where a wall stands, with the wall normal pointing into the route. */
export function wallSpots(region: RegionDef, step: number, phase = 0): { x: number; z: number; nx: number; nz: number }[] {
  const out: { x: number; z: number; nx: number; nz: number }[] = [];
  const W = (x: number, z: number) => walkable(region, x, z);
  for (const r of region.rects) {
    const edges: [number, number, number, number, number, number][] = [
      [r.x0, r.z0, r.x1, r.z0, 0, 1], [r.x0, r.z1, r.x1, r.z1, 0, -1],
      [r.x0, r.z0, r.x0, r.z1, 1, 0], [r.x1, r.z0, r.x1, r.z1, -1, 0],
    ];
    for (const [ax, az, bx, bz, nx, nz] of edges) {
      const len = Math.hypot(bx - ax, bz - az);
      for (let t = step * 0.5 + phase; t < len - 2; t += step) {
        const x = ax + ((bx - ax) * t) / len, z = az + ((bz - az) * t) / len;
        // a wall is behind this point and the route is in front of it
        if (W(x - nx * 1.5, z - nz * 1.5) || !W(x + nx * 3, z + nz * 3)) continue;
        if (Math.hypot(x - region.arena.x, z - region.arena.z) < region.arena.r + 2) continue;
        if (out.some((o) => Math.hypot(o.x - x, o.z - z) < step * 0.6)) continue;
        out.push({ x, z, nx, nz });
      }
    }
  }
  return out;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export interface Dressing { update(dt: number, t: number): void; dispose(): void; shafts: { x: number; y: number; z: number }[] }

/** Dress a region: skyline, set pieces, clutter. */
export function dressRegion(group: THREE.Group, skyGroup: THREE.Group, physics: Pick<Physics, 'addStaticBox'>, region: RegionDef, detailed: boolean, blocked: (x: number, z: number) => boolean = () => false): Dressing {
  const D = new Detailer(group, region.theme.atmosphere === 'night');
  const disposables: { dispose(): void }[] = [D];
  const rand = rng(91 + region.id.charCodeAt(0));
  const M = mats();
  const T = region.theme;
  const keepClear = (x: number, z: number, r = 10) =>
    region.beacons.some((b) => Math.hypot(b.x - x, b.z - z) < r) ||
    region.gates.some((g) => Math.abs(g.x - x) < g.w / 2 + r && Math.abs(g.z - z) < g.d / 2 + r) ||
    region.cover.some((c) => Math.abs(c.x - x) < c.w / 2 + 4 && Math.abs(c.z - z) < c.d / 2 + 4) ||
    Math.hypot(region.start.x - x, region.start.z - z) < 8;
  const std = (p: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(p); disposables.push(m); return m; };
  const solid = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, rot = 0, collide = true) => {
    const m = D.box(x, y, z, w, h, d, mat, rot, true);
    if (collide) physics.addStaticBox(new THREE.Vector3(x, y, z), new THREE.Vector3(w / 2, h / 2, d / 2), rot);
    return m;
  };
  const animated: ((t: number) => void)[] = [];

  // ── ground grime breaks up the tiled ground on every tier ──
  const B = region.bounds;
  const grime = groundGrime(group, Math.max(B.x1 - B.x0, B.z1 - B.z0) + 80, T.ground.dark, 0.4);
  const gm = group.children[group.children.length - 1];
  gm.position.set((B.x0 + B.x1) / 2, 0.012, (B.z0 + B.z1) / 2);
  disposables.push(grime);

  // ── skyline: silhouettes far outside the route, unaffected by fog so they read against the sky ──
  const cx = (B.x0 + B.x1) / 2, cz = (B.z0 + B.z1) / 2;
  const skyCol = new THREE.Color(T.fog[0]).lerp(new THREE.Color('#000000'), 0.35);
  const skyMat = new THREE.MeshBasicMaterial({ color: skyCol, fog: false });
  const skyFar = new THREE.MeshBasicMaterial({ color: new THREE.Color(T.fog[0]).lerp(new THREE.Color(T.sky[1]), 0.35), fog: false });
  disposables.push(skyMat, skyFar);
  const skyGlow = glowMaterial(T.glow, 2.5);
  const R0 = Math.max(B.x1 - B.x0, B.z1 - B.z0) / 2 + 260;
  const skyAdd = (geo: THREE.BufferGeometry, x: number, y: number, z: number, mat: THREE.Material, rot = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.y = rot;
    m.userData.dynamic = true;
    skyGroup.add(m);
    return m;
  };
  for (let layer = 0; layer < 2; layer++) {
    const n = layer === 0 ? 34 : 22;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand() * 0.15;
      const R = R0 + layer * 220 + rand() * 80;
      const x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
      if (blocked(x, z)) continue;
      const mat = layer === 0 ? skyMat : skyFar;
      const s = 1 + layer * 0.8;
      if (region.id === 'rustgate') {
        const h = (25 + rand() * 45) * s;
        skyAdd(new THREE.BoxGeometry((20 + rand() * 40) * s, h, (20 + rand() * 30) * s), x, h / 2, z, mat, a);
        if (rand() < 0.5) { const sh = h + 30 + rand() * 40; skyAdd(new THREE.CylinderGeometry(2.5 * s, 3.5 * s, sh, 10), x + 12, sh / 2, z, mat); }
        if (rand() < 0.25) { // crane silhouette
          const ch = 60 * s;
          skyAdd(new THREE.BoxGeometry(2 * s, ch, 2 * s), x - 20, ch / 2, z, mat);
          skyAdd(new THREE.BoxGeometry(50 * s, 2.5 * s, 2 * s), x - 5, ch, z, mat, a);
        }
      } else if (region.id === 'ashfall') {
        const h = (60 + rand() * 90) * s;
        const cr = (60 + rand() * 50) * s;
        const cone = skyAdd(new THREE.ConeGeometry(cr, h, 7), x, h / 2, z, mat, rand() * 3);
        cone.scale.z = 0.7;
        if (rand() < 0.5) { const tip = skyAdd(new THREE.ConeGeometry(cr * 0.12, h * 0.12, 7), x, h * 0.94, z, skyGlow); tip.scale.z = 0.7; }
        if (layer === 0 && rand() < 0.4) { const sh = 70 + rand() * 50; skyAdd(new THREE.CylinderGeometry(4, 6, sh, 10), x + 30, sh / 2, z + 10, mat); skyAdd(new THREE.TorusGeometry(4.2, 0.6, 6, 16), x + 30, sh, z + 10, skyGlow).rotation.x = Math.PI / 2; }
      } else if (region.id === 'mirage') {
        const h = (35 + rand() * 60) * s;
        const r = (40 + rand() * 70) * s;
        skyAdd(new THREE.CylinderGeometry(r * 0.8, r, h, 9), x, h / 2, z, mat, rand() * 3);
        if (rand() < 0.4) skyAdd(new THREE.CylinderGeometry(r * 0.3, r * 0.45, h * 0.5, 7), x + r * 0.6, h + h * 0.25, z, mat);
      } else {
        const h = (50 + rand() * 90) * s;
        const w = (10 + rand() * 18) * s;
        skyAdd(new THREE.BoxGeometry(w, h, w), x, h / 2, z, mat, a);
        skyAdd(new THREE.ConeGeometry(w * 0.75, h * 0.35, 4), x, h + h * 0.17, z, mat, Math.PI / 4 + a);
        if (rand() < 0.6) { const l = skyAdd(new THREE.BoxGeometry(1.5 * s, 1.5 * s, 1.5 * s), x, h * 0.8, z - w / 2 - 0.5, glowMaterial('#ff3030', 4)); l.userData.dynamic = true; }
        if (rand() < 0.5) skyAdd(new THREE.BoxGeometry(w * 3, h * 0.35, w), x + w * 2, h * 0.175, z, mat, a);
      }
    }
  }

  // ── per-region set pieces ──
  const spots = wallSpots(region, 11);
  const corridors = region.rects.filter((r) => Math.min(r.x1 - r.x0, r.z1 - r.z0) >= 30);
  /** Points down the middle of each wide corridor, with the corridor's span across. */
  const spans = (every: number) => corridors.flatMap((r) => {
    const alongX = r.x1 - r.x0 > r.z1 - r.z0;
    const len = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
    const out: { x: number; z: number; alongX: boolean; half: number }[] = [];
    for (let t = every * 0.6; t < len - every * 0.3; t += every) {
      const x = alongX ? r.x0 + t : (r.x0 + r.x1) / 2, z = alongX ? (r.z0 + r.z1) / 2 : r.z0 + t;
      out.push({ x, z, alongX, half: (alongX ? r.z1 - r.z0 : r.x1 - r.x0) / 2 });
    }
    return out;
  });
  const glow = glowMaterial(T.glow, 3);

  if (region.id === 'rustgate') {
    // shipping containers stacked against the yard walls (solid on every tier)
    const corr = canvasTexture(256, (g, s) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x += 8) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, 0, 3, s); }
      for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(90,50,20,${Math.random() * 0.25})`; g.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 8, 2 + Math.random() * 14); }
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, s, 6); g.fillRect(0, s - 6, s, 6);
    });
    corr.wrapS = corr.wrapT = THREE.RepeatWrapping;
    disposables.push(corr);
    const corrN = detailed ? normalFromTexture(corr, 3) : null;
    if (corrN) disposables.push(corrN);
    const cols = ['#8c3a24', '#2f5a7a', '#3e6b44', '#b0812a', '#6b6f73', '#7a2f3f'].map((c) => std({ color: c, map: corr, normalMap: corrN, roughness: 0.7, metalness: 0.45 }));
    for (const s of spots) {
      if (rand() < 0.35 || keepClear(s.x, s.z, 9)) continue;
      const rot = s.nx !== 0 ? Math.PI / 2 : 0;
      const n = 1 + Math.floor(rand() * 3);
      for (let k = 0; k < n; k++) {
        const off = (rand() - 0.5) * 1.2;
        const x = s.x + s.nx * 1.4 + (s.nx === 0 ? off : 0), z = s.z + s.nz * 1.4 + (s.nz === 0 ? off : 0);
        solid(x, 1.3 + k * 2.6, z, 9.5, 2.6, 2.6, cols[Math.floor(rand() * cols.length)], rot + (rand() - 0.5) * 0.05, k === 0);
      }
    }
    // concrete buttresses with rust streaks break up the retaining walls
    const conc = std({ color: '#8a8278', roughness: 0.95 });
    for (const sp of wallSpots(region, 16, 4)) {
      if (keepClear(sp.x, sp.z, 5)) continue;
      const along = sp.nx !== 0;
      solid(sp.x + sp.nx * 0.8, 6, sp.z + sp.nz * 0.8, along ? 1.6 : 2.4, 12, along ? 2.4 : 1.6, conc, 0, true);
    }
    // gantry cranes spanning the yards (legs sit in the walls)
    const yellow = std({ color: '#c99a22', roughness: 0.6, metalness: 0.5 });
    for (const sp of spans(85)) {
      const H = 19, half = sp.half + 2;
      for (const sgn of [-1, 1]) {
        const lx = sp.alongX ? sp.x : sp.x + sgn * half, lz = sp.alongX ? sp.z + sgn * half : sp.z;
        D.box(lx, H / 2, lz, 1.4, H, 1.4, yellow);
        D.box(lx + (sp.alongX ? 2.4 : 0), H / 2, lz + (sp.alongX ? 0 : 2.4), 1.4, H, 1.4, yellow);
      }
      D.box(sp.x + (sp.alongX ? 1.2 : 0), H + 1, sp.z + (sp.alongX ? 0 : 1.2), sp.alongX ? 4 : half * 2 + 3, 2.2, sp.alongX ? half * 2 + 3 : 4, yellow);
      const tx = sp.x + (sp.alongX ? 1.2 : (rand() - 0.5) * half), tz = sp.z + (sp.alongX ? (rand() - 0.5) * half : 1.2);
      D.box(tx, H - 0.6, tz, 3, 2, 3, M.darkMetal);
      D.box(tx, H - 6, tz, 0.12, 9, 0.12, M.darkMetal, 0, false);
      D.box(tx, H - 10.6, tz, 1.2, 0.8, 1.2, M.hazard, 0, false);
    }
    if (detailed) {
      // floodlight poles, clutter
      for (const s of wallSpots(region, 34, 9)) {
        if (keepClear(s.x, s.z, 6)) continue;
        const x = s.x + s.nx * 0.8, z = s.z + s.nz * 0.8;
        D.cyl(x, 5, z, 0.18, 10, M.frame, 8);
        D.box(x + s.nx * 0.9, 10, z + s.nz * 0.9, s.nx ? 2.2 : 0.8, 0.3, s.nx ? 0.8 : 2.2, M.darkMetal, 0, false);
        D.box(x + s.nx * 0.9, 9.8, z + s.nz * 0.9, s.nx ? 1.8 : 0.5, 0.15, s.nx ? 0.5 : 1.8, D.lamp, 0, false);
      }
      for (const s of wallSpots(region, 23, 5)) {
        if (keepClear(s.x, s.z, 7) || rand() < 0.4) continue;
        const x = s.x + s.nx * 4, z = s.z + s.nz * 4;
        const k = rand();
        if (k < 0.4) D.barrelCluster(x, z); else if (k < 0.7) D.palletStack(x, z); else { D.tyre(x, z); D.tyre(x + 0.4, z + 0.3, 0.9); }
        D.decal(x + 2, z + 1, 4 + rand() * 4, D.stain);
      }
      // rail line down the Rail Cut
      const rc = region.zones.find((z) => z.name === 'Rail Cut')!.rect;
      const rx = (rc.x0 + rc.x1) / 2 + 8;
      for (const dx of [-0.75, 0.75]) D.box(rx + dx, 0.12, (rc.z0 + rc.z1) / 2, 0.15, 0.2, rc.z1 - rc.z0, M.chrome, 0, false);
      for (let z = rc.z0 + 1; z < rc.z1; z += 1.4) D.box(rx, 0.05, z, 2.4, 0.1, 0.35, D.wood, 0, false);
    }
  } else if (region.id === 'ashfall') {
    // furnace chimneys standing behind the cliffs, glowing at the lip
    for (const s of wallSpots(region, 60, 20)) {
      const x = s.x - s.nx * 16, z = s.z - s.nz * 16;
      if (walkable(region, x, z, -4)) continue;
      const h = 34 + rand() * 18;
      D.cyl(x, h / 2, z, 3.2, h, M.darkMetal, 14, true, 2.6);
      const lip = D.ring(x, h, z, 2.7, 0.5, glow, 20, false);
      lip.userData.dynamic = true;
      for (let y = 6; y < h - 2; y += 7) D.ring(x, y, z, 3.15 - (y / h) * 0.5, 0.18, M.frame, 20, false);
      if (detailed) { D.ladder(x + s.nx * 3.1, z + s.nz * 3.1, 0, h - 1, Math.atan2(s.nx, s.nz), true); D.railRing(x, z, h - 4, 3.6); D.box(x, h - 4, z, 7.6, 0.2, 7.6, M.frame, 0, false); }
    }
    // magma pools along the cliff feet
    const magma = std({ color: '#1a0a05', emissive: '#ff4a10', emissiveIntensity: 2.4, roughness: 0.5 });
    const crust = std({ color: '#1c1614', roughness: 1 });
    for (const s of wallSpots(region, 19, 3)) {
      if (keepClear(s.x, s.z, 8) || rand() < 0.5) continue;
      const x = s.x + s.nx * 2.2, z = s.z + s.nz * 2.2, r = 2 + rand() * 2;
      const pool = new THREE.Mesh(new THREE.CircleGeometry(r, 14), magma);
      pool.rotation.x = -Math.PI / 2; pool.position.set(x, 0.04, z); pool.scale.set(1 + rand(), 1, 1);
      group.add(pool);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.35, 5, 14), crust);
      rim.rotation.x = -Math.PI / 2; rim.position.set(x, 0.1, z); rim.scale.copy(pool.scale);
      group.add(rim);
    }
    if (detailed) {
      // broken pipe runs bolted to the cliffs, and slag boulders
      for (const s of wallSpots(region, 47, 13)) {
        if (keepClear(s.x, s.z, 6)) continue;
        const a = new THREE.Vector3(s.x + s.nx * 0.9 - s.nz * 10, 5 + rand() * 4, s.z + s.nz * 0.9 + s.nx * 10);
        const b = new THREE.Vector3(s.x + s.nx * 0.9 + s.nz * 10, a.y, s.z + s.nz * 0.9 - s.nx * 10);
        D.pipe(a, b, 0.45, M.darkMetal, 5);
        for (const f of [0.2, 0.5, 0.8]) {
          const p = a.clone().lerp(b, f);
          D.box(p.x - s.nx * 0.45, p.y, p.z - s.nz * 0.45, s.nx ? 0.9 : 0.25, 1.4, s.nx ? 0.25 : 0.9, M.frame, 0, false);
        }
      }
      boulders(D, region, rand, std({ color: T.rock.base, roughness: 0.95, flatShading: true }), keepClear, 9, 0.55);
    }
  } else if (region.id === 'mirage') {
    const stone = std({ color: '#9a5a3a', roughness: 0.95, flatShading: true });
    // natural stone arches spanning the canyon (on every tier)
    for (const sp of spans(110)) {
      const half = sp.half + 4, H = 22 + rand() * 6;
      const geo = new THREE.TorusGeometry(half, 3.4, 6, 18, Math.PI);
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + noise3(p.getX(i) * 0.3, p.getY(i) * 0.3, 1) * 1.2, p.getY(i) * (H / half) + noise3(p.getX(i) * 0.3, 2, p.getY(i) * 0.3), p.getZ(i) * 1.3);
      const arch = new THREE.Mesh(geo.toNonIndexed(), stone);
      geo.dispose();
      arch.geometry.computeVertexNormals();
      arch.position.set(sp.x, 0, sp.z);
      arch.rotation.y = sp.alongX ? Math.PI / 2 : 0;
      arch.castShadow = arch.receiveShadow = true;
      group.add(arch);
    }
    // glass crystals ringing the Glass Basin
    const glass = std({ color: '#3a2a20', emissive: '#ffb050', emissiveIntensity: 1.6, roughness: 0.15, metalness: 0.3, flatShading: true });
    const A = region.arena;
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + rand() * 0.2;
      const x = A.x + Math.cos(a) * (A.r - 3), z = A.z + Math.sin(a) * (A.r - 3);
      if (region.gates.some((g) => Math.hypot(g.x - x, g.z - z) < 16)) continue;
      for (let k = 0; k < 3; k++) {
        const h = 2 + rand() * 6;
        const c = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), glass);
        c.scale.set(0.6 + rand() * 0.6, h, 0.6 + rand() * 0.6);
        c.position.set(x + (rand() - 0.5) * 3, h * 0.6, z + (rand() - 0.5) * 3);
        c.rotation.set((rand() - 0.5) * 0.5, rand() * 3, (rand() - 0.5) * 0.5);
        group.add(c);
      }
    }
    if (detailed) {
      boulders(D, region, rand, stone, keepClear, 8, 0.6);
      // hoodoos: stacked eroded stones against the walls
      for (const s of wallSpots(region, 41, 17)) {
        if (keepClear(s.x, s.z, 8)) continue;
        let y = 0;
        const x = s.x + s.nx * 3, z = s.z + s.nz * 3;
        for (let k = 0; k < 4; k++) {
          const r = 1.8 - k * 0.25 + rand() * 0.4, h = 2.2 + rand() * 1.5;
          const m = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), stone);
          m.scale.set(r, h / 2, r);
          m.position.set(x + (rand() - 0.5) * 0.5, y + h / 2, z + (rand() - 0.5) * 0.5);
          m.castShadow = m.receiveShadow = true;
          group.add(m);
          y += h * 0.85;
        }
      }
      // bleached ribs in the Bone Flats
      const bone = std({ color: '#e8dcc4', roughness: 0.8 });
      const bf = region.zones.find((z) => z.name === 'Bone Flats')!.rect;
      for (let i = 0; i < 9; i++) {
        const x = bf.x0 + 12 + i * 7.5, z = bf.z0 + 4 + (i % 2) * 1.5;
        const rib = new THREE.Mesh(new THREE.TorusGeometry(5 + (i % 3), 0.35, 6, 14, Math.PI * 0.8), bone);
        rib.position.set(x, 0, z); rib.rotation.set(0, Math.PI / 2, 0.3);
        rib.castShadow = true;
        group.add(rib);
      }
      const skull = new THREE.Mesh(new THREE.SphereGeometry(2.4, 10, 8), bone);
      skull.position.set(bf.x0 + 6, 1.4, bf.z0 + 5); skull.scale.set(1.3, 0.9, 1);
      group.add(skull);
      // dead trees
      const wood = std({ color: '#4a3424', roughness: 1 });
      for (const s of wallSpots(region, 53, 29)) {
        if (keepClear(s.x, s.z, 6)) continue;
        const base = new THREE.Vector3(s.x + s.nx * 2, 0, s.z + s.nz * 2);
        const top = base.clone().add(new THREE.Vector3((rand() - 0.5) * 2, 6, (rand() - 0.5) * 2));
        D.rod(base, top, 0.3, wood, 6);
        for (let k = 0; k < 4; k++) {
          const a = top.clone().lerp(base, rand() * 0.5);
          D.rod(a, a.clone().add(new THREE.Vector3((rand() - 0.5) * 5, 1.5 + rand() * 2, (rand() - 0.5) * 5)), 0.12, wood, 5, false);
        }
      }
    }
  } else {
    // Iron Citadel: buttresses and lit window slits along every wall, red-lit towers behind
    const steel = std({ color: '#3a3f46', roughness: 0.6, metalness: 0.6 });
    const slit = glowMaterial('#3ab8ff', 2.2);
    const line = glowMaterial('#3ab8ff', 0.9);
    for (const s of wallSpots(region, 12)) {
      if (keepClear(s.x, s.z, 5)) continue;
      const along = s.nx !== 0;
      solid(s.x + s.nx * 0.9, 7, s.z + s.nz * 0.9, along ? 1.8 : 2.2, 14, along ? 2.2 : 1.8, steel, 0, true);
      D.box(s.x + s.nx * 0.5 + (along ? 0 : 5.5), 8.5, s.z + s.nz * 0.5 + (along ? 5.5 : 0), along ? 0.1 : 3.2, 0.5, along ? 3.2 : 0.1, slit, 0, false);
    }
    for (const s of wallSpots(region, 55, 25)) {
      const x = s.x - s.nx * 13, z = s.z - s.nz * 13;
      if (walkable(region, x, z, -4)) continue;
      const h = 34 + rand() * 16;
      D.box(x, h / 2, z, 7, h, 7, steel);
      for (const [dx, dz] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) D.box(x + dx, h + 1.2, z + dz, 1.6, 2.4, 1.6, steel, 0, false);
      const red = D.box(x + s.nx * 3.6, h - 3, z + s.nz * 3.6, 0.8, 0.8, 0.8, glowMaterial('#ff3030', 5), 0, false);
      red.userData.dynamic = true;
      animated.push((t) => { red.visible = Math.sin(t * 2.5 + x) > -0.3; });
    }
    // glowing guide lines down the corridors
    for (const r of region.rects) {
      const alongX = r.x1 - r.x0 > r.z1 - r.z0;
      if (Math.min(r.x1 - r.x0, r.z1 - r.z0) < 20) continue;
      const cxr = (r.x0 + r.x1) / 2, czr = (r.z0 + r.z1) / 2;
      for (const off of [-6, 6]) D.box(alongX ? cxr : cxr + off, 0.03, alongX ? czr + off : czr, alongX ? r.x1 - r.x0 - 6 : 0.14, 0.04, alongX ? 0.14 : r.z1 - r.z0 - 6, line, 0, false);
    }
    if (detailed) {
      // hanging banners
      const banTex = canvasTexture(128, (g, s) => {
        g.fillStyle = '#5a0f12'; g.fillRect(0, 0, s, s);
        g.fillStyle = '#1a0507'; g.fillRect(0, 0, s, 10); g.fillRect(0, s - 10, s, 10);
        g.strokeStyle = '#d4a23a'; g.lineWidth = 6;
        g.beginPath(); g.moveTo(s / 2, s * 0.25); g.lineTo(s * 0.75, s * 0.7); g.lineTo(s * 0.25, s * 0.7); g.closePath(); g.stroke();
      });
      disposables.push(banTex);
      const banner = std({ map: banTex, roughness: 0.9, side: THREE.DoubleSide });
      for (const s of wallSpots(region, 37, 6)) {
        if (keepClear(s.x, s.z, 6)) continue;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 9), banner);
        m.position.set(s.x + s.nx * 0.2, 9.5, s.z + s.nz * 0.2);
        m.rotation.y = Math.atan2(s.nx, s.nz);
        group.add(m);
      }
      for (const s of wallSpots(region, 29, 11)) {
        if (keepClear(s.x, s.z, 7) || rand() < 0.5) continue;
        D.barrelCluster(s.x + s.nx * 4, s.z + s.nz * 4);
      }
    }
  }

  // ── High / Ultra finishing pass shared by every region ──
  const shafts: { x: number; y: number; z: number }[] = [];
  if (detailed) {
    const night = T.atmosphere === 'night';
    // floodlight masts with light shafts at night, lamps bolted to the walls by day
    for (const s of wallSpots(region, night ? 52 : 26, 14)) {
      if (keepClear(s.x, s.z, 6)) continue;
      const rot = Math.atan2(s.nx, s.nz);
      if (night) {
        const x = s.x + s.nx * 1.2, z = s.z + s.nz * 1.2;
        D.cyl(x, 8.6, z, 0.22, 17.2, M.frame, 8);
        D.box(x + s.nx * 1.6, 17.2, z + s.nz * 1.6, s.nx ? 3.4 : 1.4, 0.35, s.nx ? 1.4 : 3.4, M.darkMetal, 0, false);
        D.box(x + s.nx * 1.6, 17, z + s.nz * 1.6, s.nx ? 2.8 : 0.9, 0.18, s.nx ? 0.9 : 2.8, D.lamp, 0, false);
        D.ladder(x - s.nz * 0.4, z + s.nx * 0.4, 0, 16.5, rot, false);
        if (region.id === 'citadel') shafts.push({ x: x + s.nx * 3.5, y: 17, z: z + s.nz * 3.5 - 2.5 });
      } else if (region.id !== 'mirage') {
        D.wallLamp(s.x + s.nx * 0.6, 6.5, s.z + s.nz * 0.6, rot);
      }
    }
    // loose rubble and chips on the route
    const chip = std({ color: T.rock.base, roughness: 0.95, flatShading: true });
    const chipGeo = new THREE.IcosahedronGeometry(1, 0);
    disposables.push(chipGeo);
    for (let i = 0; i < 520; i++) {
      const x = B.x0 + rand() * (B.x1 - B.x0), z = B.z0 + rand() * (B.z1 - B.z0);
      if (!walkable(region, x, z) || keepClear(x, z, 3)) continue;
      const r = 0.12 + rand() * rand() * 0.6;
      const m = new THREE.Mesh(chipGeo, chip);
      m.scale.set(r * (0.7 + rand() * 0.6), r * 0.6, r * (0.7 + rand() * 0.6));
      m.position.set(x, r * 0.25, z);
      m.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      m.receiveShadow = true;
      group.add(m);
    }
    // puddles and stains (sand instead takes wind ripples)
    for (let i = 0; i < 90; i++) {
      const x = B.x0 + rand() * (B.x1 - B.x0), z = B.z0 + rand() * (B.z1 - B.z0);
      if (!walkable(region, x, z, 3) || keepClear(x, z, 4)) continue;
      if (region.id === 'mirage') D.decal(x, z, 5 + rand() * 8, D.stain, 0.03);
      else D.decal(x, z, 2.5 + rand() * 6, rand() < 0.55 ? D.puddle : D.stain, 0.035);
    }
    // ladders and rails on the big set pieces
    if (region.id === 'rustgate') {
      for (const sp of spans(85)) {
        const half = sp.half + 2;
        const lx = sp.alongX ? sp.x : sp.x - half, lz = sp.alongX ? sp.z - half : sp.z;
        D.ladder(lx + (sp.alongX ? 0 : 0.9), lz + (sp.alongX ? 0.9 : 0), 0, 21, sp.alongX ? 0 : Math.PI / 2, true);
        for (const side of [-1.8, 1.8]) {
          const a = sp.alongX ? new THREE.Vector2(sp.x + 1.2 + side, sp.z - half) : new THREE.Vector2(sp.x - half, sp.z + 1.2 + side);
          const b = sp.alongX ? new THREE.Vector2(sp.x + 1.2 + side, sp.z + half) : new THREE.Vector2(sp.x + half, sp.z + 1.2 + side);
          D.railing(a, b, 21.1);
        }
      }
    }
  }

  let t0 = 0;
  return {
    shafts,
    update(dt) { t0 += dt; for (const f of animated) f(t0); },
    dispose() { disposables.forEach((d) => d.dispose()); },
  };
}

function boulders(D: Detailer, region: RegionDef, rand: () => number, mat: THREE.Material, keepClear: (x: number, z: number, r?: number) => boolean, step: number, chance: number): void {
  for (const s of wallSpots(region, step, 2)) {
    if (keepClear(s.x, s.z, 6) || rand() > chance) continue;
    const n = 1 + Math.floor(rand() * 3);
    for (let k = 0; k < n; k++) {
      const r = 0.8 + rand() * 1.8;
      const g = new THREE.IcosahedronGeometry(1, 0);
      const m = new THREE.Mesh(g, mat);
      m.scale.set(r * (0.8 + rand() * 0.5), r * (0.6 + rand() * 0.4), r * (0.8 + rand() * 0.5));
      m.position.set(s.x + s.nx * (1 + rand() * 2.5) + (rand() - 0.5) * 3 * Math.abs(s.nz), r * 0.4, s.z + s.nz * (1 + rand() * 2.5) + (rand() - 0.5) * 3 * Math.abs(s.nx));
      m.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      m.castShadow = m.receiveShadow = true;
      D.group.add(m);
    }
  }
}
