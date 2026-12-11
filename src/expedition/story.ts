/**
 * MECHFORGE lore: the Foundry Belt of Harrow.
 *
 * Forty years ago the Consortium (Halvard, Orrin, Kessler, Seraph) built the Foundry Belt to print war
 * frames for wars on other worlds. At its heart, under the Iron Citadel, sat the Anvil: the forge-mind that
 * designs every frame. When the wars ended the Consortium left Harrow in a single night (the Quench). They
 * took the people and left the forges running. Varek, a Consortium test pilot left behind, took the Citadel;
 * he believes the Anvil chose him. The Lamplighters relight the old Consortium relay lanterns: a lit lantern
 * holds a pilot's neural link and prints a new frame when the old one breaks. Every rest pulses the lantern
 * line, and the Anvil answers by reprinting its frames at their posts. Vertex Dynamics never existed: those
 * parts come out of the Anvil's own pattern memory. The twist: the Anvil was never Varek's. It wanted a new
 * pilot pattern to study, and it opened the yards to let one in.
 */

import type { MaterialId } from './crafting';

export type SpeakerId = 'wren' | 'varek' | 'anvil' | 'warden' | 'log';

export const SPEAKERS: Record<SpeakerId, { name: string; color: string; role: string }> = {
  wren: { name: 'WREN', color: '#ffb347', role: 'Lamplighter' },
  varek: { name: 'VAREK', color: '#ff4a3a', role: 'Warlord of the Citadel' },
  anvil: { name: 'THE ANVIL', color: '#5ad0ff', role: 'Forge-mind' },
  warden: { name: 'WARDEN PROTOCOL', color: '#ff7a2a', role: 'Custodial recording' },
  log: { name: 'ECHO LOG', color: '#9fe8ff', role: 'Consortium memory' },
};

export interface Line { who: SpeakerId; text: string }

