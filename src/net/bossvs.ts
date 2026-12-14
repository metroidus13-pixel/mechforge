/**
 * Boss vs Boss: every in-game boss as a pilotable frame, tuned so they are all about as strong.
 * Each keeps its look, its weapons and a three-ability kit on keys 1 to 3; structure, armour,
 * damage output, size and speed are pulled toward common targets.
 */
import { ARCHETYPES, type ArchetypeId, type BossAbility, type BossInfo } from '../data/archetypes';
import type { Mech } from '../game/Mech';

export interface PvpBoss { id: ArchetypeId; kit: [BossAbility, BossAbility, BossAbility]; blurb: string }

export const PVP_BOSSES: PvpBoss[] = [
  { id: 'boss_goliath', kit: ['barrage', 'stomp', 'shield'], blurb: 'Siege artillery and a crushing stomp.' },
  { id: 'boss_nightmare', kit: ['blink', 'barrage', 'shield'], blurb: 'Fast hunter that blinks to flank.' },
  { id: 'boss_colossus', kit: ['barrage', 'stomp', 'shield'], blurb: 'The warlord\'s war machine. Heavy and relentless.' },
  { id: 'boss_warden', kit: ['stomp', 'blink', 'barrage'], blurb: 'Crucible keeper: dives in and stomps.' },
  { id: 'boss_glacier', kit: ['lance', 'stomp', 'shield'], blurb: 'Ice lances race across the floor.' },
  { id: 'boss_herald', kit: ['lightning', 'blink', 'stomp'], blurb: 'The First Mimic. Lightning that hunts.' },
  { id: 'boss_maelstrom', kit: ['vortex', 'barrage', 'shield'], blurb: 'Drags you in, then bursts.' },
  { id: 'boss_anvil', kit: ['lightning', 'lance', 'vortex'], blurb: 'The forge-mind, with a little of every boss.' },
];

export const ABILITY_NAMES: Record<BossAbility, string> = {
  barrage: 'Barrage', stomp: 'Stomp', shield: 'Shield', blink: 'Blink', lance: 'Ice Lance', lightning: 'Lightning', vortex: 'Vortex',
  charge: 'Charge', siege: 'Siege Battery', pounce: 'Pounce', lockdown: 'Lockdown',
};

export const ABILITY_TEXT: Record<BossAbility, string> = {
  barrage: 'Artillery rains on the aim point after a short warning.',
  stomp: 'Shockwave around you after a wind-up. Knocks foes back.',
  shield: 'Take 75% less damage for 5 s.',
  blink: 'Dash toward the aim point.',
  lance: 'Three lines of ice spikes race toward the aim point.',
  lightning: 'Five bolts strike the nearest foe, a beat behind.',
  vortex: 'Pulls nearby foes in, then bursts.',
  charge: 'Draws a lane, winds up, then runs it down.',
  siege: 'Anchors and walks rows of shells toward the aim point.',
  pounce: 'Marks the aim point, then leaps onto it and slams.',
  lockdown: 'Burning fields box in the aim point, with gaps to escape.',
};

export const pvpBoss = (id: string): PvpBoss => PVP_BOSSES.find((b) => b.id === id) ?? PVP_BOSSES[0];

/** Size in the pit: huge, as in the expedition (2.2 to 2.8 times a normal frame); the smallest bosses are scaled up to match. */
export function pvpScale(id: string): number {
  const s = ARCHETYPES[pvpBoss(id).id].boss?.scale ?? 2;
  return 2.2 + (s - 1.55) * 0.5;
}

/** The BossInfo a pilot's boss uses in PvP: its kit only, no phases. */
export function pvpInfo(id: string): BossInfo {
  const b = pvpBoss(id);
  const info = ARCHETYPES[b.id].boss!;
  return { ...info, scale: pvpScale(id), abilities: [...b.kit], phases: undefined };
}

export const PVP_HP = 5200;
export const PVP_DPS = 210;
export const PVP_SPEED = 9.5;

/** Pull a boss frame to the shared targets (call on every machine, for local and remote bosses alike). */
export function tunePvpBoss(m: Mech): void {
  const s = m.stats as { structure: number; armor: number; speed: number; boostSpeed: number; firepower: number };
  const total = Math.max(1, s.structure + s.armor);
  const armorShare = Math.min(0.35, s.armor / total);
  s.structure = Math.round(PVP_HP * (1 - armorShare));
  s.armor = Math.round(PVP_HP * armorShare);
  m.structure = s.structure;
  m.armor = s.armor;
  m.outMult = PVP_DPS / Math.max(40, s.firepower);
  // keep a little of each boss's character in its speed
  m.speedMult = 0.4 + 0.6 * (PVP_SPEED / Math.max(3, s.speed));
}
