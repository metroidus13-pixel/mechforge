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
      { who: 'wren', text: 'The Belt is free, for now. The lanterns are ours. Whatever the Anvil is learning, we\'ll be ready for it.' },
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
};

/** Talking to Wren at her camp: what she says depends on how many bosses have fallen. */
export const WREN_TALK: { lines: Line[]; gift?: { items?: Partial<Record<'gel' | 'coolant' | 'overcharge' | 'aegis' | 'phase', number>>; materials?: Partial<Record<'alloy' | 'cinder' | 'glass' | 'core', number>>; text: string } }[] = [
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
      { who: 'wren', text: 'The Anvil has gone quiet. Not dead. Quiet.' },
      { who: 'wren', text: 'Rest, Pilot. Rebuild. When it wakes up, we\'ll be ready. The Belt is free because of you.' },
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
];

/** Seconds a line stays up if not advanced by hand. */
export const lineTime = (text: string) => Math.max(3, 1.2 + text.length * 0.055);
