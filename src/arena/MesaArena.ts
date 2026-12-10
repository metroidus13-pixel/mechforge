import * as THREE from 'three';
import type { Physics } from '../physics/Physics';
import { canvasTexture, glowMaterial, mats, softParticleTexture } from '../engine/materials';
import type { Arena } from './IndustrialArena';
import { skyDome } from './IndustrialArena';
import { isUltra } from '../engine/gfxTier';
import { mergeStatic } from './merge';

interface Obstacle { min: THREE.Vector2; max: THREE.Vector2 }

/** Small deterministic noise so the quarry looks the same every visit. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function sandTexture(): THREE.Texture {
  const t = canvasTexture(1024, (g, s) => {
    g.fillStyle = '#a8734a';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 14000; i++) {
      const v = Math.random();
      g.fillStyle = v < 0.5 ? `rgba(90,52,30,${0.08 + Math.random() * 0.15})` : `rgba(220,170,120,${0.06 + Math.random() * 0.12})`;
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 1 + Math.random() * 3);
    }
    // wind ripples
    g.strokeStyle = 'rgba(80,45,25,0.12)';
    g.lineWidth = 2;
    for (let y = 0; y < s; y += 9 + Math.random() * 6) {
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= s; x += 32) g.lineTo(x, y + Math.sin(x * 0.02 + y) * 4);
      g.stroke();
    }
    // tyre tracks
    g.strokeStyle = 'rgba(60,35,20,0.25)';
    g.lineWidth = 10;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.moveTo(Math.random() * s, 0);
      g.bezierCurveTo(Math.random() * s, s * 0.3, Math.random() * s, s * 0.6, Math.random() * s, s);
      g.stroke();
    }
  });
  t.repeat.set(26, 26);
  return t;
}

function rockTexture(): THREE.Texture {
  const t = canvasTexture(512, (g, s) => {
    g.fillStyle = '#8a4a2e';
    g.fillRect(0, 0, s, s);
    // sedimentary strata bands
    for (let y = 0; y < s; y += 4 + Math.random() * 18) {
      const v = Math.random();
      g.fillStyle = v < 0.33 ? 'rgba(170,95,55,0.45)' : v < 0.66 ? 'rgba(95,48,30,0.4)' : 'rgba(200,140,95,0.3)';
      g.fillRect(0, y, s, 2 + Math.random() * 8);
    }
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = `rgba(40,20,10,${Math.random() * 0.15})`;
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 4, 1 + Math.random() * 2);
    }
  });
  t.repeat.set(2, 3);
  return t;
}

/** A faceted rock column: a noisy, tapered cylinder. */
function rockGeometry(r: number, h: number, rand: () => number, taper = 0.75): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r * taper, r, h, 10, 6);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const seed = rand() * 100;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x);
    const yy = v.y / h + 0.5;
    const n = 1 + 0.16 * Math.sin(a * 3 + seed) + 0.1 * Math.sin(a * 7 + yy * 9 + seed) + 0.07 * Math.sin(yy * 23 + a * 2);
    const top = yy > 0.98 ? 0.85 : 1;
    v.x *= n * top;
    v.z *= n * top;
    if (yy > 0.98) v.y += (Math.sin(a * 4 + seed) * 0.6);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Red Mesa Quarry: open desert ground broken up by tall rock pillars, boulders and mining gear. */
