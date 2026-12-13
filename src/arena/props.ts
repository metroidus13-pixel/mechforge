import * as THREE from 'three';
import { canvasTexture, mats } from '../engine/materials';
import { isUltra } from '../engine/gfxTier';

/**
 * Detail kit for High / Ultra arenas: small non-colliding props (ladders, railings, flanges,
 * barrels, pallets, stains…) built from shared materials so mergeStatic folds them into a
 * handful of draw calls. Nothing here touches physics or AI navigation.
 */
export class Detailer {
  readonly M = mats();
  readonly disposables: { dispose(): void }[] = [];
  readonly rust: THREE.MeshStandardMaterial;
  readonly steel: THREE.MeshStandardMaterial;
  readonly rail: THREE.MeshStandardMaterial;
  readonly concrete: THREE.MeshStandardMaterial;
  readonly wood: THREE.MeshStandardMaterial;
  readonly window: THREE.MeshStandardMaterial;
  readonly lamp: THREE.MeshStandardMaterial;
  readonly barrelMats: THREE.MeshStandardMaterial[];
  readonly stain: THREE.MeshBasicMaterial;
  readonly puddle: THREE.MeshStandardMaterial;

  constructor(readonly group: THREE.Group, readonly night: boolean) {
    const std = (p: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(p); this.disposables.push(m); return m; };
    this.rust = std({ color: '#6b4a34', roughness: 0.85, metalness: 0.4 });
    this.steel = std({ color: '#7d8186', roughness: 0.55, metalness: 0.6 });
    this.rail = std({ color: '#c9a227', roughness: 0.55, metalness: 0.4 });
    this.concrete = std({ color: '#7f7a71', roughness: 0.95, metalness: 0.02 });
    this.wood = std({ color: '#7a6040', roughness: 0.9 });
    this.window = std({ color: night ? '#1a1d22' : '#2d3a46', roughness: 0.35, metalness: 0.5, emissive: '#ffc982', emissiveIntensity: night ? 0.9 : 0 });
    this.lamp = std({ color: '#fff3d6', emissive: '#ffe2a8', emissiveIntensity: night ? 3 : 1.2 });
    this.barrelMats = ['#2f5d7a', '#8c3b2a', '#3f6b45', '#b08a2a'].map((c) => std({ color: c, roughness: 0.55, metalness: 0.5 }));
    const stainTex = canvasTexture(128, (g, s) => {
      g.clearRect(0, 0, s, s);
      for (let i = 0; i < 14; i++) {
        const r = s * (0.12 + Math.random() * 0.22), x = s / 2 + (Math.random() - 0.5) * s * 0.4, y = s / 2 + (Math.random() - 0.5) * s * 0.4;
        const grad = g.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, 'rgba(18,16,14,0.32)');
        grad.addColorStop(1, 'rgba(18,16,14,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, s, s);
      }
    });
    this.disposables.push(stainTex);
    this.stain = new THREE.MeshBasicMaterial({ map: stainTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    const dullPuddle = (): THREE.MeshStandardMaterial => std({ color: night ? '#0c1016' : '#3a3c3e', roughness: 0.3, metalness: 0.4, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, alphaMap: stainTex });
    if (isUltra() && !night) {
      // Medium and up, daylight: standing water. (At night the sky fill and lamp glare turned smooth pools into
      // pale patches without real reflections to show, so night keeps the dark wet stain.) A crisp-edged pool shape, near-mirror smooth and non-metallic, so it
      // picks up the sky and lights through the environment map with proper Fresnel (stronger at grazing angles)
      const poolTex = canvasTexture(128, (g, sz) => {
        g.clearRect(0, 0, sz, sz);
        for (let i = 0; i < 9; i++) {
          const r = sz * (0.1 + Math.random() * 0.16), x = sz / 2 + (Math.random() - 0.5) * sz * 0.36, y = sz / 2 + (Math.random() - 0.5) * sz * 0.36;
          const grad = g.createRadialGradient(x, y, 0, x, y, r);
          grad.addColorStop(0, 'rgba(255,255,255,1)');
          grad.addColorStop(0.7, 'rgba(255,255,255,0.95)');
          grad.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = grad;
          g.fillRect(0, 0, sz, sz);
        }
      }, false);
      this.disposables.push(poolTex);
      // physical, so the Fresnel peak can be toned down a little (full strength reads as white paint)
      const pool = new THREE.MeshPhysicalMaterial({ color: '#1c1a18', roughness: 0.12, metalness: 0, specularIntensity: 0.6, envMapIntensity: 1.1, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, alphaMap: poolTex });
      this.disposables.push(pool);
      this.puddle = pool;
    } else this.puddle = dullPuddle();
    this.disposables.push(this.stain);
  }

  private add(m: THREE.Mesh, cast: boolean): THREE.Mesh {
    m.castShadow = cast;
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, rotY = 0, cast = true): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    return this.add(m, cast);
  }

  cyl(x: number, y: number, z: number, r: number, h: number, mat: THREE.Material, seg = 12, cast = true, rTop = r): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, r, h, seg), mat);
    m.position.set(x, y, z);
    return this.add(m, cast);
  }

  /** A cylinder from a to b. */
  rod(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, seg = 8, cast = true): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), seg), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    return this.add(m, cast);
  }

  ring(x: number, y: number, z: number, r: number, tube: number, mat: THREE.Material, seg = 32, cast = true): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, seg), mat);
    m.position.set(x, y, z);
    m.rotation.x = Math.PI / 2;
    return this.add(m, cast);
  }

  /** Pipe from a to b with flanges every `step` metres. */
  pipe(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, step = 4): void {
    this.rod(a, b, r, mat, 12);
    const len = a.distanceTo(b);
    const n = Math.max(1, Math.floor(len / step));
    const dir = b.clone().sub(a).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    for (let i = 0; i <= n; i++) {
      const p = a.clone().addScaledVector(dir, (i / n) * len);
      const f = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.22, r * 1.22, 0.2, 12), this.steel);
      f.position.copy(p);
      f.quaternion.copy(q);
      this.add(f, false);
    }
  }

  /** Elbow joint: a sphere where two pipes meet. */
  joint(p: THREE.Vector3, r: number): void {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r * 1.25, 12, 8), this.steel);
    m.position.copy(p);
    this.add(m, false);
  }

  /** Vertical ladder with side rails, rungs and an optional safety cage. */
  ladder(x: number, z: number, y0: number, y1: number, rotY: number, cage = true): void {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const at = (lx: number, lz: number) => [x + lx * c + lz * s, z - lx * s + lz * c] as const;
    const h = y1 - y0;
    for (const lx of [-0.35, 0.35]) { const [px, pz] = at(lx, 0); this.box(px, y0 + h / 2, pz, 0.08, h, 0.08, this.M.frame, rotY, false); }
    for (let y = y0 + 0.4; y < y1; y += 0.45) { const [px, pz] = at(0, 0); this.box(px, y, pz, 0.7, 0.05, 0.05, this.M.frame, rotY, false); }
    if (cage && h > 5) {
      for (let y = y0 + 2.6; y < y1; y += 1.4) {
        const [px, pz] = at(0, 0.45);
        this.box(px, y, pz, 0.9, 0.05, 0.05, this.rail, rotY, false);
      }
      for (const lx of [-0.45, 0, 0.45]) { const [px, pz] = at(lx, lx === 0 ? 0.7 : 0.45); this.box(px, y0 + 2.6 + (h - 2.6) / 2, pz, 0.05, h - 2.6, 0.05, this.rail, rotY, false); }
    }
  }

  /** Circular handrail (posts + two rails) around a tank or stack top. */
  railRing(x: number, z: number, y: number, r: number): void {
    this.ring(x, y + 1.1, z, r, 0.05, this.rail, 40, false);
    this.ring(x, y + 0.55, z, r, 0.04, this.rail, 40, false);
    const n = Math.max(8, Math.round(r * 2));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.box(x + Math.cos(a) * r, y + 0.55, z + Math.sin(a) * r, 0.06, 1.1, 0.06, this.rail, 0, false);
    }
  }

  /** Straight railing from a to b at height y. */
  railing(a: THREE.Vector2, b: THREE.Vector2, y: number): void {
    const len = a.distanceTo(b);
    const rot = -Math.atan2(b.y - a.y, b.x - a.x);
    const mx = (a.x + b.x) / 2, mz = (a.y + b.y) / 2;
    this.box(mx, y + 1.1, mz, len, 0.07, 0.07, this.rail, rot, false);
    this.box(mx, y + 0.55, mz, len, 0.05, 0.05, this.rail, rot, false);
    const n = Math.max(1, Math.round(len / 1.5));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      this.box(a.x + (b.x - a.x) * t, y + 0.55, a.y + (b.y - a.y) * t, 0.06, 1.1, 0.06, this.rail, 0, false);
    }
  }

  barrel(x: number, z: number, tipped = false): void {
    const mat = this.barrelMats[Math.floor(Math.random() * this.barrelMats.length)];
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.25, 14), mat);
    if (tipped) { m.rotation.z = Math.PI / 2; m.rotation.y = Math.random() * Math.PI; m.position.set(x, 0.42, z); }
    else m.position.set(x, 0.625, z);
    this.add(m, true);
    if (!tipped) for (const y of [0.3, 0.95]) this.ring(x, y, z, 0.43, 0.03, this.M.darkMetal, 16, false);
  }

  barrelCluster(x: number, z: number): void {
    const n = 3 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 1.6;
      this.barrel(x + Math.cos(a) * r, z + Math.sin(a) * r, Math.random() < 0.15);
    }
  }

  pallet(x: number, z: number, rot: number, y = 0): void {
    const c = Math.cos(rot), s = Math.sin(rot);
    for (const lz of [-0.5, 0, 0.5]) this.box(x + lz * s, y + 0.07, z + lz * c, 1.2, 0.14, 0.12, this.wood, rot, false);
    for (let i = -2; i <= 2; i++) { const lx = i * 0.27; this.box(x + lx * c, y + 0.17, z - lx * s, 0.2, 0.05, 1.2, this.wood, rot, false); }
  }

  palletStack(x: number, z: number): void {
    const rot = Math.random() * Math.PI;
    const n = 1 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) this.pallet(x, z, rot + (Math.random() - 0.5) * 0.15, i * 0.2);
    if (Math.random() < 0.5) this.box(x, n * 0.2 + 0.45, z, 1.0, 0.8, 1.0, this.M.hazard, rot, true);
  }

  tyre(x: number, z: number, y = 0.3, upright = false): void {
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.3, 8, 18), this.M.rubber);
    m.position.set(x, upright ? 1.05 : y, z);
    if (!upright) m.rotation.x = Math.PI / 2;
    else m.rotation.y = Math.random() * Math.PI;
    this.add(m, true);
  }

  decal(x: number, z: number, size: number, mat: THREE.Material, y = 0.03): void {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size * (0.6 + Math.random() * 0.6)), mat);
    m.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI);
    m.position.set(x, y, z);
    this.add(m, false);
  }

  /** Small lamp: glowing box under a little metal hood. */
  wallLamp(x: number, y: number, z: number, rotY: number): void {
    this.box(x, y + 0.18, z, 0.7, 0.12, 0.6, this.M.darkMetal, rotY, false);
    this.box(x, y, z, 0.5, 0.18, 0.4, this.lamp, rotY, false);
  }

  dispose(): void { this.disposables.forEach((d) => d.dispose()); }
}

