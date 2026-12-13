import type * as THREE from 'three';
import type { Physics } from '../physics/Physics';
import type { Effects } from '../effects/Effects';
import type { ProjectileSystem } from '../weapons/ProjectileSystem';
import type { Mech } from './Mech';

/** Shared services available to every combat system during a battle. */
export interface CombatContext {
  physics: Physics;
  effects: Effects;
  projectiles: ProjectileSystem;
  mechs: Mech[];
  time: number;
  /**
   * Called after damage has been applied, for HUD feedback and statistics.
   * flags: DMG_HULL the blow reached structure, DMG_BREACH it stripped the last armour, DMG_LETHAL it destroyed the frame.
   */
  onDamage(target: Mech, amount: number, attacker: Mech | null, point: THREE.Vector3, flags?: number): void;
  onDestroyed(target: Mech, attacker: Mech | null): void;
  /** Co-op guest: damage our pilot dealt to an enemy the host runs. */
  onNetHit?(target: Mech, amount: number): void;
}

export const DMG_HULL = 1;
export const DMG_BREACH = 2;
export const DMG_LETHAL = 4;
