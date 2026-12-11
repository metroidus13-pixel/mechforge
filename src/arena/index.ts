import type * as THREE from 'three';
import type { Physics } from '../physics/Physics';
import type { ArenaId } from '../data/missions';
import { buildIndustrialArena, type Arena } from './IndustrialArena';
import { buildMesaArena } from './MesaArena';
import { buildExpeditionArena } from './ExpeditionArena';
import { buildColosseumArena } from './ColosseumArena';

export type { Arena };

/** Build the arena a mission takes place in, at the chosen graphics quality. */
export function buildArena(id: ArenaId, scene: THREE.Scene, physics: Physics, quality: 'low' | 'medium' | 'high' | 'ultra'): Arena {
  const shadowMapSize = quality === 'high' || quality === 'ultra' ? 2048 : 1024;
  if (id === 'mesa') return buildMesaArena(scene, physics, { shadowMapSize });
  if (id === 'colosseum') return buildColosseumArena(scene, physics, { shadowMapSize });
  if (id === 'expedition') return buildExpeditionArena(scene, physics, { shadowMapSize });
  return buildIndustrialArena(scene, physics, { night: id === 'industrial_night', shadowMapSize });
}
