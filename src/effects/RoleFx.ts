import * as THREE from 'three';
import type { Mech } from '../game/Mech';
import { cachedGeo } from '../engine/materials';
import { RAM } from '../data/roles';

const LANES = 6;
const LINKS = 6;
const VENTS = 4;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _Z = new THREE.Vector3(0, 0, 1);

/**
 * Role tells, drawn every frame from mech state (host and co-op guest alike), pooled, no lights:
 * - ram lanes: a ground strip in front of a frame winding up a ram (Mech.ramTele), bright once it commits;
 * - aegis links: a beam from a support frame to the ally it shields (Mech.linkTo) and a shimmer on that ally;
 * - boss vents: an orange ring round a boss in its recovery window (Mech.exposed), the moment to hit it hard.
 */
export class RoleFx {
  private lanes: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; edge: THREE.Mesh; edgeMat: THREE.MeshBasicMaterial }[] = [];
  private links: { beam: THREE.Mesh; mat: THREE.MeshBasicMaterial; bubble: THREE.Mesh; bubbleMat: THREE.MeshBasicMaterial }[] = [];
  private vents: { ring: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private time = 0;

  constructor(scene: THREE.Scene) {
    // unit strip from z=0 to z=1, one unit wide, lying on the ground
    const laneGeo = cachedGeo('ramLane', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5));
    const beamGeo = cachedGeo('beamUnit', () => new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5));
    const sphere = cachedGeo('linkBubble', () => new THREE.SphereGeometry(1, 20, 14));
    const ventGeo = cachedGeo('ventRing', () => new THREE.TorusGeometry(1, 0.07, 6, 40).rotateX(Math.PI / 2));
    for (let i = 0; i < LANES; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ff5a2a', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const edgeMat = new THREE.MeshBasicMaterial({ color: '#ffb04a', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(laneGeo, mat);
      const edge = new THREE.Mesh(laneGeo, edgeMat);
      mesh.visible = edge.visible = false;
      mesh.renderOrder = edge.renderOrder = 3;
      mesh.frustumCulled = edge.frustumCulled = false;
      scene.add(mesh, edge);
      this.lanes.push({ mesh, mat, edge, edgeMat });
    }
    for (let i = 0; i < LINKS; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#5affd2', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
      const beam = new THREE.Mesh(beamGeo, mat);
      const bubbleMat = new THREE.MeshBasicMaterial({ color: '#5affd2', transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false });
      const bubble = new THREE.Mesh(sphere, bubbleMat);
      beam.visible = bubble.visible = false;
      beam.frustumCulled = false;
      beam.renderOrder = bubble.renderOrder = 5;
      scene.add(beam, bubble);
      this.links.push({ beam, mat, bubble, bubbleMat });
    }
    for (let i = 0; i < VENTS; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ffa030', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const ring = new THREE.Mesh(ventGeo, mat);
      ring.visible = false;
      ring.renderOrder = 5;
      scene.add(ring);
      this.vents.push({ ring, mat });
    }
  }

  update(dt: number, mechs: readonly Mech[]): void {
    this.time += dt;
    let nl = 0, nk = 0, nv = 0;
    for (const m of mechs) {
      if (!m.alive || !m.model.root.visible) continue;
      if (m.ramTele > 0 && nl < LANES) {
        const L = this.lanes[nl++];
        const len = RAM.speed * RAM.rush * (m.model.scale > 1.4 ? 1.25 : 1);
        const w = (RAM.width + m.model.radius) * 2;
        const k = Math.min(1, m.ramTele);
        const commit = m.ramTele >= 0.7;
        for (const mesh of [L.mesh, L.edge]) {
          mesh.position.set(m.position.x, m.position.y + 0.2, m.position.z);
          mesh.rotation.set(0, m.ramYaw, 0);
        }
        L.mesh.scale.set(w, 1, len);
        // the bright edge fills down the lane as the wind-up runs out
        L.edge.scale.set(w * 0.98, 1, len * k);
        L.edge.position.y += 0.01;
        L.mat.opacity = commit ? 0.32 + 0.1 * Math.sin(this.time * 40) : 0.14 + 0.1 * k;
        L.edgeMat.opacity = commit ? 0.55 : 0.25 + 0.2 * k;
        L.mesh.visible = L.edge.visible = true;
      }
      const t = m.linkTo;
      if (t && t.alive && nk < LINKS) {
        const K = this.links[nk++];
        _a.set(m.position.x, m.position.y + m.model.height * 0.75, m.position.z);
        _b.copy(t.center);
        const len = _a.distanceTo(_b);
        if (len > 0.5) {
          K.beam.position.copy(_a);
          K.beam.quaternion.setFromUnitVectors(_Z, _b.sub(_a).divideScalar(len));
          const wdt = 0.09 + 0.03 * Math.sin(this.time * 25);
          K.beam.scale.set(wdt, wdt, len);
          K.mat.opacity = 0.45 + 0.2 * Math.sin(this.time * 9);
          K.beam.visible = true;
        }
        const r = t.model.radius * 1.5;
        K.bubble.position.copy(t.center);
        K.bubble.scale.set(r, t.model.height * 0.6, r);
        K.bubbleMat.opacity = 0.09 + 0.05 * Math.sin(this.time * 6);
        K.bubble.visible = true;
      }
      if (m.exposed && nv < VENTS) {
        const V = this.vents[nv++];
        const r = m.model.radius * 1.6;
        V.ring.position.set(m.position.x, m.position.y + m.model.height * 0.55, m.position.z);
        V.ring.scale.set(r, r, r);
        V.ring.rotation.y = this.time * 2;
        V.mat.opacity = 0.45 + 0.35 * Math.sin(this.time * 12);
        V.ring.visible = true;
      }
    }
    for (; nl < LANES; nl++) this.lanes[nl].mesh.visible = this.lanes[nl].edge.visible = false;
    for (; nk < LINKS; nk++) this.links[nk].beam.visible = this.links[nk].bubble.visible = false;
    for (; nv < VENTS; nv++) this.vents[nv].ring.visible = false;
  }

  dispose(): void {
    for (const L of this.lanes) { L.mesh.removeFromParent(); L.edge.removeFromParent(); L.mat.dispose(); L.edgeMat.dispose(); }
    for (const K of this.links) { K.beam.removeFromParent(); K.bubble.removeFromParent(); K.mat.dispose(); K.bubbleMat.dispose(); }
    for (const V of this.vents) { V.ring.removeFromParent(); V.mat.dispose(); }
  }
}
