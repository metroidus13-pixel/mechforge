import { tierOf, isUltra, type QualityName } from '../engine/gfxTier';
import { grungeScene } from '../engine/grunge';
import type * as THREE from 'three';
import type { Physics } from '../physics/Physics';
import type { ArenaId } from '../data/missions';
import { buildIndustrialArena, type Arena } from './IndustrialArena';
import { buildMesaArena } from './MesaArena';
import { buildExpeditionArena } from './ExpeditionArena';
import { buildColosseumArena } from './ColosseumArena';

export type { Arena };

/** Build the arena a mission takes place in, at the chosen graphics quality. */
export function buildArena(id: ArenaId, scene: THREE.Scene, physics: Physics, quality: QualityName): Arena {
  const shadowMapSize = tierOf(quality).shadowMap;
  if (id === 'expedition') return buildExpeditionArena(scene, physics, { shadowMapSize });
  const a = id === 'mesa' ? buildMesaArena(scene, physics, { shadowMapSize })
    : id === 'colosseum' ? buildColosseumArena(scene, physics, { shadowMapSize })
    : buildIndustrialArena(scene, physics, { night: id === 'industrial_night', shadowMapSize });
  // Medium and up: weathered props and buildings (the scene holds only the arena at this point)
  if (isUltra()) {
    const night = id === 'industrial_night';
    grungeScene(scene, id === 'mesa' ? { dust: '#c89a6e', rust: 0.6, wet: 0.1 } : id === 'colosseum' ? { dust: '#b89a74', rust: 0.4, wet: 0.1 } : { dust: '#8c857a', rust: 0.75, wet: night ? 0.6 : 0.3 });
  }
  return a;
}