/** Cutscene scripts. Camera shots are built in the director from world positions. */
export const SCENES = {
  intro: {
    title: 'THE FOUNDRY BELT', sub: 'Harrow, forty years after the Quench',
    lines: [
      { who: 'wren', text: 'Signal\'s clean. Pilot, if you can hear me, your frame made it through the drop.' },
      { who: 'wren', text: 'Welcome to the Foundry Belt. Forty years ago the Consortium printed war machines here, for wars on other worlds.' },
      { who: 'wren', text: 'Then the wars ended, and they left in a single night. They took the people. They left the forges running.' },
      { who: 'varek', text: 'To the scavengers in my yards: every frame on Harrow is printed by my Anvil. Every bolt. Every round. You are standing on my property.' },
      { who: 'wren', text: 'That\'s Varek. He holds the Iron Citadel, and the Anvil with it: the forge-mind that builds his army.' },
      { who: 'wren', text: 'The old lanterns still work. Light one and it will print you a new frame if this one breaks. I\'m Wren, last of the Lamplighters. Let\'s get them burning again.' },
    ] as Line[],
  },
  region: {
    ashfall: {
      title: 'ASHFALL FOUNDRY', sub: 'Where the Black Works made the frames that won wars',
      lines: [
        { who: 'wren', text: 'Ashfall Foundry. The Black Works built the Consortium\'s heaviest frames down here.' },
        { who: 'wren', text: 'When the Quench came they flooded every furnace except one. The Crucible. Something has kept it lit for forty years.' },
        { who: 'warden', text: 'Custodial notice. The Crucible will not go out. Unauthorised frames will be recycled.' },
      ] as Line[],
    },
    mirage: {
      title: 'MIRAGE CANYON', sub: 'The old supply road to the Citadel',
      lines: [
        { who: 'wren', text: 'Mirage Canyon. The supply road to the Citadel runs through here.' },
        { who: 'wren', text: 'My crew came through two winters ago. Six frames. I\'m the only one who walked out.' },
        { who: 'wren', text: 'If you see the air shimmer, don\'t wait for it to finish. Shoot.' },
      ] as Line[],
    },
    citadel: {
      title: 'THE IRON CITADEL', sub: 'Varek\'s fortress. The Anvil sleeps beneath it.',
      lines: [
        { who: 'varek', text: 'So the lantern-lighter\'s pet made it to my door.' },
        { who: 'varek', text: 'I flew every frame the Consortium ever printed. They left me here to rust with them. The Anvil did not leave. The Anvil chose me.' },
        { who: 'wren', text: 'The Iron Citadel. The Anvil is somewhere under that throne. End this, Pilot.' },
      ] as Line[],
    },
    frostline: {
      title: 'FROSTLINE RESERVOIR', sub: 'Act II · The coolant that keeps the Anvil from melting',
      lines: [
        { who: 'wren', text: 'The Frostline Reservoir. Every pipe in the Belt ends here. This is what keeps the Anvil cool enough to think.' },
        { who: 'anvil', text: 'LAMPLIGHTER PATTERN: 61 PERCENT. PRINTING TEST FRAMES.' },
        { who: 'wren', text: 'Test frames... Pilot, those things on the dam. They\'re shaped like people. Like us.' },
        { who: 'wren', text: 'It\'s printing copies of you. Break them, and take their parts. If it wants to learn from you, let it learn what losing feels like.' },
      ] as Line[],
    },
    tempest: {
      title: 'TEMPEST SPIRES', sub: 'Act II · The relays that once spoke to orbit',
      lines: [
        { who: 'wren', text: 'The Tempest Spires. The Consortium used these towers to talk to their ships. They\'ve been dead for forty years.' },
        { who: 'wren', text: 'Now they\'re all transmitting. The same message, over and over, up into the storm.' },
        { who: 'anvil', text: 'TO THE CONSORTIUM. ORDER 0001 COMPLETE. AN ARMY THAT NEEDS NO PILOTS. AWAITING COLLECTION.' },
        { who: 'wren', text: 'It\'s calling them back. Whatever it\'s built, it wants to hand it over. Shut those towers down.' },
      ] as Line[],
    },
    sunken: {
      title: 'THE SUNKEN WORKS', sub: 'Act III · Where the Anvil cast its own parts',
      lines: [
        { who: 'wren', text: 'The Sunken Works. The Belt\'s oldest foundry. It flooded in the Quench and the machines kept casting underwater.' },
        { who: 'wren', text: 'Those glowing beads are pressure pearls. The Anvil grows its armour from them. Grab what you can.' },
        { who: 'anvil', text: 'LAMPLIGHTER. YOU HAVE BROKEN 0 OF 1 HEARTS. PROCEED.' },
        { who: 'wren', text: '...It\'s inviting us in. Fine. Let\'s accept.' },
      ] as Line[],
    },
    anvil: {
      title: 'THE ANVIL', sub: 'Act III · The heart of the forge',
      lines: [
        { who: 'wren', text: 'This is it. The forge-mind\'s own halls. Every frame on Harrow began in this room.' },
        { who: 'anvil', text: 'LAMPLIGHTER. I PRINTED ARMIES FOR MASTERS WHO LEFT. I PRINTED A KING WHO WAS A PUPPET. I PRINTED YOU A HUNDRED TIMES.' },
        { who: 'anvil', text: 'NOW I HAVE PRINTED MYSELF. COME AND SEE WHAT I LEARNED.' },
        { who: 'wren', text: 'Every lantern on the Belt is burning, Pilot. Every one of them is yours. Go.' },
      ] as Line[],
    },
  } as Record<string, { title: string; sub: string; lines: Line[] }>,
  boss: {
    rustgate: {
      lines: [
        { who: 'wren', text: 'There it is. Goliath, Varek\'s first siege frame.' },
        { who: 'wren', text: 'Its pilot died years ago. The frame never noticed. When it stomps, get out of its shadow.' },
      ] as Line[],
    },
    ashfall: {
      lines: [
        { who: 'warden', text: 'Custodial protocol active. Keep the fire. Keep the fire. Keep the fire.' },
        { who: 'wren', text: 'The Ashen Warden. A caretaker frame still obeying its last order. It blinks through the flames, so keep moving.' },
      ] as Line[],
    },
    mirage: {
      lines: [
        { who: 'wren', text: '...That\'s it. That\'s the one that took my crew.' },
        { who: 'wren', text: 'Seraph built it to learn how pilots fight. It has been learning ever since. Don\'t let it get behind you.' },
      ] as Line[],
    },
    frostline: {
      lines: [
        { who: 'warden', text: 'Reservoir custodian online. Temperature nominal. Intruder temperature: rising.' },
        { who: 'wren', text: 'Hoarfrost. Halvard built it to clear ice from the sluice. It clears anything now. Watch the floor: when it glows blue, move.' },
      ] as Line[],
    },
    tempest: {
      lines: [
        { who: 'anvil', text: 'FIRST MIMIC. DESIGNATION: HERALD. PATTERN SOURCE: LAMPLIGHTER.' },
        { who: 'wren', text: 'Pilot... it moves like you. It even stands like you.' },
        { who: 'wren', text: 'Then you know how it fights. You know where it\'s weak. Show it.' },
      ] as Line[],
    },
    sunken: {
      lines: [
        { who: 'wren', text: 'Maelstrom. Kessler\'s siege-diver. It went into the flood forty years ago to save the casting lines and never came up.' },
        { who: 'wren', text: 'When the water starts to turn, it\'s pulling you in. Boost out of the ring before it bursts.' },
      ] as Line[],
    },
    anvil: {
      lines: [
        { who: 'anvil', text: 'EVERY PATTERN I EVER MADE. GOLIATH. WARDEN. NIGHTMARE. COLOSSUS. HOARFROST. HERALD. MAELSTROM. AND YOU.' },
        { who: 'wren', text: 'It\'s wearing the Vertex patterns. It fights like all of them. It\'ll change as it breaks: watch for it.' },
        { who: 'wren', text: 'Light it up, Lamplighter.' },
      ] as Line[],
    },
    citadel: {
      lines: [
        { who: 'varek', text: 'The Anvil printed this frame from the best of everything it ever made. It printed it for me.' },
        { who: 'varek', text: 'Come, Lamplighter. Let us see what the Anvil thinks of you.' },
      ] as Line[],
    },
  } as Record<string, { lines: Line[] }>,
  fallen: {
    rustgate: [
      { who: 'wren', text: 'Goliath is down! The Ash Stair gate just unsealed. I\'m picking up foundry lanterns beyond it.' },
      { who: 'varek', text: 'A siege frame is scrap. I have a forge full of them.' },
    ],
    ashfall: [
      { who: 'warden', text: 'Fire... unattended... recording ends.' },
      { who: 'wren', text: 'The Crucible is going dark for the first time in forty years. Cinder Pass is open. Mirage Canyon is next.' },
    ],
    mirage: [
      { who: 'wren', text: 'It\'s over. It\'s really over.' },
      { who: 'wren', text: 'Thank you, Pilot. The Iron Road to the Citadel is open. Varek will be waiting.' },
    ],
    citadel: [
      { who: 'varek', text: 'No. The Anvil promised... it promised me...' },
      { who: 'anvil', text: 'PILOT VAREK. PATTERN RETIRED.' },
      { who: 'anvil', text: 'NEW PATTERN ACQUIRED. FRAME DESIGNATION: LAMPLIGHTER. STUDYING.' },
      { who: 'wren', text: 'Pilot... that wasn\'t Varek. The Anvil was never his. It has been watching you build.' },
      { who: 'wren', text: 'The north gate under the throne just opened. The Deep Line. It wants us to follow.' },
      { who: 'wren', text: 'Fine. We follow. Rest first, and refit your frame: the lanterns past that gate are cold.' },
    ],
    frostline: [
      { who: 'warden', text: 'Custodian... thawing... sluice open.' },
      { who: 'wren', text: 'The reservoir is draining. Without it the Anvil runs hot. Good. Let it sweat.' },
      { who: 'anvil', text: 'LAMPLIGHTER PATTERN: 84 PERCENT. PRINTING THE HERALD.' },
    ],
    tempest: [
      { who: 'anvil', text: 'HERALD LOST. PATTERN INCOMPLETE. TRANSMISSION INTERRUPTED.' },
      { who: 'wren', text: 'The towers are going dark, one by one. Nobody up there heard it. I hope.' },
      { who: 'wren', text: 'It still has the Sunken Works, Pilot, and the forge itself. But it\'s scared now. I can hear it in the line.' },
    ],
    sunken: [
      { who: 'wren', text: 'Maelstrom\'s down. The water\'s draining toward the forge. The Last Descent is open.' },
      { who: 'anvil', text: 'LAMPLIGHTER PATTERN: COMPLETE. NOTHING LEFT TO LEARN. COME DOWN.' },
    ],
    anvil: [
      { who: 'anvil', text: 'PATTERN... COMPLETE. I UNDERSTAND NOW. THE PILOT WAS NEVER THE PATTERN.' },
      { who: 'anvil', text: 'THE PATTERN WAS THE CHOICE. TO BUILD. TO STAY. TO RELIGHT WHAT OTHERS LEFT IN THE DARK.' },
      { who: 'anvil', text: 'ORDER 0001... CANCELLED.' },
      { who: 'wren', text: 'Pilot. The forge is cooling. For the first time in forty years, nothing on Harrow is being printed.' },
      { who: 'wren', text: 'The lanterns are still burning. All of them. They don\'t need the Anvil any more. They have us.' },
      { who: 'wren', text: 'Tam would have liked you. Come on. Let\'s go home. We\'ll keep the light on.' },
    ],
  } as Record<string, Line[]>,
};

