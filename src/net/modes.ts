import type { ArenaId } from '../data/missions';
import type { Loadout } from '../mech/types';
import { ARCHETYPES, type ArchetypeId } from '../data/archetypes';

export type ModeId = 'duel' | 'ffa' | 'team' | 'bossvs' | 'coop_swarm' | 'coop_exp';

export interface ModeDef {
  id: ModeId;
  name: string;
  short: string;
  text: string;
  players: number;
  /** Two teams of players/2. */
  teams?: boolean;
  /** Players fight each other (otherwise co-op against AI). */
  pvp: boolean;
  /** Which frame each pilot brings. */
  frame: 'duel' | 'main' | 'boss';
  arenas: ArenaId[];
}

const PVP_ARENAS: ArenaId[] = ['industrial', 'industrial_night', 'mesa'];

export const MODES: Record<ModeId, ModeDef> = {
  duel: { id: 'duel', name: '1v1 Duel', short: '1V1', text: 'You against one friend. First frame down loses.', players: 2, pvp: true, frame: 'duel', arenas: PVP_ARENAS },
  ffa: { id: 'ffa', name: '1v1v1', short: '1V1V1', text: 'Three pilots, every frame for itself. Last one standing wins.', players: 3, pvp: true, frame: 'duel', arenas: PVP_ARENAS },
  team: { id: 'team', name: '2v2', short: '2V2', text: 'Two teams of two. The last team with a frame standing wins.', players: 4, teams: true, pvp: true, frame: 'duel', arenas: PVP_ARENAS },
  bossvs: { id: 'bossvs', name: 'Boss vs Boss', short: 'BOSS', text: 'Each pilot takes control of a boss, balanced to the same power, in the Colosseum.', players: 2, pvp: true, frame: 'boss', arenas: ['colosseum'] },
  coop_swarm: { id: 'coop_swarm', name: 'Co-op Swarm Rush', short: 'SWARM', text: 'Two pilots against endless waves. Enemies have +10% health and +10% damage.', players: 2, pvp: false, frame: 'main', arenas: PVP_ARENAS },
  coop_exp: { id: 'coop_exp', name: 'Co-op Expedition', short: 'EXPEDITION', text: 'Explore the host\'s world together. Enemies have +75% health.', players: 2, pvp: false, frame: 'main', arenas: ['expedition'] },
};

export const MODE_ORDER: ModeId[] = ['duel', 'ffa', 'team', 'bossvs', 'coop_swarm', 'coop_exp'];
/** Modes that are built and playable (the rest show as coming soon). */
export const MODE_READY: Record<ModeId, boolean> = { duel: true, ffa: true, team: true, bossvs: false, coop_swarm: false, coop_exp: false };

/** The frame a pilot fights in for this mode. */
export function onlineFrame(mode: ModeId, p: { duel: Loadout; main: Loadout; boss: string }): Loadout {
  const f = MODES[mode].frame;
  if (f === 'boss') return structuredClone(ARCHETYPES[(p.boss in ARCHETYPES ? p.boss : 'boss_goliath') as ArchetypeId].loadout);
  return f === 'main' ? p.main : p.duel;
}
