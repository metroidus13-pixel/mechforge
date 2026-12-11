import type { ArchetypeId } from './archetypes';

export type ArenaId = 'industrial' | 'industrial_night' | 'mesa' | 'expedition';

export const ARENA_NAMES: Record<ArenaId, string> = {
  industrial: 'Foundry 7',
  industrial_night: 'Foundry 7 · Night shift',
  mesa: 'Red Mesa Quarry',
  expedition: 'Ashfall Foundry',
};

export type ContractModifier = 'veteran' | 'armoured' | 'covered' | 'salvage';

export const MODIFIER_INFO: Record<ContractModifier, { label: string; text: string }> = {
  veteran: { label: 'VETERAN CREWS', text: 'Enemy weapons are one upgrade level higher. Pays more.' },
  armoured: { label: 'UP-ARMOURED', text: 'Enemy frames have 25% more structure. Pays more.' },
  covered: { label: 'REPAIRS COVERED', text: 'The client pays your whole repair bill.' },
  salvage: { label: 'SALVAGE RIGHTS', text: 'Salvage chance per kill is doubled.' },
};

export interface MissionDef {
  id: string;
  name: string;
  arena: ArenaId;
  briefing: string;
  enemies: ArchetypeId[];
  reward: number;
  difficulty: number;
  /** Tactics shown behind the mission's hint button. */
  tips: string[];
  /** Set on generated bounty contracts. */
  modifier?: ContractModifier;
  contract?: boolean;
  /** Boss operation: a unique giant frame with special attacks and a rare reward. */
  boss?: boolean;
  /** Souls-like expedition run (linear level, beacons, scrap) instead of a single fight. */
  expedition?: boolean;
  /** At most this many enemies fight at once; the rest wait in reserve and arrive one at a time as enemies go down. */
  maxActive?: number;
  /** Fixed enemy weapon level (0 = Mk I) instead of the level from difficulty. */
  enemyLevel?: number;
  /** Campaign story: chapter, the handler's transmission before deploying, and the debrief after a win. */
  chapter?: string;
  story?: string;
  debrief?: string;
}

export const HANDLER = 'Handler Okafor';

/** Souls-like expedition: one long linear level with beacons, scrap and the Ashen Warden at the end. */
export const EXPEDITION: MissionDef = {
  id: 'x_ashfall', name: 'Ashfall Foundry', arena: 'expedition', difficulty: 6, reward: 12000, expedition: true, enemies: [],
  briefing: 'A long, linear descent through the Ashfall Foundry to the Crucible. Light beacons to rest and save your place. Resting repairs you, refills repair kits and banks your scrap, but every enemy returns. Die and you drop your scrap: get back to it before you fall again.',
  tips: [
    'E rests at a beacon (not with enemies close). H uses a repair kit; you get 3, refilled when you rest or respawn.',
    'Scrap you carry is banked as credits when you rest. If you die, it stays where you fell.',
    'Enemies only notice you up close and give up if you run far enough. Pull them one at a time.',
    'In the Furnace Halls, look for a gate on the west wall: opening it is a shortcut back to the Gatehouse.',
    'The Ashen Warden stomps when you are close and blinks to your side. Back off when the ring appears, punish after.',
  ],
};


