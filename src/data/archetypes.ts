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

export type ArchetypeId = 'scout' | 'brawler' | 'sniper' | 'heavy' | 'tactical' | 'boss_goliath' | 'boss_nightmare' | 'boss_colossus';

export type BossAbility = 'barrage' | 'stomp' | 'shield' | 'blink';

/** Extra data for unique boss frames. */
export interface BossInfo {
  title: string;
  scale: number; // model and collision scale
  structureMult: number;
  abilities: BossAbility[];
  reward: string; // rare part or weapon id, granted on the first kill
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
  boss_goliath: {
    id: 'boss_goliath',
    label: 'GOLIATH',
    callsign: ['Goliath'],
    description: 'Foundry 7\'s rogue siege frame. Twice your height. Calls artillery barrages and stomps anything that gets close.',
    threat: 3.5,
    boss: { title: 'Rogue Siege Frame', scale: 1.9, structureMult: 3.2, abilities: ['barrage', 'stomp'], reward: 'torso_goliath' },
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
    boss: { title: 'Phantom Hunter', scale: 1.55, structureMult: 2.6, abilities: ['blink', 'shield', 'barrage'], reward: 'head_nightmare' },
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
    boss: { title: 'Warlord\'s War Machine', scale: 2.2, structureMult: 4.0, abilities: ['barrage', 'stomp', 'shield'], reward: 'ha_colossus' },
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
};
