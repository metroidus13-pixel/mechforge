import * as THREE from 'three';
import { canvasTexture, softParticleTexture } from '../engine/materials';
import { isDetailed, isUltra } from '../engine/gfxTier';

/* ───────────────────────── GPU point particles ───────────────────────── */

/* Medium and up: puffs from a 2x2 atlas of noisy cloud shapes, each sprite rotating with its own spin,
   and smoke lit from above (bright crowns, dark undersides) so plumes read as volumes. */
const VERT_HQ = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
attribute float aSeed;
varying float vAlpha;
varying vec3 vColor;
varying float vSeed;
varying float vRot;
uniform float uScale;
uniform float uTime;
void main() {
  vColor = aColor;
  vSeed = aSeed;
  vRot = aSeed * 6.2831 + uTime * (fract(aSeed * 7.31) - 0.5) * 1.6;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = -mv.z;
  vAlpha = aAlpha * smoothstep(1.5, 7.0, dist) * mix(0.3, 1.0, smoothstep(aSize * 1.2, aSize * 4.0, dist));
  gl_PointSize = min(aSize * uScale / max(0.1, dist), uScale * 0.2);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG_HQ = /* glsl */ `
uniform sampler2D uTex;
uniform float uLit;
uniform float uBoost;
varying float vAlpha;
varying vec3 vColor;
varying float vSeed;
varying float vRot;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float cs = cos(vRot), sn = sin(vRot);
  c = mat2(cs, -sn, sn, cs) * c;
  if (abs(c.x) > 0.5 || abs(c.y) > 0.5) discard;
  float idx = floor(vSeed * 3.999);
  vec2 cell = vec2(mod(idx, 2.0), floor(idx / 2.0));
  vec4 t = texture2D(uTex, (c + 0.5) * 0.5 + cell * 0.5);
  float a = min(1.0, t.a * uBoost) * vAlpha;
  if (a < 0.003) discard;
  float lit = mix(1.0, mix(0.62, 1.3, 1.0 - gl_PointCoord.y), uLit);
  gl_FragColor = vec4(vColor * t.rgb * lit, a);
}`;

/** Medium and up: chunks of rock and metal thrown out by explosions, tumbling and bouncing before they settle and shrink away. */
class Debris {
  readonly mesh: THREE.InstancedMesh;
  private items: { alive: boolean; p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3; s: number; life: number; ax: number; az: number }[] = [];
  private col = new THREE.Color();
  /** Thrown material: scorched rock, dust-coloured stone, painted plate and bare steel. */
  private static PALETTE = ['#3b332c', '#6d5d4c', '#857560', '#4b5054', '#2a2725', '#7a7f84'];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private sc = new THREE.Vector3();
  private cursor = 0;
  constructor(private cap: number) {
    const geo = new THREE.DodecahedronGeometry(0.5, 0);
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, metalness: 0.3, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    for (let i = 0; i < cap; i++) {
      this.items.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: 1, life: 0, ax: 1, az: 1 });
      this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
      this.mesh.setColorAt(i, this.col.set(Debris.PALETTE[i % Debris.PALETTE.length]));
    }
  }
  burst(pos: THREE.Vector3, radius: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const d = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % this.cap;
      d.alive = true;
      d.p.copy(pos);
      d.p.y = Math.max(0.3, d.p.y);
      const a = Math.random() * Math.PI * 2, up = 0.5 + Math.random();
      // most chunks stay low and skitter out; a few are lofted
      const sp = Math.min(9, radius * (1.2 + Math.random() * 2.4));
      d.v.set(Math.cos(a) * sp, sp * up * (Math.random() < 0.2 ? 1.2 : 0.55) + 2, Math.sin(a) * sp);
      d.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      d.w.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
      d.s = (0.06 + Math.random() * Math.random() * 0.26) * Math.min(1.6, 0.6 + radius * 0.25);
      // shards and slabs, not round pebbles
      d.ax = 0.5 + Math.random() * 1.2; d.az = 0.4 + Math.random() * 1.4;
      d.life = 3 + Math.random() * 2.5;
    }
  }
  update(dt: number): void {
    for (let i = 0; i < this.cap; i++) {
      const d = this.items[i];
      if (!d.alive) continue;
      d.life -= dt;
      if (d.life <= 0) { d.alive = false; this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); continue; }
      d.v.y -= 22 * dt;
      d.p.addScaledVector(d.v, dt);
      if (d.p.y < d.s * 0.4) {
        d.p.y = d.s * 0.4;
        if (d.v.y < 0) d.v.y *= -0.32;
        d.v.x *= 0.55; d.v.z *= 0.55; d.w.multiplyScalar(0.6);
      }
      d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
      const k = Math.min(1, d.life / 0.8) * d.s;
      this.q.setFromEuler(d.r);
      this.mesh.setMatrixAt(i, this.m.compose(d.p, this.q, this.sc.set(k * d.ax, k * 0.55, k * d.az)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.removeFromParent(); }
}

let _puffAtlas: THREE.Texture | null = null;
/** 2x2 atlas of soft, lumpy cloud puffs (white, alpha from layered noise blobs). */
function puffAtlas(): THREE.Texture {
  if (_puffAtlas) return _puffAtlas;
  _puffAtlas = canvasTexture(256, (g, s) => {
    const h = s / 2;
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 4; k++) {
      const ox = (k % 2) * h, oy = Math.floor(k / 2) * h;
      g.save();
      g.beginPath(); g.rect(ox, oy, h, h); g.clip();
      for (let i = 0; i < 34; i++) {
        const a = r() * Math.PI * 2, d = r() * h * 0.26;
        const x = ox + h / 2 + Math.cos(a) * d, y = oy + h / 2 + Math.sin(a) * d;
        const rad = h * (0.12 + r() * 0.16);
        const gr = g.createRadialGradient(x, y, 0, x, y, rad);
        const v = 200 + Math.floor(r() * 55);
        gr.addColorStop(0, `rgba(${v},${v},${v},${0.22 + r() * 0.2})`);
        gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = gr;
        g.fillRect(ox, oy, h, h);
      }
      // overall round falloff so the sprite edge never shows
      g.globalCompositeOperation = 'destination-in';
      const fo = g.createRadialGradient(ox + h / 2, oy + h / 2, h * 0.18, ox + h / 2, oy + h / 2, h * 0.5);
      fo.addColorStop(0, 'rgba(255,255,255,1)');
      fo.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = fo;
      g.fillRect(ox, oy, h, h);
      g.restore();
    }
  }, false);
  return _puffAtlas;
}

