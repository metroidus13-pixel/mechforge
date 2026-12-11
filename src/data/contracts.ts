import type { ArchetypeId } from './archetypes';
import { ARCHETYPES } from './archetypes';
import { MISSIONS, type ArenaId, type ContractModifier, type MissionDef } from './missions';

/**
 * Bounty board: repeatable, generated contracts for earning credits and xp between campaign operations.
 * Contracts are generated once and stored in the profile, so the board is stable between visits.
 */

/** One contract of each star rating, 1 to 5. */
export const BOARD_SIZE = 5;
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
  mimic_blade: 'Blade Mimics close in fast to cut. Keep moving and punish after each swing.',
  mimic_rifle: 'Rifle Mimics strafe and snipe. Lock them with Tab and lead your shots.',
  mimic_templar: 'Templars carry deflectors and walk through fire. Sustained fire first, then burst.',
};

/**
 * Star ratings. 1 to 3 stars are the classic board (3 = the old hardest contracts).
 * 4 and 5 stars are elite work: bigger packs of top-tier frames with Mk IV weapons and extra plating.
 */
export const STAR_INFO: Record<number, { label: string; text: string }> = {
  1: { label: 'ROUTINE', text: 'A single frame. Good for testing a new build.' },
  2: { label: 'STANDARD', text: 'One or two frames.' },
  3: { label: 'HARD', text: 'Up to three frames, often with a modifier.' },
  4: { label: 'ELITE', text: 'A pack of four with Mk IV weapons and +40% structure. Three fight at once.' },
  5: { label: 'NIGHTMARE', text: 'Six top-tier frames, Mimics included, with Mk IV weapons, +80% structure and +25% damage. Three fight at once.' },
};

/** Extra enemy toughness on 4 and 5 star contracts. */
export const STAR_ENEMY: Record<number, { hp: number; dmg: number }> = { 4: { hp: 1.4, dmg: 1.1 }, 5: { hp: 1.8, dmg: 1.25 } };

/** Star rating of a contract (older saves have none: derived from difficulty, which topped out at 3 stars). */
export function starsOf(m: MissionDef): number {
  if (m.stars) return m.stars;
  return m.difficulty <= 2 ? 1 : m.difficulty <= 4 ? 2 : 3;
}

const ELITE_POOL: ArchetypeId[] = ['heavy', 'tactical', 'rampart', 'reaver', 'marshal', 'lancer', 'ravager', 'mimic_blade', 'mimic_rifle'];
const NIGHTMARE_POOL: ArchetypeId[] = ['rampart', 'marshal', 'ravager', 'reaver', 'lancer', 'mimic_blade', 'mimic_rifle', 'mimic_templar', 'mimic_templar'];

function classic(completed: number, stars: number): ArchetypeId[] {
  const pool = enemyPool(completed);
  // the classic board had 1 to 3 frames; a star rating picks the size, and the pool still grows with your renown
  const count = stars === 1 ? 1 : stars === 2 ? 1 + Math.floor(Math.random() * 2) : 3;
  const strong = pool.filter((a) => ARCHETYPES[a].threat >= 1.1);
  return Array.from({ length: count }, (_, i) => (stars === 3 && i === 0 && strong.length ? pick(strong) : stars === 1 ? pick(pool.filter((a) => ARCHETYPES[a].threat <= 1)) : pick(pool)));
}

export function generateContract(completed: number, rank: number, stars = 1 + Math.floor(Math.random() * 3)): MissionDef {
  stars = Math.max(1, Math.min(5, Math.round(stars)));
  const enemies: ArchetypeId[] = stars === 5 ? [pick(['mimic_templar', 'ravager', 'marshal'] as const), ...Array.from({ length: 5 }, () => pick(NIGHTMARE_POOL))]
    : stars === 4 ? Array.from({ length: 4 }, () => pick(ELITE_POOL))
    : classic(completed, stars);
  const count = enemies.length;
  const modifier: ContractModifier | undefined = stars === 1 ? undefined
    : stars === 3 ? pick(['veteran', 'armoured'] as const)
    : stars >= 4 ? (Math.random() < 0.5 ? pick(['covered', 'salvage'] as const) : undefined)
    : Math.random() < 0.5 ? pick(['covered', 'salvage'] as const) : undefined;
  const threat = enemies.reduce((a, e) => a + ARCHETYPES[e].threat, 0);
  const difficulty = stars >= 4 ? 6 + stars : Math.max(1, Math.min(7, Math.round(threat * 1.6 + (modifier === 'veteran' || modifier === 'armoured' ? 1 : 0) + rank * 0.15)));
  const payMult = (modifier === 'veteran' ? 1.35 : modifier === 'armoured' ? 1.3 : 1) * (stars === 5 ? 1.7 : stars === 4 ? 1.35 : 1);
  const reward = Math.round((1400 + threat * 2600 + rank * 180) * payMult / 50) * 50;
  const arena = pick(stars >= 4 ? (['industrial', 'industrial_night', 'mesa'] as ArenaId[]) : arenaPool(completed));
  const uniqueTypes = Array.from(new Set(enemies));
  return {
    stars,
    ...(stars >= 4 ? { maxActive: 3, enemyLevel: 3 } : {}),
    id: `c_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
    name: `Bounty: ${pick(NAMES_A)} ${pick(NAMES_B)}`,
    arena,
    difficulty,
    reward,
    enemies,
    modifier,
    contract: true,
    briefing: stars >= 4
      ? `${STAR_INFO[stars].label} contract. ${count} upgraded frames: three in the field at a time, the rest arriving as others fall.`
      : `Independent contract. ${count} hostile frame${count > 1 ? 's' : ''} reported. Repeatable work for credits and experience.`,
    tips: uniqueTypes.map((t) => TIP_BY_TYPE[t] ?? '').concat(count > 1 ? ['Several targets: pick one with Tab and focus it down before switching.'] : []),
  };
}

export function generateBoard(completed: number, rank: number): MissionDef[] {
  return Array.from({ length: BOARD_SIZE }, (_, i) => generateContract(completed, rank, i + 1));
}

/** Older boards had three unrated contracts: keep them and add whichever star ratings are missing. */
export function fillBoard(board: MissionDef[], completed: number, rank: number): MissionDef[] {
  const out = [...board];
  for (let s = 5; s >= 1 && out.length < BOARD_SIZE; s--) if (!out.some((m) => starsOf(m) === s)) out.push(generateContract(completed, rank, s));
  return out.sort((a, b) => starsOf(a) - starsOf(b));
}

/** Validate contracts loaded from a save. */
export function validContract(m: unknown): m is MissionDef {
  if (!m || typeof m !== 'object') return false;
  const x = m as MissionDef;
  return typeof x.id === 'string' && x.contract === true && typeof x.name === 'string' && typeof x.reward === 'number'
    && Array.isArray(x.enemies) && x.enemies.length > 0 && x.enemies.every((e) => e in ARCHETYPES)
    && ['industrial', 'industrial_night', 'mesa'].includes(x.arena) && Array.isArray(x.tips)
    && (x.stars === undefined || (typeof x.stars === 'number' && x.stars >= 1 && x.stars <= 5));
}

export const CAMPAIGN_COUNT = MISSIONS.length;
