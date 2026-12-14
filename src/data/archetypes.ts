import type { Loadout } from '../mech/types';

export const DEFAULT_PLAYER_LOADOUT: Loadout = {
  name: 'Iron Warden',
  parts: {
    head: 'head_vx1',
    torso: 'torso_t40',
    armL: 'arm_a10',
    armR: 'arm_a10',
    shoulderL: 'sh_s20',
    shoulderR: 'sh_s20',
    legs: 'legs_strider',
    feet: 'feet_std',
    engine: 'eng_e400',
    power: 'pwr_cell',
    armor: 'arm_composite',
    utility: 'util_none',
  },
  weapons: { armL: 'mg_chatter', armR: 'ac_breaker', shoulderL: 'ms_hornet', shoulderR: null },
  paint: { primary: '#5d6a63', secondary: '#2a2f33', glow: '#ff8a2a' },
};

export type ArchetypeId = 'scout' | 'brawler' | 'sniper' | 'heavy' | 'tactical' | 'raider' | 'spotter' | 'rampart' | 'reaver' | 'marshal' | 'lancer' | 'ravager' | 'mimic_blade' | 'mimic_rifle' | 'mimic_templar' | 'boss_goliath' | 'boss_nightmare' | 'boss_colossus' | 'boss_warden' | 'boss_glacier' | 'boss_herald' | 'boss_maelstrom' | 'boss_anvil';

export type BossAbility = 'barrage' | 'stomp' | 'shield' | 'blink' | 'lance' | 'lightning' | 'vortex' | 'charge' | 'siege' | 'pounce' | 'lockdown';

/** Extra data for unique boss frames. */
export interface BossInfo {
  title: string;
  scale: number; // model and collision scale
  structureMult: number;
  abilities: BossAbility[];
  reward: string; // rare part or weapon id, granted on the first kill
  /**
   * Phases: when structure falls below a fraction the boss breaks out with a shockwave, adds attacks and (tempo)
   * shortens the breather between them (1 = the opening pace), with a line announced at the change.
   */
  phases?: { at: number; add: BossAbility[]; line: string; tempo?: number }[];
}

/** Tunable AI personality. The controller is shared; these numbers make it behave differently. */
export interface AIProfile {
  preferredRange: [number, number];
  aimError: number; // radians of base aim error
  aimSettle: number; // seconds to settle aim on a new target
  reaction: number; // seconds before reacting to detection
  strafe: number; // 0..1 how much lateral movement while engaging
  strafeSwitch: number; // seconds between strafe direction changes
  dodgeChance: number; // chance to evade an incoming threat
  boostUse: number; // 0..1 willingness to spend energy on boost
  retreatHealth: number; // fraction of health to start falling back
  heatLimit: number; // stop firing above this heat
  aggression: number; // 0..1 tendency to close in
  flanker: boolean;
  repositionAfter: number; // seconds at one firing spot before moving (sniper)
  meleeHunter: boolean;
  fov: number; // radians half-angle for visual detection
}

export interface ArchetypeDef {
  id: ArchetypeId;
  label: string;
  callsign: string[];
  description: string;
  loadout: Loadout;
  ai: AIProfile;
  threat: number; // reward multiplier
  boss?: BossInfo;
}

