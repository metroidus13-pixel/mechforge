import { realTex } from '../engine/realTex';
import { terrainize } from '../engine/terrainShader';
import * as THREE from 'three';
import type { Physics } from '../physics/Physics';
import { canvasTexture, glowMaterial } from '../engine/materials';
import type { Arena } from './IndustrialArena';
import { skyDome } from './IndustrialArena';
import { isUltra, isDetailed } from '../engine/gfxTier';
import { buildAtmosphere } from './atmosphere';
import { mergeStatic } from './merge';

/**
 * The Colosseum: a round fighting pit for Boss vs Boss. Sand floor, a ring wall, tiered stands full of
 * spectators, an arched outer facade, braziers and banners. A few broken columns give cover.
 * Collision is simple and identical on every graphics tier, so both pilots see the same pit.
 */

const R = 110; // radius of the fighting floor (boss frames are huge)
const WALL_H = 16;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function sandTexture(): THREE.Texture {
  const t = canvasTexture(1024, (g, s) => {
    g.fillStyle = '#b8925f';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 16000; i++) {
      const v = Math.random();
      g.fillStyle = v < 0.5 ? `rgba(110,78,44,${0.08 + Math.random() * 0.14})` : `rgba(235,205,150,${0.06 + Math.random() * 0.12})`;
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 1 + Math.random() * 3);
    }
    // raked arcs
    g.strokeStyle = 'rgba(95,65,35,0.10)';
    g.lineWidth = 3;
    for (let i = 0; i < 26; i++) { g.beginPath(); g.arc(s / 2, s / 2, 30 + i * 18, 0, Math.PI * 2); g.stroke(); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 10);
  return t;
}

