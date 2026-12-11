import { ARCHETYPES } from '../data/archetypes';
import { getPart, hasPart } from '../data/parts';
import { getWeapon, hasWeapon } from '../data/weapons';
import type { MissionDef } from '../data/missions';
import { RANK_PAY_BONUS, REPAIR_CAP, REPAIR_PER_DAMAGE, SALVAGE_CHANCE, rankIndex, xpForBattle } from '../data/progression';
import { generateContract, starsOf } from '../data/contracts';
import { renown, type Profile } from '../save/storage';
import type { BattleResult } from './Battle';

export interface Settlement {
  gross: number;
  rankBonus: number;
  repair: number;
  repairCovered: boolean;
  net: number;
  xp: number;
  rankBefore: number;
  rankAfter: number;
  salvage: { id: string; name: string }[];
  newBest: boolean;
  firstClear: boolean;
  /** Rare part won from a boss (or bonus credits if already owned). */
  bossReward: { id: string; name: string; duplicateCredits: number } | null;
}

/** Credits paid instead when a boss's rare part is already owned. */
export const BOSS_DUPLICATE_CREDITS = 6000;

function isRare(id: string): boolean {
  return (hasPart(id) && !!getPart(id).rare) || (hasWeapon(id) && !!getWeapon(id).rare);
}

export function itemName(id: string): string {
  return hasPart(id) ? getPart(id).name : hasWeapon(id) ? getWeapon(id).name : id;
}

export function itemPrice(id: string): number {
  return hasPart(id) ? getPart(id).price : hasWeapon(id) ? getWeapon(id).price : 0;
}

/** Roll salvage from destroyed enemies: unowned, purchasable parts and weapons they carried. */
function rollSalvage(result: BattleResult, mission: MissionDef, owned: Set<string>): string[] {
  if (!result.victory) return [];
  const chance = SALVAGE_CHANCE * (mission.modifier === 'salvage' ? 2 : 1);
  const got: string[] = [];
  for (const arch of result.killed) {
    if (Math.random() >= chance) continue;
    const l = ARCHETYPES[arch].loadout;
    const ids = [...Object.values(l.parts), ...Object.values(l.weapons).filter((w): w is string => !!w)];
    const candidates = ids.filter((id) => !owned.has(id) && !got.includes(id) && itemPrice(id) > 0 && !isRare(id));
    if (!candidates.length) continue;
    got.push(candidates[Math.floor(Math.random() * candidates.length)]);
  }
  return got;
}

/**
 * Apply a finished battle to the profile: pay (with rank bonus), repair bill, xp, salvage,
 * records, campaign progress and the bounty board.
 */
