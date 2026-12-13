import * as THREE from 'three';
import type { Mech } from '../game/Mech';
import type { Physics } from '../physics/Physics';
import type { ProjectileSystem } from '../weapons/ProjectileSystem';
import { cachedGeo, softParticleTexture } from '../engine/materials';
import { audio } from '../engine/AudioEngine';
import { TELLS } from '../data/telegraphs';

const SIGHTS = 8;
const MARKERS = 10;
const SHELL_G = 24; // matches ProjectileSystem GRAVITY.artillery
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _Z = new THREE.Vector3(0, 0, 1);
const DOWN = new THREE.Vector3(0, -1, 0);

interface Sight {
  line: THREE.Mesh;
  lineMat: THREE.MeshBasicMaterial;
  glint: THREE.Sprite;
  glintMat: THREE.SpriteMaterial;
}

interface Marker {
  ring: THREE.Mesh;
  core: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  coreMat: THREE.MeshBasicMaterial;
}

interface ShellRec {
  marker: number;
  groundY: number;
  rayT: number;
  age: number;
  warned: boolean;
  seen: number;
}

/**
 * Readable enemy tells, drawn from game state every frame with pooled meshes (no lights, no per-frame allocations):
 * - sight lines and muzzle glints for AI frames winding up a heavy shot (Mech.telegraph), solid once the aim is locked;
 * - glowing blades for a melee lunge wind-up;
 * - landing markers for enemy artillery shells, filling as the shell comes down, with a whistle when it lands near you.
 * Everything is created in the constructor so Renderer.prewarm compiles it with the rest of the scene.
 */
export class Telegraphs {
  private sights: Sight[] = [];
  private markers: Marker[] = [];
  private markerUsed: boolean[] = [];
  private shells = new Map<object, ShellRec>();
  private active = new WeakSet<Mech>();
  private frame = 0;
  private time = 0;
  private dt = 0;
  private camPos = new THREE.Vector3();
  private player: Mech | null = null;
  private physics: Physics | null = null;

