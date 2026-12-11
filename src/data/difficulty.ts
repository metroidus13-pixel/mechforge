/** Global difficulty tuning for AI opponents (campaign, contracts, bosses). Duels are not affected. */
export const DIFFICULTY = {
  /** Damage enemy AI frames deal to the player. */
  enemyDamage: 0.8,
  /** Multiplier on AI aim error (higher = misses more). */
  aimError: 1.53,
  /** Extra seconds before an AI reacts to spotting you. */
  reactionDelay: 0.15,
  /** Boss structure multiplier on top of each boss's own value. */
  bossStructure: 0.8,
  /** Boss special-attack damage multiplier. */
  bossAbilityDamage: 0.8,
  /** Expedition regular enemies (there are many of them): structure and armour, and the damage they deal. */
  expeditionHealth: 0.7,
  expeditionDamage: 0.75,
};