export const ARCHETYPES: Record<ArchetypeId, ArchetypeDef> = {
  scout: {
    id: 'scout',
    label: 'Scout',
    callsign: ['Wisp', 'Kite', 'Flicker', 'Dart'],
    description: 'Fast, lightly armoured and hard to hit. Circles and harasses.',
    threat: 0.8,
    loadout: {
      name: 'Scout',
      parts: {
        head: 'head_cyclops', torso: 'torso_wasp', armL: 'arm_finch', armR: 'arm_finch', shoulderL: 'sh_light', shoulderR: 'sh_light',
        legs: 'legs_kestrel', feet: 'feet_talon', engine: 'eng_ion', power: 'pwr_capacitor', armor: 'arm_light', utility: 'util_coolant',
      },
      weapons: { armL: 'mg_chatter', armR: 'er_lancet', shoulderL: null, shoulderR: 'mg_sentry' },
      paint: { primary: '#b8a45a', secondary: '#2b2a26', glow: '#ffe14a' },
    },
    ai: {
      preferredRange: [35, 70], aimError: 0.05, aimSettle: 0.5, reaction: 0.35, strafe: 0.95, strafeSwitch: 1.6,
      dodgeChance: 0.75, boostUse: 0.8, retreatHealth: 0.25, heatLimit: 80, aggression: 0.5, flanker: true,
      repositionAfter: 0, meleeHunter: false, fov: 1.4,
    },
  },
  brawler: {
    id: 'brawler',
    label: 'Brawler',
    callsign: ['Rook', 'Maul', 'Bruiser', 'Grinder'],
    description: 'Aggressive close-range fighter that charges in with shotgun and blade.',
    threat: 1.0,
    loadout: {
      name: 'Brawler',
      parts: {
        head: 'head_bulwark', torso: 'torso_t40', armL: 'arm_crusher', armR: 'arm_crusher', shoulderL: 'sh_s20', shoulderR: 'sh_s20',
        legs: 'legs_strider', feet: 'feet_std', engine: 'eng_ion', power: 'pwr_cell', armor: 'arm_composite', utility: 'util_none',
      },
      weapons: { armL: 'ml_cleaver', armR: 'sg_thunder', shoulderL: 'rp_hail', shoulderR: null },
      paint: { primary: '#8a2e26', secondary: '#252322', glow: '#ff5a2a' },
    },
    ai: {
      preferredRange: [4, 22], aimError: 0.07, aimSettle: 0.4, reaction: 0.3, strafe: 0.35, strafeSwitch: 2.2,
      dodgeChance: 0.3, boostUse: 0.95, retreatHealth: 0.0, heatLimit: 92, aggression: 1.0, flanker: false,
      repositionAfter: 0, meleeHunter: true, fov: 1.2,
    },
  },
  sniper: {
    id: 'sniper',
    label: 'Sniper',
    callsign: ['Hawk', 'Needle', 'Longshot', 'Vesper'],
    description: 'Keeps its distance and punishes with precision rail fire.',
    threat: 1.0,
    loadout: {
      name: 'Sniper',
      parts: {
        head: 'head_oracle', torso: 'torso_aegis', armL: 'arm_finch', armR: 'arm_a10', shoulderL: 'sh_s20', shoulderR: 'sh_light',
        legs: 'legs_strider', feet: 'feet_anchor', engine: 'eng_e400', power: 'pwr_cell', armor: 'arm_composite', utility: 'util_targeting',
      },
      weapons: { armL: 'mg_chatter', armR: 'sn_longbow', shoulderL: 'ms_hornet', shoulderR: null },
      paint: { primary: '#4f5f73', secondary: '#1d232b', glow: '#6fd2ff' },
    },
    ai: {
      preferredRange: [110, 190], aimError: 0.022, aimSettle: 1.1, reaction: 0.6, strafe: 0.2, strafeSwitch: 3,
      dodgeChance: 0.35, boostUse: 0.6, retreatHealth: 0.35, heatLimit: 75, aggression: 0.1, flanker: false,
      repositionAfter: 9, meleeHunter: false, fov: 1.0,
    },
  },
  heavy: {
    id: 'heavy',
    label: 'Heavy',
    callsign: ['Juggernaut', 'Anvil', 'Bastion', 'Monolith'],
    description: 'Slow, extremely armoured, carries artillery and heavy cannons.',
    threat: 1.4,
    loadout: {
      name: 'Heavy',
      parts: {
        head: 'head_bulwark', torso: 'torso_titan', armL: 'arm_crusher', armR: 'arm_crusher', shoulderL: 'sh_heavy', shoulderR: 'sh_heavy',
        legs: 'legs_bastion', feet: 'feet_anchor', engine: 'eng_reactor', power: 'pwr_fusion', armor: 'arm_reactive', utility: 'util_coolant',
      },
      weapons: { armL: 'ac_hammer', armR: 'mg_chatter', shoulderL: 'ha_quake', shoulderR: 'lz_sunspear' },
      paint: { primary: '#5a4b38', secondary: '#1f1c18', glow: '#ff3a2a' },
    },
    ai: {
      preferredRange: [45, 110], aimError: 0.06, aimSettle: 0.9, reaction: 0.8, strafe: 0.15, strafeSwitch: 4,
      dodgeChance: 0.05, boostUse: 0.2, retreatHealth: 0.0, heatLimit: 85, aggression: 0.55, flanker: false,
      repositionAfter: 0, meleeHunter: false, fov: 1.1,
    },
  },
  tactical: {
    id: 'tactical',
    label: 'Tactical',
    callsign: ['Specter', 'Cipher', 'Warden', 'Echo'],
    description: 'Mixes ranged fire, flanking manoeuvres and evasive dashes.',
    threat: 1.2,
    loadout: {
      name: 'Tactical',
      parts: {
        head: 'head_vx1', torso: 'torso_aegis', armL: 'arm_a10', armR: 'arm_a10', shoulderL: 'sh_s20', shoulderR: 'sh_s20',
        legs: 'legs_vanguard', feet: 'feet_talon', engine: 'eng_ion', power: 'pwr_capacitor', armor: 'arm_ablative', utility: 'util_shield',
      },
      weapons: { armL: 'er_lancet', armR: 'ac_breaker', shoulderL: 'ms_hornet', shoulderR: 'rp_hail' },
      paint: { primary: '#c9cdc8', secondary: '#2a3133', glow: '#3affc8' },
    },
    ai: {
      preferredRange: [40, 90], aimError: 0.04, aimSettle: 0.6, reaction: 0.4, strafe: 0.7, strafeSwitch: 2.0,
      dodgeChance: 0.6, boostUse: 0.7, retreatHealth: 0.3, heatLimit: 78, aggression: 0.6, flanker: true,
      repositionAfter: 7, meleeHunter: false, fov: 1.3,
    },
  },
  // ── Chapter II: Varek's night raiders ──
  raider: {
    id: 'raider',
    label: 'Raider',
    callsign: ['Jackal', 'Prowl', 'Shade', 'Talon'],
    description: 'Night raider on an arrowhead Raptor frame. Dashes in with shotgun and blade, and its jammer throws off missiles.',
    threat: 1.0,
    loadout: {
      name: 'Raider',
      parts: {
        head: 'head_raptor', torso: 'torso_raptor', armL: 'arm_viper', armR: 'arm_viper', shoulderL: 'sh_light', shoulderR: 'sh_light',
        legs: 'legs_stalker', feet: 'feet_talon', engine: 'eng_ion', power: 'pwr_capacitor', armor: 'arm_ablative', utility: 'util_jammer',
      },
      weapons: { armL: 'ml_cleaver', armR: 'sg_thunder', shoulderL: null, shoulderR: 'mg_sentry' },
      paint: { primary: '#2c3138', secondary: '#121417', glow: '#ff3df0' },
    },
    ai: {
      preferredRange: [6, 30], aimError: 0.065, aimSettle: 0.45, reaction: 0.35, strafe: 0.8, strafeSwitch: 1.4,
      dodgeChance: 0.6, boostUse: 0.9, retreatHealth: 0.15, heatLimit: 85, aggression: 0.9, flanker: true,
      repositionAfter: 0, meleeHunter: false, fov: 1.3,
    },
  },
  spotter: {
    id: 'spotter',
    label: 'Spotter',
    callsign: ['Lantern', 'Owl', 'Beacon', 'Gaze'],
    description: 'Rounded Halo frame with an Argus sensor drum. Locks on fast from long range and rains missiles.',
    threat: 1.1,
    loadout: {
      name: 'Spotter',
      parts: {
        head: 'head_argus', torso: 'torso_halo', armL: 'arm_finch', armR: 'arm_viper', shoulderL: 'sh_halo', shoulderR: 'sh_halo',
        legs: 'legs_strider', feet: 'feet_anchor', engine: 'eng_e400', power: 'pwr_cell', armor: 'arm_composite', utility: 'util_targeting',
      },
      weapons: { armL: 'er_lancet', armR: 'sn_longbow', shoulderL: 'ms_hornet', shoulderR: 'ms_hornet' },
      paint: { primary: '#3f4d5c', secondary: '#151a20', glow: '#7cf0ff' },
    },
    ai: {
      preferredRange: [90, 160], aimError: 0.03, aimSettle: 0.9, reaction: 0.5, strafe: 0.3, strafeSwitch: 2.6,
      dodgeChance: 0.4, boostUse: 0.6, retreatHealth: 0.3, heatLimit: 78, aggression: 0.15, flanker: false,
      repositionAfter: 8, meleeHunter: false, fov: 1.1,
    },
  },
  // ── Chapter III: the Red Mesa garrison ──
  rampart: {
    id: 'rampart',
    label: 'Rampart',
    callsign: ['Bulkhead', 'Keep', 'Citadel', 'Mortar'],
    description: 'Hexagonal Bastille fortress frame. Soaks damage and shells you with artillery from behind its armour.',
    threat: 1.4,
    loadout: {
      name: 'Rampart',
      parts: {
        head: 'head_bulwark', torso: 'torso_bastille', armL: 'arm_crusher', armR: 'arm_crusher', shoulderL: 'sh_heavy', shoulderR: 'sh_halo',
        legs: 'legs_pillar', feet: 'feet_anchor', engine: 'eng_reactor', power: 'pwr_fusion', armor: 'arm_reactive', utility: 'util_repair',
      },
      weapons: { armL: 'ac_hammer', armR: 'sg_thunder', shoulderL: 'ha_quake', shoulderR: 'rp_hail' },
      paint: { primary: '#8a5a32', secondary: '#2a1d16', glow: '#ffb03a' },
    },
    ai: {
      preferredRange: [35, 95], aimError: 0.06, aimSettle: 0.9, reaction: 0.7, strafe: 0.15, strafeSwitch: 4,
      dodgeChance: 0.05, boostUse: 0.2, retreatHealth: 0, heatLimit: 86, aggression: 0.5, flanker: false,
      repositionAfter: 0, meleeHunter: false, fov: 1.1,
    },
  },
  reaver: {
    id: 'reaver',
    label: 'Reaver',
    callsign: ['Butcher', 'Sickle', 'Ravage', 'Gutter'],
    description: 'Melee hunter on a Raptor frame with a plasma lance. Charges straight at you, jammer on.',
    threat: 1.2,
    loadout: {
      name: 'Reaver',
      parts: {
        head: 'head_raptor', torso: 'torso_raptor', armL: 'arm_crusher', armR: 'arm_viper', shoulderL: 'sh_s20', shoulderR: 'sh_s20',
        legs: 'legs_vanguard', feet: 'feet_talon', engine: 'eng_ion', power: 'pwr_capacitor', armor: 'arm_composite', utility: 'util_jammer',
      },
      weapons: { armL: 'ml_lance', armR: 'ac_breaker', shoulderL: 'rp_hail', shoulderR: null },
      paint: { primary: '#6e1f1a', secondary: '#1b1513', glow: '#ff6a2a' },
    },
    ai: {
      preferredRange: [4, 20], aimError: 0.065, aimSettle: 0.4, reaction: 0.3, strafe: 0.4, strafeSwitch: 2,
      dodgeChance: 0.4, boostUse: 0.95, retreatHealth: 0, heatLimit: 92, aggression: 1.0, flanker: false,
      repositionAfter: 0, meleeHunter: true, fov: 1.3,
    },
  },
  marshal: {
    id: 'marshal',
    label: 'Marshal',
    callsign: ['Varek\'s Hand', 'Sabre', 'Regent', 'Lictor'],
    description: 'Varek\'s lance commander. Halo frame with a deflector shield, ion repeater and missiles. Flanks and dodges.',
    threat: 1.4,
    loadout: {
      name: 'Marshal',
      parts: {
        head: 'head_argus', torso: 'torso_halo', armL: 'arm_viper', armR: 'arm_viper', shoulderL: 'sh_halo', shoulderR: 'sh_halo',
        legs: 'legs_vanguard', feet: 'feet_std', engine: 'eng_ion', power: 'pwr_capacitor', armor: 'arm_ablative', utility: 'util_shield',
      },
      weapons: { armL: 'er_ion', armR: 'ac_breaker', shoulderL: 'ms_hornet', shoulderR: 'lz_sunspear' },
      paint: { primary: '#d7cfbf', secondary: '#3b2a22', glow: '#ff8a1a' },
    },
    ai: {
      preferredRange: [40, 85], aimError: 0.04, aimSettle: 0.55, reaction: 0.35, strafe: 0.75, strafeSwitch: 1.8,
      dodgeChance: 0.6, boostUse: 0.75, retreatHealth: 0.25, heatLimit: 80, aggression: 0.6, flanker: true,
      repositionAfter: 7, meleeHunter: false, fov: 1.35,
    },
  },
  lancer: {
    id: 'lancer',
    label: 'Lancer',
    callsign: ['Spire', 'Glint', 'Farsight', 'Quill'],
    description: 'Long-range laser platform on a Bastille frame. Burns you from across the quarry, jammer against your missiles.',
    threat: 1.2,
    loadout: {
      name: 'Lancer',
      parts: {
        head: 'head_raptor', torso: 'torso_bastille', armL: 'arm_finch', armR: 'arm_viper', shoulderL: 'sh_light', shoulderR: 'sh_halo',
        legs: 'legs_strider', feet: 'feet_anchor', engine: 'eng_e400', power: 'pwr_fusion', armor: 'arm_composite', utility: 'util_jammer',
      },
      weapons: { armL: 'mg_chatter', armR: 'sn_longbow', shoulderL: null, shoulderR: 'lz_sunspear' },
      paint: { primary: '#a8794a', secondary: '#22201c', glow: '#ff4a4a' },
    },
    ai: {
      preferredRange: [100, 180], aimError: 0.024, aimSettle: 1.0, reaction: 0.55, strafe: 0.2, strafeSwitch: 3,
      dodgeChance: 0.3, boostUse: 0.5, retreatHealth: 0.3, heatLimit: 76, aggression: 0.1, flanker: false,
      repositionAfter: 9, meleeHunter: false, fov: 1.0,
    },
  },
  ravager: {
    id: 'ravager',
    label: 'Ravager',
    callsign: ['Wrecker', 'Gnasher', 'Hammerfall', 'Crusher'],
    description: 'Armoured Halo brawler with twin heavy cannons and heavy legs. Walks through fire to get close; jammer on.',
    threat: 1.3,
    loadout: {
      name: 'Ravager',
      parts: {
        head: 'head_bulwark', torso: 'torso_halo', armL: 'arm_crusher', armR: 'arm_crusher', shoulderL: 'sh_halo', shoulderR: 'sh_heavy',
        legs: 'legs_bastion', feet: 'feet_std', engine: 'eng_reactor', power: 'pwr_fusion', armor: 'arm_reactive', utility: 'util_jammer',
      },
      weapons: { armL: 'ac_hammer', armR: 'ml_cleaver', shoulderL: null, shoulderR: 'rp_hail' },
      paint: { primary: '#4a4f2c', secondary: '#1c1d14', glow: '#d4ff3a' },
    },
    ai: {
      preferredRange: [10, 35], aimError: 0.06, aimSettle: 0.6, reaction: 0.45, strafe: 0.3, strafeSwitch: 2.6,
      dodgeChance: 0.15, boostUse: 0.6, retreatHealth: 0, heatLimit: 90, aggression: 0.9, flanker: false,
      repositionAfter: 0, meleeHunter: false, fov: 1.2,
    },
  },
  mimic_blade: {
    id: 'mimic_blade',
    label: 'Mimic Duelist',
    callsign: ['Echo', 'Copy', 'Likeness', 'Mirror'],
    description: 'A humanoid frame printed by the Anvil from a pilot\'s pattern. Closes fast and fights with a blade.',
    threat: 1.2,
    loadout: {
      name: 'Mimic Duelist',
      parts: {
        head: 'head_mimic', torso: 'torso_mimic', armL: 'arm_mimic', armR: 'arm_mimic', shoulderL: 'sh_mimic', shoulderR: 'sh_mimic',
        legs: 'legs_mimic', feet: 'feet_mimic', engine: 'eng_ion', power: 'pwr_capacitor', armor: 'arm_light', utility: 'util_none',
      },
      weapons: { armL: 'ml_lance', armR: 'sg_thunder', shoulderL: null, shoulderR: null },
      paint: { primary: '#d9d4c8', secondary: '#25282e', glow: '#5ad0ff' },
    },
    ai: {
      preferredRange: [4, 18], aimError: 0.06, aimSettle: 0.4, reaction: 0.3, strafe: 0.6, strafeSwitch: 1.4,
      dodgeChance: 0.5, boostUse: 0.9, retreatHealth: 0, heatLimit: 90, aggression: 1.0, flanker: true,
      repositionAfter: 0, meleeHunter: true, fov: 1.4,
    },
  },
  mimic_rifle: {
    id: 'mimic_rifle',
    label: 'Mimic Rifleman',
    callsign: ['Echo', 'Copy', 'Likeness', 'Mirror'],
    description: 'A humanoid frame that copies how pilots shoot: keeps its distance, strafes, and leads its shots.',
    threat: 1.1,
    loadout: {
      name: 'Mimic Rifleman',
      parts: {
        head: 'head_mimic', torso: 'torso_mimic', armL: 'arm_mimic', armR: 'arm_mimic', shoulderL: 'sh_mimic', shoulderR: 'sh_mimic',
        legs: 'legs_mimic', feet: 'feet_mimic', engine: 'eng_ion', power: 'pwr_capacitor', armor: 'arm_composite', utility: 'util_targeting',
      },
      weapons: { armL: 'er_ion', armR: 'ac_breaker', shoulderL: null, shoulderR: null },
      paint: { primary: '#c8c3b6', secondary: '#25282e', glow: '#5ad0ff' },
    },
    ai: {
      preferredRange: [35, 75], aimError: 0.05, aimSettle: 0.55, reaction: 0.35, strafe: 0.8, strafeSwitch: 1.8,
      dodgeChance: 0.45, boostUse: 0.7, retreatHealth: 0.25, heatLimit: 85, aggression: 0.5, flanker: true,
      repositionAfter: 7, meleeHunter: false, fov: 1.4,
    },
  },
  mimic_templar: {
    id: 'mimic_templar',
    label: 'Mimic Templar',
    callsign: ['Bulwark', 'Vigil', 'Aegis', 'Bastion'],
    description: 'An armoured humanoid with a deflector: walks through fire to reach you, then cleaves.',
    threat: 1.5,
    loadout: {
      name: 'Mimic Templar',
      parts: {
        head: 'head_mimic', torso: 'torso_mimic', armL: 'arm_mimic', armR: 'arm_mimic', shoulderL: 'sh_mimic', shoulderR: 'sh_mimic',
        legs: 'legs_mimic', feet: 'feet_mimic', engine: 'eng_e400', power: 'pwr_fusion', armor: 'arm_reactive', utility: 'util_shield',
      },
      weapons: { armL: 'ml_cleaver', armR: 'sg_thunder', shoulderL: 'rp_hail', shoulderR: null },
      paint: { primary: '#b9b2a2', secondary: '#1e2024', glow: '#ffd27a' },
    },
    ai: {
      preferredRange: [6, 25], aimError: 0.06, aimSettle: 0.6, reaction: 0.45, strafe: 0.25, strafeSwitch: 3,
      dodgeChance: 0.15, boostUse: 0.5, retreatHealth: 0, heatLimit: 90, aggression: 0.9, flanker: false,
      repositionAfter: 0, meleeHunter: true, fov: 1.3,
    },
  },
  boss_goliath: {
    id: 'boss_goliath',
    label: 'GOLIATH',
    callsign: ['Goliath'],
    description: 'Foundry 7\'s rogue siege frame. Twice your height. Calls artillery barrages and stomps anything that gets close.',
    threat: 3.5,
    boss: {
      title: 'Rogue Siege Frame', scale: 1.9, structureMult: 3.2, abilities: ['barrage', 'stomp', 'charge'], reward: 'torso_goliath',
      phases: [
        { at: 0.6, add: ['siege'], tempo: 0.85, line: 'GOLIATH ANCHORS ITS SIEGE BATTERY. The shelling will walk toward you: find the gaps.' },
        { at: 0.3, add: [], tempo: 0.7, line: 'GOLIATH VENTS ITS LIMITERS. Faster now, but every charge leaves it open.' },
      ],
    },
    loadout: {
      name: 'Goliath',
      parts: {
        head: 'head_bulwark', torso: 'torso_titan', armL: 'arm_crusher', armR: 'arm_crusher', shoulderL: 'sh_heavy', shoulderR: 'sh_heavy',
        legs: 'legs_bastion', feet: 'feet_anchor', engine: 'eng_reactor', power: 'pwr_fusion', armor: 'arm_reactive', utility: 'util_coolant',
      },
      weapons: { armL: 'ac_hammer', armR: 'ac_hammer', shoulderL: 'ha_quake', shoulderR: 'rp_hail' },
      paint: { primary: '#3b3f44', secondary: '#c98a1c', glow: '#ff3a1a' },
    },
    ai: {
      preferredRange: [20, 70], aimError: 0.07, aimSettle: 0.9, reaction: 0.6, strafe: 0.1, strafeSwitch: 5,
      dodgeChance: 0, boostUse: 0.1, retreatHealth: 0, heatLimit: 88, aggression: 0.8, flanker: false,
      repositionAfter: 0, meleeHunter: false, fov: 1.4,
    },
  },
  boss_nightmare: {
    id: 'boss_nightmare',
    label: 'NIGHTMARE',
    callsign: ['Nightmare'],
    description: 'A stealth hunter that blinks across the yard and hides behind an energy shield when hurt.',
    threat: 3.5,
    boss: {
      title: 'Phantom Hunter', scale: 1.55, structureMult: 2.6, abilities: ['blink', 'shield', 'barrage'], reward: 'head_nightmare',
      phases: [
        { at: 0.65, add: ['pounce'], tempo: 0.85, line: 'NIGHTMARE STARTS HUNTING. When it marks you, leave the circle.' },
        { at: 0.35, add: ['charge'], tempo: 0.7, line: 'NIGHTMARE GOES FERAL. Read the lanes and the marks.' },
      ],
    },
    loadout: {
      name: 'Nightmare',
      parts: {
        head: 'head_cyclops', torso: 'torso_aegis', armL: 'arm_a10', armR: 'arm_a10', shoulderL: 'sh_s20', shoulderR: 'sh_s20',
        legs: 'legs_vanguard', feet: 'feet_talon', engine: 'eng_ion', power: 'pwr_capacitor', armor: 'arm_ablative', utility: 'util_shield',
      },
      weapons: { armL: 'er_ion', armR: 'sn_longbow', shoulderL: 'ms_hornet', shoulderR: null },
      paint: { primary: '#1a1d24', secondary: '#3a1f4a', glow: '#b04aff' },
    },
    ai: {
      preferredRange: [50, 110], aimError: 0.035, aimSettle: 0.6, reaction: 0.35, strafe: 0.85, strafeSwitch: 1.6,
      dodgeChance: 0.55, boostUse: 0.8, retreatHealth: 0, heatLimit: 80, aggression: 0.5, flanker: true,
      repositionAfter: 6, meleeHunter: false, fov: 1.5,
    },
  },
  boss_colossus: {
    id: 'boss_colossus',
    label: 'COLOSSUS',
    callsign: ['Colossus'],
    description: 'The Red Mesa warlord\'s war machine. Artillery storms, ground-shaking stomps and an energy shield.',
    threat: 4.5,
    boss: {
      title: 'Warlord\'s War Machine', scale: 2.2, structureMult: 4.0, abilities: ['barrage', 'stomp', 'shield', 'lockdown'], reward: 'ha_colossus',
      phases: [
        { at: 0.65, add: ['siege'], tempo: 0.85, line: 'COLOSSUS TAKES COMMAND OF THE FIELD. Its battery walks the ground now.' },
        { at: 0.35, add: ['charge'], tempo: 0.72, line: 'COLOSSUS ADVANCES IN PERSON. Dodge the charge and hit it while it recovers.' },
      ],
    },
    loadout: {
      name: 'Colossus',
      parts: {
        head: 'head_oracle', torso: 'torso_titan', armL: 'arm_crusher', armR: 'arm_crusher', shoulderL: 'sh_heavy', shoulderR: 'sh_heavy',
        legs: 'legs_bastion', feet: 'feet_anchor', engine: 'eng_reactor', power: 'pwr_fusion', armor: 'arm_reactive', utility: 'util_coolant',
      },
      weapons: { armL: 'lz_sunspear', armR: 'ac_hammer', shoulderL: 'ha_quake', shoulderR: 'ms_hornet' },
      paint: { primary: '#7a2a1a', secondary: '#1c1a18', glow: '#ffb02a' },
    },
    ai: {
      preferredRange: [25, 90], aimError: 0.05, aimSettle: 0.8, reaction: 0.5, strafe: 0.15, strafeSwitch: 4,
      dodgeChance: 0, boostUse: 0.15, retreatHealth: 0, heatLimit: 90, aggression: 0.75, flanker: false,
      repositionAfter: 0, meleeHunter: false, fov: 1.5,
    },
  },
  boss_warden: {
    id: 'boss_warden',
    label: 'ASHEN WARDEN',
    callsign: ['Ashen Warden'],
    description: 'Keeper of the Ashfall Crucible. Stomps, blinks behind you and calls down artillery. Strikes in patterns you can learn.',
    threat: 4,
    boss: {
      title: 'Keeper of the Crucible', scale: 2.0, structureMult: 3.0, abilities: ['stomp', 'blink', 'barrage'], reward: 'ml_ashbrand',
      phases: [
        { at: 0.6, add: ['pounce'], tempo: 0.85, line: 'THE WARDEN STOKES THE CRUCIBLE. It leaps on whoever it marks.' },
        { at: 0.3, add: ['lockdown'], tempo: 0.72, line: 'THE WARDEN SEALS THE CRUCIBLE. The floor burns: keep to the gaps.' },
      ],
    },
    loadout: {
      name: 'Ashen Warden',
      parts: {
        head: 'head_raptor', torso: 'torso_bastille', armL: 'arm_crusher', armR: 'arm_crusher', shoulderL: 'sh_heavy', shoulderR: 'sh_halo',
        legs: 'legs_pillar', feet: 'feet_anchor', engine: 'eng_reactor', power: 'pwr_fusion', armor: 'arm_reactive', utility: 'util_coolant',
      },
      weapons: { armL: 'ml_lance', armR: 'ac_hammer', shoulderL: 'ha_quake', shoulderR: 'rp_hail' },
      paint: { primary: '#2a2624', secondary: '#6b5a4a', glow: '#ff6a1a' },
    },
    ai: {
      preferredRange: [10, 50], aimError: 0.06, aimSettle: 0.85, reaction: 0.55, strafe: 0.3, strafeSwitch: 3,
      dodgeChance: 0.15, boostUse: 0.4, retreatHealth: 0, heatLimit: 88, aggression: 0.85, flanker: false,
      repositionAfter: 0, meleeHunter: true, fov: 1.5,
    },
  },
  boss_glacier: {
    id: 'boss_glacier',
    label: 'HOARFROST',
    callsign: ['Hoarfrost'],
    description: 'Custodian of the Frostline Reservoir. Sends ice lances racing across the floor, stomps, and shields itself.',
    threat: 4.5,
    boss: {
      title: 'Reservoir Custodian', scale: 2.1, structureMult: 3.8, abilities: ['lance', 'stomp', 'shield'], reward: 'pwr_cryo',
      phases: [
        { at: 0.5, add: ['charge'], tempo: 0.8, line: 'HOARFROST TEARS FREE OF ITS MOORINGS. It will slide at you: step aside.' },
      ],
    },
    loadout: {
      name: 'Hoarfrost',
      parts: {
        head: 'head_bulwark', torso: 'torso_bastille', armL: 'arm_crusher', armR: 'arm_crusher', shoulderL: 'sh_heavy', shoulderR: 'sh_heavy',
        legs: 'legs_pillar', feet: 'feet_anchor', engine: 'eng_reactor', power: 'pwr_fusion', armor: 'arm_reactive', utility: 'util_coolant',
      },
      weapons: { armL: 'ac_hammer', armR: 'lz_sunspear', shoulderL: 'ha_quake', shoulderR: 'ms_hornet' },
      paint: { primary: '#bcd0de', secondary: '#283846', glow: '#7fe8ff' },
    },
    ai: {
      preferredRange: [20, 70], aimError: 0.05, aimSettle: 0.8, reaction: 0.5, strafe: 0.2, strafeSwitch: 4,
      dodgeChance: 0, boostUse: 0.2, retreatHealth: 0, heatLimit: 92, aggression: 0.7, flanker: false,
      repositionAfter: 0, meleeHunter: false, fov: 1.5,
    },
  },
  boss_herald: {
    id: 'boss_herald',
    label: 'THE HERALD',
    callsign: ['The Herald'],
    description: 'The first Mimic the Anvil printed at full size. Blinks, calls lightning that tracks you, and duels with a storm blade.',
    threat: 5,
    boss: {
      title: 'The First Mimic', scale: 2.3, structureMult: 4.2, abilities: ['blink', 'lightning', 'stomp'], reward: 'ml_herald',
      phases: [
        { at: 0.6, add: ['pounce'], tempo: 0.85, line: 'THE HERALD COPIES YOUR DASH. It strikes where it marks.' },
        { at: 0.3, add: ['charge'], tempo: 0.7, line: 'THE HERALD FIGHTS LIKE A PILOT NOW. Punish it after every charge.' },
      ],
    },
    loadout: {
      name: 'The Herald',
      parts: {
        head: 'head_mimic', torso: 'torso_mimic', armL: 'arm_mimic', armR: 'arm_mimic', shoulderL: 'sh_mimic', shoulderR: 'sh_mimic',
        legs: 'legs_mimic', feet: 'feet_mimic', engine: 'eng_ion', power: 'pwr_capacitor', armor: 'arm_ablative', utility: 'util_shield',
      },
      weapons: { armL: 'ml_herald', armR: 'er_ion', shoulderL: 'ms_hornet', shoulderR: 'rp_hail' },
      paint: { primary: '#e6e0d2', secondary: '#1d2027', glow: '#8ab8ff' },
    },
    ai: {
      preferredRange: [8, 40], aimError: 0.045, aimSettle: 0.6, reaction: 0.35, strafe: 0.6, strafeSwitch: 2,
      dodgeChance: 0.35, boostUse: 0.7, retreatHealth: 0, heatLimit: 90, aggression: 0.85, flanker: true,
      repositionAfter: 0, meleeHunter: true, fov: 1.5,
    },
  },
  boss_maelstrom: {
    id: 'boss_maelstrom',
    label: 'MAELSTROM',
    callsign: ['Maelstrom'],
    description: 'A Kessler siege-diver that never surfaced. Drags you into its vortex, then bursts; barrages and shields.',
    threat: 5,
    boss: {
      title: 'The Drowned Siege-Diver', scale: 2.3, structureMult: 4.2, abilities: ['vortex', 'barrage', 'shield'], reward: 'arm_pearl',
      phases: [
        { at: 0.5, add: ['charge', 'lockdown'], tempo: 0.8, line: 'MAELSTROM FLOODS ITS BALLAST. It rams and burns the floor around you.' },
      ],
    },
    loadout: {
      name: 'Maelstrom',
      parts: {
        head: 'head_oracle', torso: 'torso_titan', armL: 'arm_crusher', armR: 'arm_crusher', shoulderL: 'sh_heavy', shoulderR: 'sh_halo',
        legs: 'legs_pillar', feet: 'feet_anchor', engine: 'eng_reactor', power: 'pwr_fusion', armor: 'arm_reactive', utility: 'util_coolant',
      },
      weapons: { armL: 'sg_thunder', armR: 'ac_hammer', shoulderL: 'rp_hail', shoulderR: 'ha_quake' },
      paint: { primary: '#2a4a48', secondary: '#141c1c', glow: '#4fe0c0' },
    },
    ai: {
      preferredRange: [15, 60], aimError: 0.05, aimSettle: 0.75, reaction: 0.45, strafe: 0.3, strafeSwitch: 3,
      dodgeChance: 0.1, boostUse: 0.35, retreatHealth: 0, heatLimit: 92, aggression: 0.8, flanker: false,
      repositionAfter: 0, meleeHunter: false, fov: 1.5,
    },
  },
  boss_anvil: {
    id: 'boss_anvil',
    label: 'THE ANVIL',
    callsign: ['The Anvil'],
    description: 'The forge-mind in a body of its own, built from the Vertex patterns. It changes how it fights as it breaks.',
    threat: 7,
    boss: {
      title: 'Forge-Mind of Harrow', scale: 2.7, structureMult: 5.2, abilities: ['barrage', 'stomp'], reward: 'torso_anvil',
      phases: [
        { at: 0.7, add: ['lightning', 'blink', 'pounce'], tempo: 0.85, line: 'THE ANVIL: PATTERN ADAPTING. LIGHTNING, BLINK AND POUNCE ONLINE.' },
        { at: 0.4, add: ['lance', 'vortex', 'shield', 'charge', 'siege', 'lockdown'], tempo: 0.7, line: 'THE ANVIL: ALL PATTERNS RELEASED. IT IS FIGHTING LIKE EVERY BOSS AT ONCE.' },
      ],
    },
    loadout: {
      name: 'The Anvil',
      parts: {
        head: 'head_vertex', torso: 'torso_apex', armL: 'arm_vertex', armR: 'arm_vertex', shoulderL: 'sh_heavy', shoulderR: 'sh_heavy',
        legs: 'legs_vertex', feet: 'feet_vertex', engine: 'eng_reactor', power: 'pwr_fusion', armor: 'arm_reactive', utility: 'util_shield',
      },
      weapons: { armL: 'lz_sunspear', armR: 'er_ion', shoulderL: 'ha_colossus', shoulderR: 'ms_hornet' },
      paint: { primary: '#1c1416', secondary: '#3a1018', glow: '#ff3d6e' },
    },
    ai: {
      preferredRange: [20, 80], aimError: 0.045, aimSettle: 0.6, reaction: 0.35, strafe: 0.45, strafeSwitch: 2.5,
      dodgeChance: 0.2, boostUse: 0.5, retreatHealth: 0, heatLimit: 92, aggression: 0.75, flanker: false,
      repositionAfter: 0, meleeHunter: false, fov: 1.6,
    },
  },
};
