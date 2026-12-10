import type { ArchetypeId } from './archetypes';
import { ARCHETYPES } from './archetypes';
import { MISSIONS, type ArenaId, type ContractModifier, type MissionDef } from './missions';

/**
 * Bounty board: repeatable, generated contracts for earning credits and xp between campaign operations.
 * Contracts are generated once and stored in the profile, so the board is stable between visits.
 */

export const BOARD_SIZE = 3;
export const REFRESH_COST = 600;

const NAMES_A = ['Rust', 'Ash', 'Cinder', 'Iron', 'Dust', 'Slag', 'Copper', 'Ember', 'Static', 'Gravel'];
const NAMES_B = ['Sweep', 'Ledger', 'Toll', 'Debt', 'Purge', 'Lantern', 'Hammer', 'Drift', 'Breaker', 'Warrant'];

const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** Which enemy types the board may field, given how far the campaign has got. */
function enemyPool(completed: number): ArchetypeId[] {
  const pool: ArchetypeId[] = ['scout'];
  if (completed >= 1) pool.push('brawler');
  if (completed >= 2) pool.push('sniper');
  if (completed >= 3) pool.push('tactical');
  if (completed >= 4) pool.push('heavy');
  if (completed >= 7) pool.push('raider', 'spotter');
  if (completed >= 9) pool.push('rampart', 'reaver', 'marshal', 'lancer', 'ravager');
  return pool;
}

function arenaPool(completed: number): ArenaId[] {
  const a: ArenaId[] = ['industrial'];
  if (completed >= 5) a.push('industrial_night');
  if (completed >= 6) a.push('mesa');
  return a;
}

const TIP_BY_TYPE: Partial<Record<ArchetypeId, string>> = {
  scout: 'Scouts: fast and fragile. Lead your shots and use hitscan weapons.',
  brawler: 'Brawlers: deadly inside 20 m. Back off and keep cover between you.',
  sniper: 'Snipers: lethal at long range. Close in from cover to cover.',
  heavy: 'Heavies: slow to turn. Fight them up close and from the side.',
  tactical: 'Tactical frames flank. Keep your back to a wall and use Tab lock.',
  raider: 'Raiders jam missiles. Use guns and keep them at range.',
  spotter: 'Spotters lock fast from far away. Break line of sight and close in.',
  rampart: 'Ramparts self-repair. Burst them down without long pauses.',
  reaver: 'Reavers charge with a plasma lance. Sidestep the lunge, then punish.',
  marshal: 'Marshals shield themselves. Drain them with sustained fire.',
  ravager: 'Ravagers walk through fire. Keep cover between you and kite them.',
  lancer: 'Lancers burn from long range and jam missiles. Approach from cover.',
};

export function generateContract(completed: number, rank: number): MissionDef {
  const pool = enemyPool(completed);
  const maxCount = completed >= 4 ? 3 : completed >= 2 ? 2 : 1;
  const count = 1 + Math.floor(Math.random() * maxCount);
  const enemies: ArchetypeId[] = Array.from({ length: count }, () => pick(pool));
  const modifier: ContractModifier | undefined = Math.random() < 0.65 ? pick(['veteran', 'armoured', 'covered', 'salvage'] as const) : undefined;
  const threat = enemies.reduce((a, e) => a + ARCHETYPES[e].threat, 0);
  const difficulty = Math.max(1, Math.min(7, Math.round(threat * 1.6 + (modifier === 'veteran' || modifier === 'armoured' ? 1 : 0) + rank * 0.15)));
  const payMult = modifier === 'veteran' ? 1.35 : modifier === 'armoured' ? 1.3 : 1;
  const reward = Math.round((1400 + threat * 2600 + rank * 180) * payMult / 50) * 50;
  const arena = pick(arenaPool(completed));
  const uniqueTypes = Array.from(new Set(enemies));
  return {
    id: `c_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
    name: `Bounty: ${pick(NAMES_A)} ${pick(NAMES_B)}`,
    arena,
    difficulty,
    reward,
    enemies,
    modifier,
    contract: true,
    briefing: `Independent contract. ${count} hostile frame${count > 1 ? 's' : ''} reported. Repeatable work for credits and experience.`,
    tips: uniqueTypes.map((t) => TIP_BY_TYPE[t] ?? '').concat(count > 1 ? ['Several targets: pick one with Tab and focus it down before switching.'] : []),
  };
}

export function generateBoard(completed: number, rank: number): MissionDef[] {
  return Array.from({ length: BOARD_SIZE }, () => generateContract(completed, rank));
}

/** Validate contracts loaded from a save. */
export function validContract(m: unknown): m is MissionDef {
  if (!m || typeof m !== 'object') return false;
  const x = m as MissionDef;
  return typeof x.id === 'string' && x.contract === true && typeof x.name === 'string' && typeof x.reward === 'number'
    && Array.isArray(x.enemies) && x.enemies.length > 0 && x.enemies.every((e) => e in ARCHETYPES)
    && ['industrial', 'industrial_night', 'mesa'].includes(x.arena) && Array.isArray(x.tips);
}

export const CAMPAIGN_COUNT = MISSIONS.length;
