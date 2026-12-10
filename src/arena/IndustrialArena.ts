import * as THREE from 'three';
import type { Physics } from '../physics/Physics';
import type { Effects } from '../effects/Effects';
import { canvasTexture, glowMaterial, mats } from '../engine/materials';
import { mergeStatic } from './merge';
import { worldUV } from '../mech/geometry';
import { isUltra } from '../engine/gfxTier';

export interface Arena {
  group: THREE.Group;
  sun: THREE.DirectionalLight;
  navPoints: THREE.Vector3[];
  playerSpawn: { pos: THREE.Vector3; heading: number };
  enemySpawns: { pos: THREE.Vector3; heading: number }[];
  half: number; // half-size of playable square
  update(dt: number, focus: THREE.Vector3, effects: Effects): void;
  dispose(): void;
}

interface Obstacle { min: THREE.Vector2; max: THREE.Vector2 }

/* ───────── procedural textures ───────── */

function concreteTexture(): THREE.Texture {
  const t = canvasTexture(1024, (g, s) => {
    g.fillStyle = '#6d6a64';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      const v = 80 + Math.random() * 60;
      g.fillStyle = `rgba(${v},${v * 0.98},${v * 0.93},0.25)`;
      g.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 4, 2 + Math.random() * 4);
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(30,28,25,${0.05 + Math.random() * 0.12})`;
      g.beginPath();
      g.arc(Math.random() * s, Math.random() * s, 20 + Math.random() * 90, 0, Math.PI * 2);
      g.fill();
    }
    // slab joints
    g.strokeStyle = 'rgba(35,33,30,0.8)';
    g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      g.beginPath(); g.moveTo(i * s / 4, 0); g.lineTo(i * s / 4, s); g.stroke();
      g.beginPath(); g.moveTo(0, i * s / 4); g.lineTo(s, i * s / 4); g.stroke();
    }
    // cracks
    g.strokeStyle = 'rgba(25,23,20,0.6)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 30; i++) {
      let x = Math.random() * s, y = Math.random() * s;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 8; k++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 40; g.lineTo(x, y); }
      g.stroke();
    }
  });
  t.repeat.set(30, 30);
  return t;
}

function corrugatedTexture(base: string): THREE.Texture {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = base;
    g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 8) {
      const grad = g.createLinearGradient(x, 0, x + 8, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.25)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.12)');
      grad.addColorStop(1, 'rgba(0,0,0,0.25)');
      g.fillStyle = grad;
      g.fillRect(x, 0, 8, s);
    }
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(90,50,20,${Math.random() * 0.25})`;
      g.fillRect(Math.random() * s, Math.random() * s * 0.3 + s * 0.7, 3 + Math.random() * 10, 10 + Math.random() * 40);
    }
  });
}

function markingsTexture(): THREE.Texture {
  return canvasTexture(256, (g, s) => {
    g.clearRect(0, 0, s, s);
    g.fillStyle = 'rgba(230,180,40,0.85)';
    g.fillRect(0, s * 0.45, s, s * 0.1);
  });
}

/** Office/plant facade: concrete bands with window rows; some windows lit (emissive map). */
function facadeTextures(night: boolean): { color: THREE.Texture; lit: THREE.Texture } {
  const color = canvasTexture(256, (g, s) => {
    g.fillStyle = '#9a958c'; g.fillRect(0, 0, s, s);
    for (let f = 0; f < 4; f++) {
      g.fillStyle = 'rgba(40,40,40,0.15)'; g.fillRect(0, f * 64 + 58, s, 6);
      for (let w = 0; w < 4; w++) {
        g.fillStyle = night ? '#141820' : `rgb(${50 + Math.random() * 30},${60 + Math.random() * 30},${70 + Math.random() * 30})`;
        g.fillRect(w * 64 + 8, f * 64 + 16, 48, 30);
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(w * 64 + 8, f * 64 + 16, 48, 4);
      }
    }
  });
  const lit = canvasTexture(256, (g, s) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
    for (let f = 0; f < 4; f++) for (let w = 0; w < 4; w++) {
      if (Math.random() < (night ? 0.4 : 0)) { const v = 150 + Math.random() * 105; g.fillStyle = `rgb(${v},${v * 0.85},${v * 0.6})`; g.fillRect(w * 64 + 8, f * 64 + 16, 48, 30); }
    }
  });
  return { color, lit };
}

