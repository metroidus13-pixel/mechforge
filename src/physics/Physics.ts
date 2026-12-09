import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

let initPromise: Promise<void> | null = null;
export function initPhysics(): Promise<void> {
  if (!initPromise) initPromise = RAPIER.init();
  return initPromise;
}

export type ColliderOwner = { kind: 'static' } | { kind: 'mech'; id: number } | { kind: 'debris' };

export interface RayHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  owner: ColliderOwner;
}

// Collision groups: membership in high 16 bits, filter in low 16 bits.
export const GROUP_STATIC = 0x0001;
export const GROUP_MECH = 0x0002;
export const GROUP_DEBRIS = 0x0004;
const groups = (member: number, filter: number) => (member << 16) | filter;

/** Thin wrapper around a Rapier world: static level geometry, mech character colliders, debris and ray queries. */
export class Physics {
  readonly world: RAPIER.World;
  private owners = new Map<number, ColliderOwner>();
  private debris: { body: RAPIER.RigidBody; mesh: THREE.Object3D; life: number }[] = [];
  private tmpRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -24, z: 0 });
    this.world.timestep = 1 / 60;
  }

  addStaticBox(center: THREE.Vector3, half: THREE.Vector3, rotY = 0): RAPIER.Collider {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    const desc = RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
      .setTranslation(center.x, center.y, center.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCollisionGroups(groups(GROUP_STATIC, 0xffff));
    const c = this.world.createCollider(desc);
    this.owners.set(c.handle, { kind: 'static' });
    return c;
  }

  addStaticCylinder(center: THREE.Vector3, halfHeight: number, radius: number): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cylinder(halfHeight, radius)
      .setTranslation(center.x, center.y, center.z)
      .setCollisionGroups(groups(GROUP_STATIC, 0xffff));
    const c = this.world.createCollider(desc);
    this.owners.set(c.handle, { kind: 'static' });
    return c;
  }

  createMechBody(id: number, pos: THREE.Vector3, radius: number, halfHeight: number) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y + halfHeight + radius, pos.z),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius).setCollisionGroups(groups(GROUP_MECH, GROUP_STATIC | GROUP_MECH | GROUP_DEBRIS)),
      body,
    );
    this.owners.set(collider.handle, { kind: 'mech', id });
    const controller = this.world.createCharacterController(0.08);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    controller.enableAutostep(0.8, 0.3, false);
    controller.enableSnapToGround(0.5);
    controller.setApplyImpulsesToDynamicBodies(true);
    return { body, collider, controller };
  }

  removeMechBody(body: RAPIER.RigidBody, collider: RAPIER.Collider, controller: RAPIER.KinematicCharacterController): void {
    this.owners.delete(collider.handle);
    this.world.removeCharacterController(controller);
    this.world.removeRigidBody(body);
  }

  /** Spawn a physically simulated chunk for a mesh (used for mech destruction). */
  addDebris(mesh: THREE.Object3D, halfExtents: THREE.Vector3, impulse: THREE.Vector3, torque: THREE.Vector3, life = 9): void {
    const p = mesh.position;
    const q = mesh.quaternion;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinearDamping(0.15)
        .setAngularDamping(0.4),
    );
    const c = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(Math.max(0.1, halfExtents.x), Math.max(0.1, halfExtents.y), Math.max(0.1, halfExtents.z))
        .setDensity(1.5)
        .setFriction(0.8)
        .setRestitution(0.2)
        .setCollisionGroups(groups(GROUP_DEBRIS, GROUP_STATIC | GROUP_DEBRIS)),
      body,
    );
    this.owners.set(c.handle, { kind: 'debris' });
    body.applyImpulse({ x: impulse.x * body.mass(), y: impulse.y * body.mass(), z: impulse.z * body.mass() }, true);
    body.applyTorqueImpulse({ x: torque.x * body.mass(), y: torque.y * body.mass(), z: torque.z * body.mass() }, true);
    this.debris.push({ body, mesh, life });
  }

  step(dt: number): void {
    this.world.timestep = Math.min(1 / 30, dt);
    this.world.step();
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      const t = d.body.translation();
      const r = d.body.rotation();
      d.mesh.position.set(t.x, t.y, t.z);
      d.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      if (d.life <= 0 || t.y < -20) {
        if (d.life < 1.5) d.mesh.scale.multiplyScalar(0.92);
        if (d.life <= 0 || t.y < -20) {
          d.mesh.removeFromParent();
          this.world.removeRigidBody(d.body);
          this.debris.splice(i, 1);
        }
      } else if (d.life < 1.5) {
        d.mesh.scale.multiplyScalar(0.97);
      }
    }
  }

  /**
   * Ray cast against level and mechs. `excludeMech` skips the shooter.
   * `staticOnly` restricts to level geometry (line-of-sight checks).
   */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, excludeCollider?: RAPIER.Collider, staticOnly = false): RayHit | null {
    this.tmpRay.origin = { x: origin.x, y: origin.y, z: origin.z };
    this.tmpRay.dir = { x: dir.x, y: dir.y, z: dir.z };
    const filter = staticOnly ? groups(0xffff, GROUP_STATIC) : groups(0xffff, GROUP_STATIC | GROUP_MECH);
    const hit = this.world.castRayAndGetNormal(this.tmpRay, maxDist, true, undefined, filter, excludeCollider);
    if (!hit) return null;
    const owner = this.owners.get(hit.collider.handle) ?? { kind: 'static' as const };
    return {
      point: new THREE.Vector3(origin.x + dir.x * hit.timeOfImpact, origin.y + dir.y * hit.timeOfImpact, origin.z + dir.z * hit.timeOfImpact),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      distance: hit.timeOfImpact,
      owner,
    };
  }

  dispose(): void {
    this.world.free();
  }
}