/** Large-scale grime overlay that breaks up the tiled ground texture. */
export function groundGrime(group: THREE.Group, size: number, tint = '20,18,15', strength = 0.35): { dispose(): void } {
  const tex = canvasTexture(1024, (g, s) => {
    g.clearRect(0, 0, s, s);
    // streaky, stretched blotches (not round spots) so it reads as weathering
    for (let i = 0; i < 700; i++) {
      const r = 6 + Math.random() * 40, x = Math.random() * s, y = Math.random() * s;
      g.save();
      g.translate(x, y);
      g.rotate(Math.random() * Math.PI);
      g.scale(1 + Math.random() * 3, 1);
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
      grad.addColorStop(0, `rgba(${tint},${Math.random() * strength * 0.6})`);
      grad.addColorStop(1, `rgba(${tint},0)`);
      g.fillStyle = grad;
      g.fillRect(-r, -r, r * 2, r * 2);
      g.restore();
    }
    // tyre / tread tracks
    g.strokeStyle = `rgba(${tint},${strength * 0.5})`;
    g.lineWidth = 5;
    for (let i = 0; i < 18; i++) {
      let x = Math.random() * s, y = Math.random() * s, a = Math.random() * Math.PI * 2;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 30; k++) { a += (Math.random() - 0.5) * 0.25; x += Math.cos(a) * 12; y += Math.sin(a) * 12; g.lineTo(x, y); }
      g.stroke();
    }
  });
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.01;
  m.userData.dynamic = true;
  group.add(m);
  return { dispose() { mat.dispose(); tex.dispose(); m.geometry.dispose(); } };
}