const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
uniform float uScale;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = -mv.z;
  // fade out sprites right in front of the lens so a blast at the player's feet never whites out the screen
  // big sprites need more room: a blast cloud only reaches full strength a few of its own sizes away
  vAlpha = aAlpha * smoothstep(1.5, 7.0, dist) * mix(0.3, 1.0, smoothstep(aSize * 1.2, aSize * 4.0, dist));
  gl_PointSize = min(aSize * uScale / max(0.1, dist), uScale * 0.2);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uTex;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 t = texture2D(uTex, gl_PointCoord);
  float a = t.a * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor * t.rgb, a);
}`;

interface Particle {
  alive: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; max: number;
  s0: number; s1: number;
  r0: number; g0: number; b0: number;
  r1: number; g1: number; b1: number;
  a0: number;
  grav: number;
  drag: number;
}

class ParticleSystem {
  readonly points: THREE.Points;
  private parts: Particle[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private seed: Float32Array;
  private hq: boolean;
  private time = 0;
  private geo: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;

  constructor(private cap: number, additive: boolean) {
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.size = new Float32Array(cap);
    this.alpha = new Float32Array(cap);
    this.seed = new Float32Array(cap);
    this.hq = isUltra();
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.material = new THREE.ShaderMaterial({
      vertexShader: this.hq ? VERT_HQ : VERT,
      fragmentShader: this.hq ? FRAG_HQ : FRAG,
      uniforms: { uTex: { value: this.hq ? puffAtlas() : softParticleTexture() }, uScale: { value: 400 }, uTime: { value: 0 }, uLit: { value: additive ? 0 : 1 }, uBoost: { value: additive ? 1.5 : 2.2 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
    for (let i = 0; i < cap; i++)
      this.parts.push({ alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s0: 1, s1: 1, r0: 1, g0: 1, b0: 1, r1: 1, g1: 1, b1: 1, a0: 1, grav: 0, drag: 0 });
  }

  /** Live particles are kept packed in [0, count): only those are simulated, uploaded and drawn. */
  private count = 0;
  /** When every slot is live, new particles replace the oldest-placed slots in turn. */
  private cursor2 = 0;

  emit(
    p: THREE.Vector3, v: THREE.Vector3, life: number, s0: number, s1: number,
    c0: THREE.Color, c1: THREE.Color, alpha = 1, grav = 0, drag = 0,
  ): void {
    let i: number;
    if (this.count < this.cap) i = this.count++;
    else { i = this.cursor2; this.cursor2 = (this.cursor2 + 1) % this.cap; }
    const q = this.parts[i];
    q.alive = true;
    q.x = p.x; q.y = p.y; q.z = p.z;
    q.vx = v.x; q.vy = v.y; q.vz = v.z;
    q.life = life; q.max = life;
    q.s0 = s0; q.s1 = s1;
    q.r0 = c0.r; q.g0 = c0.g; q.b0 = c0.b;
    q.r1 = c1.r; q.g1 = c1.g; q.b1 = c1.b;
    q.a0 = alpha; q.grav = grav; q.drag = drag;
    if (this.hq) this.seed[i] = Math.random();
  }

  /** Live particle count (for profiling). */
  get live(): number { return this.count; }

  update(dt: number, viewportH: number): void {
    this.material.uniforms.uScale.value = viewportH * 0.9;
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    let i = 0;
    while (i < this.count) {
      const q = this.parts[i];
      q.life -= dt;
      if (q.life <= 0) {
        // swap the last live particle into this slot (and its sprite seed), then look at this slot again
        q.alive = false;
        const last = --this.count;
        if (i !== last) {
          this.parts[i] = this.parts[last]; this.parts[last] = q;
          this.seed[i] = this.seed[last];
        }
        if (this.cursor2 >= this.count) this.cursor2 = 0;
        continue;
      }
      const t = 1 - q.life / q.max;
      const dr = Math.max(0, 1 - q.drag * dt);
      q.vx *= dr; q.vy = q.vy * dr - q.grav * dt; q.vz *= dr;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (q.y < 0.05 && q.grav > 0) { q.y = 0.05; q.vy *= -0.3; q.vx *= 0.6; q.vz *= 0.6; }
      this.pos[i * 3] = q.x; this.pos[i * 3 + 1] = q.y; this.pos[i * 3 + 2] = q.z;
      this.col[i * 3] = q.r0 + (q.r1 - q.r0) * t;
      this.col[i * 3 + 1] = q.g0 + (q.g1 - q.g0) * t;
      this.col[i * 3 + 2] = q.b0 + (q.b1 - q.b0) * t;
      this.size[i] = q.s0 + (q.s1 - q.s0) * t;
      // fade in quickly, fade out smoothly
      this.alpha[i] = q.a0 * Math.min(1, t * 12) * (1 - t) * (1 - t * 0.3);
      i++;
    }
    const n = this.count;
    this.geo.setDrawRange(0, n);
    this.points.visible = n > 0;
    if (n === 0) return;
    // upload only the live range
    for (const [name, k] of [['position', 3], ['aColor', 3], ['aSize', 1], ['aAlpha', 1], ['aSeed', 1]] as const) {
      if (name === 'aSeed' && !this.hq) continue;
      const at = this.geo.attributes[name] as THREE.BufferAttribute;
      at.clearUpdateRanges();
      at.addUpdateRange(0, n * k);
      at.needsUpdate = true;
    }
  }

  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
  }
}

/* ───────────────────────── effect manager ───────────────────────── */

interface Timed {
  obj: THREE.Mesh;
  life: number;
  max: number;
  kind: 'flash' | 'ring' | 'decal' | 'streak' | 'glow';
  sx?: number;
  scale: number;
}

const C = (hex: string) => new THREE.Color(hex);
const FIRE0 = C('#fff1c4'), FIRE1 = C('#ff5a14');
const SMOKE0 = C('#6d6862'), SMOKE1 = C('#2b2928');
const DUST0 = C('#8f8371'), DUST1 = C('#5f574c');
const SPARK0 = C('#fff4d6');

/** Pooled visual effects: particles, flashes, shockwaves, scorch decals, flash lights and camera shake. */
export class Effects {
  private add: ParticleSystem;
  private alpha: ParticleSystem;
  private lights: { light: THREE.PointLight; life: number; max: number; peak: number }[] = [];
  private timed: Timed[] = [];
  private debris: Debris | null = null;
  private flashPool: THREE.Mesh[] = [];
  private ringPool: THREE.Mesh[] = [];
  private decalPool: THREE.Mesh[] = [];
  private decalCursor = 0;
  private glowPool: THREE.Mesh[] = [];
  private glowCursor = 0;
  shake = 0;
  /** 0 disables camera shake (setting). */
  shakeScale = 1;
  private v = new THREE.Vector3();
  private p = new THREE.Vector3();
  private tmpV1 = new THREE.Vector3();
  private tmpV2 = new THREE.Vector3();
  private tmpV3 = new THREE.Vector3();
  private tmpM = new THREE.Matrix4();
  private tmpC = new THREE.Color();
  private tmpC2 = new THREE.Color();
  listener = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.add = new ParticleSystem(4000, true);
    this.alpha = new ParticleSystem(3000, false);
    scene.add(this.alpha.points, this.add.points);
    if (isUltra()) { this.debris = new Debris(90); scene.add(this.debris.mesh); }

    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight('#ffaa55', 0, 30, 2);
      l.castShadow = false;
      scene.add(l);
      this.lights.push({ light: l, life: 0, max: 1, peak: 0 });
    }

    const flashGeo = new THREE.PlaneGeometry(1, 1);
    const flashTex = canvasTexture(64, (g, s) => {
      const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.2, 'rgba(255,230,180,0.9)');
      grad.addColorStop(1, 'rgba(255,120,30,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(255,240,200,0.8)';
      g.lineWidth = 3;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.beginPath();
        g.moveTo(s / 2, s / 2);
        g.lineTo(s / 2 + Math.cos(a) * s / 2, s / 2 + Math.sin(a) * s / 2);
        g.stroke();
      }
    }, false);
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(flashGeo, new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false;
      m.renderOrder = 4;
      scene.add(m);
      this.flashPool.push(m);
    }
    const ringGeo = new THREE.RingGeometry(0.85, 1, 48);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ffcf9a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false;
      scene.add(m);
      this.ringPool.push(m);
    }
    const decalTex = canvasTexture(128, (g, s) => {
      const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      grad.addColorStop(0, 'rgba(10,8,6,0.95)');
      grad.addColorStop(0.5, 'rgba(20,16,12,0.6)');
      grad.addColorStop(1, 'rgba(20,16,12,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
      for (let i = 0; i < 40; i++) {
        g.fillStyle = 'rgba(0,0,0,0.3)';
        const a = Math.random() * Math.PI * 2, r = Math.random() * s * 0.45;
        g.fillRect(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r, 3, 3);
      }
    }, false);
    const decalGeo = new THREE.PlaneGeometry(1, 1);
    decalGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 60; i++) {
      const m = new THREE.Mesh(decalGeo, new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
      m.visible = false;
      m.renderOrder = 1;
      scene.add(m);
      this.decalPool.push(m);
    }
    // Low and up: blast scorches keep a hot, glowing core for a few seconds as they cool
    if (isDetailed()) {
      const glowTex = canvasTexture(64, (g, sz) => {
        const grad = g.createRadialGradient(sz / 2, sz / 2, 0, sz / 2, sz / 2, sz / 2);
        grad.addColorStop(0, 'rgba(255,190,120,0.85)');
        grad.addColorStop(0.2, 'rgba(255,130,50,0.55)');
        grad.addColorStop(0.55, 'rgba(200,60,10,0.18)');
        grad.addColorStop(1, 'rgba(255,60,0,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, sz, sz);
      }, false);
      for (let i = 0; i < 12; i++) {
        const m = new THREE.Mesh(decalGeo, new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, toneMapped: false }));
        m.visible = false;
        m.renderOrder = 2;
        scene.add(m);
        this.glowPool.push(m);
      }
    }
  }

  private flashLight(pos: THREE.Vector3, color: string, peak: number, life: number, range = 30): void {
    let best = this.lights[0];
    for (const l of this.lights) if (l.life <= 0 || l.life < best.life) { best = l; if (l.life <= 0) break; }
    best.light.position.copy(pos);
    best.light.color.set(color);
    best.light.distance = range;
    best.peak = peak;
    best.life = best.max = life;
  }

  private rand(v: THREE.Vector3, s: number): THREE.Vector3 {
    return v.set((Math.random() - 0.5) * 2 * s, (Math.random() - 0.5) * 2 * s, (Math.random() - 0.5) * 2 * s);
  }

  addShake(amount: number, pos?: THREE.Vector3): void {
    const f = pos ? 1 / (1 + pos.distanceTo(this.listener) * 0.06) : 1;
    this.shake = Math.min(1.5, this.shake + amount * f * this.shakeScale);
  }

  muzzleFlash(pos: THREE.Vector3, dir: THREE.Vector3, color: string, size: number, light = true): void {
    const m = this.flashPool.find((x) => !x.visible);
    if (m) {
      m.visible = true;
      m.position.copy(pos).addScaledVector(dir, size * 0.3);
      m.lookAt(this.p.copy(m.position).add(dir));
      m.rotateZ(Math.random() * Math.PI);
      (m.material as THREE.MeshBasicMaterial).color.set(color);
      this.timed.push({ obj: m, life: 0.06, max: 0.06, kind: 'flash', scale: size * 2.2 });
    }
    // side flash: a long flame tongue along the barrel, turned to face the camera, so shots read from any angle
    const st = this.flashPool.find((x) => !x.visible);
    if (st && size >= 0.8) {
      st.visible = true;
      st.position.copy(pos).addScaledVector(dir, size * 1.1);
      const y = this.tmpV1.copy(dir).normalize();
      const z = this.tmpV2.subVectors(this.listener, st.position);
      z.addScaledVector(y, -z.dot(y)).normalize();
      const x = this.tmpV3.crossVectors(y, z);
      st.quaternion.setFromRotationMatrix(this.tmpM.makeBasis(x, y, z));
      (st.material as THREE.MeshBasicMaterial).color.set(color);
      this.timed.push({ obj: st, life: 0.05, max: 0.05, kind: 'streak', scale: size * 3.2, sx: size * 0.9 });
    }
    // forward cone of hot sparks
    this.tmpC.set(color);
    for (let i = 0; i < 4; i++) {
      this.v.copy(dir).multiplyScalar(8 + Math.random() * 10).add(this.rand(this.p, 2.5));
      this.add.emit(pos, this.v, 0.08 + Math.random() * 0.06, size * 1.2, size * 0.2, FIRE0, this.tmpC, 1);
    }
    if (light) this.flashLight(pos, color, 6 * size, 0.07, 14);
    if (this.debris && Math.random() < 0.35) {
      this.v.copy(dir).multiplyScalar(2).add(this.rand(this.p, 0.4)); this.v.y += 0.6;
      this.alpha.emit(pos, this.v, 0.7 + Math.random() * 0.4, size * 0.5, size * 2.2, SMOKE0, SMOKE1, 0.22, -0.2, 1.4);
    }
  }

  sparks(pos: THREE.Vector3, normal: THREE.Vector3, count: number, color = '#ffb35a', speed = 14): void {
    this.tmpC.set(color);
    for (let i = 0; i < count; i++) {
      this.v.copy(normal).multiplyScalar(speed * (0.3 + Math.random())).add(this.rand(this.p, speed * 0.6));
      this.add.emit(pos, this.v, 0.25 + Math.random() * 0.35, 0.22, 0.05, SPARK0, this.tmpC, 1, 22, 1.5);
    }
  }

  smoke(pos: THREE.Vector3, size = 2, life = 2.2, dark = false, rise = 1.5): void {
    this.v.set((Math.random() - 0.5) * 1.2, rise * (0.6 + Math.random() * 0.6), (Math.random() - 0.5) * 1.2);
    const c0 = dark ? this.tmpC.set('#2a2826') : SMOKE0;
    const c1 = dark ? this.tmpC2.set('#141312') : SMOKE1;
    this.alpha.emit(pos, this.v, life * (0.8 + Math.random() * 0.4), size * 0.5, size * 2.2, c0, c1, dark ? 0.75 : 0.5, -0.2, 0.6);
  }

  fire(pos: THREE.Vector3, size = 1): void {
    this.v.set((Math.random() - 0.5) * 1.5, 2 + Math.random() * 2, (Math.random() - 0.5) * 1.5);
    this.add.emit(pos, this.v, 0.4 + Math.random() * 0.3, size * 1.4, size * 0.4, FIRE0, FIRE1, 0.9, -1, 1);
  }

  dust(pos: THREE.Vector3, size = 1.5, count = 6): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      this.v.set(Math.cos(a) * 3 * size, 0.6 + Math.random(), Math.sin(a) * 3 * size);
      this.p.copy(pos).setY(0.2);
      this.alpha.emit(this.p, this.v, 0.9 + Math.random() * 0.6, size * 0.8, size * 2.5, DUST0, DUST1, 0.35, 0, 2.2);
    }
  }

  thrust(pos: THREE.Vector3, color: string): void {
    // fine hot sparks streaming out of the nozzle, a little heat haze, and dust when the jet hits the floor
    this.tmpC.set(color);
    if (Math.random() < 0.7) {
      this.v.set((Math.random() - 0.5) * 1.6, -14 - Math.random() * 8, (Math.random() - 0.5) * 1.6);
      this.add.emit(pos, this.v, 0.1 + Math.random() * 0.08, 0.28, 0.06, SPARK0, this.tmpC, 0.9, 0, 1);
    }
    if (Math.random() < 0.12) {
      this.v.set((Math.random() - 0.5) * 1.2, -2 - Math.random() * 2, (Math.random() - 0.5) * 1.2);
      this.alpha.emit(pos, this.v, 0.6 + Math.random() * 0.4, 0.4, 1.8, SMOKE0, SMOKE1, 0.1, -0.6, 2);
    }
    if (pos.y < 3.5 && Math.random() < 0.18) this.dust(pos, 0.9, 1);
  }

  trail(pos: THREE.Vector3, missile: boolean): void {
    this.v.set((Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4);
    if (missile) {
      // thin at the nozzle, slowly billowing and drifting with the wind; lingers so the flight path stays readable
      this.v.x += 0.35;
      this.alpha.emit(pos, this.v, 1.8 + Math.random() * 0.6, 0.3, 2.4, SMOKE0, SMOKE1, 0.4, -0.15, 0.8);
      this.add.emit(pos, this.v, 0.06, 1.0, 0.3, FIRE0, FIRE1, 1);
      if (this.debris) this.add.emit(pos, this.tmpV1.set(0, 0, 0), 0.12, 0.55, 0.15, FIRE0, FIRE0, 0.8);
    } else {
      this.alpha.emit(pos, this.v, 0.8, 0.4, 1.8, SMOKE0, SMOKE1, 0.45, -0.3, 1);
      this.add.emit(pos, this.v, 0.08, 0.7, 0.2, FIRE0, FIRE1, 1);
    }
  }

  impact(pos: THREE.Vector3, normal: THREE.Vector3, kind: 'ballistic' | 'energy' | 'ground', size = 1, color = '#ffb35a'): void {
    if (kind === 'energy') {
      this.tmpC.set(color);
      for (let i = 0; i < 10 * size; i++) {
        this.v.copy(normal).multiplyScalar(6).add(this.rand(this.p, 6));
        this.add.emit(pos, this.v, 0.2 + Math.random() * 0.2, 0.6 * size, 0.05, this.tmpC2.set('#ffffff'), this.tmpC, 1, 0, 3);
      }
      this.flashLight(pos, color, 5 * size, 0.12, 12);
    } else {
      this.sparks(pos, normal, Math.round(6 * size), color);
      if (kind === 'ground') this.dust(pos, 0.6 * size, 2);
      this.smoke(pos, 0.6 * size, 0.8, false, 1);
      if (kind === 'ballistic') {
        // a round striking armour: a hard white-hot flash at the point, a fan of fast sparks skipping off the plate,
        // and (Medium+) a few glowing fragments that drop away and cool
        const fl = this.flashPool.find((x) => !x.visible);
        if (fl) {
          fl.visible = true;
          fl.position.copy(pos).addScaledVector(normal, 0.15);
          fl.quaternion.identity();
          (fl.material as THREE.MeshBasicMaterial).color.set('#fff0d0');
          this.timed.push({ obj: fl, life: 0.05, max: 0.05, kind: 'flash', scale: 0.9 + size * 0.6 });
        }
        this.sparks(pos, normal, Math.round(4 * size), '#fff4dc', 24);
        if (this.debris) {
          this.tmpC.set('#ff9440');
          for (let i = 0; i < 2 + size * 2; i++) {
            this.v.copy(normal).multiplyScalar(2 + Math.random() * 3).add(this.rand(this.p, 2)); this.v.y += 1.5;
            this.add.emit(pos, this.v, 0.7 + Math.random() * 0.6, 0.12, 0.05, this.tmpC, SPARK0, 1, 16, 1.2);
          }
          if (size >= 1.5) this.flashLight(pos, '#ffc070', 3 * size, 0.06, 8);
        }
      }
    }
  }

  /**
   * style: 'he' generic blast; 'shell' a kinetic HE round (sharp flash, dirt geyser, little fire);
   * 'artillery' a heavy shell (tall dirt column and a smoke pillar); 'missile' a fuel-rich fireball.
   */
  explosion(pos: THREE.Vector3, radius: number, style: 'he' | 'shell' | 'artillery' | 'missile' = 'he'): void {
    const s = radius;
    const grounded = pos.y < s + 1.5;
    if (style !== 'he') this.blastStyle(pos, s, style, grounded);
    if (grounded) this.groundGlow(pos, s * (style === 'artillery' ? 2.6 : 1.9), style === 'missile' ? '#ff7a2a' : '#ff9440', style === 'artillery' ? 4 : 2.5);
    // blasts right on top of the camera (rockets raining on the player) get thinner, so stacked fireballs never white out the view
    const near = Math.min(1, Math.max(0.12, (pos.distanceTo(this.listener) - 4) / 22));
    // kinetic shells burn less and throw more ground; missiles are fuel-rich
    const fireMul = style === 'shell' ? 0.45 : style === 'artillery' ? 0.6 : style === 'missile' ? 1.25 : 1;
    for (let i = 0; i < (18 + s * 5) * near * fireMul; i++) {
      this.v.copy(this.rand(this.p, 1)).normalize().multiplyScalar(s * (1.5 + Math.random() * 3));
      this.v.y = Math.abs(this.v.y) * 0.8 + 1;
      this.add.emit(pos, this.v, 0.35 + Math.random() * 0.35, s * 1.3, s * 0.5, FIRE0, FIRE1, near, -2, 2.5);
    }
    const smokeMul = style === 'shell' ? 0.4 : 1;
    for (let i = 0; i < (8 + s * 3) * smokeMul; i++) {
      this.p.copy(pos).add(this.rand(this.v, s * 0.4));
      this.v.copy(this.rand(this.v, s * 0.8));
      this.v.y = Math.abs(this.v.y) + 1.5;
      this.alpha.emit(this.p, this.v, 2 + Math.random() * 2, s * 1.0, s * 3.5, SMOKE0, SMOKE1, 0.6, -0.3, 0.9);
    }
    this.sparks(pos, this.v.set(0, 1, 0), 14 + Math.round(s * 4), '#ffa040', 10 + s * 3);
    this.flashLight(pos, '#ff9a48', 24 * s * near, 0.45, 10 + s * 8);
    const ring = this.ringPool.find((x) => !x.visible);
    if (ring && pos.y < s * 1.5 + 1) {
      ring.visible = true;
      ring.position.set(pos.x, 0.15, pos.z);
      this.timed.push({ obj: ring, life: 0.45, max: 0.45, kind: 'ring', scale: s * 3 });
    }
    if (pos.y < 1.5) this.decal(pos, s * 1.6);
    if (this.debris) {
      // rolling fireball core and a dark billowing plume
      for (let i = 0; i < (10 + s * 4) * near * fireMul; i++) {
        this.p.copy(pos).add(this.rand(this.v, s * 0.5));
        this.v.copy(this.rand(this.v, s * 0.9)); this.v.y = Math.abs(this.v.y) + s * 0.8;
        this.add.emit(this.p, this.v, 0.55 + Math.random() * 0.45, s * 2.0, s * 1.1, FIRE0, FIRE1, 0.42 * near, -1.2, 2.2);
      }
      this.tmpC.set('#3a3632'); this.tmpC2.set('#1d1c1b');
      for (let i = 0; i < (6 + s * 2) * smokeMul; i++) {
        this.p.copy(pos).add(this.rand(this.v, s * 0.5)); this.p.y += s * 0.4;
        this.v.copy(this.rand(this.v, s * 0.6)); this.v.y = Math.abs(this.v.y) + 2 + s * 0.6;
        this.alpha.emit(this.p, this.v, 3 + Math.random() * 2.5, s * 1.4, s * 4.5, this.tmpC, this.tmpC2, 0.7, -0.15, 0.7);
      }
      // Medium and up: thrown debris, a dust skirt rolling out along the ground, and slow embers drifting up
      this.debris.burst(pos, s, Math.round((4 + s * 2.5) * near));
      if (pos.y < s + 1.5) {
        for (let i = 0; i < 10 + s * 3; i++) {
          const a = (i / (10 + s * 3)) * Math.PI * 2 + Math.random() * 0.3;
          this.v.set(Math.cos(a) * s * 4.5, 0.4 + Math.random() * 0.8, Math.sin(a) * s * 4.5);
          this.p.set(pos.x + Math.cos(a) * s * 0.6, 0.4, pos.z + Math.sin(a) * s * 0.6);
          this.alpha.emit(this.p, this.v, 1.4 + Math.random() * 0.8, s * 1.2, s * 3.2, DUST0, DUST1, 0.45 * near, 0, 1.6);
        }
      }
      this.tmpC.set('#ff8a3a');
      for (let i = 0; i < 6 + s * 2; i++) {
        this.v.set((Math.random() - 0.5) * 4, 2 + Math.random() * 4, (Math.random() - 0.5) * 4);
        this.add.emit(pos, this.v, 2 + Math.random() * 1.5, 0.25, 0.08, this.tmpC, SPARK0, 0.9, -0.3, 0.6);
      }
    }
    const fl = this.flashPool.find((x) => !x.visible);
    if (fl) {
      fl.visible = true;
      fl.position.copy(pos);
      fl.quaternion.identity();
      (fl.material as THREE.MeshBasicMaterial).color.set('#ffd29a');
      this.timed.push({ obj: fl, life: 0.12, max: 0.12, kind: 'flash', scale: s * 4 });
    }
    this.addShake(0.25 * s, pos);
  }

  private blastStyle(pos: THREE.Vector3, s: number, style: 'shell' | 'artillery' | 'missile', grounded: boolean): void {
    const near = Math.min(1, Math.max(0.12, (pos.distanceTo(this.listener) - 4) / 22));
    if (style === 'missile') {
      // fuel-rich: a second, slower rolling fireball and a hot white core
      for (let i = 0; i < (8 + s * 3) * near; i++) {
        this.p.copy(pos).add(this.rand(this.v, s * 0.35));
        this.v.copy(this.rand(this.v, s * 1.2)); this.v.y = Math.abs(this.v.y) * 0.6 + s * 0.5;
        this.add.emit(this.p, this.v, 0.8 + Math.random() * 0.6, s * 1.8, s * 2.2, this.tmpC2.set('#ff8a2a'), FIRE1, 0.6 * near, -1.8, 2.6);
      }
      this.add.emit(pos, this.v.set(0, 0, 0), 0.12, s * 2.6, s * 0.8, this.tmpC.set('#fffaf0'), FIRE0, near);
      return;
    }
    // kinetic shells throw the ground up: a narrow geyser of dirt clods and dust that falls back
    if (grounded) {
      const big = style === 'artillery';
      const n = Math.round((big ? 44 : 30) + s * 8);
      this.tmpC.set('#c4a382'); this.tmpC2.set('#8a7660');
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * (big ? 0.4 : 0.28);
        this.v.set(Math.cos(a) * r, 1, Math.sin(a) * r).normalize().multiplyScalar(s * (big ? 11 : 8.5) * (0.45 + Math.random() * 0.8));
        this.p.copy(pos).setY(0.3);
        this.alpha.emit(this.p, this.v, 1.1 + Math.random() * 0.9, s * 0.9, s * 2.6, this.tmpC, this.tmpC2, 0.9, 12, 0.9);
      }
      // clods: small dark chunks arcing out
      this.tmpC.set('#2e2720');
      for (let i = 0; i < 8 + s * 4; i++) {
        this.v.copy(this.rand(this.p, s * 3)); this.v.y = s * (4 + Math.random() * 6);
        this.alpha.emit(pos, this.v, 1.0 + Math.random() * 0.6, 0.35 + s * 0.12, 0.3, this.tmpC, this.tmpC, 1, 18, 0.15);
      }
    }
    if (style === 'artillery') {
      // a slow pillar of dark smoke that stands over the impact point
      this.tmpC.set('#4a4540'); this.tmpC2.set('#211f1d');
      for (let i = 0; i < 10 + s * 2; i++) {
        this.p.copy(pos).add(this.rand(this.v, s * 0.3)); this.p.y += i * s * 0.25;
        this.v.set((Math.random() - 0.5) * 0.8, 2.5 + Math.random() * 2, (Math.random() - 0.5) * 0.8);
        this.alpha.emit(this.p, this.v, 4 + Math.random() * 2.5, s * 1.2, s * 4, this.tmpC, this.tmpC2, 0.6, -0.1, 0.5);
      }
    }
  }

  /** A hot glowing patch on the ground that cools over `life` seconds (no-op on Performance). */
  groundGlow(pos: THREE.Vector3, size: number, color: string, life = 2.5): void {
    if (!this.glowPool.length || pos.y > 1.5) return;
    const m = this.glowPool[this.glowCursor];
    this.glowCursor = (this.glowCursor + 1) % this.glowPool.length;
    const old = this.timed.findIndex((t) => t.obj === m);
    if (old >= 0) this.timed.splice(old, 1);
    m.visible = true;
    m.position.set(pos.x, 0.05, pos.z);
    m.rotation.y = Math.random() * Math.PI * 2;
    m.scale.setScalar(size);
    (m.material as THREE.MeshBasicMaterial).color.set(color);
    this.timed.push({ obj: m, life, max: life, kind: 'glow', scale: size });
  }

  decal(pos: THREE.Vector3, size: number): void {
    const d = this.decalPool[this.decalCursor];
    this.decalCursor = (this.decalCursor + 1) % this.decalPool.length;
    d.visible = true;
    d.position.set(pos.x, 0.03 + this.decalCursor * 0.0004, pos.z);
    d.rotation.y = Math.random() * Math.PI * 2;
    d.scale.setScalar(size);
    (d.material as THREE.MeshBasicMaterial).opacity = 0.85;
  }

  update(dt: number, camera: THREE.Camera, viewportH: number): void {
    this.debris?.update(dt);
    this.add.update(dt, viewportH);
    this.alpha.update(dt, viewportH);
    for (const l of this.lights) {
      if (l.life > 0) {
        l.life -= dt;
        l.light.intensity = Math.max(0, l.life / l.max) * l.peak;
      } else l.light.intensity = 0;
    }
    for (let i = this.timed.length - 1; i >= 0; i--) {
      const t = this.timed[i];
      t.life -= dt;
      const k = 1 - t.life / t.max;
      const mat = t.obj.material as THREE.MeshBasicMaterial;
      if (t.kind === 'flash') {
        if (t.obj.quaternion.equals(_IDQ)) t.obj.quaternion.copy(camera.quaternion);
        t.obj.scale.setScalar(t.scale * (0.6 + k * 0.6));
        mat.opacity = (1 - k) * Math.min(1, Math.max(0, (t.obj.position.distanceTo(camera.position) - 2) / 6));
      } else if (t.kind === 'streak') {
        t.obj.scale.set((t.sx ?? 1) * (1 - k * 0.5), t.scale * (0.7 + k * 0.5), 1);
        mat.opacity = (1 - k) * Math.min(1, Math.max(0, (t.obj.position.distanceTo(camera.position) - 2) / 6));
      } else if (t.kind === 'glow') {
        mat.opacity = 0.75 * Math.pow(1 - k, 1.6);
        t.obj.scale.setScalar(t.scale * (1 - k * 0.35));
      } else if (t.kind === 'ring') {
        t.obj.scale.setScalar(t.scale * (0.2 + k));
        mat.opacity = (1 - k) * 0.8;
      }
      if (t.life <= 0) {
        t.obj.visible = false;
        this.timed.splice(i, 1);
      }
    }
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }

  dispose(): void {
    this.debris?.dispose();
    this.add.dispose();
    this.alpha.dispose();
    for (const l of this.lights) l.light.removeFromParent();
  }
}

const _IDQ = new THREE.Quaternion();