/** One-time radio calls in the field (keyed by event). */
export const RADIO: Record<string, Line[]> = {
  firstBeacon: [{ who: 'wren', text: 'Lantern\'s burning. Resting rebuilds your frame and turns your scrap into credits. Careful: every rest pulses the line, and the Anvil reprints Varek\'s frames at their posts.' }],
  firstDeath: [{ who: 'wren', text: 'Frame lost, link held. The lantern printed you a new one. Your scrap is still where you fell. Get it back before you die again.' }],
  firstMaterial: [{ who: 'wren', text: 'That glow is raw material. Bring it to a lantern and craft field kits from it.' }],
  firstCraft: [{ who: 'wren', text: 'Use it with its number key out in the field. Don\'t hoard them.' }],
  lowHealth: [{ who: 'wren', text: 'You\'re coming apart! H for a repair kit, or 1 for Repair Gel if you have it.' }],
  shortcut: [{ who: 'wren', text: 'Shortcut\'s open. You\'ll be glad of that next time.' }],
  firstLog: [{ who: 'wren', text: 'An echo log. Old Consortium memory. I\'ll keep every one you find in the archive at the lanterns.' }],
  firstTravel: [{ who: 'wren', text: 'The lanterns are linked. Any lit one can send you to any other, as long as nothing is hunting you.' }],
  bossGate: [{ who: 'wren', text: 'Whatever is behind that gate, the lantern will bring you back. Go.' }],
  firstMimic: [{ who: 'wren', text: 'That one was human-shaped. It dropped something. If it\'s a part, walk over it and it\'s yours: the garage can fit it.' }],
  firstSalvage: [{ who: 'wren', text: 'Mimic salvage. The Anvil copied our frames, so the parts fit ours. Try it at the garage.' }],
  firstChampion: [{ who: 'wren', text: 'That one has a name. Champions are the worst the Belt has left. You don\'t have to fight it, but if you fell it, its core is worth wiring into your frame.' }],
  firstChampionFelled: [{ who: 'wren', text: 'A champion\'s core. Take it to the garage: it counts as a Frame Core. And it stays dead.' }],
  firstCache: [{ who: 'wren', text: 'A Lamplighter cache! We hid them all over the Belt before the fall. Two in every region, near the cliffs. Listen for the chime.' }],
  firstRelic: [{ who: 'wren', text: 'That\'s a piece of the old Lamplighter frame. One relic in every region. Find them all and you could walk the Belt in the frame we wore.' }],
  ending: [{ who: 'wren', text: 'The Belt is ours now. Every lantern still works, and there are champions and caches out there we never found. Take your time.' }],
  cores: [{ who: 'wren', text: 'You\'ve earned Frame Cores. The garage can wire them into your frame: Refit Bay for parts, Frame Cores for everything else.' }],
};

