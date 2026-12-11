import * as THREE from 'three';
import type { Physics } from '../physics/Physics';
import type RAPIER from '@dimforge/rapier3d-compat';
import { canvasTexture, glowMaterial, mats } from '../engine/materials';
import type { Arena } from './IndustrialArena';
import { skyDome } from './IndustrialArena';
import { isDetailed } from '../engine/gfxTier';
import { buildAtmosphere } from './atmosphere';
import { mergeStatic } from './merge';
import { BEACONS, BOUNDS, COVER, CRUCIBLE, GATES, START, walkable, type BeaconDef, type GateDef } from '../expedition/layout';

export interface ExpeditionArena extends Arena {
  beacons: { def: BeaconDef; setLit(lit: boolean): void }[];
  gates: { def: GateDef; open: boolean }[];
  openGate(id: string): void;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function ashTexture(): THREE.Texture {
  const t = canvasTexture(1024, (g, s) => {
    g.fillStyle = '#3b3532';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 16000; i++) {
      const v = Math.random();
      g.fillStyle = v < 0.5 ? `rgba(20,16,14,${0.1 + Math.random() * 0.2})` : `rgba(110,98,90,${0.05 + Math.random() * 0.12})`;
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 1 + Math.random() * 3);
    }
    // cooled slag cracks
    g.strokeStyle = 'rgba(15,10,8,0.5)';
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

function basaltTexture(): THREE.Texture {
  const t = canvasTexture(512, (g, s) => {
    g.fillStyle = '#2b2624';
    g.fillRect(0, 0, s, s);
    // columnar joints
    for (let x = 0; x < s; x += 18 + Math.random() * 26) {
      g.fillStyle = `rgba(${10 + Math.random() * 20},${8 + Math.random() * 14},${6 + Math.random() * 10},0.6)`;
      g.fillRect(x, 0, 2 + Math.random() * 2, s);
    }
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = `rgba(90,80,72,${Math.random() * 0.15})`;
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 1 + Math.random() * 6);
    }
  });
  t.repeat.set(3, 2);
  return t;
}