export function skyDome(top = '#3f5468', midC = '#b9a690', bottomC = '#4a443d', sunDir = new THREE.Vector3(0.5, 0.35, -0.6).normalize(), sunColor = new THREE.Color(1.0, 0.75, 0.45), stars = 0): THREE.Mesh {
  const geo = new THREE.SphereGeometry(900, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: new THREE.Color(top) }, mid: { value: new THREE.Color(midC) }, bottom: { value: new THREE.Color(bottomC) }, sunDir: { value: sunDir }, sunColor: { value: sunColor }, stars: { value: stars } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor; uniform float stars; varying vec3 vDir;
      float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main(){
        float h = vDir.y;
        vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.55)) : mix(mid, bottom, pow(-h, 0.4));
        float sd = max(0.0, dot(vDir, sunDir));
        c += sunColor * (pow(sd, 400.0) * 4.0 + pow(sd, 12.0) * 0.35);
        if (stars > 0.0 && h > 0.05) { float st = hash(floor(vDir * 420.0)); c += vec3(step(0.9975, st) * stars * smoothstep(0.05, 0.3, h)); }
        // high haze bands
        c = mix(c, mid, 0.15 * smoothstep(0.0, 0.2, h) * (1.0 - smoothstep(0.2, 0.5, h)));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -10;
  m.userData.dynamic = true;
  return m;
}

/* ───────── arena builder ───────── */