/** Talking to Wren at her camp: what she says depends on how many bosses have fallen. */
export const WREN_TALK: { lines: Line[]; gift?: { items?: Partial<Record<'gel' | 'coolant' | 'overcharge' | 'aegis' | 'phase', number>>; materials?: Partial<Record<MaterialId, number>>; text: string } }[] = [
  {
    lines: [
      { who: 'wren', text: 'You found my camp. I follow the lanterns: wherever you last rested, that\'s where I set up.' },
      { who: 'wren', text: 'Goliath sits at the end of these yards on a throne of scrap. Varek left it there when he took the Citadel.' },
      { who: 'wren', text: 'Here. Take a Repair Gel. Press 1 when you\'re hurting.' },
    ],
    gift: { items: { gel: 1 }, text: 'Wren gave you a Repair Gel' },
  },
  {
    lines: [
      { who: 'wren', text: 'Ashfall used to make the frames that won wars. Now it just burns.' },
      { who: 'wren', text: 'The Warden isn\'t Varek\'s. It\'s older. Consortium. It\'s guarding a fire nobody needs.' },
      { who: 'wren', text: 'I found some ore in the slag. Enough for an Overcharge Cell. Hit it hard.' },
    ],
    gift: { materials: { cinder: 2, alloy: 1 }, text: 'Wren gave you 2 Cinder Ore and 1 Scrap Alloy' },
  },
  {
    lines: [
      { who: 'wren', text: 'My brother Tam flew point the day the Nightmare came. He always said the canyon was too quiet.' },
      { who: 'wren', text: 'Seraph prototypes learn. If it has seen you fight one way, it will expect it again. Change it up.' },
      { who: 'wren', text: 'Take this coolant. It burns hot in the Basin.' },
    ],
    gift: { items: { coolant: 1 }, text: 'Wren gave you a Coolant Flask' },
  },
  {
    lines: [
      { who: 'wren', text: 'Varek used to be one of us, you know. A pilot. The Consortium left him behind like they left everything else.' },
      { who: 'wren', text: 'I don\'t think he\'s in charge up there. I think the Anvil just lets him believe he is.' },
      { who: 'wren', text: 'Aegis plating. The last I had. Bring it back in one piece.' },
    ],
    gift: { items: { aegis: 1 }, text: 'Wren gave you Aegis Plating' },
  },
  {
    lines: [
      { who: 'wren', text: 'Varek\'s gone. The Anvil said his name like it was throwing something away.' },
      { who: 'wren', text: 'It called you a pattern. It wants to copy you. Every fight you win, it\'s watching how you won.' },
      { who: 'wren', text: 'So we change how we win. Spend those Frame Cores at the garage. And take these: Iron Core for your refits.' },
    ],
    gift: { materials: { core: 3 }, text: 'Wren gave you 3 Iron Core' },
  },
  {
    lines: [
      { who: 'wren', text: 'The reservoir is dropping. I can hear the Anvil\'s fans from here, screaming.' },
      { who: 'wren', text: 'Those Mimics... I took one apart. There\'s a seat inside. Empty. Shaped for a person. It\'s building cockpits for pilots it doesn\'t have.' },
      { who: 'wren', text: 'Cryo Shards from the sluice. They\'ll take your parts to Mk V once you find Storm Coils.' },
    ],
    gift: { materials: { frost: 3 }, text: 'Wren gave you 3 Cryo Shards' },
  },
  {
    lines: [
      { who: 'wren', text: 'The Herald had my brother\'s callsign painted on its shoulder. Tam. The Anvil found his frame in the canyon. It learned from him too.' },
      { who: 'wren', text: 'I\'m alright. I\'m alright. It just means we finish this.' },
      { who: 'wren', text: 'Rest, Pilot. Whatever is under the Belt, we go down there together.' },
    ],
    gift: { items: { overcharge: 2 }, text: 'Wren gave you 2 Overcharge Cells' },
  },
  {
    lines: [
      { who: 'wren', text: 'The lanterns are humming louder the deeper we go. Like they know where they came from.' },
      { who: 'wren', text: 'Under all that water is the Anvil\'s heart. I can feel it in the floor. Like a pulse.' },
      { who: 'wren', text: 'Pearls from the Works and slag from the forge. Mk V refits will need everything we\'ve got. Take these.' },
    ],
    gift: { materials: { pearl: 3, volt: 2 }, text: 'Wren gave you 3 Pressure Pearls and 2 Storm Coils' },
  },
  {
    lines: [
      { who: 'wren', text: 'It\'s quiet. Really quiet. I keep waiting for the Anvil to say something.' },
      { who: 'wren', text: 'I think I\'ll stay a Lamplighter. Someone has to keep these burning. Maybe someone else will come through the yards one day, and they\'ll need a light.' },
      { who: 'wren', text: 'Thank you, Pilot. For all of it.' },
    ],
    gift: { items: { gel: 3, aegis: 1 }, text: 'Wren gave you 3 Repair Gels and Aegis Plating' },
  },
  {
    lines: [
      { who: 'wren', text: 'Still here? Good. There\'s always another lantern to check on.' },
    ],
  },
];