/** Ashfall Foundry: a linear souls-like route between basalt cliffs, ending in the Crucible. */
export function buildExpeditionArena(scene: THREE.Scene, physics: Physics, opts: { shadowMapSize?: number } = {}): ExpeditionArena {
  const M = mats();
  const rand = rng(31);
  const group = new THREE.Group();
  group.name = 'arena-expedition';
  scene.add(group);
  const disposables: { dispose(): void }[] = [];
  const detailed = isDetailed();

  const sunDir = new THREE.Vector3(0.55, 0.22, -0.6).normalize();
  scene.background = new THREE.Color('#3a2a26');
  scene.fog = new THREE.Fog('#4a352c', 55, 300);
  group.add(skyDome('#15131a', '#8a4a2e', '#241a17', sunDir, new THREE.Color(1.0, 0.45, 0.2)));
  group.add(new THREE.HemisphereLight('#c9a48a', '#2a1a14', 0.9));
  const sun = new THREE.DirectionalLight('#ffab70', 2.4);
  sun.castShadow = true;
  const sm = opts.shadowMapSize ?? 1024;
  sun.shadow.mapSize.set(sm, sm);
  const sc = sun.shadow.camera;
  sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  group.add(sun, sun.target);
  const sunOffset = sunDir.clone().multiplyScalar(180);

  // ground
  const ashMat = new THREE.MeshStandardMaterial({ map: ashTexture(), roughness: 0.98, metalness: 0 });
  disposables.push(ashMat);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), ashMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(180, 0, 90);
  ground.receiveShadow = true;
  group.add(ground);
  physics.addStaticBox(new THREE.Vector3(180, -1, 90), new THREE.Vector3(600, 1, 600));

  // cliffs: every solid cell next to the route becomes basalt; rows of cells merge into long blocks
  const rockMat = new THREE.MeshStandardMaterial({ map: basaltTexture(), roughness: 0.92, metalness: 0.05 });
  const emberMat = glowMaterial('#ff5a1a', 3);
  disposables.push(rockMat);
  const C = 5;
  const solidNear = (x: number, z: number) => {
    if (walkable(x, z)) return false;
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) if (walkable(x + dx * C, z + dz * C)) return true;
    return false;
  };
  for (let z = BOUNDS.z0; z <= BOUNDS.z1; z += C) {
    let runStart: number | null = null;
    for (let x = BOUNDS.x0; x <= BOUNDS.x1 + C; x += C) {
      const s = x <= BOUNDS.x1 && solidNear(x + C / 2, z + C / 2);
      if (s && runStart === null) runStart = x;
      if (!s && runStart !== null) {
        const w = x - runStart, cx = runStart + w / 2, cz = z + C / 2;
        const h = 13 + rand() * 9;
        const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, C), rockMat);
        box.position.set(cx, h / 2, cz);
        box.castShadow = box.receiveShadow = true;
        group.add(box);
        physics.addStaticBox(new THREE.Vector3(cx, h / 2, cz), new THREE.Vector3(w / 2, h / 2, C / 2));
        // jagged crown on top so the cliff line isn't flat
        if (detailed && w >= 10) {
          const crown = new THREE.Mesh(new THREE.ConeGeometry(C * 0.7, 3 + rand() * 5, 5), rockMat);
          crown.position.set(cx + (rand() - 0.5) * w * 0.6, h + 1.5, cz);
          group.add(crown);
        }
        runStart = null;
      }
    }
  }
  // glowing slag seams along the cliff feet, every so often
  for (let i = 0; i < 70; i++) {
    const x = BOUNDS.x0 + rand() * (BOUNDS.x1 - BOUNDS.x0), z = BOUNDS.z0 + rand() * (BOUNDS.z1 - BOUNDS.z0);
    if (!walkable(x, z, -3) || walkable(x, z, 3)) continue;
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.4 + rand() * 0.5, 0.08, 3 + rand() * 6), emberMat);
    seam.position.set(x, 0.05, z);
    seam.rotation.y = rand() * Math.PI;
    group.add(seam);
  }

  // cover: pillars, low walls and crates (all solid)
  const coverMat = new THREE.MeshStandardMaterial({ color: '#4a423d', roughness: 0.85, metalness: 0.2 });
  const crateMat = new THREE.MeshStandardMaterial({ color: '#5a3a26', roughness: 0.8, metalness: 0.3 });
  disposables.push(coverMat, crateMat);
  for (const c of COVER) {
    const mat = c.kind === 'crate' ? crateMat : c.kind === 'pillar' ? rockMat : coverMat;
    const m = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), mat);
    m.position.set(c.x, c.h / 2, c.z);
    m.rotation.y = c.rot ?? 0;
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    physics.addStaticBox(new THREE.Vector3(c.x, c.h / 2, c.z), new THREE.Vector3(c.w / 2, c.h / 2, c.d / 2), c.rot ?? 0);
    if (c.kind === 'wall') {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.05, 0.3, c.d + 0.05), M.hazard);
      stripe.position.set(c.x, c.h - 0.4, c.z);
      group.add(stripe);
    }
  }

  // crucible rim: a ring of glowing slag around the boss floor
  const rim = new THREE.Mesh(new THREE.RingGeometry(CRUCIBLE.r - 2.5, CRUCIBLE.r - 1.2, 64), emberMat);
  rim.rotation.x = -Math.PI / 2;
  rim.position.set(CRUCIBLE.x, 0.06, CRUCIBLE.z);
  group.add(rim);

  // repair beacons (bonfires): a mast with a ring that glows once lit
  const beaconOff = new THREE.MeshStandardMaterial({ color: '#3a3330', emissive: '#331a0a', emissiveIntensity: 0.6, roughness: 0.6 });
  const beaconOn = glowMaterial('#ffb347', 5);
  disposables.push(beaconOff);
  const beacons = BEACONS.map((def) => {
    const g = new THREE.Group();
    g.position.set(def.x, 0, def.z);
    g.add(Object.assign(new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.0, 0.6, 8), coverMat), { castShadow: true }));
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 6, 8), M.frame);
    mast.position.y = 3.3;
    g.add(mast);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.14, 8, 24), beaconOff);
    ring.position.y = 5.2;
    ring.userData.dynamic = true;
    g.add(ring);
    const light = new THREE.PointLight('#ff9a40', 0, 26, 1.6);
    light.position.y = 5;
    g.add(light);
    group.add(g);
    let spin = 0;
    return {
      def,
      ring,
      light,
      setLit(lit: boolean) {
        ring.material = lit ? beaconOn : beaconOff;
        light.intensity = lit ? 30 : 0;
      },
      tick(dt: number) { spin += dt; ring.rotation.y = spin * 0.8; ring.rotation.x = Math.PI / 2 + Math.sin(spin) * 0.2; },
    };
  });

  // gates: a slab that blocks the way until opened (shortcut from one side, boss gate as a wall of fire)
  const gateMat = new THREE.MeshStandardMaterial({ color: '#2f2b29', roughness: 0.6, metalness: 0.6 });
  const fireMat = new THREE.MeshBasicMaterial({ color: '#ff7a2a', transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  disposables.push(gateMat, fireMat);
  const gateObjs = GATES.map((def) => {
    const h = def.kind === 'boss' ? 16 : 12;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(def.w, h, def.d), def.kind === 'boss' ? fireMat : gateMat);
    mesh.position.set(def.x, h / 2, def.z);
    mesh.userData.dynamic = true;
    mesh.castShadow = def.kind !== 'boss';
    group.add(mesh);
    let stripes: THREE.Mesh | null = null;
    if (def.kind === 'shortcut') {
      stripes = new THREE.Mesh(new THREE.BoxGeometry(def.w + 0.1, 1, def.d + 0.1), M.hazard);
      stripes.position.set(def.x, 2, def.z);
      stripes.userData.dynamic = true;
      group.add(stripes);
    }
    const collider: RAPIER.Collider = physics.addStaticBox(new THREE.Vector3(def.x, h / 2, def.z), new THREE.Vector3(def.w / 2, h / 2, def.d / 2));
    return { def, open: false, mesh, stripes, collider };
  });

  mergeStatic(group);
  const atmo = detailed ? buildAtmosphere(group, { kind: 'night', fogColor: '#4a352c', sunDir }) : null;

  // AI navigation: walkable points away from walls and cover
  const navPoints: THREE.Vector3[] = [];
  for (let x = BOUNDS.x0; x <= BOUNDS.x1; x += 7)
    for (let z = BOUNDS.z0; z <= BOUNDS.z1; z += 7) {
      if (!walkable(x, z, 5)) continue;
      if (COVER.some((c) => Math.abs(x - c.x) < c.w / 2 + 4 && Math.abs(z - c.z) < c.d / 2 + 4)) continue;
      navPoints.push(new THREE.Vector3(x, 0, z));
    }

  let t = 0;
  return {
    group,
    sun,
    navPoints,
    half: 1000,
    playerSpawn: { pos: new THREE.Vector3(START.x, 0, START.z), heading: START.heading },
    enemySpawns: [{ pos: new THREE.Vector3(0, 0, 60), heading: Math.PI }],
    beacons,
    gates: gateObjs,
    openGate(id: string) {
      const g = gateObjs.find((x) => x.def.id === id);
      if (!g || g.open) return;
      g.open = true;
      g.mesh.visible = false;
      if (g.stripes) g.stripes.visible = false;
      physics.world.removeCollider(g.collider, false);
    },
    update(dt, focus) {
      t += dt;
      atmo?.update(dt, focus);
      sun.position.copy(focus).add(sunOffset);
      sun.target.position.copy(focus);
      for (const b of beacons) b.tick(dt);
      fireMat.opacity = 0.35 + Math.sin(t * 6) * 0.08;
    },
    dispose() {
      atmo?.dispose();
      disposables.forEach((d) => d.dispose());
      group.removeFromParent();
    },
  };
}
