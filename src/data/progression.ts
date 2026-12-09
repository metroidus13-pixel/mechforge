/**
 * Economy and pilot progression numbers. Every value the result screen shows comes from here.
 */

export interface RankDef { title: string; xp: number }

/** Pilot ranks: the xp needed to reach each one. Each rank adds a contract pay bonus. */
export const RANKS: RankDef[] = [
  { title: 'Recruit', xp: 0 },
  { title: 'Cadet', xp: 400 },
  { title: 'Pilot', xp: 1000 },
  { title: 'Pilot First Class', xp: 1900 },
  { title: 'Sergeant', xp: 3100 },
  { title: 'Lieutenant', xp: 4700 },
  { title: 'Captain', xp: 6800 },
  { title: 'Major', xp: 9500 },
  { title: 'Colonel', xp: 13000 },
  { title: 'Ace', xp: 17500 },
];

/** Pay bonus per rank above Recruit (applied to the gross payout). */
export const RANK_PAY_BONUS = 0.03;

export function rankIndex(xp: number): number {
  let r = 0;
  for (let i = 0; i < RANKS.length; i++) if (xp >= RANKS[i].xp) r = i;
  return r;
}

export function rankProgress(xp: number): { index: number; title: string; into: number; span: number; next: string | null } {
  const i = rankIndex(xp);
  const cur = RANKS[i], nxt = RANKS[i + 1];
  return { index: i, title: cur.title, into: xp - cur.xp, span: nxt ? nxt.xp - cur.xp : 0, next: nxt?.title ?? null };
}

/** XP: a base for deploying, more for winning, per kill and scaled by mission difficulty. */
export function xpForBattle(victory: boolean, kills: number, difficulty: number): number {
  return Math.round((victory ? 160 : 50) * (0.7 + difficulty * 0.3) + kills * 60);
}

/** Repairs cost this many credits per point of structure damage taken. */
export const REPAIR_PER_DAMAGE = 0.9;
/** Repairs never take more than this share of a battle's gross pay. */
export const REPAIR_CAP = 0.45;

/** Chance, per destroyed enemy on a victory, of recovering one of its unowned parts or weapons. */
export const SALVAGE_CHANCE = 0.4;

/** Selling refunds this share of the shop price. */
export const SELL_RATIO = 0.5;