export function buildMesaArena(scene: THREE.Scene, physics: Physics, opts: { shadowMapSize?: number } = {}): Arena {
  const M = mats();
  const rand = rng(7);
  const group = new THREE.Group();
  group.name = 'arena-mesa';
  scene.add(group);
  const HALF = 135;
  const obstacles: Obstacle[] = [];
  const disposables: { dispose(): void }[] = [];

  const sunDir = new THREE.Vector3(-0.6, 0.28, 0.5).normalize();
  scene.background = new THREE.Color('#c98a5e');
  scene.fog = new THREE.Fog('#c48d66', 90, 460);
  group.add(skyDome('#6b7f9a', '#e0a77a', '#7a4a30', sunDir, new THREE.Color(1.0, 0.62, 0.35)));

  const hemi = (isUltra() ? new THREE.HemisphereLight('#f2cfa8', '#5a3020', 0.7) : new THREE.HemisphereLight('#f2cfa8', '#6a3a22', 1.0));
  group.add(hemi);
  const sun = new THREE.DirectionalLight('#ffc890', 2.9);
  sun.castShadow = true;
  const sm = opts.shadowMapSize ?? 2048;
  sun.shadow.mapSize.set(sm, sm);
  const sc = sun.shadow.camera;
  sc.left = -75; sc.right = 75; sc.top = 75; sc.bottom = -75; sc.near = 1; sc.far = 420;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = isUltra() ? 0.25 : 0.6;
  group.add(sun, sun.target);
  const sunOffset = sunDir.clone().multiplyScalar(190);

  // ground
  const sandMat = new THREE.MeshStandardMaterial({ map: sandTexture(), roughness: 0.97, metalness: 0 });
  disposables.push(sandMat);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), sandMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  physics.addStaticBox(new THREE.Vector3(0, -1, 0), new THREE.Vector3(700, 1, 700));

  const rockMat = new THREE.MeshStandardMaterial({ map: rockTexture(), roughness: 0.95, metalness: 0, flatShading: true });
  const rockDark = new THREE.MeshStandardMaterial({ color: '#6e3a24', roughness: 1, flatShading: true });
  disposables.push(rockMat, rockDark);

  const addRock = (x: number, z: number, r: number, h: number, mat = rockMat, collide = true, taper = 0.75) => {
    const m = new THREE.Mesh(rockGeometry(r, h, rand, taper), mat);
    m.position.set(x, h / 2 - 0.3, z);
    m.rotation.y = rand() * Math.PI * 2;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    if (collide) {
      physics.addStaticCylinder(new THREE.Vector3(x, h / 2, z), h / 2, r * 0.92);
      obstacles.push({ min: new THREE.Vector2(x - r, z - r), max: new THREE.Vector2(x + r, z + r) });
    }
    return m;
  };
  const addBox = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, rotY = 0, collide = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    if (collide) {
      physics.addStaticBox(new THREE.Vector3(x, y, z), new THREE.Vector3(w / 2, h / 2, d / 2), rotY);
      const c = Math.abs(Math.cos(rotY)), s = Math.abs(Math.sin(rotY));
      const ex = (w * c + d * s) / 2, ez = (w * s + d * c) / 2;
      if (y - h / 2 < 3) obstacles.push({ min: new THREE.Vector2(x - ex, z - ez), max: new THREE.Vector2(x + ex, z + ez) });
    }
    return m;
  };

  // ── cliff ring: the quarry walls ──
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    const r = HALF + 14 + rand() * 6;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    addRock(x, z, 14 + rand() * 6, 22 + rand() * 26, rand() < 0.5 ? rockMat : rockDark, false, 0.6);
  }
  // invisible boundary so nobody leaves the quarry
  for (const side of [0, 1, 2, 3]) {
    const horizontal = side < 2;
    const sign = side % 2 === 0 ? 1 : -1;
    physics.addStaticBox(
      new THREE.Vector3(horizontal ? 0 : sign * (HALF + 2), 20, horizontal ? sign * (HALF + 2) : 0),
      new THREE.Vector3(horizontal ? HALF + 10 : 2, 20, horizontal ? 2 : HALF + 10),
    );
  }

  // ── mesa pillars: the main cover ──
  const pillars: [number, number, number, number][] = [
    [-45, -30, 11, 30], [40, 25, 13, 36], [-10, 40, 8, 22], [65, -45, 10, 26], [-75, 45, 12, 34],
    [15, -55, 7, 18], [-60, -80, 9, 24], [85, 75, 10, 28], [0, 0, 6, 16], [-95, -5, 8, 20], [100, -5, 9, 22],
  ];
  for (const [x, z, r, h] of pillars) {
    addRock(x, z, r, h);
    // a cap of darker stone and a ring of scree at the base
    const cap = new THREE.Mesh(rockGeometry(r * 0.82, 2.4, rand, 0.9), rockDark);
    cap.position.set(x, h - 0.4, z);
    cap.castShadow = true;
    group.add(cap);
    for (let k = 0; k < 5; k++) {
      const a = rand() * Math.PI * 2, d = r + 1 + rand() * 3;
      const s = 0.8 + rand() * 1.4;
      const b = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rockDark);
      b.position.set(x + Math.cos(a) * d, s * 0.5, z + Math.sin(a) * d);
      b.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      b.castShadow = true;
      b.receiveShadow = true;
      group.add(b);
    }
  }

  // ── boulders: low cover ──
  for (let i = 0; i < 26; i++) {
    const x = (rand() - 0.5) * HALF * 1.8, z = (rand() - 0.5) * HALF * 1.8;
    if (Math.hypot(x, z + 110) < 22 || Math.hypot(x, z - 105) < 22) continue;
    if (pillars.some(([px, pz, pr]) => Math.hypot(x - px, z - pz) < pr + 6)) continue;
    addRock(x, z, 2 + rand() * 2.2, 2.5 + rand() * 2.5, rand() < 0.5 ? rockMat : rockDark, true, 0.55);
  }

  // ── quarry machinery ──
  const yellow = new THREE.MeshStandardMaterial({ color: '#d39a22', roughness: 0.55, metalness: 0.4 });
  disposables.push(yellow);
  // mining excavators parked by the east wall
  const excavator = (x: number, z: number, rot: number) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    const at = (lx: number, lz: number) => [x + lx * c + lz * s, z - lx * s + lz * c] as const;
    addBox(x, 1.2, z, 10, 2.4, 7, M.darkMetal, rot);
    const [bx, bz] = at(0, 0);
    addBox(bx, 4, bz, 7, 3.4, 6, yellow, rot);
    const [cx, cz] = at(-2, 2);
    addBox(cx, 6.6, cz, 2.6, 2, 2.4, M.darkMetal, rot, false);
    const [ax, az] = at(5, 0);
    const arm = addBox(ax, 7, az, 9, 1.2, 1.2, yellow, rot, false);
    arm.rotation.z = 0.5;
    const [kx, kz] = at(9, 0);
    addBox(kx, 3, kz, 2.4, 2.2, 3, M.gunmetal, rot);
  };
  excavator(108, 40, Math.PI);
  excavator(-105, 85, 0.6);
  // haul trucks
  const truck = (x: number, z: number, rot: number) => {
    addBox(x, 2, z, 14, 4, 7, yellow, rot);
    addBox(x, 4.8, z, 9, 2, 7.4, M.gunmetal, rot, false);
    for (const lx of [-4.5, 4.5])
      for (const lz of [-3.8, 3.8]) {
        const c = Math.cos(rot), s = Math.sin(rot);
        const w = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 1.2, 14), M.darkMetal);
        w.rotation.set(Math.PI / 2, rot, 0, 'YXZ');
        w.position.set(x + lx * c + lz * s, 1.8, z - lx * s + lz * c);
        w.castShadow = true;
        group.add(w);
      }
  };
  truck(-30, 85, 0.3);
  truck(55, -95, -0.4);
  // conveyor gantry across the north-west
  for (let i = 0; i < 6; i++) {
    const x = -110 + i * 12, z = -40 + i * 6;
    addBox(x, 4, z, 1, 8, 1, M.frame, 0, true);
    addBox(x + 5, 8.4, z + 2.5, 13, 0.8, 2.2, M.gunmetal, -0.46, false);
  }
  // ore piles
  for (const [x, z, r] of [[-20, -95, 9], [80, 10, 7], [-85, 110, 8]] as const) {
    const pile = new THREE.Mesh(new THREE.ConeGeometry(r, r * 0.7, 12, 3), rockDark);
    pile.position.set(x, r * 0.35, z);
    pile.castShadow = true;
    pile.receiveShadow = true;
    group.add(pile);
    physics.addStaticCylinder(new THREE.Vector3(x, r * 0.35, z), r * 0.35, r * 0.7);
    obstacles.push({ min: new THREE.Vector2(x - r * 0.7, z - r * 0.7), max: new THREE.Vector2(x + r * 0.7, z + r * 0.7) });
  }
  // beacon masts with blinking lights
  const beacons: THREE.Mesh[] = [];
  for (const [x, z] of [[-30, -10], [30, 60], [70, -10], [-50, 90]] as const) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 14, 6), M.frame);
    mast.position.set(x, 7, z);
    mast.castShadow = true;
    group.add(mast);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), glowMaterial('#ff5a1a', 4));
    b.position.set(x, 14.3, z);
    b.userData.dynamic = true;
    group.add(b);
    beacons.push(b);
  }

  // ── wind-blown dust ──
  const DUST = 900;
  const dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 160;
    dustPos[i * 3 + 1] = Math.random() * 14;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 160;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({ color: '#e8b98a', map: softParticleTexture(), size: 0.5, transparent: true, opacity: 0.6, depthWrite: false });
  disposables.push(dustGeo, dustMat);
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  group.add(dust);

  mergeStatic(group);

  // ── navigation points ──
  const navPoints: THREE.Vector3[] = [];
  for (let x = -HALF + 8; x <= HALF - 8; x += 8)
    for (let z = -HALF + 8; z <= HALF - 8; z += 8) {
      const free = obstacles.every((o) => x < o.min.x - 5 || x > o.max.x + 5 || z < o.min.y - 5 || z > o.max.y + 5);
      if (free) navPoints.push(new THREE.Vector3(x, 0, z));
    }

  const wind = new THREE.Vector3(7, 0, 2.5);
  let t = 0;
  let gustT = 0;
  return {
    group,
    sun,
    navPoints,
    half: HALF,
    playerSpawn: { pos: new THREE.Vector3(0, 0, -112), heading: 0 },
    enemySpawns: [
      { pos: new THREE.Vector3(0, 0, 108), heading: Math.PI },
      { pos: new THREE.Vector3(-50, 0, 100), heading: Math.PI },
      { pos: new THREE.Vector3(55, 0, 105), heading: Math.PI },
      { pos: new THREE.Vector3(100, 0, 60), heading: Math.PI },
    ],
    update(dt, focus, effects) {
      t += dt;
      sun.position.copy(focus).add(sunOffset);
      sun.target.position.copy(focus);
      const blink = Math.sin(t * 2.4) > 0.7;
      for (const b of beacons) b.visible = blink;
      // dust drifts with the wind and wraps around the player
      const gust = 1 + 0.6 * Math.sin(t * 0.37) + 0.3 * Math.sin(t * 1.3);
      for (let i = 0; i < DUST; i++) {
        let x = dustPos[i * 3] + wind.x * gust * dt, y = dustPos[i * 3 + 1] + Math.sin(t + i) * 0.3 * dt, z = dustPos[i * 3 + 2] + wind.z * gust * dt;
        if (x - focus.x > 80) x -= 160; else if (x - focus.x < -80) x += 160;
        if (z - focus.z > 80) z -= 160; else if (z - focus.z < -80) z += 160;
        if (y < 0.1) y = 13; else if (y > 14) y = 0.2;
        dustPos[i * 3] = x; dustPos[i * 3 + 1] = y; dustPos[i * 3 + 2] = z;
      }
      dustGeo.attributes.position.needsUpdate = true;
      // occasional ground-level dust plumes kicked up by gusts
      gustT -= dt;
      if (gustT <= 0) {
        gustT = 0.35;
        const p = new THREE.Vector3(focus.x + (Math.random() - 0.5) * 90, 0.5, focus.z + (Math.random() - 0.5) * 90);
        effects.smoke(p, 4, 3, false, 0.6);
      }
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
      group.removeFromParent();
    },
  };
}