/** Foundry 7: an industrial combat facility with warehouses, container yards, tanks and stacks. */
export function buildIndustrialArena(scene: THREE.Scene, physics: Physics, opts: { night?: boolean; shadowMapSize?: number } = {}): Arena {
  const night = !!opts.night;
  const M = mats();
  const group = new THREE.Group();
  group.name = 'arena';
  scene.add(group);
  const HALF = 125;
  const obstacles: Obstacle[] = [];
  const disposables: { dispose(): void }[] = [];

  const moonDir = new THREE.Vector3(-0.4, 0.55, -0.5).normalize();
  if (night) {
    scene.background = new THREE.Color('#0b1018');
    scene.fog = new THREE.Fog('#0e141c', 60, 380);
    group.add(skyDome('#04070d', '#1a2230', '#07090c', moonDir, new THREE.Color(0.55, 0.65, 0.85), 1.2));
  } else {
    scene.background = new THREE.Color('#8f8577');
    scene.fog = new THREE.Fog('#9a8f80', 120, 520);
    group.add(skyDome());
  }

  // lighting
  const hemi = night ? new THREE.HemisphereLight('#4a5a78', '#1a1612', 0.55) : (isUltra() ? new THREE.HemisphereLight('#c2cedb', '#4a3e32', 0.6) : new THREE.HemisphereLight('#c7d3df', '#5a4c3c', 0.9));
  group.add(hemi);
  const sun = night ? new THREE.DirectionalLight('#9fb4dd', 0.9) : (isUltra() ? new THREE.DirectionalLight('#ffdcb0', 3.2) : new THREE.DirectionalLight('#ffe2bd', 2.6));
  sun.castShadow = true;
  const sm = opts.shadowMapSize ?? 2048;
  sun.shadow.mapSize.set(sm, sm);
  const sc = sun.shadow.camera;
  sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = isUltra() ? 0.25 : 0.6;
  group.add(sun, sun.target);
  const sunOffset = (night ? moonDir.clone() : new THREE.Vector3(0.5, 0.35, -0.6).normalize()).multiplyScalar(180);

  // ground
  const concrete = new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.92, metalness: 0.05 });
  disposables.push(concrete);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), concrete);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  physics.addStaticBox(new THREE.Vector3(0, -1, 0), new THREE.Vector3(700, 1, 700));

  // painted lane markings
  const markMat = new THREE.MeshBasicMaterial({ map: markingsTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  disposables.push(markMat);
  for (const [x, z, w, d] of [[0, 0, 4, 220], [0, 0, 220, 4], [-60, -60, 3, 60], [60, 60, 3, 60]] as const) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), markMat);
    m.rotation.x = -Math.PI / 2;
    m.scale.set(w, d, 1);
    m.position.set(x, 0.02, z);
    group.add(m);
  }

  const addBox = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, rotY = 0, collide = true, cast = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.castShadow = cast;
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
  const addCyl = (x: number, y: number, z: number, r: number, h: number, mat: THREE.Material, collide = true, seg = 24) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    if (collide) {
      physics.addStaticCylinder(new THREE.Vector3(x, y, z), h / 2, r);
      if (y - h / 2 < 3) obstacles.push({ min: new THREE.Vector2(x - r, z - r), max: new THREE.Vector2(x + r, z + r) });
    }
    return m;
  };

  // ── perimeter wall with buttresses and floodlights ──
  const wallMat = new THREE.MeshStandardMaterial({ color: '#5b5a55', roughness: 0.85, metalness: 0.1, map: concreteTexture() });
  (wallMat.map as THREE.Texture).repeat.set(8, 1);
  disposables.push(wallMat);
  const WH = 14;
  for (const side of [0, 1, 2, 3]) {
    const horizontal = side < 2;
    const sign = side % 2 === 0 ? 1 : -1;
    const x = horizontal ? 0 : sign * (HALF + 2);
    const z = horizontal ? sign * (HALF + 2) : 0;
    addBox(x, WH / 2, z, horizontal ? HALF * 2 + 8 : 4, WH, horizontal ? 4 : HALF * 2 + 8, wallMat);
    for (let i = -HALF; i <= HALF; i += 25) {
      const bx = horizontal ? i : x - sign * 2.6;
      const bz = horizontal ? z - sign * 2.6 : i;
      addBox(bx, WH / 2 - 1, bz, horizontal ? 2.4 : 2, WH - 2, horizontal ? 2 : 2.4, M.frame, 0, false);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.4, 0.8), glowMaterial('#ffe6b0', 3));
      lamp.position.set(bx - (horizontal ? 0 : sign * 0.6), WH + 0.6, bz - (horizontal ? sign * 0.6 : 0));
      group.add(lamp);
    }
    // hazard stripe along the top
    addBox(x, WH - 0.4, z, horizontal ? HALF * 2 + 8 : 4.2, 0.5, horizontal ? 4.2 : HALF * 2 + 8, M.hazard, 0, false, false);
  }

  // ── warehouses ──
  const shedMats = ['#5c6a72', '#7a6a56', '#5f6b5a'].map((c) => {
    const m = new THREE.MeshStandardMaterial({ map: corrugatedTexture(c), roughness: 0.6, metalness: 0.5 });
    (m.map as THREE.Texture).repeat.set(6, 1);
    disposables.push(m);
    return m;
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#3d3f40', roughness: 0.7, metalness: 0.6 });
  disposables.push(roofMat);
  const buildWarehouse = (x: number, z: number, w: number, d: number, h: number, rot: number, mi: number) => {
    addBox(x, h / 2, z, w, h, d, shedMats[mi % shedMats.length], rot);
    const roof = addBox(x, h + 0.6, z, w + 1.2, 1.2, d + 1.2, roofMat, rot, false);
    roof.castShadow = true;
    // roof vents & AC units
    const c = Math.cos(rot), s = Math.sin(rot);
    for (let i = -1; i <= 1; i++) {
      const lx = i * w * 0.28, lz = 0;
      addBox(x + lx * c + lz * s, h + 2.0, z - lx * s + lz * c, 3, 1.8, 3, M.frame, rot, false);
    }
    // big door + glowing strip
    const fx = Math.sin(rot) * (d / 2 + 0.05), fz = Math.cos(rot) * (d / 2 + 0.05);
    const door = new THREE.Mesh(new THREE.BoxGeometry(w * 0.4, h * 0.65, 0.3), M.darkMetal);
    door.position.set(x + fx, h * 0.325, z + fz);
    door.rotation.y = rot;
    group.add(door);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.42, 0.25, 0.35), glowMaterial('#ff9a3a', 2.5));
    strip.position.set(x + fx * 1.01, h * 0.68, z + fz * 1.01);
    strip.rotation.y = rot;
    group.add(strip);
    // corner columns
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const lx = sx * w / 2, lz = sz * d / 2;
        addBox(x + lx * c + lz * s, h / 2, z - lx * s + lz * c, 1, h + 0.4, 1, M.frame, rot, false);
      }
  };
  buildWarehouse(-70, -20, 34, 22, 16, 0, 0);
  buildWarehouse(72, 10, 26, 36, 18, 0, 1);
  buildWarehouse(-25, 75, 40, 20, 14, 0, 2);
  buildWarehouse(40, -80, 30, 18, 13, 0.0, 0);

  // ── container yards ──
  const contColors = ['#8c3b2a', '#2f5d7a', '#7a6b2f', '#3f6b45', '#6b6b6b', '#a35a1f'];
  const contMats = contColors.map((c) => {
    const m = new THREE.MeshStandardMaterial({ map: corrugatedTexture(c), roughness: 0.55, metalness: 0.45 });
    (m.map as THREE.Texture).repeat.set(3, 1);
    disposables.push(m);
    return m;
  });
  const container = (x: number, z: number, rot: number, stack: number) => {
    for (let k = 0; k < stack; k++) addBox(x, 1.45 + k * 2.9, z, 12, 2.9, 2.9, contMats[Math.floor(Math.random() * contMats.length)], rot + (k ? (Math.random() - 0.5) * 0.06 : 0), k === 0 || true);
  };
  const yard: [number, number, number, number][] = [
    [10, 30, 0, 2], [10, 34, 0, 1], [24, 30, 0, 3], [-10, -30, Math.PI / 2, 2], [-14, -30, Math.PI / 2, 1],
    [-40, 40, 0.3, 1], [-44, 44, 0.3, 2], [45, 55, Math.PI / 2, 2], [49, 55, Math.PI / 2, 1], [-80, 30, 0, 3],
    [-80, 34, 0, 2], [90, -50, 0.2, 2], [0, -60, 0, 1], [-50, -75, Math.PI / 2, 2], [-95, -80, 0, 1], [95, 85, 0, 2],
    [20, -15, 0.8, 1], [-30, 10, -0.5, 1], [60, -30, Math.PI / 2, 1],
  ];
  for (const [x, z, r, s] of yard) container(x, z, r, s);

  // ── fuel tank farm with pipes ──
  const tankMat = new THREE.MeshStandardMaterial({ color: '#b9b4a8', roughness: 0.45, metalness: 0.6, map: corrugatedTexture('#c8c2b4') });
  (tankMat.map as THREE.Texture).repeat.set(8, 1);
  disposables.push(tankMat);
  for (const [x, z] of [[85, -95], [100, -85], [88, -75]] as const) {
    addCyl(x, 6, z, 6, 12, tankMat);
    addCyl(x, 12.4, z, 6.2, 0.8, M.frame, false);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(6.05, 6.05, 0.8, 24, 1, true), M.hazard);
    band.position.set(x, 3, z);
    group.add(band);
  }
  const pipeMat = M.gunmetal;
  const pipe = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), pipeMat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    m.castShadow = true;
    group.add(m);
  };
  pipe(new THREE.Vector3(85, 8, -95), new THREE.Vector3(100, 8, -85), 0.6);
  pipe(new THREE.Vector3(100, 8, -85), new THREE.Vector3(88, 8, -75), 0.6);
  pipe(new THREE.Vector3(72, 10, -20), new THREE.Vector3(72, 10, -70), 0.8);
  pipe(new THREE.Vector3(72, 10, -70), new THREE.Vector3(85, 10, -75), 0.8);
  for (let z = -25; z >= -70; z -= 11) addBox(72, 5, z, 1, 10, 1, M.frame, 0, true);

  // ── smoke stacks with aircraft warning lights ──
  const stackMat = new THREE.MeshStandardMaterial({ color: '#7d756b', roughness: 0.9, metalness: 0.1 });
  disposables.push(stackMat);
  const stackTops: THREE.Vector3[] = [];
  const warnLights: THREE.Mesh[] = [];
  for (const [x, z, h] of [[-100, 95, 55], [-88, 100, 45]] as const) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.8, h, 20), stackMat);
    s.position.set(x, h / 2, z);
    s.castShadow = true;
    group.add(s);
    physics.addStaticCylinder(new THREE.Vector3(x, h / 2, z), h / 2, 3.6);
    obstacles.push({ min: new THREE.Vector2(x - 4, z - 4), max: new THREE.Vector2(x + 4, z + 4) });
    for (let i = 1; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(3.4 - i * 0.2, 3.4 - i * 0.2, 1.2, 20), M.hazard);
      ring.position.set(x, h * (i / 4) + h * 0.15, z);
      group.add(ring);
    }
    const wl = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff2a1a' }));
    wl.position.set(x, h + 0.8, z);
    group.add(wl);
    wl.userData.dynamic = true;
    warnLights.push(wl);
    stackTops.push(new THREE.Vector3(x, h + 1, z));
  }

  // ── gantry crane spanning the central yard ──
  const craneMat = new THREE.MeshStandardMaterial({ color: '#c98a1c', roughness: 0.5, metalness: 0.5 });
  disposables.push(craneMat);
  for (const x of [-22, 22]) {
    addBox(x, 12, -2, 1.6, 24, 1.6, craneMat);
    addBox(x, 12, 8, 1.6, 24, 1.6, craneMat);
    addBox(x, 1, 3, 2.4, 2, 12, M.darkMetal);
  }
  addBox(0, 24.5, -2, 46, 1.8, 1.4, craneMat, 0, false);
  addBox(0, 24.5, 8, 46, 1.8, 1.4, craneMat, 0, false);
  addBox(6, 23, 3, 5, 3, 11, M.darkMetal, 0, false);
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 14, 6), M.chrome);
  cable.position.set(6, 15, 3);
  group.add(cable);
  addBox(6, 7, 3, 3, 1.2, 3, M.hazard, 0, false);

  // ── concrete jersey barriers & bunkers (low cover) ──
  const barrierMat = new THREE.MeshStandardMaterial({ color: '#8a857c', roughness: 0.95 });
  disposables.push(barrierMat);
  const barriers: [number, number, number][] = [
    [-5, -95, 0], [5, -95, 0], [-35, -100, 0.4], [30, -40, 1.57], [30, -48, 1.57], [-45, 0, 0.0], [-55, -45, 0.8],
    [55, 30, 0], [0, 50, 0], [10, 50, 0], [-20, 30, 1.2], [85, 45, 1.57], [-95, -20, 1.57], [-100, 60, 0.3], [100, -15, 0.5],
    [-15, -10, 0.2], [15, 10, -0.3],
  ];
  for (const [x, z, r] of barriers) {
    addBox(x, 1.1, z, 8, 2.2, 1.4, barrierMat, r);
    addBox(x, 0.3, z, 8, 0.6, 2.2, barrierMat, r, false);
  }
  // bunkers
  for (const [x, z] of [[-60, 80], [60, -55], [-90, -55]] as const) {
    addBox(x, 2.5, z, 10, 5, 8, barrierMat);
    addBox(x, 5.3, z, 11, 0.6, 9, M.frame, 0, false);
    const slit = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 0.2), glowMaterial('#ff6a2a', 2));
    slit.position.set(x, 3.6, z + 4.05);
    group.add(slit);
  }

  // ── light towers ──
  for (const [x, z] of [[-40, -40], [40, 40], [-40, 60], [70, -60], [-100, 0], [100, 40]] as const) {
    addCyl(x, 9, z, 0.35, 18, M.frame, true, 8);
    const head = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 1), M.darkMetal);
    head.position.set(x, 18.2, z);
    group.add(head);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.7, 0.1), glowMaterial('#fff1cf', 4));
    lens.position.set(x, 18.2, z + 0.55);
    group.add(lens);
    if (night) {
      const pl = new THREE.PointLight('#ffe6b8', 900, 70, 2);
      pl.position.set(x, 17, z + 1.5);
      group.add(pl);
      // a soft pool of light on the ground under each tower
      const pool = new THREE.Mesh(new THREE.CircleGeometry(16, 32), new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending }));
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x, 0.04, z + 3);
      pool.userData.dynamic = true;
      group.add(pool);
    }
  }

  // ── scattered crates for detail ──
  const crateMat = new THREE.MeshStandardMaterial({ color: '#6d5a3c', roughness: 0.8 });
  disposables.push(crateMat);
  for (let i = 0; i < 40; i++) {
    const x = (Math.random() - 0.5) * HALF * 1.8, z = (Math.random() - 0.5) * HALF * 1.8;
    const s = 1.2 + Math.random() * 1.2;
    if (Math.hypot(x, z + 100) < 20 || Math.hypot(x, z - 90) < 15) continue;
    addBox(x, s / 2, z, s, s, s, Math.random() < 0.3 ? M.hazard : crateMat, Math.random() * 3, false);
  }

  // distant city blocks outside the walls (Ultra): window-grid facades, rooftop plant and beacon masts
  if (!isUltra()) {
    const farMat = new THREE.MeshStandardMaterial({ color: '#5d5a55', roughness: 1 });
    disposables.push(farMat);
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2 + Math.random() * 0.1;
      const r = 220 + Math.random() * 120;
      const h = 20 + Math.random() * 60;
      const b = new THREE.Mesh(new THREE.BoxGeometry(20 + Math.random() * 30, h, 20 + Math.random() * 30), farMat);
      b.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
      group.add(b);
    }
  } else {
  const facade = facadeTextures(night);
  const farMat = new THREE.MeshStandardMaterial({ color: night ? '#3a3d44' : '#77736c', roughness: 0.9, metalness: 0.1, map: facade.color, emissive: '#ffcf8a', emissiveMap: facade.lit, emissiveIntensity: night ? 1.6 : 0.0 });
  const cityRoof = new THREE.MeshStandardMaterial({ color: night ? '#26282c' : '#4e4b46', roughness: 0.95 });
  const beacon = new THREE.MeshBasicMaterial({ color: '#ff3a2a' });
  disposables.push(farMat, cityRoof, beacon, facade.color, facade.lit);
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + Math.random() * 0.1;
    const r = 220 + Math.random() * 120;
    const h = 24 + Math.round(Math.random() * 5) * 12;
    const w = 18 + Math.random() * 30, d = 18 + Math.random() * 30;
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
    const b = new THREE.Mesh(worldUV(new THREE.BoxGeometry(w, h, d), 1 / 12), farMat);
    b.position.set(bx, h / 2, bz);
    b.rotation.y = -a;
    group.add(b);
    // rooftop plant
    const n = 1 + Math.floor(Math.random() * 3);
    for (let k = 0; k < n; k++) {
      const pw = 3 + Math.random() * 6, ph = 2 + Math.random() * 4;
      const p = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pw), cityRoof);
      p.position.set(bx + (Math.random() - 0.5) * w * 0.5, h + ph / 2, bz + (Math.random() - 0.5) * d * 0.5);
      group.add(p);
    }
    if (h > 50) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 14, 6), cityRoof);
      mast.position.set(bx, h + 7, bz);
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), beacon);
      top.position.set(bx, h + 14.5, bz);
      group.add(mast, top);
    }
  }

  }

  // ── navigation points: free cells on a grid ──
  const navPoints: THREE.Vector3[] = [];
  for (let x = -HALF + 8; x <= HALF - 8; x += 8)
    for (let z = -HALF + 8; z <= HALF - 8; z += 8) {
      const free = obstacles.every((o) => x < o.min.x - 5 || x > o.max.x + 5 || z < o.min.y - 5 || z > o.max.y + 5);
      if (free) navPoints.push(new THREE.Vector3(x, 0, z));
    }

  mergeStatic(group);

  let t = 0;
  let smokeT = 0;
  return {
    group,
    sun,
    navPoints,
    half: HALF,
    playerSpawn: { pos: new THREE.Vector3(0, 0, -105), heading: 0 },
    enemySpawns: [
      { pos: new THREE.Vector3(0, 0, 100), heading: Math.PI },
      { pos: new THREE.Vector3(-55, 0, 95), heading: Math.PI },
      { pos: new THREE.Vector3(60, 0, 100), heading: Math.PI },
      { pos: new THREE.Vector3(100, 0, 70), heading: Math.PI },
    ],
    update(dt, focus, effects) {
      t += dt;
      // keep the shadow frustum centred on the action
      sun.position.copy(focus).add(sunOffset);
      sun.target.position.copy(focus);
      const blink = Math.sin(t * 3) > 0.6;
      for (const wl of warnLights) wl.visible = blink;
      smokeT -= dt;
      if (smokeT <= 0) {
        smokeT = 0.12;
        for (const p of stackTops) effects.smoke(p, 5, 7, false, 3);
      }
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
      group.removeFromParent();
    },
  };
}