export function settleBattle(p: Profile, mission: MissionDef, result: BattleResult): { profile: Profile; settlement: Settlement } {
  const rankBefore = rankIndex(p.xp);
  const gross = result.credits;
  const rankBonus = Math.round(gross * rankBefore * RANK_PAY_BONUS);
  // Swarm Rush has no repair bill: the run ends when the frame does
  const repairCovered = mission.modifier === 'covered' || !!mission.swarm;
  const rawRepair = Math.round(result.damageTaken * REPAIR_PER_DAMAGE);
  const repair = repairCovered ? 0 : Math.min(rawRepair, Math.round((gross + rankBonus) * REPAIR_CAP));
  // a destroyed boss always yields its rare part (or credits if you already have it)
  let bossReward: Settlement['bossReward'] = null;
  if (result.victory) {
    for (const arch of result.killed) {
      const b = ARCHETYPES[arch].boss;
      if (!b) continue;
      const dup = p.owned.includes(b.reward);
      bossReward = { id: b.reward, name: itemName(b.reward), duplicateCredits: dup ? BOSS_DUPLICATE_CREDITS : 0 };
    }
  }
  const net = gross + rankBonus - repair + (bossReward?.duplicateCredits ?? 0);
  const xp = xpForBattle(result.victory, result.kills, mission.difficulty);
  const salvage = rollSalvage(result, mission, new Set(p.owned));
  const prevBest = p.bestTimes[mission.id];
  const newBest = mission.swarm ? (result.swarm?.wave ?? 0) > p.swarmBest : result.victory && !mission.contract && (prevBest === undefined || result.time < prevBest);
  const regionWin = result.victory && !!mission.expedition && !!mission.region;
  const firstClear = mission.swarm ? false : regionWin ? !p.regionsCleared.includes(mission.region!) : result.victory && !mission.contract && !p.completed.includes(mission.id);
  const completed = firstClear && !mission.expedition ? [...p.completed, mission.id] : p.completed;
  const regionsCleared = regionWin && firstClear ? [...p.regionsCleared, mission.region!] : p.regionsCleared;
  const bountiesWon = p.bountiesWon + (mission.contract && result.victory ? 1 : 0);
  const newXp = p.xp + xp;

  // a won contract leaves the board and a fresh one takes its place
  let contracts = p.contracts;
  if (mission.contract && result.victory) {
    const stage = boardStage({ ...p, completed, regionsCleared, bountiesWon });
    contracts = p.contracts.map((c) => (c.id === mission.id ? generateContract(stage, rankIndex(newXp), starsOf(c)) : c));
  }

  const profile: Profile = {
    ...p,
    credits: p.credits + net,
    wins: p.wins + (result.victory ? 1 : 0),
    losses: p.losses + (result.victory || mission.swarm ? 0 : 1),
    swarmBest: Math.max(p.swarmBest, result.swarm?.wave ?? 0),
    swarmRuns: p.swarmRuns + (mission.swarm ? 1 : 0),
    kills: p.kills + result.kills,
    completed,
    regionsCleared,
    bountiesWon,
    expeditionClears: p.expeditionClears + (regionWin ? 1 : 0),
    xp: newXp,
    owned: [...p.owned, ...salvage, ...(bossReward && !bossReward.duplicateCredits ? [bossReward.id] : [])],
    contracts,
    bestTimes: newBest && !mission.swarm ? { ...p.bestTimes, [mission.id]: Math.round(result.time * 10) / 10 } : p.bestTimes,
  };
  return {
    profile,
    settlement: {
      gross, rankBonus, repair, repairCovered, net, xp, rankBefore, rankAfter: rankIndex(newXp),
      salvage: salvage.map((id) => ({ id, name: itemName(id) })), newBest, firstClear, bossReward,
    },
  };
}

/** How tough the bounty board gets (0 to 9+): grows with renown. */
export function boardStage(p: Profile): number {
  return Math.floor(renown(p) / 2);
}

/** A boss fell in the expedition: pay the region bounty and the rare part right away. */
export function settleBoss(p: Profile, regionId: string, region: { name: string; reward: number; boss: { arch: string } }): { profile: Profile; line: string } {
  const b = ARCHETYPES[region.boss.arch as keyof typeof ARCHETYPES].boss;
  const first = !p.regionsCleared.includes(regionId);
  let credits = region.reward;
  let owned = p.owned;
  let part = '';
  if (b) {
    if (p.owned.includes(b.reward)) credits += BOSS_DUPLICATE_CREDITS;
    else { owned = [...p.owned, b.reward]; part = itemName(b.reward); }
  }
  const profile: Profile = {
    ...p,
    credits: p.credits + credits,
    owned,
    xp: p.xp + 400 + region.reward / 20,
    wins: p.wins + 1,
    regionsCleared: first ? [...p.regionsCleared, regionId] : p.regionsCleared,
    expeditionClears: p.expeditionClears + 1,
  };
  return { profile, line: `${region.name} cleared: ₵ ${credits.toLocaleString()}${part ? ` and ${part}` : ''}${first ? ' · +6 renown · +2 Frame Cores' : ''}` };
}