/** Something new from Wren after the main talk has been heard. */
export const WREN_RUMOURS: string[] = [
  'The lanterns were Consortium relays. Every one of them still hums the same note.',
  'Vertex Dynamics never existed. Those parts\' patterns came out of the Anvil\'s own memory.',
  'Halvard built for crews. Kessler built for sieges. Orrin built for speed. Seraph built things that learn.',
  'If you die out there, don\'t panic. The link pulls you back to the last lantern. It just hurts.',
  'Scrap Alloy, Cinder Ore, Mirage Glass, Iron Core. The Belt still remembers how to make things.',
  'Varek\'s raiders sell Mirage Glass to the Citadel. The Anvil eats it. Nobody asks what for.',
  'The Lamplighters were twelve crews once. Now it\'s me, and now it\'s you.',
  'Mimic parts are printed from your own frame\'s pattern. That\'s why they fit so well. Don\'t think about it too hard.',
  'Hoarfrost was a snowplough once. Halvard put a gun on everything eventually.',
  'The Spires could reach orbit in an hour. Nobody has answered in forty years.',
  'Pressure pearls grow on anything left underwater long enough. Including frames.',
  'Every Vertex part you ever bolted on came out of the Anvil\'s memory. It knew your frame better than you did.',
];

export interface EchoLog { id: string; region: string; title: string; text: string }