export const MISSIONS: MissionDef[] = [
  {
    id: 'm_proving', name: 'Proving Grounds', arena: 'industrial', difficulty: 1, reward: 2500,
    chapter: 'I · FOUNDRY FIRE',
    story: 'Pilot, this is Handler Okafor. The warlord Varek has seized Foundry 7 and is turning its factories into a mech army. We start small: one of his scouts is mapping our approach. Take it down and get a feel for your frame.',
    debrief: 'Clean work. Varek\'s people now know we are here. Expect heavier resistance.',
    briefing: 'A lone scout has slipped into Foundry 7. Run it down and calibrate your weapons.',
    enemies: ['scout'],
    tips: [
      'The scout is fast but lightly armoured. Hitscan and fast rounds (machine gun, autocannon) beat slow missiles here.',
      'Press Tab to lock your target, then lead it slightly: it strafes a lot, so short bursts land better than holding fire.',
      'Do not chase it at full boost. Hold the middle of the yard and let it come to you, it wants to fight at 35 to 70 m.',
      'Watch your heat bar. Overheating leaves you unable to fire while it circles you.',
    ],
  },
  {
    id: 'm_close', name: 'Close Quarters', arena: 'industrial', difficulty: 2, reward: 4000,
    chapter: 'I · FOUNDRY FIRE',
    story: 'Varek sent a brawler into the loading yards to scare off the workers. It is built to fight up close. Don\'t give it the chance.',
    debrief: 'The yards are clear and the workers are back on the line. They\'ve started passing us salvage. Spend it wisely.',
    briefing: 'A brawler-class frame is tearing through the loading yards. Do not let it get close.',
    enemies: ['brawler'],
    tips: [
      'The brawler hits hardest inside 20 m with its shotgun and blade. Keep it at range and you win.',
      'Backpedal while firing and boost (Shift) sideways when it charges, never straight back into a wall.',
      'Use the containers as a wall between you: it has to path around them, giving you free shots.',
      'Burst damage (cannons, missiles) is best. Fit heavier armour if it keeps catching you.',
    ],
  },
  {
    id: 'm_overwatch', name: 'Overwatch', arena: 'industrial', difficulty: 3, reward: 6500,
    chapter: 'I · FOUNDRY FIRE',
    story: 'Varek put a sniper on the high ground with a scout spotting for it. As long as they are up there, nothing moves in Foundry 7.',
    debrief: 'The high ground is ours. We intercepted orders from a \'commander\' moving in from the east.',
    briefing: 'A sniper holds the high ground while a scout spots for it. Break the pair.',
    enemies: ['sniper', 'scout'],
    tips: [
      'Kill the scout first. It spots for the sniper, and it is the one that will chase you into the open.',
      'The sniper wants 110 m or more. Stay behind cover between its shots, then close the distance fast with boost or jump jets.',
      'Once you are within 40 m the sniper struggles to track you. Strafe while you shoot.',
      'A head part with long sensor range and missiles with lock-on make the long-range duel much easier.',
    ],
  },
  {
    id: 'm_spearhead', name: 'Spearhead', arena: 'industrial', difficulty: 4, reward: 9000,
    chapter: 'I · FOUNDRY FIRE',
    story: 'Varek\'s tactical commander is leading a strike team toward our depot. Stop it here and we keep our supply line.',
    debrief: 'The commander\'s frame is scrap. Its logs mention something called GOLIATH sleeping under the main hall.',
    briefing: 'A tactical commander leads a brawler escort. Expect flanking and pressure.',
    enemies: ['tactical', 'brawler'],
    tips: [
      'Two enemies will try to split your attention. Pick one with Tab and focus it down, do not spread damage.',
      'The tactical commander flanks and dashes. Keep your back to a wall so nothing gets behind you.',
      'Taking out the brawler first stops the close-range pressure. Then you can duel the commander at range.',
      'This is a good time to spend credits: weapon upgrades in the garage add real damage and cut heat.',
    ],
  },
  {
    id: 'm_siege', name: 'Siege Breaker', arena: 'industrial', difficulty: 5, reward: 14000,
    chapter: 'I · FOUNDRY FIRE',
    story: 'Varek is getting desperate. A heavy siege frame is shelling the foundry walls. Break the siege before the walls fall.',
    debrief: 'The siege is broken, but the ground is shaking. Something huge is waking up in the main hall.',
    briefing: 'A heavy siege frame with tactical support is shelling the foundry. Survive and destroy them.',
    enemies: ['heavy', 'tactical', 'scout'],
    tips: [
      'The heavy is slow but its artillery and laser hurt. Never stand still in the open: keep strafing.',
      'Kill the scout first, then the tactical frame, and leave the slow heavy for last.',
      'Fight the heavy up close and from the side. It turns slowly and its best weapons want 45 to 110 m.',
      'Bring your best build: top armour, a cooling mod and upgraded weapons. Use cover to vent heat between fights.',
    ],
  },  {
    id: 'm_goliath', name: 'BOSS: Goliath', arena: 'industrial', difficulty: 6, reward: 22000, boss: true,
    chapter: 'I · FOUNDRY FIRE',
    story: 'That is GOLIATH: Varek\'s prototype siege frame, built in this very foundry. Watch for artillery markers and stay out of stomping range. Bring it down and Foundry 7 is ours.',
    debrief: 'GOLIATH is down and Foundry 7 is free. Our engineers pulled its core out intact, and it\'s yours. Varek fled into the night, but he left hunters behind.',
    briefing: 'Varek\'s siege frame GOLIATH has woken inside the main foundry hall. It is twice your height and three times your armour.',
    enemies: ['boss_goliath'],
    tips: [
      'Red circles on the ground are incoming artillery. Keep moving and step out of them before they fill up.',
      'Do not stand next to it: when the orange ring appears it is about to stomp. Boost away immediately.',
      'Missiles with Tab lock are great here: fire them while you circle and dodge.',
      'Fight at 30 to 60 m, circling it. It turns slowly, so you get free shots on its side.',
    ],
  },

  {
    id: 'm_nightshift', name: 'Night Shift', arena: 'industrial_night', difficulty: 5, reward: 15500,
    chapter: 'II · NIGHT SHIFT',
    story: 'Night has fallen on the foundry and Varek\'s raiders came with it: new frames we haven\'t seen before. Two Raiders on arrowhead chassis and a Spotter with a sensor drum. The floodlights are your best friend tonight.',
    debrief: 'The raiders are gone, but the night crews keep reporting a shadow moving between the containers. Something is still out there.',
    briefing: 'Two Raiders and a Spotter are hitting Foundry 7 under cover of darkness. The Raiders carry missile jammers.',
    enemies: ['spotter', 'raider', 'raider'],
    tips: [
      'The two Raiders rush in together with shotguns and blades. Back into a corner of a container yard so they cannot both flank you.',
      'Raiders carry missile jammers: some of your missiles will lose lock. Guns and energy weapons work better on them.',
      'The Spotter hangs back and fires missile volleys. Break its line of sight behind containers, then close in.',
      'In the dark, watch for muzzle flashes and the enemy markers on your HUD rather than the frames themselves.',
    ],
  },  {
    id: 'm_nightmare', name: 'BOSS: Nightmare', arena: 'industrial_night', difficulty: 7, reward: 28000, boss: true,
    chapter: 'II · NIGHT SHIFT',
    story: 'We have it on sensors: NIGHTMARE, a stealth hunter Varek kept as his bodyguard. It blinks across the yard and shields itself when hurt. Keep it locked and be patient.',
    debrief: 'NIGHTMARE won\'t hunt anyone again. Its sensor eye is the best I\'ve ever seen. Varek has retreated to his stronghold at the Red Mesa quarry.',
    briefing: 'Something is hunting the night crews. Fast, cloaked in shadow, and it blinks across the yard. Codename NIGHTMARE.',
    enemies: ['boss_nightmare'],
    tips: [
      'The Nightmare dashes sideways in a flash every few seconds. Keep it locked with Tab so missiles and your aim follow it.',
      'When its blue shield is up it takes only a quarter damage. Take cover and cool down until the shield drops.',
      'It also calls barrages: watch for red circles even in the dark.',
      'A high-accuracy head and fast weapons (machine guns, energy rifles) work best against it.',
    ],
  },

  {
    id: 'm_quarry', name: 'Quarry Run', arena: 'mesa', difficulty: 6, reward: 18500,
    chapter: 'III · RED MESA',
    story: 'This is Varek\'s home ground: open sand and rock pillars as tall as towers. His garrison fields frames built at the Red Mesa: a hexagonal Rampart fortress and a Reaver with a plasma lance. Use the rock.',
    debrief: 'We\'re through the gate. Varek\'s command lance is waiting further in.',
    briefing: 'A Rampart fortress frame and a Reaver melee hunter hold the Red Mesa quarry. Open ground, tall rock: pick your fights carefully.',
    enemies: ['rampart', 'reaver'],
    tips: [
      'The Reaver charges with a plasma lance and jams missiles. Sidestep its lunge and punish it with guns while it recovers.',
      'Use a mesa pillar to circle the Reaver, firing while it has to run around the rock.',
      'The Rampart repairs itself when it is not taking damage. Once you commit to it, keep the pressure on.',
      'The Rampart shells you across open ground. Move between pillars and fight it at medium range from the side.',
    ],
  },
  {
    id: 'm_crown', name: 'Iron Crown', arena: 'mesa', difficulty: 7, reward: 26000,
    chapter: 'III · RED MESA',
    story: 'Varek\'s elite command lance: a Marshal with a deflector shield, a Lancer laser platform and a Ravager brawler. Break them and he has nothing left to hide behind but his war machine.',
    debrief: 'His lance is broken. Varek has only one thing left: COLOSSUS.',
    briefing: 'The warlord\'s command lance: a Marshal and a Lancer engage first, and the Ravager joins when one of them falls. Break them and the quarry is yours.',
    enemies: ['marshal', 'lancer', 'ravager'],
    maxActive: 2, enemyLevel: 1,
    tips: [
      'This is the hardest fight. Bring a fully upgraded build and check your heat and energy before deploying.',
      'The Lancer burns you from across the quarry and jams missiles. Close on it first using the rock pillars as cover.',
      'The Ravager waits in reserve and arrives when you down one frame. Take a breath and cool your weapons before finishing the second.',
      'The Marshal\'s shield soaks damage while it has energy. Keep firing steadily to drain it, and keep it in front of you with Tab lock.',
    ],
  },  {
    id: 'm_colossus', name: 'BOSS: Colossus', arena: 'mesa', difficulty: 8, reward: 40000, boss: true,
    chapter: 'III · RED MESA',
    story: 'This is it, pilot. COLOSSUS is the biggest frame ever built at the Red Mesa, and Varek is at the controls. Everything you\'ve learned comes down to this.',
    debrief: 'COLOSSUS has fallen, and Varek with it. Foundry 7 and the Red Mesa are free. Well fought, pilot. The bounty board still has work if you want it.',
    briefing: 'Varek\'s war machine COLOSSUS walks out to meet you. End this, and the Red Mesa is free.',
    enemies: ['boss_colossus'],
    tips: [
      'The final fight. It has every trick: artillery barrages, a stomp, and two shield phases at 60% and 30%.',
      'Use the rock pillars to block its line of fire, then step out and strike while it reloads.',
      'Never fight it in the open: its barrage covers a wide area. Duck behind pillars and strike when it reloads.',
      'Bring your best build. The Goliath Core and the Nightmare Eye from earlier bosses help a lot here.',
    ],
  },

];
