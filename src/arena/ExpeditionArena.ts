import { realTex } from '../engine/realTex';
import { terrainize } from '../engine/terrainShader';
import * as THREE from 'three';
import { grungeScene } from '../engine/grunge';
import type { Physics } from '../physics/Physics';
import type RAPIER from '@dimforge/rapier3d-compat';
import { canvasTexture, glowMaterial, mats } from '../engine/materials';
import type { Arena } from './IndustrialArena';
import { skyDome } from './IndustrialArena';
import { isDetailed } from '../engine/gfxTier';
import { buildAtmosphere } from './atmosphere';
import { mergeStatic } from './merge';
import { dressRegion, noise3, normalFromTexture, ruggedBlock } from './expeditionDressing';
import { isUltra } from '../engine/gfxTier';
import { walkable, type RegionTheme } from '../expedition/layout';
import { LINKS, PLACED, WORLD_BEACONS, WORLD_GATES, WORLD_BOUNDS, regionAt, worldWalkable, type Placed, type WorldBeacon, type WorldGate } from '../expedition/world';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function groundTexture(g0: RegionTheme['ground']): THREE.Texture {
  const t = canvasTexture(1024, (g, s) => {
    g.fillStyle = g0.base;
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 16000; i++) {
      const v = Math.random();
      g.fillStyle = v < 0.5 ? `rgba(${g0.dark},${0.1 + Math.random() * 0.2})` : `rgba(${g0.light},${0.05 + Math.random() * 0.12})`;
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 1 + Math.random() * 3);
    }
    if (g0.plates) {
      // poured slabs / deck plates
      g.strokeStyle = `rgba(${g0.dark},0.55)`;
      g.lineWidth = 3;
      for (let k = 0; k <= 8; k++) { g.beginPath(); g.moveTo(0, k * s / 8); g.lineTo(s, k * s / 8); g.stroke(); g.beginPath(); g.moveTo(k * s / 8, 0); g.lineTo(k * s / 8, s); g.stroke(); }
    }
    g.strokeStyle = g0.crack;
    g.lineWidth = 2;
    for (let i = 0; i < 40; i++) {
      let x = Math.random() * s, y = Math.random() * s;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 60; y += (Math.random() - 0.5) * 60; g.lineTo(x, y); }
      g.stroke();
    }
  });
  t.repeat.set(60, 60);
  return t;
}

function rockTexture(r: RegionTheme['rock']): THREE.Texture {
  const t = canvasTexture(512, (g, s) => {
    g.fillStyle = r.base;
    g.fillRect(0, 0, s, s);
    if (r.style === 'columns') {
      for (let x = 0; x < s; x += 18 + Math.random() * 26) {
        g.fillStyle = `rgba(${r.joint},0.6)`;
        g.fillRect(x, 0, 2 + Math.random() * 2, s);
      }
    } else if (r.style === 'strata') {
      // layered sandstone bands
      for (let y = 0; y < s; y += 6 + Math.random() * 22) {
        g.fillStyle = `rgba(${Math.random() < 0.5 ? r.joint : r.fleck},${0.15 + Math.random() * 0.3})`;
        g.fillRect(0, y, s, 3 + Math.random() * 10);
      }
    } else {
      // riveted wall panels
      g.strokeStyle = `rgba(${r.joint},0.8)`;
      g.lineWidth = 3;
      for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(0, k * s / 4); g.lineTo(s, k * s / 4); g.stroke(); }
      for (let k = 0; k <= 3; k++) { g.beginPath(); g.moveTo(k * s / 3 + (k % 2) * 20, 0); g.lineTo(k * s / 3 + (k % 2) * 20, s); g.stroke(); }
      g.fillStyle = `rgba(${r.fleck},0.5)`;
      for (let k = 0; k < 4; k++) for (let x = 8; x < s; x += 32) g.fillRect(x, k * s / 4 + 6, 3, 3);
    }
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = `rgba(${r.fleck},${Math.random() * 0.15})`;
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 1 + Math.random() * 6);
    }
  });
  t.repeat.set(3, 2);
  return t;
}

