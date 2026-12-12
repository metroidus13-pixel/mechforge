import { isUltra } from '../engine/gfxTier';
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
  const hi = isUltra();
  const seg = hi ? 2.4 : fine ? 3.2 : 6.5;
  const geo = new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w / seg)), Math.max(2, Math.round(h / seg)), Math.max(1, Math.round(d / seg)));
  const p = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  if (style === 'panels') {
    return geo;
  }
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
    if (hi) {
      // Medium and up: a finer chiselled layer pushed out along the face, so faces break into facets and knobs
      const nx = nrm.getX(i), nz = nrm.getZ(i);
      const k = noise3(x * 0.42, y * 0.42, z * 0.42) * 0.55 + noise3(x * 1.1 + 3, y * 1.1, z * 1.1) * 0.22;
      dx += nx * k; dz += nz * k;
      if (ly > h / 2 - 0.01) dy += noise3(x * 0.5, 7, z * 0.5) * 0.8;
    }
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
      } else if (region.id === 'frostline') {
        // snow-capped peaks: dark rock cones with pale caps
        const h = (70 + rand() * 110) * s;
        const r = (45 + rand() * 55) * s;
        const peak = skyAdd(new THREE.ConeGeometry(r, h, 6), x, h / 2, z, mat, rand() * 3);
        peak.scale.z = 0.8;
        const cap = skyAdd(new THREE.ConeGeometry(r * 0.36, h * 0.36, 6), x, h * 0.82, z, skyFar, peak.rotation.y);
        cap.scale.z = 0.8;
      } else if (region.id === 'sunken') {
        // drowned stacks: leaning chimneys and tank domes rising out of the dark water
        const h = (40 + rand() * 70) * s;
        const r = (6 + rand() * 9) * s;
        const st = skyAdd(new THREE.CylinderGeometry(r * 0.8, r, h, 10), x, h / 2, z, mat);
        st.rotation.z = (rand() - 0.5) * 0.25;
        if (rand() < 0.5) skyAdd(new THREE.SphereGeometry(r * 2.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), x + r * 3, 0, z, mat);
      } else if (region.id === 'anvil') {
        // the forge: monolithic black blocks with molten seams
        const h = (60 + rand() * 120) * s;
        const w = (18 + rand() * 30) * s;
        skyAdd(new THREE.BoxGeometry(w, h, w * 0.7), x, h / 2, z, mat, a);
        if (rand() < 0.6) skyAdd(new THREE.BoxGeometry(w * 1.02, 1.5 * s, w * 0.72), x, h * (0.3 + rand() * 0.5), z, glowMaterial('#ff3d6e', 3), a);
      } else if (region.id === 'tempest') {
        // relay spires: thin masts with blinking tips
        const h = (80 + rand() * 120) * s;
        const w = (3 + rand() * 4) * s;
        skyAdd(new THREE.CylinderGeometry(w * 0.4, w, h, 6), x, h / 2, z, mat);
        skyAdd(new THREE.BoxGeometry(w * 4, w * 0.5, w * 0.5), x, h * 0.7, z, mat, a);
        if (rand() < 0.7) {
          const tip = skyAdd(new THREE.BoxGeometry(1.6 * s, 1.6 * s, 1.6 * s), x, h + 1, z, glowMaterial(rand() < 0.5 ? '#ff3a3a' : '#8ab8ff', 5));
          const ph = rand() * 6;
          animated.push((t) => { tip.visible = Math.sin(t * 1.8 + ph) > 0; });
        }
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
  } else if (region.id === 'frostline') {
    // Frostline Reservoir: concrete dam buttresses with snow caps, frozen coolant mains along the walls,
    // ice formations, and a frozen lake floor in the boss arena
    const conc = std({ color: '#9aa4ae', roughness: 0.9 });
    const snow = std({ color: '#f2f6fa', roughness: 0.85 });
    const ice = std({ color: '#a8d8f0', emissive: '#3a8ab0', emissiveIntensity: 0.35, roughness: 0.35, metalness: 0, transparent: true, opacity: 0.85, flatShading: true });
    const pipeMat = std({ color: '#5a6a78', roughness: 0.45, metalness: 0.7 });
    for (const sp of wallSpots(region, 15, 3)) {
      if (keepClear(sp.x, sp.z, 5)) continue;
      const along = sp.nx !== 0;
      solid(sp.x + sp.nx * 1.0, 7, sp.z + sp.nz * 1.0, along ? 2.0 : 3.2, 14, along ? 3.2 : 2.0, conc, 0, true);
      D.box(sp.x + sp.nx * 1.0, 14.3, sp.z + sp.nz * 1.0, along ? 2.4 : 3.6, 0.6, along ? 3.6 : 2.4, snow, 0, false);
    }
    // frozen coolant mains: huge pipes on cradles along the wall feet
    for (const sp of wallSpots(region, 44, 12)) {
      if (keepClear(sp.x, sp.z, 9)) continue;
      const tx = -sp.nz, tz = sp.nx; // along the wall
      const a = new THREE.Vector3(sp.x + sp.nx * 2.2 - tx * 14, 2.2, sp.z + sp.nz * 2.2 - tz * 14);
      const b = new THREE.Vector3(sp.x + sp.nx * 2.2 + tx * 14, 2.2, sp.z + sp.nz * 2.2 + tz * 14);
      if (!walkable(region, a.x, a.z) || !walkable(region, b.x, b.z)) continue;
      D.pipe(a, b, 1.4, pipeMat, 6);
      for (const f of [0.15, 0.5, 0.85]) {
        const q = a.clone().lerp(b, f);
        D.box(q.x, 0.6, q.z, Math.abs(tx) > 0.5 ? 0.8 : 3.4, 1.2, Math.abs(tx) > 0.5 ? 3.4 : 0.8, M.darkMetal, 0, false);
      }
      // frost crust on top of the pipe
      D.rod(a.clone().setY(3.55), b.clone().setY(3.55), 0.5, snow, 6, false);
      physics.addStaticBox(a.clone().lerp(b, 0.5), new THREE.Vector3(Math.abs(tx) * 14 + 1.4, 2.2, Math.abs(tz) * 14 + 1.4));
    }
    // ice formations: clusters of crystal shards growing out of the cliff feet
    for (const sp of wallSpots(region, 13, 6)) {
      if (keepClear(sp.x, sp.z, 6) || rand() < 0.45) continue;
      for (let k = 0; k < 4; k++) {
        const h = 2 + rand() * 6;
        const c = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), ice);
        c.scale.set(0.5 + rand() * 0.8, h, 0.5 + rand() * 0.8);
        c.position.set(sp.x + sp.nx * (1 + rand() * 2) + (rand() - 0.5) * 3 * Math.abs(sp.nz), h * 0.45, sp.z + sp.nz * (1 + rand() * 2) + (rand() - 0.5) * 3 * Math.abs(sp.nx));
        c.rotation.set((rand() - 0.5) * 0.6, rand() * 3, (rand() - 0.5) * 0.6);
        group.add(c);
      }
    }
    // the Frozen Sluice: a cracked ice sheet over the arena floor
    const A = region.arena;
    const sheetTex = canvasTexture(512, (g, sz) => {
      g.fillStyle = '#9fc8e0'; g.fillRect(0, 0, sz, sz);
      for (let i = 0; i < 60; i++) {
        g.strokeStyle = `rgba(255,255,255,${0.2 + Math.random() * 0.4})`; g.lineWidth = 1 + Math.random() * 2;
        g.beginPath(); let x = Math.random() * sz, y = Math.random() * sz; g.moveTo(x, y);
        for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 90; y += (Math.random() - 0.5) * 90; g.lineTo(x, y); }
        g.stroke();
      }
    });
    disposables.push(sheetTex);
    const sheet = new THREE.Mesh(new THREE.CircleGeometry(A.r - 3, 48), std({ map: sheetTex, color: '#b8d4e4', roughness: 0.5, metalness: 0, emissive: '#1a4a6a', emissiveIntensity: 0.15 }));
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.set(A.x, 0.04, A.z);
    sheet.receiveShadow = true;
    group.add(sheet);
    if (detailed) {
      // snow drifts against the walls, icicles under the buttress caps, frosted barrels
      for (const sp of wallSpots(region, 9, 2)) {
        if (keepClear(sp.x, sp.z, 5) || rand() < 0.3) continue;
        const r = 1.5 + rand() * 2.5;
        const d = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), snow);
        d.scale.set(r * (1.4 + rand()), r * 0.45, r);
        d.position.set(sp.x + sp.nx * 1.5, 0, sp.z + sp.nz * 1.5);
        d.rotation.y = sp.nx !== 0 ? Math.PI / 2 : 0;
        d.receiveShadow = true;
        group.add(d);
      }
      for (const sp of wallSpots(region, 15, 3)) {
        if (keepClear(sp.x, sp.z, 5)) continue;
        for (let k = 0; k < 4; k++) {
          const h = 0.6 + rand() * 1.6;
          const ic = new THREE.Mesh(new THREE.ConeGeometry(0.12, h, 5), ice);
          ic.rotation.x = Math.PI;
          ic.position.set(sp.x + sp.nx * 2.3 + (rand() - 0.5) * 2 * Math.abs(sp.nz), 14 - h / 2, sp.z + sp.nz * 2.3 + (rand() - 0.5) * 2 * Math.abs(sp.nx));
          group.add(ic);
        }
      }
      for (const s2 of wallSpots(region, 31, 8)) {
        if (keepClear(s2.x, s2.z, 7) || rand() < 0.5) continue;
        D.barrelCluster(s2.x + s2.nx * 4, s2.z + s2.nz * 4);
      }
      boulders(D, region, rand, std({ color: T.rock.base, roughness: 0.95, flatShading: true }), keepClear, 10, 0.4);
    }
  } else if (region.id === 'tempest') {
    // Tempest Spires: lattice relay pylons behind the walls, tesla coils on the route, cables overhead
    const steel = std({ color: '#3a3e4a', roughness: 0.5, metalness: 0.7 });
    const arc = glowMaterial('#a8c4ff', 3.5);
    for (const sp of wallSpots(region, 13)) {
      if (keepClear(sp.x, sp.z, 5)) continue;
      const along = sp.nx !== 0;
      solid(sp.x + sp.nx * 0.9, 6, sp.z + sp.nz * 0.9, along ? 1.6 : 2.2, 12, along ? 2.2 : 1.6, steel, 0, true);
    }
    // lattice pylons standing behind the cliffs
    for (const sp of wallSpots(region, 60, 18)) {
      const x = sp.x - sp.nx * 14, z = sp.z - sp.nz * 14;
      if (walkable(region, x, z, -4)) continue;
      const H = 38 + rand() * 20, w = 5;
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        D.rod(new THREE.Vector3(x + dx * w, 0, z + dz * w), new THREE.Vector3(x + dx * 1.2, H, z + dz * 1.2), 0.3, steel, 6);
      }
      for (let y = 6; y < H - 4; y += 7) {
        const k = 1 - y / H, r = 1.2 + (w - 1.2) * k;
        D.box(x, y, z - r, r * 2, 0.25, 0.25, steel, 0, false);
        D.box(x, y, z + r, r * 2, 0.25, 0.25, steel, 0, false);
        D.box(x - r, y, z, 0.25, 0.25, r * 2, steel, 0, false);
        D.box(x + r, y, z, 0.25, 0.25, r * 2, steel, 0, false);
      }
      D.box(x, H + 0.8, z, 6, 0.4, 1.2, steel, 0, false);
      const tip = D.box(x, H + 2.2, z, 0.9, 0.9, 0.9, glowMaterial('#ff3a3a', 5), 0, false);
      tip.userData.dynamic = true;
      const ph = rand() * 6;
      animated.push((t) => { tip.visible = Math.sin(t * 2 + ph) > -0.2; });
    }
    // tesla coils against the walls: stacked rings that crackle
    for (const sp of wallSpots(region, 37, 9)) {
      if (keepClear(sp.x, sp.z, 8)) continue;
      const x = sp.x + sp.nx * 2.5, z = sp.z + sp.nz * 2.5;
      solid(x, 1, z, 2.6, 2, 2.6, M.darkMetal, 0, true);
      D.cyl(x, 4.5, z, 0.45, 5, steel, 10);
      for (let i = 0; i < 4; i++) D.ring(x, 3 + i * 1.1, z, 0.9 - i * 0.1, 0.12, M.chrome, 16, false);
      const top = D.ring(x, 7.4, z, 1.1, 0.35, arc, 20, false);
      top.userData.dynamic = true;
      const ph = rand() * 10;
      animated.push((t) => { const f = Math.sin(t * 13 + ph) * Math.sin(t * 3.1 + ph); top.visible = f > -0.4; });
    }
    // cables slung across the corridors
    for (const sp of spans(70)) {
      const half = sp.half + 1;
      const a = sp.alongX ? new THREE.Vector3(sp.x, 13, sp.z - half) : new THREE.Vector3(sp.x - half, 13, sp.z);
      const b = sp.alongX ? new THREE.Vector3(sp.x, 13, sp.z + half) : new THREE.Vector3(sp.x + half, 13, sp.z);
      const mid = a.clone().lerp(b, 0.5).setY(9.5);
      D.rod(a, mid, 0.12, M.rubber, 5, false);
      D.rod(mid, b, 0.12, M.rubber, 5, false);
    }
    // the Crown of Storms: a ring of spires around the arena with arcing tips
    const A = region.arena;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const x = A.x + Math.cos(a) * (A.r + 3), z = A.z + Math.sin(a) * (A.r + 3);
      if (region.gates.some((g) => Math.hypot(g.x - x, g.z - z) < 14)) continue;
      D.cyl(x, 11, z, 1.4, 22, steel, 6, true, 0.4);
      const orb = D.box(x, 23, z, 1.4, 1.4, 1.4, arc, 0, false);
      orb.userData.dynamic = true;
      const ph = rand() * 10;
      animated.push((t) => { orb.visible = Math.sin(t * 9 + ph) > -0.6; });
    }
    if (detailed) {
      for (const s2 of wallSpots(region, 29, 11)) {
        if (keepClear(s2.x, s2.z, 7) || rand() < 0.5) continue;
        D.barrelCluster(s2.x + s2.nx * 4, s2.z + s2.nz * 4);
      }
      boulders(D, region, rand, std({ color: T.rock.base, roughness: 0.95, flatShading: true }), keepClear, 9, 0.45);
    }
  } else if (region.id === 'sunken') {
    // The Sunken Works: dark water over the floor, turbines in the walls, pressure-pearl clusters
    const steel = std({ color: '#2e3c3a', roughness: 0.5, metalness: 0.7 });
    const pearl = std({ color: '#0a2a24', emissive: '#4fe0c0', emissiveIntensity: 2.2, roughness: 0.2 });
    const water = std({ color: '#06201e', roughness: 0.7, metalness: 0, envMapIntensity: 0.15, transparent: true, opacity: 0.6, depthWrite: false, emissive: '#0a3a34', emissiveIntensity: 0.25 });
    const wp = new THREE.Mesh(new THREE.PlaneGeometry(B.x1 - B.x0 + 40, B.z1 - B.z0 + 40), water);
    wp.rotation.x = -Math.PI / 2;
    wp.position.set((B.x0 + B.x1) / 2, 0.3, (B.z0 + B.z1) / 2);
    wp.renderOrder = 2;
    wp.userData.dynamic = true;
    group.add(wp);
    for (const sp of wallSpots(region, 14)) {
      if (keepClear(sp.x, sp.z, 5)) continue;
      const along = sp.nx !== 0;
      solid(sp.x + sp.nx * 0.9, 6, sp.z + sp.nz * 0.9, along ? 1.8 : 2.4, 12, along ? 2.4 : 1.8, steel, 0, true);
    }
    // turbines set into the walls: a housing ring with slowly turning blades
    for (const sp of wallSpots(region, 48, 14)) {
      if (keepClear(sp.x, sp.z, 9)) continue;
      const rot = Math.atan2(sp.nx, sp.nz);
      const cx2 = sp.x + sp.nx * 0.6, cz2 = sp.z + sp.nz * 0.6;
      const housing = new THREE.Mesh(new THREE.TorusGeometry(5, 0.7, 8, 28), steel);
      housing.position.set(cx2, 7, cz2);
      housing.rotation.y = rot;
      housing.castShadow = true;
      group.add(housing);
      const rotor = new THREE.Group();
      rotor.position.set(cx2 + sp.nx * 0.3, 7, cz2 + sp.nz * 0.3);
      rotor.rotation.y = rot;
      for (let k = 0; k < 6; k++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.4, 0.15), M.darkMetal);
        blade.position.set(Math.sin((k / 6) * Math.PI * 2) * 2.3, Math.cos((k / 6) * Math.PI * 2) * 2.3, 0);
        blade.rotation.z = -(k / 6) * Math.PI * 2;
        blade.rotation.y = 0.4;
        rotor.add(blade);
      }
      rotor.add(new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), pearl));
      rotor.userData.dynamic = true;
      group.add(rotor);
      animated.push((t) => { rotor.rotation.set(0, rot, 0); rotor.rotateZ(t * 0.6); });
    }
    // pearl clusters glowing in the shallows
    for (const sp of wallSpots(region, 12, 4)) {
      if (keepClear(sp.x, sp.z, 6) || rand() < 0.5) continue;
      for (let k = 0; k < 5; k++) {
        const r = 0.25 + rand() * 0.5;
        const pm = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), pearl);
        pm.position.set(sp.x + sp.nx * (1 + rand() * 2.5) + (rand() - 0.5) * 2.5 * Math.abs(sp.nz), r * 0.6, sp.z + sp.nz * (1 + rand() * 2.5) + (rand() - 0.5) * 2.5 * Math.abs(sp.nx));
        group.add(pm);
      }
    }
    // a drowned frame's ribcage in the Drowned Foundry
    const A = region.arena;
    const rust = std({ color: '#3a3430', roughness: 0.9, metalness: 0.4 });
    for (let i = 0; i < 7; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(9 - Math.abs(i - 3) * 1.2, 0.6, 6, 16, Math.PI * 0.9), rust);
      rib.position.set(A.x - A.r + 6 + i * 3.2, 0, A.z + A.r * 0.55);
      rib.rotation.set(0, Math.PI / 2, 0.25);
      rib.castShadow = true;
      group.add(rib);
    }
    if (detailed) {
      for (const s2 of wallSpots(region, 33, 8)) {
        if (keepClear(s2.x, s2.z, 7) || rand() < 0.5) continue;
        D.barrelCluster(s2.x + s2.nx * 4, s2.z + s2.nz * 4);
      }
      // pipes dripping down the walls
      for (const s2 of wallSpots(region, 41, 13)) {
        if (keepClear(s2.x, s2.z, 6)) continue;
        const a2 = new THREE.Vector3(s2.x + s2.nx * 0.9 - s2.nz * 9, 4 + rand() * 4, s2.z + s2.nz * 0.9 + s2.nx * 9);
        const b2 = new THREE.Vector3(s2.x + s2.nx * 0.9 + s2.nz * 9, a2.y, s2.z + s2.nz * 0.9 - s2.nx * 9);
        D.pipe(a2, b2, 0.4, steel, 5);
      }
      boulders(D, region, rand, std({ color: T.rock.base, roughness: 0.95, flatShading: true }), keepClear, 10, 0.4);
    }
  } else if (region.id === 'anvil') {
    // The Anvil: black forge walls with molten seams, hanging chains, casting moulds and ghost patterns in the vault
    const forge = std({ color: '#1e1719', roughness: 0.55, metalness: 0.6 });
    const molten = std({ color: '#200508', emissive: '#ff3d6e', emissiveIntensity: 2.6, roughness: 0.5 });
    const ghost = new THREE.LineBasicMaterial({ color: '#ff6a8e', transparent: true, opacity: 0.7 });
    disposables.push(ghost);
    for (const sp of wallSpots(region, 12)) {
      if (keepClear(sp.x, sp.z, 5)) continue;
      const along = sp.nx !== 0;
      solid(sp.x + sp.nx * 0.9, 8, sp.z + sp.nz * 0.9, along ? 1.8 : 2.6, 16, along ? 2.6 : 1.8, forge, 0, true);
      D.box(sp.x + sp.nx * 0.2, 0.05, sp.z + sp.nz * 0.2, along ? 0.5 : 3.6, 0.08, along ? 3.6 : 0.5, molten, 0, false);
    }
    // molten channels along the wall feet
    for (const r of region.rects) {
      const alongX = r.x1 - r.x0 > r.z1 - r.z0;
      if (Math.min(r.x1 - r.x0, r.z1 - r.z0) < 30) continue;
      for (const side of [-1, 1]) {
        const cxr = (r.x0 + r.x1) / 2, czr = (r.z0 + r.z1) / 2;
        const off = (alongX ? (r.z1 - r.z0) : (r.x1 - r.x0)) / 2 - 2.2;
        D.box(alongX ? cxr : cxr + side * off, 0.04, alongX ? czr + side * off : czr, alongX ? r.x1 - r.x0 - 8 : 1.2, 0.06, alongX ? 1.2 : r.z1 - r.z0 - 8, molten, 0, false);
      }
    }
    // giant chains hanging from the dark
    for (const sp of spans(60)) {
      for (const side of [-0.5, 0.5]) {
        const x = sp.alongX ? sp.x + 6 : sp.x + side * sp.half, z = sp.alongX ? sp.z + side * sp.half : sp.z + 6;
        for (let k = 0; k < 8; k++) {
          const link = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.18, 6, 12), M.darkMetal);
          link.position.set(x, 30 - k * 1.2, z);
          link.rotation.y = k % 2 ? Math.PI / 2 : 0;
          group.add(link);
        }
      }
    }
    // the Pattern Vault: wireframe ghosts of frames the Anvil remembers, slowly turning
    const vault = region.zones.find((zn) => zn.name === 'Pattern Vault')!.rect;
    const ghostGeo = (() => {
      const parts: THREE.BufferGeometry[] = [];
      const add = (w: number, h: number, d: number, x: number, y: number, z: number) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); parts.push(new THREE.EdgesGeometry(g)); g.dispose(); };
      add(2.4, 2, 1.8, 0, 6, 0); add(0.9, 0.8, 0.9, 0, 7.6, 0.2); add(1.6, 0.7, 1.1, 0, 4.6, 0);
      for (const sx of [-1, 1]) { add(0.6, 2.3, 0.7, sx * 0.6, 3.1, 0); add(0.5, 2.2, 0.6, sx * 0.6, 1.1, 0); add(0.6, 2.4, 0.6, sx * 1.6, 5.8, 0.4); add(1.2, 0.7, 1.4, sx * 1.6, 7.2, 0); }
      const pos: number[] = [];
      for (const g of parts) { pos.push(...(g.attributes.position.array as Float32Array)); g.dispose(); }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      return out;
    })();
    disposables.push(ghostGeo);
    for (let x = vault.x0 + 20; x < vault.x1 - 10; x += 26) {
      for (const side of [-1, 1]) {
        const z = side < 0 ? vault.z0 + 3 : vault.z1 - 3;
        if (keepClear(x, z, 6)) continue;
        const g = new THREE.LineSegments(ghostGeo, ghost);
        g.position.set(x, 0.2, z);
        g.scale.setScalar(1.2);
        g.userData.dynamic = true;
        group.add(g);
        D.cyl(x, 0.15, z, 2.4, 0.3, molten, 16, false);
        const ph = rand() * 6;
        animated.push((t) => { g.rotation.y = t * 0.4 + ph; });
      }
    }
    // the Heart: forge hammers rising and falling around the arena
    const A = region.arena;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const x = A.x + Math.cos(a) * (A.r + 5), z = A.z + Math.sin(a) * (A.r + 5);
      if (region.gates.some((g) => Math.hypot(g.x - x, g.z - z) < 16)) continue;
      D.box(x, 14, z, 3, 28, 3, forge);
      const head = new THREE.Mesh(new THREE.BoxGeometry(6, 4, 6), forge);
      head.castShadow = true;
      head.userData.dynamic = true;
      group.add(head);
      const glowBand = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.5, 6.1), molten);
      head.add(glowBand);
      const ph = i * 0.8;
      animated.push((t) => { const k = Math.max(0, Math.sin(t * 0.9 + ph)); head.position.set(x, 4 + k * k * 18, z); });
    }
    if (detailed) {
      for (const s2 of wallSpots(region, 31, 9)) {
        if (keepClear(s2.x, s2.z, 7) || rand() < 0.5) continue;
        D.barrelCluster(s2.x + s2.nx * 4, s2.z + s2.nz * 4);
      }
      boulders(D, region, rand, std({ color: T.rock.base, roughness: 0.95, flatShading: true }), keepClear, 9, 0.45);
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
      } else if (region.id !== 'mirage' && region.id !== 'frostline') {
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
      if (region.id === 'mirage' || region.id === 'frostline') D.decal(x, z, 5 + rand() * 8, D.stain, 0.03);
      else if (region.id === 'tempest') D.decal(x, z, 3 + rand() * 7, D.puddle, 0.035);
      else D.decal(x, z, 2.5 + rand() * 6, rand() < 0.55 ? D.puddle : D.stain, 0.035);
    }
    // wall services: pipe runs on brackets, junction boxes, vents and cable trays (built regions only; own rng so
    // nothing else in the region changes)
    if (region.id !== 'mirage' && region.id !== 'frostline') {
      const wr = rng(4321 + region.id.charCodeAt(1) * 17);
      const onWall = (x: number, z: number, nx: number, nz: number) => walkable(region, x + nx * 1.5, z + nz * 1.5) && !walkable(region, x - nx * 1.5, z - nz * 1.5);
      const boxMat = std({ color: '#5d6166', roughness: 0.6, metalness: 0.55 });
      const ventMat = std({ color: '#2b2d30', roughness: 0.7, metalness: 0.5 });
      const pipeMats = [D.steel, D.rust, std({ color: '#6b5a2e', roughness: 0.6, metalness: 0.5 })];
      for (const s of wallSpots(region, 21, 7)) {
        if (keepClear(s.x, s.z, 5)) continue;
        const tx = -s.nz, tz = s.nx;
        const len = 9 + wr() * 9;
        const ex = s.x + tx * len, ez = s.z + tz * len;
        if (!onWall(s.x, s.z, s.nx, s.nz) || !onWall(ex, ez, s.nx, s.nz) || !onWall(s.x + tx * len / 2, s.z + tz * len / 2, s.nx, s.nz)) continue;
        const kind = wr();
        if (kind < 0.55) {
          // one to three parallel pipes on brackets
          const n = 1 + Math.floor(wr() * 3), y0 = 2.6 + wr() * 3.5, mat = pipeMats[Math.floor(wr() * pipeMats.length)];
          for (let k = 0; k < n; k++) {
            const r = 0.16 + wr() * 0.14, off = 0.35 + k * 0.12, y = y0 + k * 0.55;
            D.pipe(new THREE.Vector3(s.x + s.nx * off, y, s.z + s.nz * off), new THREE.Vector3(ex + s.nx * off, y, ez + s.nz * off), r, mat, 3);
          }
          for (let b = 0; b <= len; b += 3) {
            const bx = s.x + tx * b + s.nx * 0.2, bz = s.z + tz * b + s.nz * 0.2;
            D.box(bx, y0 + (n - 1) * 0.27, bz, s.nx ? 0.5 : 0.12, (n - 1) * 0.55 + 0.5, s.nx ? 0.12 : 0.5, D.steel, 0, false);
          }
          // a drop to the ground at one end, with a valve wheel
          const dx = s.x + s.nx * 0.35, dz = s.z + s.nz * 0.35;
          D.pipe(new THREE.Vector3(dx, 0.1, dz), new THREE.Vector3(dx, y0, dz), 0.18, mat, 2.5);
          D.joint(new THREE.Vector3(dx, y0, dz), 0.18);
          D.ring(dx + s.nx * 0.35, 1.3, dz + s.nz * 0.35, 0.28, 0.04, D.rail, 16, false);
        } else if (kind < 0.8) {
          // junction boxes and a conduit up the wall
          const nb = 1 + Math.floor(wr() * 3);
          for (let k = 0; k < nb; k++) {
            const bx = s.x + tx * k * 1.4 + s.nx * 0.3, bz = s.z + tz * k * 1.4 + s.nz * 0.3;
            const h = 0.9 + wr() * 0.7;
            D.box(bx, 1.4 + h / 2, bz, s.nx ? 0.5 : 1.0, h, s.nx ? 1.0 : 0.5, boxMat, 0, false);
            D.box(bx + s.nx * 0.27, 1.4 + h * 0.75, bz + s.nz * 0.27, s.nx ? 0.04 : 0.35, 0.12, s.nx ? 0.35 : 0.04, D.rail, 0, false);
            D.cyl(bx, 1.4 + h + 3, bz, 0.06, 6, D.steel, 6, false);
          }
          // horizontal cable tray
          D.box(s.x + tx * len / 2 + s.nx * 0.3, 7.2, s.z + tz * len / 2 + s.nz * 0.3, s.nx ? 0.6 : len, 0.12, s.nx ? len : 0.6, D.steel, 0, false);
        } else {
          // big wall vent with louvres
          const vx = s.x + tx * 3 + s.nx * 0.25, vz = s.z + tz * 3 + s.nz * 0.25, vy = 3 + wr() * 3;
          D.box(vx, vy, vz, s.nx ? 0.5 : 3, 2.2, s.nx ? 3 : 0.5, boxMat, 0, false);
          for (let k = 0; k < 6; k++) D.box(vx + s.nx * 0.3, vy - 0.85 + k * 0.34, vz + s.nz * 0.3, s.nx ? 0.08 : 2.7, 0.14, s.nx ? 2.7 : 0.08, ventMat, 0, false);
        }
      }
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