function stoneTexture(): THREE.Texture {
  const t = canvasTexture(512, (g, s) => {
    g.fillStyle = '#a89b86';
    g.fillRect(0, 0, s, s);
    const rows = 8, cols = 4;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const off = r % 2 ? s / cols / 2 : 0;
        const v = 140 + Math.random() * 50;
        g.fillStyle = `rgb(${v},${v * 0.93},${v * 0.82})`;
        g.fillRect(c * s / cols + off + 2, r * s / rows + 2, s / cols - 4, s / rows - 4);
      }
    }
    for (let i = 0; i < 5000; i++) {
      g.fillStyle = `rgba(60,50,40,${Math.random() * 0.12})`;
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function buildColosseumArena(scene: THREE.Scene, physics: Physics, opts: { shadowMapSize?: number } = {}): Arena {
  const group = new THREE.Group();
  group.name = 'arena-colosseum';
  scene.add(group);
  const disposables: { dispose(): void }[] = [];
  const rand = rng(7);
  const detailed = isDetailed();

  // dusk sky over the stands
  const sunDir = new THREE.Vector3(0.55, 0.32, -0.45).normalize();
  scene.background = new THREE.Color('#d39a6a');
  scene.fog = new THREE.Fog('#c99470', 160, 620);
  group.add(skyDome('#3c4e74', '#e8a46c', '#5a3a2a', sunDir, new THREE.Color(1.0, 0.6, 0.32)));
  group.add(isUltra() ? new THREE.HemisphereLight('#f6d6b0', '#5a3a26', 0.75) : new THREE.HemisphereLight('#f6d6b0', '#6a4428', 1.05));
  const sun = new THREE.DirectionalLight('#ffc590', 2.8);
  sun.castShadow = true;
  const sm = opts.shadowMapSize ?? 2048;
  sun.shadow.mapSize.set(sm, sm);
  const sc = sun.shadow.camera;
  sc.left = -80; sc.right = 80; sc.top = 80; sc.bottom = -80; sc.near = 1; sc.far = 480;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = isUltra() ? 0.25 : 0.6;
  group.add(sun, sun.target);
  const sunOffset = sunDir.clone().multiplyScalar(200);

  // floor
  const sandMat = new THREE.MeshStandardMaterial({ map: sandTexture(), roughness: 0.96, metalness: 0 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 2, 96), sandMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshStandardMaterial({ color: '#7d6347', roughness: 1 }));
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.05;
  group.add(outer);
  disposables.push(sandMat, outer.material as THREE.Material);
  if (isUltra()) terrainize(sandMat, { macro: 0.45, antiTile: 0.35, detail: { tex: realTex('sand', 'lum'), scale: 7, amount: 0.75, bump: 1.4 } });
  physics.addStaticBox(new THREE.Vector3(0, -1, 0), new THREE.Vector3(800, 1, 800));
  // a dark ring of bloodied sand marks the centre
  const ringMark = new THREE.Mesh(new THREE.RingGeometry(14, 16, 64), new THREE.MeshBasicMaterial({ color: '#5a2a1a', transparent: true, opacity: 0.45, depthWrite: false }));
  ringMark.rotation.x = -Math.PI / 2;
  ringMark.position.y = 0.03;
  group.add(ringMark);

  const stoneTex = stoneTexture();
  const stone = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.9, metalness: 0.02 });
  const stoneDark = new THREE.MeshStandardMaterial({ color: '#6f6252', roughness: 0.95 });
  if (isUltra()) terrainize(stone, { macro: 0.35, foot: 0.3, footHeight: 4, grunge: { amount: 0.8, metal: 0, dust: '#b89a74', dustAmount: 0.3 }, detail: { tex: realTex('rock', 'lum'), scale: 5, amount: 0.6, bump: 1.6 } });
  const bronze = new THREE.MeshStandardMaterial({ color: '#8a5a2a', roughness: 0.45, metalness: 0.8 });
  const iron = new THREE.MeshStandardMaterial({ color: '#3a3632', roughness: 0.6, metalness: 0.7 });
  disposables.push(stoneTex, stone, stoneDark, bronze, iron);

  const box = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, rotY = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // ring wall: stone panels with bronze caps; tall invisible colliders so nobody jets out
  const SEG = 48;
  for (let i = 0; i < SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    const len = (2 * Math.PI * (R + 2)) / SEG + 0.6;
    const x = Math.sin(a) * (R + 2), z = Math.cos(a) * (R + 2);
    box(x, WALL_H / 2, z, len, WALL_H, 3, stone, a);
    box(Math.sin(a) * (R + 0.6), WALL_H + 0.3, Math.cos(a) * (R + 0.6), len, 0.6, 1.2, bronze, a);
    physics.addStaticBox(new THREE.Vector3(x, 40, z), new THREE.Vector3(len / 2, 40, 2), a);
    // buttress every other panel
    if (i % 2 === 0) box(Math.sin(a) * (R + 0.2), WALL_H / 2, Math.cos(a) * (R + 0.2), 1.6, WALL_H, 1.4, stoneDark, a);
  }

  // two great gates (north and south): dark recesses with portcullis bars
  for (const side of [1, -1]) {
    const z = side * (R + 1.2);
    box(0, 9, z, 20, 18, 4, stoneDark);
    box(0, 7, z - side * 0.6, 14, 14, 3, new THREE.MeshBasicMaterial({ color: '#120d0a' }));
    for (let b = -6; b <= 6; b += 1.5) box(b, 7, z - side * 2.2, 0.35, 14, 0.35, iron);
    box(0, 15, z - side * 2.2, 15, 0.6, 0.6, iron);
    box(0, 19, z, 24, 2.4, 5, bronze);
  }

  // tiered stands rising behind the wall
  const tiers = 6;
  for (let t = 0; t < tiers; t++) {
    const r0 = R + 5 + t * 6.5;
    const h = WALL_H + 1 + t * 3.4;
    const segs = 64;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      if (Math.abs(Math.sin(a)) < 0.12) continue; // the gates cut through the stands
      const len = (2 * Math.PI * r0) / segs + 0.4;
      box(Math.sin(a) * r0, h / 2, Math.cos(a) * r0, len, h, 6.6, t % 2 ? stoneDark : stone, a);
    }
  }

  // outer facade: three storeys of arches
  const FR = R + 5 + tiers * 6.5 + 4;
  const ARCH = 56;
  for (let i = 0; i < ARCH; i++) {
    const a = (i / ARCH) * Math.PI * 2;
    const x = Math.sin(a) * FR, z = Math.cos(a) * FR;
    for (let s = 0; s < 3; s++) {
      box(x, 6 + s * 12, z, 2.2, 12, 3.4, stone, a); // pillar
      box(Math.sin(a + Math.PI / ARCH) * FR, 11 + s * 12, Math.cos(a + Math.PI / ARCH) * FR, (2 * Math.PI * FR) / ARCH, 2, 3.4, stone, a + Math.PI / ARCH); // lintel
    }
  }

  // spectators: thousands of little coloured figures in the stands (High/Ultra), fewer on Low/Medium
  const crowdN = detailed ? 3600 : 1400;
  const crowdGeo = new THREE.BoxGeometry(0.9, 1.5, 0.7);
  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdN);
  const dummy = new THREE.Object3D();
  const palette = ['#c23b22', '#e0b040', '#2d5e8c', '#e8e0d0', '#5a3a6a', '#3a6a3a', '#a85a2a', '#202020'];
  const col = new THREE.Color();
  const crowdBase: { y: number; phase: number }[] = [];
  for (let i = 0; i < crowdN; i++) {
    const t = Math.floor(rand() * tiers);
    let a = rand() * Math.PI * 2;
    if (Math.abs(Math.sin(a)) < 0.14) a += 0.3;
    const r0 = R + 5 + t * 6.5 + (rand() - 0.5) * 3;
    const y = WALL_H + 1 + t * 3.4 + 0.75;
    dummy.position.set(Math.sin(a) * r0, y, Math.cos(a) * r0);
    dummy.rotation.y = a + Math.PI;
    dummy.updateMatrix();
    crowd.setMatrixAt(i, dummy.matrix);
    crowd.setColorAt(i, col.set(palette[Math.floor(rand() * palette.length)]).multiplyScalar(0.7 + rand() * 0.4));
    crowdBase.push({ y, phase: rand() * Math.PI * 2 });
  }
  crowd.instanceMatrix.needsUpdate = true;
  disposables.push(crowdGeo, crowdMat);
  crowd.userData.dynamic = true;
  group.add(crowd);

  // banners hanging from the wall, in two house colours
  const bannerMats = ['#8c1c1c', '#1c3c8c'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, side: THREE.DoubleSide }));
  disposables.push(...bannerMats);
  const banners: THREE.Mesh[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + Math.PI / 16;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 9, 1, 6), bannerMats[i % 2]);
    m.position.set(Math.sin(a) * (R + 0.2), WALL_H - 4.8, Math.cos(a) * (R + 0.2));
    m.rotation.y = a + Math.PI;
    m.userData.dynamic = true;
    group.add(m);
    banners.push(m);
    box(Math.sin(a) * (R + 0.1), WALL_H - 0.3, Math.cos(a) * (R + 0.1), 5.2, 0.4, 0.4, bronze, a);
  }

  // braziers on the wall top: they glow and throw sparks
  const fireMat = glowMaterial('#ff8a2a', 4);
  disposables.push(fireMat);
  const braziers: THREE.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const p = new THREE.Vector3(Math.sin(a) * (R + 1), WALL_H + 0.6, Math.cos(a) * (R + 1));
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 0.7, 1.2, 10), iron);
    bowl.position.copy(p).setY(WALL_H + 1.2);
    group.add(bowl);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(1.0, 2.4, 8), fireMat);
    flame.position.copy(p).setY(WALL_H + 2.8);
    group.add(flame);
    braziers.push(p.clone().setY(WALL_H + 3));
  }

  // cover: broken columns in an inner ring (colliding on every tier)
  const covers: { x: number; z: number; r: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.sin(a) * 56, z = Math.cos(a) * 56;
    const h = 14 + (i % 3) * 5;
    const colm = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.6, h, 16), stone);
    colm.position.set(x, h / 2, z);
    colm.castShadow = colm.receiveShadow = true;
    group.add(colm);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.2, 1.8, 16), stoneDark);
    base.position.set(x, 0.7, z);
    group.add(base);
    // fallen drum beside it
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 4, 14), stone);
    drum.rotation.z = Math.PI / 2;
    drum.rotation.y = a;
    drum.position.set(x + Math.cos(a) * 6, 2.6, z - Math.sin(a) * 6);
    drum.castShadow = true;
    group.add(drum);
    physics.addStaticCylinder(new THREE.Vector3(x, h / 2, z), h / 2, 4.8);
    physics.addStaticBox(drum.position.clone(), new THREE.Vector3(2.1, 2.6, 2.6), a);
    covers.push({ x, z, r: 7 }, { x: drum.position.x, z: drum.position.z, r: 4 });
  }
  // a low ring around the centre circle
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    box(Math.sin(a) * 22, 1.2, Math.cos(a) * 22, 9, 2.4, 2.2, stoneDark, a + Math.PI / 2);
    physics.addStaticBox(new THREE.Vector3(Math.sin(a) * 22, 1.2, Math.cos(a) * 22), new THREE.Vector3(4.5, 1.2, 1.1), a + Math.PI / 2);
    covers.push({ x: Math.sin(a) * 22, z: Math.cos(a) * 22, r: 5 });
  }

  mergeStatic(group);
  const atmo = detailed ? buildAtmosphere(group, { kind: 'mesa', fogColor: '#c99470', sunDir }) : null;
  if (atmo) disposables.push(atmo);

  const navPoints: THREE.Vector3[] = [];
  for (let x = -R + 8; x <= R - 8; x += 8)
    for (let z = -R + 8; z <= R - 8; z += 8) {
      if (Math.hypot(x, z) > R - 10) continue;
      if (covers.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 3)) continue;
      navPoints.push(new THREE.Vector3(x, 0, z));
    }

  let t = 0, sparkT = 0, cheerT = 0;
  return {
    group,
    sun,
    navPoints,
    half: R,
    playerSpawn: { pos: new THREE.Vector3(0, 0, -82), heading: 0 },
    enemySpawns: [
      { pos: new THREE.Vector3(0, 0, 82), heading: Math.PI },
      { pos: new THREE.Vector3(-62, 0, 36), heading: Math.PI },
      { pos: new THREE.Vector3(62, 0, 36), heading: Math.PI },
      { pos: new THREE.Vector3(62, 0, -36), heading: 0 },
    ],
    update(dt, focus, effects) {
      t += dt;
      atmo?.update(dt, focus);
      sun.position.copy(focus).add(sunOffset);
      sun.target.position.copy(focus);
      // banners ripple
      for (const [i, b] of banners.entries()) b.rotation.x = Math.sin(t * 1.7 + i) * 0.08;
      // brazier sparks
      sparkT -= dt;
      if (sparkT <= 0) {
        sparkT = detailed ? 0.25 : 0.6;
        const p = braziers[Math.floor(Math.random() * braziers.length)];
        effects.fire(p, 0.7);
      }
      // the crowd sways, and now and then a section jumps to its feet
      cheerT -= dt;
      if (cheerT <= 0) {
        cheerT = 1 / 20;
        const wave = t * 1.6;
        const n = Math.min(crowdN, 400);
        for (let k = 0; k < n; k++) {
          const i = Math.floor(Math.random() * crowdN);
          crowd.getMatrixAt(i, dummy.matrix);
          dummy.matrix.decompose(dummy.position, dummy.quaternion, dummy.scale);
          const ang = Math.atan2(dummy.position.x, dummy.position.z);
          const jump = Math.max(0, Math.sin(ang * 3 - wave)) ** 6 * 0.9;
          dummy.position.y = crowdBase[i].y + jump + Math.sin(t * 4 + crowdBase[i].phase) * 0.06;
          dummy.updateMatrix();
          crowd.setMatrixAt(i, dummy.matrix);
        }
        crowd.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
      group.removeFromParent();
    },
  };
}