export interface ExpeditionArena extends Arena {
  beacons: { def: WorldBeacon; setLit(lit: boolean): void }[];
  gates: { def: WorldGate; open: boolean }[];
  openGate(gid: string): void;
  /** Region whose sky and light are showing. */
  activeRegion(): Placed;
}

interface Env {
  p: Placed;
  sky: THREE.Object3D;
  skyline: THREE.Group;
  atmo: { update(dt: number, focus: THREE.Vector3): void; dispose(): void; group: THREE.Group } | null;
  T: RegionTheme;
}

/**
 * The whole expedition as one world: every region at its offset, joined by passages.
 * Each region keeps its own look; sky, fog and light blend over as you cross into the next one.
 */
export function buildExpeditionArena(scene: THREE.Scene, physics: Physics, opts: { shadowMapSize?: number } = {}): ExpeditionArena {
  const M = mats();
  const group = new THREE.Group();
  group.name = 'arena-expedition-world';
  scene.add(group);
  const disposables: { dispose(): void }[] = [];
  const detailed = isDetailed();
  const C = 5;

  // ── lights shared by the world (colours follow the active region) ──
  const T0 = PLACED[0].region.theme;
  scene.background = new THREE.Color(T0.background);
  scene.fog = new THREE.Fog(T0.fog[0], T0.fog[1], T0.fog[2]);
  const hemi = new THREE.HemisphereLight(T0.hemi[0], T0.hemi[1], T0.hemi[2]);
  const sun = new THREE.DirectionalLight(T0.sunColor, T0.sunIntensity);
  sun.castShadow = true;
  const sm = opts.shadowMapSize ?? 1024;
  sun.shadow.mapSize.set(sm, sm);
  const sc = sun.shadow.camera;
  sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  group.add(hemi, sun, sun.target);
  const wb = WORLD_BOUNDS;
  physics.addStaticBox(new THREE.Vector3((wb.x0 + wb.x1) / 2, -1, (wb.z0 + wb.z1) / 2), new THREE.Vector3((wb.x1 - wb.x0) / 2 + 200, 1, (wb.z1 - wb.z0) / 2 + 200));

  // ── walkable grid and region ownership at cell resolution ──
  const gx0 = Math.floor(wb.x0 / C) - 4, gz0 = Math.floor(wb.z0 / C) - 4;
  const GW = Math.ceil(wb.x1 / C) + 4 - gx0, GH = Math.ceil(wb.z1 / C) + 4 - gz0;
  const walkGrid = new Uint8Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) walkGrid[j * GW + i] = worldWalkable((gx0 + i) * C + C / 2, (gz0 + j) * C + C / 2) ? 1 : 0;
  const W = (i: number, j: number) => i >= 0 && j >= 0 && i < GW && j < GH && walkGrid[j * GW + i] === 1;
  const maxRing = detailed ? 3 : 2;
  const ringAt = (i: number, j: number): number => {
    if (W(i, j)) return 0;
    for (let k = 1; k <= maxRing; k++)
      for (let di = -k; di <= k; di++) for (let dj = -k; dj <= k; dj++)
        if ((Math.abs(di) === k || Math.abs(dj) === k) && W(i + di, j + dj)) return k;
    return 0;
  };

  // ── per-region groups (local coordinates) and materials ──
  const R = PLACED.map((p) => {
    const T = p.region.theme;
    const g = new THREE.Group();
    g.name = `region-${p.region.id}`;
    g.position.set(p.ox, 0, p.oz);
    group.add(g);
    const groundMat = new THREE.MeshStandardMaterial({ map: groundTexture(T.ground), roughness: T.ground.plates ? 0.85 : 0.98, metalness: T.ground.plates ? 0.15 : 0 });
    const rockMat = new THREE.MeshStandardMaterial({ map: rockTexture(T.rock), roughness: T.rock.style === 'panels' ? 0.75 : 0.92, metalness: T.rock.style === 'panels' ? 0.25 : 0.05 });
    if (detailed) {
      rockMat.normalMap = normalFromTexture(rockMat.map!, T.rock.style === 'panels' ? 2.5 : 4);
      rockMat.normalScale.set(1.2, 1.2);
      groundMat.normalMap = normalFromTexture(groundMat.map!, 2.5);
      groundMat.normalScale.set(0.9, 0.9);
      disposables.push(rockMat.normalMap, groundMat.normalMap);
    }
    if (isUltra()) { rockMat.envMapIntensity = 0.6; groundMat.envMapIntensity = 0.5; }
    if (isUltra()) {
      // Medium and up: world-space rock, settling dust/snow on ledges, damp feet, and anti-tiling ground
      const snowy = p.region.id === 'frostline';
      const lt0 = T.ground.light.split(',').map((v) => +v / 255);
      const rockDust = snowy ? new THREE.Color('#e4ebf2') : new THREE.Color(lt0[0], lt0[1], lt0[2]);
      const panels = T.rock.style === 'panels';
      const rockRust = ({ rustgate: 0.9, ashfall: 0.6, sunken: 1, tempest: 0.7, anvil: 0.6 } as Record<string, number>)[p.region.id] ?? 0.4;
      terrainize(rockMat, { grunge: { amount: panels ? 1 : 0.75, metal: panels ? 0.3 : 0, rust: rockRust * 0.7, dust: rockDust, dustAmount: snowy ? 0.6 : 0.25, wet: 0.5 }, triplanar: T.rock.style === 'strata' ? 26 : T.rock.style === 'columns' ? 14 : 12, warp: T.rock.style === 'strata' ? 5 : 0, bump: T.rock.style === 'panels' ? 1.2 : T.rock.style === 'strata' ? 1.6 : 2.4, macro: 0.6, top: snowy ? '#e8eef4' : T.ground.base, topAmount: snowy ? 0.95 : 0.55, foot: 0.35, footHeight: 7, detail: { tex: realTex(panels ? 'concrete' : 'rock', 'lum'), scale: panels ? 4 : 6, amount: 0.8, bump: panels ? 1.0 : 2.2 } });
      const wet = ({ tempest: 0.9, sunken: 1, rustgate: 0.35, citadel: 0.5 } as Record<string, number>)[p.region.id] ?? 0;
      terrainize(groundMat, { macro: 0.55, antiTile: 0.4, wet, detail: { tex: realTex(T.ground.plates ? 'concrete' : 'sand', 'lum'), scale: 6, amount: 0.7, bump: 1.2 } });
    }
    const coverMat = new THREE.MeshStandardMaterial({ color: T.cover, roughness: 0.85, metalness: 0.2 });
    const crateMat = new THREE.MeshStandardMaterial({ color: T.crate, roughness: 0.8, metalness: 0.3 });
    disposables.push(groundMat, rockMat, coverMat, crateMat);
    // ground covering the region
    const b = p.region.bounds;
    // Region rectangles can overlap a neighbour's (Mirage and the Citadel do), and the later region's ground sits a
    // hair higher, so it painted its own floor over the other route. Leave out the 10 m cells that belong to another
    // region's route.
    const gw = b.x1 - b.x0 + 40, gd = b.z1 - b.z0 + 40, sx = Math.ceil(gw / 10), sz = Math.ceil(gd / 10);
    const groundGeo = new THREE.PlaneGeometry(gw, gd, sx, sz);
    {
      const gcx = (b.x0 + b.x1) / 2, gcz = (b.z0 + b.z1) / 2;
      const idx = groundGeo.index!.array, keep: number[] = [];
      for (let iy = 0; iy < sz; iy++) for (let ix = 0; ix < sx; ix++) {
        const lx = gcx - gw / 2 + (ix + 0.5) * gw / sx, lz = gcz - gd / 2 + (iy + 0.5) * gd / sz;
        const wx = lx + p.ox, wz = lz + p.oz;
        const mine = walkable(p.region, lx, lz, -10);
        const theirs = PLACED.some((q) => q !== p && walkable(q.region, wx - q.ox, wz - q.oz, -10));
        if (theirs && !mine) continue;
        const o = (iy * sx + ix) * 6;
        for (let k = 0; k < 6; k++) keep.push(idx[o + k]);
      }
      groundGeo.setIndex(keep);
    }
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set((b.x0 + b.x1) / 2, 0.002 * p.index, (b.z0 + b.z1) / 2);
    ground.receiveShadow = true;
    groundMat.map!.repeat.set((b.x1 - b.x0 + 40) / 20, (b.z1 - b.z0 + 40) / 20);
    if (groundMat.normalMap) groundMat.normalMap.repeat.copy(groundMat.map!.repeat);
    g.add(ground);
    return { p, g, T, groundMat, rockMat, coverMat, crateMat, emberMat: glowMaterial(T.glow, 3), rand: rng(31 + p.region.id.length * 7) };
  });
  const regionIdx = (id: string) => PLACED.findIndex((p) => p.region.id === id);

  // passages: ground strips in the colours of the region they leave
  for (const l of LINKS) {
    const r = R[regionIdx(l.from)];
    for (const q of l.rects) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(q.x1 - q.x0 + 30, q.z1 - q.z0 + 30), r.groundMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((q.x0 + q.x1) / 2 - r.p.ox, 0.012, (q.z0 + q.z1) / 2 - r.p.oz);
      m.receiveShadow = true;
      r.g.add(m);
    }
  }

  // ── cliffs: stepped rings of rugged blocks around every walkable cell, in the owning region's rock ──
  const ringH: Record<number, [number, number]> = { 1: [8, 7], 2: [15, 11], 3: [24, 14] };
  const ownerOf = (x: number, z: number) => R[regionAt(x, z).index];
  for (let j = 0; j < GH; j++) {
    let runStart: number | null = null, runRing = 0, runOwner: (typeof R)[number] | null = null;
    for (let i = 0; i <= GW; i++) {
      const x = (gx0 + i) * C, z = (gz0 + j) * C;
      const k = i < GW ? ringAt(i, j) : 0;
      const owner = k ? ownerOf(x + C / 2, z + C / 2) : null;
      if (runStart !== null && (k !== runRing || owner !== runOwner)) {
        const o = runOwner!;
        const w = x - runStart, cx = runStart + w / 2, cz = z + C / 2;
        const [base, span] = ringH[runRing];
        const h = base + span * (0.5 + 0.5 * noise3(cx * 0.035, runRing * 3.1, cz * 0.035)) + o.rand() * 2;
        const box = new THREE.Mesh(ruggedBlock(w + 0.6, h, C + 0.6, cx, cz, o.T.rock.style, detailed), o.rockMat);
        box.position.set(cx - o.p.ox, h / 2, cz - o.p.oz);
        box.castShadow = runRing < 3;
        box.receiveShadow = true;
        o.g.add(box);
        if (runRing < 3) physics.addStaticBox(new THREE.Vector3(cx, h / 2, cz), new THREE.Vector3(w / 2, h / 2, C / 2));
        if (o.T.rock.style === 'panels' && runRing === 1) {
          const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.6, C + 0.8), M.frame);
          cap.position.set(cx - o.p.ox, h + 0.3, cz - o.p.oz);
          o.g.add(cap);
        }
        if (detailed && o.T.rock.style !== 'panels' && w >= 10) {
          const crown = new THREE.Mesh(new THREE.ConeGeometry(C * 0.7, 3 + o.rand() * 5, 5), o.rockMat);
          crown.position.set(cx - o.p.ox + (o.rand() - 0.5) * w * 0.6, h + 1.5, cz - o.p.oz);
          o.g.add(crown);
        }
        runStart = null;
      }
      if (k > 0 && runStart === null) { runStart = x; runRing = k; runOwner = owner; }
    }
  }

  // ── Medium and up: ground scatter (rubble at the cliff feet, pebbles and scrap across the floors) ──
  // own rng per region so the colliding layout never depends on the graphics tier (co-op players may differ)
  if (isUltra()) {
    const pebble = new THREE.DodecahedronGeometry(1, 0);
    const scrap = new THREE.BoxGeometry(1, 0.08, 0.6);
    disposables.push(pebble, scrap);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    for (const o of R) {
      const rr = rng(911 + o.p.index * 131);
      const b = o.p.bounds;
      const rocks: THREE.Matrix4[] = [], scraps: THREE.Matrix4[] = [];
      const tries = Math.min(5200, Math.round(((b.x1 - b.x0) * (b.z1 - b.z0)) / 55));
      for (let i = 0; i < tries; i++) {
        const x = b.x0 + rr() * (b.x1 - b.x0), z = b.z0 + rr() * (b.z1 - b.z0);
        if (!worldWalkable(x, z, 0)) continue;
        let nearWall = false;
        for (let k = 0; k < 4 && !nearWall; k++) { const a = k * Math.PI / 2; nearWall = !worldWalkable(x + Math.cos(a) * 7, z + Math.sin(a) * 7, 0); }
        if (!nearWall && rr() < 0.72) continue;
        if (regionAt(x, z) !== o.p) continue;
        const big = nearWall && rr() < 0.35;
        const sz = big ? 0.9 + rr() * 1.6 : 0.15 + rr() * 0.5;
        const isScrap = !big && o.T.rock.style !== 'strata' && rr() < 0.25;
        e.set(rr() * 3, rr() * 6.3, rr() * 3);
        if (isScrap) e.set((rr() - 0.5) * 0.4, rr() * 6.3, (rr() - 0.5) * 0.4);
        q.setFromEuler(e);
        ps.set(x - o.p.ox, isScrap ? 0.05 : sz * 0.35, z - o.p.oz);
        sc.set(sz * (isScrap ? 2.2 : 1), sz * (isScrap ? 1 : 0.6 + rr() * 0.3), sz * (isScrap ? 2.2 : 1));
        (isScrap ? scraps : rocks).push(m4.compose(ps, q, sc).clone());
      }
      const put = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
        if (!list.length) return;
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach((mm, i) => im.setMatrixAt(i, mm));
        im.castShadow = true; im.receiveShadow = true;
        im.computeBoundingSphere();
        o.g.add(im);
      };
      put(pebble, o.rockMat, rocks);
      put(scrap, o.coverMat, scraps);
    }
  }

  // ── per-region content: seams, cover, boss floor rim, dressing, skyline, atmosphere ──
  const envs: Env[] = [];
  const allCover = [...PLACED.flatMap((p) => p.region.cover.map((c) => ({ ...c, x: c.x + p.ox, z: c.z + p.oz }))), ...LINKS.flatMap((l) => l.cover)];
  for (const r of R) {
    const { p, g, T } = r;
    const reg = p.region;
    const walkL = (x: number, z: number, m = 0) => worldWalkable(x + p.ox, z + p.oz, m);
    for (let i = 0; i < T.seams; i++) {
      const x = reg.bounds.x0 + r.rand() * (reg.bounds.x1 - reg.bounds.x0), z = reg.bounds.z0 + r.rand() * (reg.bounds.z1 - reg.bounds.z0);
      if (!walkL(x, z, -3) || walkL(x, z, 3)) continue;
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.4 + r.rand() * 0.5, 0.08, 3 + r.rand() * 6), r.emberMat);
      seam.position.set(x, 0.05, z);
      seam.rotation.y = r.rand() * Math.PI;
      g.add(seam);
    }
    const covers = [...reg.cover, ...LINKS.filter((l) => l.from === reg.id).flatMap((l) => l.cover.map((c) => ({ ...c, x: c.x - p.ox, z: c.z - p.oz })))];
    for (const c of covers) {
      const mat = c.kind === 'crate' ? r.crateMat : c.kind === 'pillar' ? r.rockMat : r.coverMat;
      const m = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), mat);
      m.position.set(c.x, c.h / 2, c.z);
      m.rotation.y = c.rot ?? 0;
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      physics.addStaticBox(new THREE.Vector3(c.x + p.ox, c.h / 2, c.z + p.oz), new THREE.Vector3(c.w / 2, c.h / 2, c.d / 2), c.rot ?? 0);
      if (c.kind === 'wall') {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.05, 0.3, c.d + 0.05), M.hazard);
        stripe.position.set(c.x, c.h - 0.4, c.z);
        g.add(stripe);
      }
    }
    const rim = new THREE.Mesh(new THREE.RingGeometry(reg.arena.r - 2.5, reg.arena.r - 1.2, 64), r.emberMat);
    rim.rotation.x = -Math.PI / 2;
    rim.position.set(reg.arena.x, 0.06, reg.arena.z);
    g.add(rim);

    const skyline = new THREE.Group();
    skyline.position.copy(g.position);
    group.add(skyline);
    const others = PLACED.filter((o) => o !== p);
    const blocked = (lx: number, lz: number) => others.some((o) => lx + p.ox > o.bounds.x0 - 150 && lx + p.ox < o.bounds.x1 + 150 && lz + p.oz > o.bounds.z0 - 150 && lz + p.oz < o.bounds.z1 + 150);
    const phys = { addStaticBox: (c: THREE.Vector3, h: THREE.Vector3, rot?: number) => physics.addStaticBox(c.clone().add(new THREE.Vector3(p.ox, 0, p.oz)), h, rot) } as Pick<Physics, 'addStaticBox'>;
    const dressing = dressRegion(g, skyline, phys, reg, detailed, blocked);
    disposables.push(dressing);
    const sunDir = new THREE.Vector3(...T.sunDir).normalize();
    const sky = skyDome(T.sky[0], T.sky[1], T.sky[2], sunDir, new THREE.Color(T.sunColor), T.stars ?? 0);
    group.add(sky);
    let atmo: Env['atmo'] = null;
    if (detailed) {
      const ag = new THREE.Group();
      group.add(ag);
      const a = buildAtmosphere(ag, { kind: T.atmosphere, fogColor: T.fog[0], sunDir, shafts: dressing.shafts.map((s) => ({ x: s.x + p.ox, y: s.y, z: s.z + p.oz })) });
      atmo = { ...a, group: ag };
    }
    if (isUltra()) {
      // Medium and up: weather every prop, wall and building in the region (grime, streaks, rust, dust, dirt)
      const snowy = p.region.id === 'frostline';
      const lt = T.ground.light.split(',').map((v) => +v / 255);
      const dust = snowy ? new THREE.Color('#e4ebf2') : new THREE.Color(lt[0], lt[1], lt[2]);
      const rust = ({ rustgate: 0.9, ashfall: 0.6, sunken: 1, tempest: 0.7, citadel: 0.35, mirage: 0.4, frostline: 0.3, anvil: 0.6 } as Record<string, number>)[p.region.id] ?? 0.5;
      const wet = ({ tempest: 0.8, sunken: 1, rustgate: 0.4, frostline: 0.4 } as Record<string, number>)[p.region.id] ?? 0.2;
      grungeScene(g, { dust, dustAmount: snowy ? 0.85 : 0.4, rust, wet });
      grungeScene(skyline, { dust, dustAmount: snowy ? 0.85 : 0.3, rust: rust * 0.6, wet });
    }
    envs.push({ p, sky, skyline, atmo, T });
    (r as unknown as { dressing: typeof dressing }).dressing = dressing;
  }

  // ── beacons and gates (world positions, built inside their region group) ──
  const beaconOff = new THREE.MeshStandardMaterial({ color: '#3a3330', emissive: '#331a0a', emissiveIntensity: 0.6, roughness: 0.6 });
  const beaconOn = glowMaterial('#ffb347', 5);
  disposables.push(beaconOff);
  const beacons = WORLD_BEACONS.map((def) => {
    const r = R[regionIdx(def.region)];
    const g = new THREE.Group();
    g.position.set(def.x - r.p.ox, 0, def.z - r.p.oz);
    g.add(Object.assign(new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.0, 0.6, 8), r.coverMat), { castShadow: true }));
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 6, 8), M.frame);
    mast.position.y = 3.3;
    g.add(mast);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.14, 8, 24), beaconOff);
    ring.position.y = 5.2;
    ring.userData.dynamic = true;
    g.add(ring);
    r.g.add(g);
    let spin = 0;
    const b = {
      def,
      lit: false,
      setLit(lit: boolean) {
        b.lit = lit;
        ring.material = lit ? beaconOn : beaconOff;
      },
      tick(dt: number) { spin += dt; ring.rotation.y = spin * 0.8; ring.rotation.x = Math.PI / 2 + Math.sin(spin) * 0.2; },
    };
    return b;
  });
  // Beacon glow comes from a fixed pool of point lights parked on the nearest lit beacons.
  // A light per beacon inside its region group made the scene's light count change whenever a
  // region was hidden or shown, and three.js then recompiled every lit shader (a 2-3 s freeze).
  const beaconLights = [0, 1].map(() => {
    const l = new THREE.PointLight('#ff9a40', 0, 26, 1.6);
    group.add(l);
    return l;
  });
  const nearLit: { d: number; b: (typeof beacons)[number] }[] = [];
  const placeBeaconLights = (focus: THREE.Vector3) => {
    nearLit.length = 0;
    for (const b of beacons) {
      if (!b.lit) continue;
      const d = Math.hypot(b.def.x - focus.x, b.def.z - focus.z);
      if (d < 120) nearLit.push({ d, b });
    }
    nearLit.sort((a, c) => a.d - c.d);
    beaconLights.forEach((l, i) => {
      const n = nearLit[i];
      if (n) { l.position.set(n.b.def.x, 5, n.b.def.z); l.intensity = 30; } else l.intensity = 0;
    });
  };

  const gateMat = new THREE.MeshStandardMaterial({ color: '#2f2b29', roughness: 0.6, metalness: 0.6 });
  disposables.push(gateMat);
  const fireMats = new Map<string, THREE.MeshBasicMaterial>();
  const fireOf = (color: string) => {
    let m = fireMats.get(color);
    if (!m) { m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }); fireMats.set(color, m); disposables.push(m); }
    return m;
  };
  const sealGlow = glowMaterial('#ff3a2a', 2.5);
  const gateObjs = WORLD_GATES.map((def) => {
    const r = R[regionIdx(def.region)];
    const h = def.kind === 'boss' ? 16 : def.kind === 'link' ? 18 : 12;
    const lx = def.x - r.p.ox, lz = def.z - r.p.oz;
    const parts: THREE.Mesh[] = [];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(def.w, h, def.d), def.kind === 'boss' ? fireOf(r.T.fire) : gateMat);
    mesh.position.set(lx, h / 2, lz);
    mesh.castShadow = def.kind !== 'boss';
    parts.push(mesh);
    if (def.kind === 'shortcut') {
      const stripes = new THREE.Mesh(new THREE.BoxGeometry(def.w + 0.1, 1, def.d + 0.1), M.hazard);
      stripes.position.set(lx, 2, lz);
      parts.push(stripes);
    }
    if (def.kind === 'link') {
      // a heavy sealed door with a glowing red seam
      const seam = new THREE.Mesh(new THREE.BoxGeometry(def.w > def.d ? 0.4 : def.w + 0.2, h - 2, def.w > def.d ? def.d + 0.2 : 0.4), sealGlow);
      seam.position.set(lx, h / 2, lz);
      parts.push(seam);
      for (const y of [3, h - 3]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(def.w + 0.4, 0.8, def.d + 0.4), M.darkMetal);
        band.position.set(lx, y, lz);
        parts.push(band);
      }
    }
    for (const m of parts) { m.userData.dynamic = true; r.g.add(m); }
    const collider: RAPIER.Collider = physics.addStaticBox(new THREE.Vector3(def.x, h / 2, def.z), new THREE.Vector3(def.w / 2, h / 2, def.d / 2));
    return { def, open: false, parts, collider };
  });

  for (const r of R) mergeStatic(r.g);

  // AI navigation: walkable points away from walls and cover, on a 7 m grid
  const navPoints: THREE.Vector3[] = [];
  for (let x = wb.x0; x <= wb.x1; x += 7)
    for (let z = wb.z0; z <= wb.z1; z += 7) {
      if (!worldWalkable(x, z, 5)) continue;
      if (allCover.some((c) => Math.abs(x - c.x) < c.w / 2 + 4 && Math.abs(z - c.z) < c.d / 2 + 4)) continue;
      navPoints.push(new THREE.Vector3(x, 0, z));
    }

  // ── environment blending ──
  let active = envs[0];
  const cur = {
    bg: new THREE.Color(T0.background), fog: new THREE.Color(T0.fog[0]), near: T0.fog[1], far: T0.fog[2],
    hs: new THREE.Color(T0.hemi[0]), hg: new THREE.Color(T0.hemi[1]), hi: T0.hemi[2],
    sc: new THREE.Color(T0.sunColor), si: T0.sunIntensity, dir: new THREE.Vector3(...T0.sunDir).normalize(),
  };
  const lastFocus = new THREE.Vector3(1e9, 0, 1e9);
  const tgt = { bg: new THREE.Color(), fog: new THREE.Color(), hs: new THREE.Color(), hg: new THREE.Color(), sc: new THREE.Color(), dir: new THREE.Vector3() };
  const showEnv = (e: Env) => {
    for (const x of envs) {
      x.sky.visible = x === e;
      x.skyline.visible = x === e;
      if (x.atmo) x.atmo.group.visible = x === e;
    }
  };
  showEnv(active);
  const sunOffset = new THREE.Vector3();

  let t = 0;
  return {
    group,
    sun,
    navPoints,
    half: 3000,
    playerSpawn: { pos: new THREE.Vector3(0, 0, -8), heading: 0 },
    enemySpawns: [{ pos: new THREE.Vector3(0, 0, 60), heading: Math.PI }],
    beacons,
    gates: gateObjs,
    activeRegion: () => active.p,
    openGate(gid: string) {
      const g = gateObjs.find((x) => x.def.gid === gid);
      if (!g || g.open) return;
      g.open = true;
      for (const m of g.parts) m.visible = false;
      physics.world.removeCollider(g.collider, false);
    },
    update(dt, focus) {
      t += dt;
      // which region's sky are we under?
      const here = envs[regionAt(focus.x, focus.z).index];
      if (here !== active) { active = here; showEnv(active); }
      const T = active.T;
      // blend over as you walk across a border; snap straight to the new look after a beacon travel or respawn
      const jumped = Math.hypot(focus.x - lastFocus.x, focus.z - lastFocus.z) > 40;
      lastFocus.set(focus.x, focus.y, focus.z);
      const k = jumped ? 1 : 1 - Math.exp(-dt * 1.5);
      tgt.bg.set(T.background); tgt.fog.set(T.fog[0]); tgt.hs.set(T.hemi[0]); tgt.hg.set(T.hemi[1]); tgt.sc.set(T.sunColor); tgt.dir.set(...T.sunDir).normalize();
      cur.bg.lerp(tgt.bg, k); cur.fog.lerp(tgt.fog, k); cur.hs.lerp(tgt.hs, k); cur.hg.lerp(tgt.hg, k); cur.sc.lerp(tgt.sc, k); cur.dir.lerp(tgt.dir, k).normalize();
      cur.near += (T.fog[1] - cur.near) * k; cur.far += (T.fog[2] - cur.far) * k; cur.hi += (T.hemi[2] - cur.hi) * k; cur.si += (T.sunIntensity - cur.si) * k;
      (scene.background as THREE.Color).copy(cur.bg);
      scene.environmentIntensity += ((T.envIntensity ?? 0.55) - scene.environmentIntensity) * k;
      const fog = scene.fog as THREE.Fog;
      fog.color.copy(cur.fog); fog.near = cur.near; fog.far = cur.far;
      hemi.color.copy(cur.hs); hemi.groundColor.copy(cur.hg); hemi.intensity = cur.hi;
      sun.color.copy(cur.sc); sun.intensity = cur.si;
      sunOffset.copy(cur.dir).multiplyScalar(180);
      sun.position.copy(focus).add(sunOffset);
      sun.target.position.copy(focus);
      active.atmo?.update(dt, focus);
      for (const e of envs) e.sky.position.set(focus.x, 0, focus.z);
      // hide regions far from the player
      for (const r of R) {
        const b = r.p.bounds;
        const d = Math.hypot(Math.max(b.x0 - focus.x, 0, focus.x - b.x1), Math.max(b.z0 - focus.z, 0, focus.z - b.z1));
        r.g.visible = d < 560;
      }
      for (const b of beacons) b.tick(dt);
      placeBeaconLights(focus);
      for (const r of R) (r as unknown as { dressing: { update(dt: number, t: number): void } }).dressing.update(dt, t);
      for (const m of fireMats.values()) m.opacity = 0.35 + Math.sin(t * 6) * 0.08;
    },
    dispose() {
      for (const e of envs) e.atmo?.dispose();
      disposables.forEach((d) => d.dispose());
      group.removeFromParent();
    },
  };
}