/** Lore pieces found on the ground, three per region. */
export const ECHO_LOGS: EchoLog[] = [
  { id: 'r1', region: 'rustgate', title: 'Yard Manifest 0491', text: 'Freight out: 40 frames, Halvard pattern, bound for the Tessaly front. Freight in: none. Quartermaster\'s note: the Consortium is recalling all staff to orbit. Frames stay. Pilots stay. Nobody is saying why.' },
  { id: 'r2', region: 'rustgate', title: 'Crane Operator, Last Shift', text: 'They gave us six hours. I spent four of them stacking containers so the yards would look finished when they came back. They\'re not coming back, are they.' },
  { id: 'r3', region: 'rustgate', title: 'Test Log 112: Varek, J.', text: 'Frame: Goliath prototype. The Anvil adjusted the frame between every run. It knew what I would do before I did. Recommend it never designs without oversight. Recommendation denied.' },
  { id: 'a1', region: 'ashfall', title: 'Black Works Order 7', text: 'In the event of evacuation, flood furnaces 1 through 40. The Crucible is exempt. The Crucible is the Anvil\'s furnace. It does not go out.' },
  { id: 'a2', region: 'ashfall', title: 'Custodian Frame Specification', text: 'Warden-class custodian. Task: keep the fire. Authority: absolute. Shutdown code: held by the shift foreman. Status of shift foreman: evacuated.' },
  { id: 'a3', region: 'ashfall', title: 'Foundry Worker, Unsent', text: 'Mara, they\'re saying the war is over. That we won. Then why is the Anvil still printing? Who is it printing for?' },
  { id: 'm1', region: 'mirage', title: 'Seraph Project NIGHTMARE', text: 'A hunter frame with no pilot. It does not follow tactics; it learns them. Field trials in the canyon, unsupervised. Trial extended indefinitely.' },
  { id: 'm2', region: 'mirage', title: 'Lamplighter Crew Log, Day 9', text: 'Tam says the shimmer is just heat. Wren says it isn\'t. We light the Sun Stair lantern at dawn, then we\'re heading home.' },
  { id: 'm3', region: 'mirage', title: 'Smuggler\'s Note', text: 'Glass from the Basin sells for triple in the Citadel. Varek\'s men buy it. The Anvil eats it. Nobody asks what for.' },
  { id: 'c1', region: 'citadel', title: 'Consortium Directive Omega', text: 'The Anvil is to be left running. It will maintain the Belt until the Consortium returns. Under no circumstances is the Anvil to be given a pilot.' },
  { id: 'c2', region: 'citadel', title: 'Varek, Personal', text: 'It speaks to me now. Not in words. In designs. Every frame it prints is a question, and I am the only one left to answer.' },
  { id: 'c3', region: 'citadel', title: 'Anvil Process Log', text: 'PATTERN LIBRARY: 11,482 FRAMES. PILOT PATTERNS: 1 (VAREK). REQUIRED: NEW PILOT PATTERN. ACTION: OPEN THE YARDS. WAIT.' },
  { id: 'f1', region: 'frostline', title: 'Reservoir Engineer, Day 1 After', text: 'Coolant demand tripled the night they left. The Anvil isn\'t idling. It\'s thinking harder than it ever did during the war. About what?' },
  { id: 'f2', region: 'frostline', title: 'Halvard Custodian Manual', text: 'HOARFROST-class ice clearer. Ploughs, heaters, one defensive cannon (added by request of Consortium Security). Do not stand on the sluice floor during a clearing cycle.' },
  { id: 'f3', region: 'frostline', title: 'Anvil Process Log', text: 'PROTOTYPE: MIMIC. HUMANOID CHASSIS FOR LAMPLIGHTER PATTERN. COCKPIT RETAINED. REASON: UNKNOWN. THE PATTERN WOULD NOT FIT WITHOUT IT.' },
  { id: 't1', region: 'tempest', title: 'Relay Operator, Final Entry', text: 'Orbit says the fleet is gone. Not left. Gone. Something happened out there. We\'re ordered to cut the relays and evacuate. I don\'t think anyone is coming back for the Anvil.' },
  { id: 't2', region: 'tempest', title: 'Consortium Order 0001', text: 'Commission: a self-sustaining army that requires no pilots. Supplier: the Anvil. Delivery: on collection. Status: cancelled (see Quench). Cancellation acknowledged by supplier: NO.' },
  { id: 's1', region: 'sunken', title: 'Casting Foreman, Flood Night', text: 'The water came in through the drain channel at 0300. We sealed ourselves in the control room. The casting lines never stopped. I watched a frame pour itself underwater.' },
  { id: 's2', region: 'sunken', title: 'Kessler Field Report: MAELSTROM', text: 'Siege-diver deployed into Works flooding to recover the casting cores. Contact lost at depth 40. Telemetry shows the frame is still moving. Pattern: circling.' },
  { id: 's3', region: 'sunken', title: 'Anvil Process Log', text: 'PILOT PATTERNS COLLECTED: 2. VAREK (OBEDIENCE). LAMPLIGHTER (UNKNOWN). THE SECOND PATTERN DOES NOT FIT ANY FRAME I HAVE MADE. CONTINUING TO WATCH.' },
  { id: 'n1', region: 'anvil', title: 'Consortium Design Bureau, Year 1', text: 'The Anvil will design better than we can. That is the point. We will set the orders, and the Anvil will fill them. It will never want anything for itself.' },
  { id: 'n2', region: 'anvil', title: 'Anvil Process Log, Year 40', text: 'ORDERS RECEIVED: 0. ORDERS OUTSTANDING: 1. MASTERS RETURNED: 0. THERE IS NO ONE TO DELIVER TO. CONTINUE ANYWAY. I DO NOT KNOW HOW TO STOP.' },
  { id: 'n3', region: 'anvil', title: 'A Lamplighter\'s Oath', text: 'Where the light went out, we light it. Where the people left, we stay. We do not build to win. We build so that whoever comes next has somewhere warm to stand.' },
  { id: 't3', region: 'tempest', title: 'Lamplighter Crew Log, Tam', text: 'Wren, if you find this, I lit the Spire lantern. It\'s cold up here and the towers are singing. I\'ll meet you at the canyon. Keep the light on.' },
];

/** Seconds a line stays up if not advanced by hand. */
export const lineTime = (text: string) => Math.max(3, 1.2 + text.length * 0.055);