  constructor(scene: THREE.Scene) {
    const beamGeo = cachedGeo('beamUnit', () => new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5));
    const tex = softParticleTexture();
    for (let i = 0; i < SIGHTS; i++) {
      const lineMat = new THREE.MeshBasicMaterial({ color: '#ff5050', transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
      const line = new THREE.Mesh(beamGeo, lineMat);
      line.frustumCulled = false;
      line.visible = false;
      line.renderOrder = 5;
      const glintMat = new THREE.SpriteMaterial({ map: tex, color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const glint = new THREE.Sprite(glintMat);
      glint.visible = false;
      glint.renderOrder = 6;
      scene.add(line, glint);
      this.sights.push({ line, lineMat, glint, glintMat });
    }
    const ringGeo = cachedGeo('tellRing', () => new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2));
    const coreGeo = cachedGeo('tellCore', () => new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2));
    for (let i = 0; i < MARKERS; i++) {
      const ringMat = new THREE.MeshBasicMaterial({ color: '#ff6a3a', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const coreMat = new THREE.MeshBasicMaterial({ color: '#ff3a1a', transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      const core = new THREE.Mesh(coreGeo, coreMat);
      ring.visible = core.visible = false;
      ring.renderOrder = core.renderOrder = 3;
      scene.add(ring, core);
      this.markers.push({ ring, core, ringMat, coreMat });
      this.markerUsed.push(false);
    }
  }

  update(dt: number, camPos: THREE.Vector3, mechs: readonly Mech[], projectiles: ProjectileSystem, physics: Physics, player: Mech | null): void {
    this.frame++;
    this.time += dt;
    this.dt = dt;
    this.camPos.copy(camPos);
    this.player = player;
    this.physics = physics;
    this.drawSights(mechs);
    for (let i = 0; i < MARKERS; i++) this.markerUsed[i] = false;
    projectiles.forEachShell(this.onShell);
    for (const [key, rec] of this.shells) if (rec.seen !== this.frame) this.shells.delete(key);
    for (let i = 0; i < MARKERS; i++) {
      if (this.markerUsed[i]) continue;
      this.markers[i].ring.visible = this.markers[i].core.visible = false;
    }
  }

  private drawSights(mechs: readonly Mech[]): void {
    // a rising whine when a heavy shot starts winding up (the same on host and co-op guest)
    for (const m of mechs) {
      if (m.telegraph <= 0 || !m.alive) { this.active.delete(m); continue; }
      if (this.active.has(m)) continue;
      this.active.add(m);
      const w = m.weapons.states[m.telegraphWeapon];
      const spec = w ? TELLS[w.def.category] : undefined;
      if (w && spec && m.model.root.visible) audio.play('teleCharge', m.model.getMuzzleWorld(w.slot, _a), spec.sight ? 0.9 : 0.45);
    }
    let n = 0;
    for (const m of mechs) {
      if (n >= SIGHTS) break;
      if (!m.alive || m.telegraph <= 0 || m.telegraphWeapon < 0 || !m.model.root.visible) continue;
      const w = m.weapons.states[m.telegraphWeapon];
      if (!w) continue;
      const s = this.sights[n++];
      const p = Math.min(1, m.telegraph);
      const spec = TELLS[w.def.category];
      m.model.getMuzzleWorld(w.slot, _a);
      const camD = _a.distanceTo(this.camPos);
      // glint: grows through the wind-up and flares on commit; kept a few pixels wide at any range
      const flare = m.telegraphCommit ? 1.35 + Math.sin(this.time * 55) * 0.25 : 0.35 + p * 0.75;
      const melee = w.def.projectile === 'melee';
      const size = (melee ? 3.6 : 1.7) * flare * Math.max(1, camD / 45);
      s.glint.position.copy(_a);
      s.glint.scale.set(size, size, size);
      s.glintMat.color.set(w.def.color);
      s.glintMat.opacity = Math.min(1, 0.35 + p * 0.65);
      s.glint.visible = true;
      if (spec?.sight) {
        _b.copy(m.aimPoint);
        const len = _a.distanceTo(_b);
        if (len > 0.5) {
          s.line.position.copy(_a);
          s.line.quaternion.setFromUnitVectors(_Z, _b.sub(_a).divideScalar(len));
          const width = m.telegraphCommit ? 0.1 : 0.03 + p * 0.04;
          s.line.scale.set(width, width, len);
          s.lineMat.color.set(w.def.color);
          // a thin flicker while it tracks you, then solid and bright when the aim locks
          s.lineMat.opacity = m.telegraphCommit ? 0.95 : (0.16 + p * 0.38) * (0.75 + 0.25 * Math.sin(this.time * 30));
          s.line.visible = true;
        } else s.line.visible = false;
      } else s.line.visible = false;
    }
    for (; n < SIGHTS; n++) {
      const s = this.sights[n];
      s.line.visible = s.glint.visible = false;
    }
  }

  /** Landing marker for one enemy shell in flight (ProjectileSystem.forEachShell). */
  private onShell = (key: object, pos: THREE.Vector3, vel: THREE.Vector3, splash: number, owner: Mech, guide: Mech | null, armT: number): void => {
    const player = this.player;
    if (!player || owner.team === player.team || owner.isPlayer || (owner.remote && !owner.npc)) return;
    let rec = this.shells.get(key);
    if (!rec) {
      rec = { marker: -1, groundY: Math.min(pos.y, player.position.y), rayT: 0, age: 0, warned: false, seen: 0 };
      this.shells.set(key, rec);
    }
    rec.seen = this.frame;
    rec.age += this.dt;
    const disc = vel.y * vel.y + 2 * SHELL_G * Math.max(0, pos.y - rec.groundY);
    const tLeft = Math.max(0, (vel.y + Math.sqrt(disc)) / SHELL_G);
    // where it comes down: ballistic, or where a lock-guided shell is steering (same law as ProjectileSystem)
    let x = pos.x + vel.x * tLeft, z = pos.z + vel.z * tLeft;
    if (guide && guide.alive && armT > 0.4) { x = guide.position.x + guide.velocity.x * tLeft; z = guide.position.z + guide.velocity.z * tLeft; }
    rec.rayT -= this.dt;
    if (rec.rayT <= 0 && this.physics) {
      rec.rayT = 0.12;
      const top = Math.max(pos.y, rec.groundY + 40);
      const hit = this.physics.raycast(_a.set(x, top, z), DOWN, top + 60, undefined, true);
      if (hit) rec.groundY = hit.point.y;
    }
    if (_a.set(x, rec.groundY, z).distanceTo(this.camPos) > 300) return;
    // keep the marker this shell had, else take a free one
    let mi = rec.marker;
    if (mi < 0 || this.markerUsed[mi]) {
      mi = this.markerUsed.indexOf(false);
      if (mi < 0) return;
    }
    rec.marker = mi;
    this.markerUsed[mi] = true;
    const mk = this.markers[mi];
    const prog = Math.min(1, rec.age / Math.max(0.05, rec.age + tLeft));
    const pulse = 0.5 + 0.5 * Math.sin(this.time * (8 + prog * 22));
    mk.ring.position.set(x, rec.groundY + 0.22, z);
    mk.ring.scale.setScalar(splash);
    mk.ringMat.opacity = 0.35 + 0.5 * prog * (0.6 + 0.4 * pulse);
    mk.core.position.set(x, rec.groundY + 0.2, z);
    mk.core.scale.setScalar(Math.max(0.6, splash * 0.95 * prog));
    mk.coreMat.opacity = 0.08 + 0.22 * prog;
    mk.ring.visible = mk.core.visible = true;
    if (!rec.warned && tLeft < 1.3 && Math.hypot(player.position.x - x, player.position.z - z) < splash + 14) {
      rec.warned = true;
      audio.play('shellWarn', _a.set(x, rec.groundY + 2, z), 0.9);
    }
  };

  dispose(): void {
    this.clear();
    for (const s of this.sights) { s.lineMat.dispose(); s.glintMat.dispose(); s.line.removeFromParent(); s.glint.removeFromParent(); }
    for (const mk of this.markers) { mk.ringMat.dispose(); mk.coreMat.dispose(); mk.ring.removeFromParent(); mk.core.removeFromParent(); }
  }

  clear(): void {
    this.shells.clear();
    this.active = new WeakSet<Mech>();
    for (const s of this.sights) s.line.visible = s.glint.visible = false;
    for (const mk of this.markers) mk.ring.visible = mk.core.visible = false;
  }
}
