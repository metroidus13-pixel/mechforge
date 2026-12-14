import type { ArchetypeId } from './archetypes';

/**
 * Combat roles. The AI controller is shared; the role decides how a frame positions itself, which openings it
 * looks for and which special move it has. Stats and loadouts stay in archetypes.ts.
 *
 * - scout: never stands still; orbits at mid range, darts in from changing angles, shares sightings far.
 * - assassin: stalks to the target's blind side, waits for an opening (overheat, reload, stagger, busy with
 *   someone else), then lunges and fades back out.
 * - juggernaut: slow, steady advance, hard to stagger, guards allies that are rushed; telegraphed ram.
 * - artillery: stays far back, ideally out of sight, and shells the last position its squad reported;
 *   shells tighten on a target that stops moving. Displaces when rushed.
 * - suppressor: holds a firing lane at mid range and lays burning denial fields on cover and escape routes.
 * - support: stays behind the line and links an aegis beam to the ally under most pressure (damage cut, repair).
 * - marksman: long-range precision; relocates under pressure or when the target hides.
 * - brawler: straight-in melee charge (the original melee hunter).
 * - skirmisher: the generic mid-range fighter (strafes, takes a slot around the target).
 * - boss: driven by BossController on top of the controller.
 */
export type AIRole = 'scout' | 'assassin' | 'juggernaut' | 'artillery' | 'suppressor' | 'support' | 'marksman' | 'brawler' | 'skirmisher' | 'boss';

export const ROLE_OF: Record<ArchetypeId, AIRole> = {
  scout: 'scout',
  brawler: 'brawler',
  sniper: 'marksman',
  heavy: 'juggernaut',
  tactical: 'suppressor',
  raider: 'assassin',
  spotter: 'artillery',
  rampart: 'artillery',
  reaver: 'assassin',
  marshal: 'support',
  lancer: 'marksman',
  ravager: 'juggernaut',
  mimic_blade: 'assassin',
  mimic_rifle: 'skirmisher',
  mimic_templar: 'juggernaut',
  boss_goliath: 'boss',
  boss_nightmare: 'boss',
  boss_colossus: 'boss',
  boss_warden: 'boss',
  boss_glacier: 'boss',
  boss_herald: 'boss',
  boss_maelstrom: 'boss',
  boss_anvil: 'boss',
};

export const ROLE_LABEL: Record<AIRole, string> = {
  scout: 'Scout', assassin: 'Assassin', juggernaut: 'Juggernaut', artillery: 'Artillery', suppressor: 'Suppressor',
  support: 'Support', marksman: 'Marksman', brawler: 'Brawler', skirmisher: 'Skirmisher', boss: 'Boss',
};

/** Juggernaut ram: a planted wind-up with a lane drawn on the ground, then a straight boosted charge. */
export const RAM = {
  windup: 0.95,
  /** Hull-to-hull distance band it starts from. */
  min: 10,
  max: 38,
  /** Rush speed (m/s) and how long it keeps going. */
  speed: 34,
  rush: 1.15,
  /** Lane half width (m) on top of both hulls. */
  width: 1.6,
  damage: 95,
  knock: 16,
  cooldown: 7,
  /** Standing still afterwards: the window to punish it. */
  recover: 1.3,
};

/** Support aegis link. */
export const LINK = {
  range: 55,
  /** Incoming damage multiplier on the linked ally. */
  shield: 0.55,
  /** Structure repaired per second (share of the ally's maximum). */
  repair: 0.025,
  duration: 5,
  cooldown: 4,
  /** A support that loses this share of its health inside a second is knocked off the link. */
  breakHurt: 0.05,
};

/** Suppressor denial field. */
export const DENIAL = {
  radius: 7,
  windup: 1.1,
  life: 5,
  /** Damage per second inside. */
  dps: 24,
  cooldown: 9,
};

/** Pressure on roles: how far an ally's sighting reaches (m). */
export const ALERT_RANGE: Partial<Record<AIRole, number>> = { scout: 95, artillery: 70, support: 70 };
export const ALERT_DEFAULT = 55;

/** Legs poise multiplier by role: juggernauts shrug off hits that stagger others. */
export const ROLE_POISE: Partial<Record<AIRole, number>> = { juggernaut: 2.3, scout: 0.85 };
