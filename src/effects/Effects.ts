import * as THREE from 'three';
import { canvasTexture, softParticleTexture } from '../engine/materials';

/* ───────────────────────── GPU point particles ───────────────────────── */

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
  private geo: THREE.BufferGeometry;
  private cursor = 0;
  readonly material: THREE.ShaderMaterial;

  constructor(private cap: number, additive: boolean) {
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.size = new Float32Array(cap);
    this.alpha = new Float32Array(cap);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTex: { value: softParticleTexture() }, uScale: { value: 400 } },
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

  emit(
    p: THREE.Vector3, v: THREE.Vector3, life: number, s0: number, s1: number,
    c0: THREE.Color, c1: THREE.Color, alpha = 1, grav = 0, drag = 0,
  ): void {
    const q = this.parts[this.cursor];
    this.cursor = (this.cursor + 1) % this.cap;
    q.alive = true;
    q.x = p.x; q.y = p.y; q.z = p.z;
    q.vx = v.x; q.vy = v.y; q.vz = v.z;
    q.life = life; q.max = life;
    q.s0 = s0; q.s1 = s1;
    q.r0 = c0.r; q.g0 = c0.g; q.b0 = c0.b;
    q.r1 = c1.r; q.g1 = c1.g; q.b1 = c1.b;
    q.a0 = alpha; q.grav = grav; q.drag = drag;
  }

  update(dt: number, viewportH: number): void {
    this.material.uniforms.uScale.value = viewportH * 0.9;
    for (let i = 0; i < this.cap; i++) {
      const q = this.parts[i];
      if (!q.alive) { this.alpha[i] = 0; continue; }
      q.life -= dt;
      if (q.life <= 0) { q.alive = false; this.alpha[i] = 0; continue; }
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
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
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
  kind: 'flash' | 'ring' | 'decal';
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
  private flashPool: THREE.Mesh[] = [];
  private ringPool: THREE.Mesh[] = [];
  private decalPool: THREE.Mesh[] = [];
  private decalCursor = 0;
  shake = 0;
  /** 0 disables camera shake (setting). */
  shakeScale = 1;
  private v = new THREE.Vector3();
  private p = new THREE.Vector3();
  private tmpC = new THREE.Color();
  private tmpC2 = new THREE.Color();
  listener = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.add = new ParticleSystem(4000, true);
    this.alpha = new ParticleSystem(3000, false);
    scene.add(this.alpha.points, this.add.points);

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
    // forward cone of hot sparks
    this.tmpC.set(color);
    for (let i = 0; i < 4; i++) {
      this.v.copy(dir).multiplyScalar(8 + Math.random() * 10).add(this.rand(this.p, 2.5));
      this.add.emit(pos, this.v, 0.08 + Math.random() * 0.06, size * 1.2, size * 0.2, FIRE0, this.tmpC, 1);
    }
    if (light) this.flashLight(pos, color, 6 * size, 0.07, 14);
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
    this.tmpC.set(color);
    this.v.set((Math.random() - 0.5) * 2, -10 - Math.random() * 6, (Math.random() - 0.5) * 2);
    this.add.emit(pos, this.v, 0.15 + Math.random() * 0.1, 0.9, 0.2, FIRE0, this.tmpC, 0.8, 0, 2);
    if (pos.y < 3 && Math.random() < 0.3) this.dust(pos, 1, 1);
  }

  trail(pos: THREE.Vector3, missile: boolean): void {
    this.v.set((Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4);
    this.alpha.emit(pos, this.v, missile ? 1.1 : 0.8, 0.4, 1.8, SMOKE0, SMOKE1, 0.45, -0.3, 1);
    this.add.emit(pos, this.v, 0.08, 0.7, 0.2, FIRE0, FIRE1, 1);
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
    }
  }

  explosion(pos: THREE.Vector3, radius: number): void {
    const s = radius;
    // blasts right on top of the camera (rockets raining on the player) get thinner, so stacked fireballs never white out the view
    const near = Math.min(1, Math.max(0.12, (pos.distanceTo(this.listener) - 4) / 22));
    for (let i = 0; i < (18 + s * 5) * near; i++) {
      this.v.copy(this.rand(this.p, 1)).normalize().multiplyScalar(s * (1.5 + Math.random() * 3));
      this.v.y = Math.abs(this.v.y) * 0.8 + 1;
      this.add.emit(pos, this.v, 0.35 + Math.random() * 0.35, s * 1.3, s * 0.5, FIRE0, FIRE1, near, -2, 2.5);
    }
    for (let i = 0; i < 8 + s * 3; i++) {
      this.p.copy(pos).add(this.rand(this.v, s * 0.4));
      this.v.copy(this.rand(this.v, s * 0.8));
      this.v.y = Math.abs(this.v.y) + 1.5;
      this.alpha.emit(this.p, this.v, 2 + Math.random() * 2, s * 1.0, s * 3.5, SMOKE0, SMOKE1, 0.6, -0.3, 0.9);
    }
    this.sparks(pos, this.v.set(0, 1, 0), 14 + Math.round(s * 4), '#ffa040', 10 + s * 3);
    this.flashLight(pos, '#ffaa55', 40 * s * near, 0.35, 10 + s * 8);
    const ring = this.ringPool.find((x) => !x.visible);
    if (ring && pos.y < s * 1.5 + 1) {
      ring.visible = true;
      ring.position.set(pos.x, 0.15, pos.z);
      this.timed.push({ obj: ring, life: 0.45, max: 0.45, kind: 'ring', scale: s * 3 });
    }
    if (pos.y < 1.5) this.decal(pos, s * 1.6);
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
    this.add.dispose();
    this.alpha.dispose();
    for (const l of this.lights) l.light.removeFromParent();
  }
}

const _IDQ = new THREE.Quaternion();
