import type { CoverDef, EnemyDef, GateDef, Rect, RegionDef } from './layout';

/**
 * The expedition: four linear regions played in order, each ending in a boss.
 * Clearing a region's boss opens the next region. Numbers here are the level design and balance.
 */

const P = Math.PI;
const COMMON_TIPS = [
  'E rests at a beacon (not with enemies close). H uses a repair kit; you get 3, refilled when you rest or respawn.',
  'Scrap you carry is banked as credits when you rest. If you die, it stays where you fell.',
  'Enemies only notice you up close and give up if you run far enough. Pull them one at a time.',
];

// ───────────────────────── I · Rustgate Yards ─────────────────────────
const rustCover: CoverDef[] = [
  // Yard Gate: container stacks
  { x: -10, z: 40, w: 6, d: 2, h: 5, kind: 'wall' },
  { x: 12, z: 85, w: 5, d: 10, h: 5, kind: 'crate' },
  { x: -13, z: 120, w: 5, d: 10, h: 5, kind: 'crate' },
  { x: 8, z: 150, w: 4, d: 4, h: 3, kind: 'crate' },
  // Crane Line: pylons and low walls
  { x: 40, z: 145, w: 3, d: 3, h: 12, kind: 'pillar' },
  { x: 90, z: 170, w: 10, d: 2, h: 4, kind: 'wall' },
  { x: 110, z: 148, w: 3, d: 3, h: 12, kind: 'pillar' },
  { x: 145, z: 168, w: 4, d: 4, h: 3, kind: 'crate' },
  // Rail Cut
  { x: 168, z: 200, w: 2, d: 12, h: 5, kind: 'wall' },
  { x: 188, z: 240, w: 4, d: 10, h: 5, kind: 'crate' },
  { x: 166, z: 270, w: 4, d: 4, h: 3, kind: 'crate' },
  { x: 188, z: 300, w: 3, d: 3, h: 10, kind: 'pillar' },
  // Smelter Row
  { x: 150, z: 335, w: 3, d: 3, h: 12, kind: 'pillar' },
  { x: 115, z: 360, w: 8, d: 2, h: 5, kind: 'wall' },
  { x: 100, z: 336, w: 4, d: 4, h: 3, kind: 'crate' },
  // Throne Stair
  { x: 50, z: 395, w: 3, d: 3, h: 10, kind: 'pillar' },
  { x: 75, z: 410, w: 3, d: 3, h: 10, kind: 'pillar' },
  { x: 58, z: 425, w: 8, d: 2, h: 4, kind: 'wall' },
  // throne floor
  { x: 40, z: 520, w: 4, d: 4, h: 8, kind: 'pillar' },
  { x: 84, z: 520, w: 4, d: 4, h: 8, kind: 'pillar' },
  { x: 40, z: 555, w: 4, d: 4, h: 8, kind: 'pillar' },
  { x: 84, z: 555, w: 4, d: 4, h: 8, kind: 'pillar' },
];

const RUSTGATE: RegionDef = {
  id: 'rustgate',
  name: 'Rustgate Yards',
  tagline: 'Abandoned freight yards on the edge of the foundry belt.',
  difficulty: 3,
  reward: 6000,
  bossScrap: 2500,
  theme: {
    sky: ['#4d6680', '#d9b48e', '#5a4c3e'], sunColor: '#ffd7a8', sunIntensity: 2.6, sunDir: [0.5, 0.42, -0.6],
    background: '#a69c8c', fog: ['#a89c88', 70, 360], hemi: ['#d3dbe3', '#5a4a3a', 1.0],
    ground: { base: '#57504a', dark: '25,22,20', light: '140,128,115', crack: 'rgba(20,16,14,0.45)', plates: true },
    rock: { base: '#6f655c', joint: '60,52,46', fleck: '150,90,50', style: 'panels' },
    cover: '#6a6058', crate: '#7a4a2a', glow: '#ff8a3a', seams: 0, fire: '#ff7a2a', atmosphere: 'day',
  },
  rects: [
    { x0: -25, z0: -25, x1: 25, z1: 180 },
    { x0: -25, z0: 135, x1: 200, z1: 180 },
    { x0: 155, z0: 135, x1: 200, z1: 370 },
    { x0: 48, z0: 180, x1: 72, z1: 325 }, // service tunnel (shortcut)
    { x0: 40, z0: 325, x1: 200, z1: 370 },
    { x0: 40, z0: 325, x1: 85, z1: 470 },
    { x0: 50, z0: 465, x1: 75, z1: 490 },
  ],
  arena: { x: 62, z: 537, r: 48, name: 'The Scrap Throne' },
  zones: [
    { name: 'Crane Line', rect: { x0: -25, z0: 135, x1: 200, z1: 180 } },
    { name: 'Yard Gate', rect: { x0: -25, z0: -25, x1: 25, z1: 135 } },
    { name: 'Rail Cut', rect: { x0: 155, z0: 180, x1: 200, z1: 370 } },
    { name: 'Smelter Row', rect: { x0: 40, z0: 325, x1: 155, z1: 370 } },
    { name: 'Throne Stair', rect: { x0: 40, z0: 370, x1: 85, z1: 490 } },
    { name: 'Service Tunnel', rect: { x0: 48, z0: 180, x1: 72, z1: 325 } },
  ],
  start: { x: 0, z: -8, heading: 0 },
  beacons: [
    { id: 'yard', name: 'Yard Gate Beacon', x: 0, z: 2, heading: 0 },
    { id: 'crane', name: 'Crane Line Beacon', x: 60, z: 150, heading: P / 2 },
    { id: 'stair', name: 'Throne Stair Beacon', x: 62, z: 458, heading: 0 },
  ],
  gates: [
    { id: 'sc_tunnel', x: 60, z: 318, w: 24, d: 2, kind: 'shortcut', side: [0, 1], label: 'Open service tunnel' },
    { id: 'boss', x: 62, z: 478, w: 26, d: 2, kind: 'boss', side: [0, -1], label: 'Enter the Scrap Throne' },
  ],
  enemies: [
    { arch: 'scout', x: 0, z: 60, heading: P, leash: 45, aggro: 50 },
    { arch: 'brawler', x: 12, z: 105, heading: P, leash: 45, aggro: 55 },
    { arch: 'sniper', x: -12, z: 165, heading: P, leash: 35, aggro: 65 },
    { arch: 'scout', x: 120, z: 165, heading: -P / 2, leash: 45, aggro: 50 },
    { arch: 'tactical', x: 140, z: 150, heading: -P / 2, leash: 40, aggro: 60 },
    { arch: 'brawler', x: 178, z: 215, heading: P, leash: 45, aggro: 65 },
    { arch: 'sniper', x: 180, z: 285, heading: P, leash: 35, aggro: 110 },
    { arch: 'heavy', x: 175, z: 345, heading: P, leash: 40, aggro: 70, elite: true },
    { arch: 'scout', x: 130, z: 350, heading: P / 2, leash: 40, aggro: 75 },
    { arch: 'tactical', x: 90, z: 350, heading: P / 2, leash: 40, aggro: 70 },
    { arch: 'brawler', x: 55, z: 375, heading: P, leash: 40, aggro: 65 },
    { arch: 'sniper', x: 72, z: 395, heading: P, leash: 30, aggro: 55 },
  ],
  boss: { arch: 'boss_goliath', x: 62, z: 552, heading: P, leash: 999, aggro: 70 },
  cover: rustCover,
  bounds: { x0: -60, z0: -60, x1: 240, z1: 600 },
  briefing: 'The way into the foundry belt runs through the Rustgate freight yards. Varek\'s old siege frame squats on a throne of scrap at the far end. Light the beacons, learn the route and take it down.',
  tips: [
    ...COMMON_TIPS,
    'Past the Smelter Row, a service tunnel runs south: open its gate and you have a short way back to the Crane Line beacon.',
    'Goliath is slow but hits hard. Its barrage covers the area in front of it: keep moving sideways.',
  ],
};

// ───────────────────────── II · Ashfall Foundry ─────────────────────────
const ASHFALL: RegionDef = {
  id: 'ashfall',
  name: 'Ashfall Foundry',
  tagline: 'A burning descent through the furnace halls to the Crucible.',
  difficulty: 5,
  reward: 12000,
  bossScrap: 4000,
  theme: {
    sky: ['#15131a', '#8a4a2e', '#241a17'], sunColor: '#ffab70', sunIntensity: 2.4, sunDir: [0.55, 0.22, -0.6],
    background: '#3a2a26', fog: ['#4a352c', 55, 300], hemi: ['#c9a48a', '#2a1a14', 0.9],
    ground: { base: '#3b3532', dark: '20,16,14', light: '110,98,90', crack: 'rgba(15,10,8,0.5)' },
    rock: { base: '#2b2624', joint: '15,11,8', fleck: '90,80,72', style: 'columns' },
    cover: '#4a423d', crate: '#5a3a26', glow: '#ff5a1a', seams: 70, fire: '#ff7a2a', atmosphere: 'night',
  },
  rects: [
    { x0: -25, z0: -25, x1: 25, z1: 245 },
    { x0: -25, z0: 200, x1: 145, z1: 245 },
    { x0: 95, z0: -70, x1: 145, z1: 245 },
    { x0: 25, z0: 8, x1: 95, z1: 32 },
    { x0: 95, z0: -70, x1: 285, z1: -20 },
    { x0: 280, z0: -60, x1: 305, z1: -30 },
  ],
  arena: { x: 350, z: -45, r: 50, name: 'The Crucible' },
  zones: [
    { name: 'Slag Road', rect: { x0: -25, z0: -25, x1: 25, z1: 245 } },
    { name: 'Furnace Halls', rect: { x0: 95, z0: -70, x1: 145, z1: 245 } },
    { name: 'Crucible Approach', rect: { x0: 95, z0: -70, x1: 285, z1: -20 } },
  ],
  start: { x: 0, z: -8, heading: 0 },
  beacons: [
    { id: 'gatehouse', name: 'Gatehouse Beacon', x: 0, z: 2, heading: 0 },
    { id: 'cinder', name: 'Cinder Hall Beacon', x: 120, z: 222, heading: P },
    { id: 'lastlamp', name: 'Last Lamp Beacon', x: 272, z: -45, heading: P / 2 },
  ],
  gates: [
    { id: 'sc_gatehouse', x: 92, z: 20, w: 2, d: 24, kind: 'shortcut', side: [1, 0], label: 'Open shortcut gate' },
    { id: 'boss', x: 292, z: -45, w: 2, d: 30, kind: 'boss', side: [-1, 0], label: 'Enter the Crucible' },
  ],
  enemies: [
    { arch: 'scout', x: 0, z: 65, heading: P, leash: 45, aggro: 55 },
    { arch: 'brawler', x: 12, z: 120, heading: P, leash: 45, aggro: 65 },
    { arch: 'sniper', x: -12, z: 185, heading: P, leash: 35, aggro: 110 },
    { arch: 'tactical', x: 55, z: 222, heading: -P / 2, leash: 40, aggro: 55 },
    { arch: 'raider', x: 112, z: 160, heading: P, leash: 45, aggro: 55 },
    { arch: 'heavy', x: 125, z: 110, heading: P, leash: 40, aggro: 70, elite: true },
    { arch: 'mimic_rifle', x: 108, z: 95, heading: P, leash: 40, aggro: 70 },
    { arch: 'spotter', x: 132, z: 35, heading: P, leash: 35, aggro: 100 },
    { arch: 'mimic_blade', x: 112, z: -40, heading: 0, leash: 40, aggro: 65 },
    { arch: 'reaver', x: 165, z: -45, heading: -P / 2, leash: 45, aggro: 70 },
    { arch: 'lancer', x: 215, z: -62, heading: -P / 2, leash: 30, aggro: 55 },
    { arch: 'rampart', x: 205, z: -30, heading: -P / 2, leash: 35, aggro: 60 },
    { arch: 'ravager', x: 222, z: -40, heading: -P / 2, leash: 30, aggro: 40, elite: true },
  ],
  boss: { arch: 'boss_warden', x: 365, z: -45, heading: -P / 2, leash: 999, aggro: 70 },
  cover: [
    { x: -10, z: 40, w: 6, d: 2, h: 5, kind: 'wall' },
    { x: 12, z: 85, w: 3, d: 3, h: 9, kind: 'pillar' },
    { x: -14, z: 100, w: 3, d: 3, h: 9, kind: 'pillar' },
    { x: 6, z: 150, w: 8, d: 2, h: 5, kind: 'wall' },
    { x: -8, z: 165, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: 14, z: 200, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: 40, z: 210, w: 2, d: 8, h: 5, kind: 'wall' },
    { x: 80, z: 232, w: 3, d: 3, h: 9, kind: 'pillar' },
    ...[200, 165, 130, 95, 60, 25, -10, -45].flatMap((z, i) => [
      { x: 103, z, w: 3, d: 3, h: 11, kind: 'pillar' as const },
      { x: 137, z: z - 10, w: 3, d: 3, h: 11, kind: 'pillar' as const },
      ...(i % 2 ? [{ x: 120, z: z - 5, w: 7, d: 2, h: 5, kind: 'wall' as const }] : []),
    ]),
    { x: 155, z: -30, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: 180, z: -58, w: 2, d: 8, h: 5, kind: 'wall' },
    { x: 195, z: -40, w: 3, d: 3, h: 10, kind: 'pillar' },
    { x: 225, z: -52, w: 2, d: 8, h: 5, kind: 'wall' },
    { x: 230, z: -28, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: 335, z: -70, w: 4, d: 4, h: 8, kind: 'pillar' },
    { x: 335, z: -20, w: 4, d: 4, h: 8, kind: 'pillar' },
    { x: 375, z: -70, w: 4, d: 4, h: 8, kind: 'pillar' },
    { x: 375, z: -20, w: 4, d: 4, h: 8, kind: 'pillar' },
  ],
  bounds: { x0: -60, z0: -110, x1: 420, z1: 285 },
  briefing: 'A long, linear descent through the Ashfall Foundry to the Crucible, where the Ashen Warden keeps the fire. Light beacons to rest and save your place. Resting repairs you, refills repair kits and banks your scrap, but every enemy returns.',
  tips: [
    ...COMMON_TIPS,
    'In the Furnace Halls, look for a gate on the west wall: opening it is a shortcut back to the Gatehouse.',
    'The Ashen Warden stomps when you are close and blinks to your side. Back off when the ring appears, punish after.',
  ],
};

// ───────────────────────── III · Mirage Canyon ─────────────────────────
const MIRAGE: RegionDef = {
  id: 'mirage',
  name: 'Mirage Canyon',
  tagline: 'Red sandstone narrows where something hunts unseen.',
  difficulty: 6,
  reward: 16000,
  bossScrap: 5500,
  theme: {
    sky: ['#3f6a9a', '#f2b27a', '#7a4a30'], sunColor: '#ffc890', sunIntensity: 2.8, sunDir: [-0.45, 0.3, 0.6],
    background: '#d8a274', fog: ['#d9a678', 80, 400], hemi: ['#ffe0c0', '#6a3a20', 1.0],
    ground: { base: '#9a6a48', dark: '70,40,24', light: '200,160,120', crack: 'rgba(60,30,15,0.35)' },
    rock: { base: '#8f5236', joint: '110,55,30', fleck: '200,140,100', style: 'strata' },
    cover: '#a07050', crate: '#6a4a30', glow: '#ffb050', seams: 0, fire: '#ffb040', atmosphere: 'mesa',
  },
  rects: [
    { x0: -25, z0: -25, x1: 25, z1: 130 },
    { x0: -25, z0: 90, x1: 220, z1: 130 },
    { x0: 180, z0: -140, x1: 220, z1: 130 },
    { x0: 25, z0: -12, x1: 180, z1: 12 }, // smugglers' cut (shortcut)
    { x0: 40, z0: -140, x1: 220, z1: -100 },
    { x0: 40, z0: -300, x1: 85, z1: -100 },
    { x0: 50, z0: -325, x1: 75, z1: -295 },
  ],
  arena: { x: 62, z: -372, r: 50, name: 'The Glass Basin' },
  zones: [
    { name: 'Red Narrows', rect: { x0: -25, z0: 90, x1: 220, z1: 130 } },
    { name: 'Canyon Mouth', rect: { x0: -25, z0: -25, x1: 25, z1: 90 } },
    { name: 'Dry Falls', rect: { x0: 180, z0: -100, x1: 220, z1: 90 } },
    { name: 'Bone Flats', rect: { x0: 40, z0: -140, x1: 220, z1: -100 } },
    { name: 'Sun Stair', rect: { x0: 40, z0: -325, x1: 85, z1: -140 } },
    { name: 'Smugglers\' Cut', rect: { x0: 25, z0: -12, x1: 180, z1: 12 } },
  ],
  start: { x: 0, z: -8, heading: 0 },
  beacons: [
    { id: 'mouth', name: 'Canyon Mouth Beacon', x: 0, z: 2, heading: 0 },
    { id: 'narrows', name: 'Red Narrows Beacon', x: 200, z: 112, heading: P },
    { id: 'sunstair', name: 'Sun Stair Beacon', x: 62, z: -292, heading: P },
  ],
  gates: [
    { id: 'sc_cut', x: 30, z: 0, w: 2, d: 24, kind: 'shortcut', side: [1, 0], label: 'Open smugglers\' gate' },
    { id: 'boss', x: 62, z: -310, w: 26, d: 2, kind: 'boss', side: [0, 1], label: 'Enter the Glass Basin' },
  ],
  enemies: [
    { arch: 'raider', x: 0, z: 60, heading: P, leash: 45, aggro: 50 },
    { arch: 'spotter', x: -10, z: 115, heading: P, leash: 35, aggro: 100 },
    { arch: 'reaver', x: 80, z: 112, heading: -P / 2, leash: 45, aggro: 70 },
    { arch: 'lancer', x: 140, z: 118, heading: -P / 2, leash: 30, aggro: 55 },
    { arch: 'marshal', x: 200, z: 45, heading: 0, leash: 40, aggro: 55 },
    { arch: 'mimic_blade', x: 192, z: -25, heading: 0, leash: 45, aggro: 70 },
    { arch: 'reaver', x: 205, z: -80, heading: 0, leash: 40, aggro: 70, elite: true },
    { arch: 'spotter', x: 150, z: -125, heading: P / 2, leash: 35, aggro: 110 },
    { arch: 'tactical', x: 110, z: -115, heading: P / 2, leash: 40, aggro: 70 },
    { arch: 'lancer', x: 70, z: -130, heading: P / 2, leash: 30, aggro: 110 },
    { arch: 'mimic_rifle', x: 62, z: -180, heading: 0, leash: 40, aggro: 70 },
    { arch: 'rampart', x: 55, z: -205, heading: 0, leash: 35, aggro: 60 },
    { arch: 'ravager', x: 66, z: -235, heading: 0, leash: 30, aggro: 45, elite: true },
  ],
  boss: { arch: 'boss_nightmare', x: 62, z: -388, heading: 0, leash: 999, aggro: 70, power: 1.4 },
  cover: [
    { x: 10, z: 30, w: 5, d: 5, h: 4, kind: 'crate' },
    { x: -12, z: 75, w: 3, d: 3, h: 9, kind: 'pillar' },
    { x: 40, z: 100, w: 3, d: 3, h: 9, kind: 'pillar' },
    { x: 110, z: 120, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: 170, z: 100, w: 5, d: 5, h: 4, kind: 'crate' },
    { x: 190, z: 75, w: 2, d: 8, h: 4, kind: 'wall' },
    { x: 210, z: 15, w: 3, d: 3, h: 10, kind: 'pillar' },
    { x: 188, z: -50, w: 5, d: 5, h: 4, kind: 'crate' },
    { x: 205, z: -110, w: 3, d: 3, h: 9, kind: 'pillar' },
    { x: 170, z: -132, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: 130, z: -108, w: 5, d: 5, h: 4, kind: 'crate' },
    { x: 90, z: -128, w: 3, d: 3, h: 9, kind: 'pillar' },
    { x: 50, z: -160, w: 3, d: 3, h: 9, kind: 'pillar' },
    { x: 75, z: -200, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: 50, z: -240, w: 5, d: 5, h: 4, kind: 'crate' },
    { x: 40, z: -355, w: 4, d: 4, h: 8, kind: 'pillar' },
    { x: 84, z: -355, w: 4, d: 4, h: 8, kind: 'pillar' },
    { x: 40, z: -392, w: 4, d: 4, h: 8, kind: 'pillar' },
    { x: 84, z: -392, w: 4, d: 4, h: 8, kind: 'pillar' },
  ],
  bounds: { x0: -60, z0: -440, x1: 260, z1: 170 },
  briefing: 'Beyond the foundry, the old supply road winds through Mirage Canyon. Pilots who go in report a frame that vanishes and strikes from behind. Find the Glass Basin and end the hunt.',
  tips: [
    ...COMMON_TIPS,
    'At the bottom of Dry Falls, a smugglers\' cut leads west: its gate opens from the canyon side and drops you back at the Canyon Mouth.',
    'Raiders and Lancers jam missiles here: bring guns as well as launchers.',
    'Nightmare blinks and shields itself. Keep it locked and save your burst for when the shield drops.',
  ],
};

// ───────────────────────── IV · Iron Citadel ─────────────────────────
const CITADEL: RegionDef = {
  id: 'citadel',
  name: 'Iron Citadel',
  tagline: 'Varek\'s fortress, and the war machine at its heart.',
  difficulty: 8,
  reward: 22000,
  bossScrap: 8000,
  theme: {
    sky: ['#04070d', '#1a2230', '#07090c'], sunColor: '#9ab8ff', sunIntensity: 1.6, sunDir: [0.4, 0.5, -0.5], stars: 1.2,
    background: '#0b0f16', fog: ['#121822', 45, 260], hemi: ['#5a6a8a', '#0c0f14', 0.75],
    ground: { base: '#2a2d33', dark: '10,12,16', light: '80,88,100', crack: 'rgba(0,0,0,0.5)', plates: true },
    rock: { base: '#23272d', joint: '8,10,14', fleck: '70,80,95', style: 'panels' },
    cover: '#3a3f47', crate: '#23303a', glow: '#3ab8ff', seams: 60, fire: '#4ab8ff', atmosphere: 'night',
  },
  rects: [
    { x0: -25, z0: -25, x1: 25, z1: 160 },
    { x0: -200, z0: 120, x1: 25, z1: 160 },
    { x0: -200, z0: 120, x1: -160, z1: 380 },
    { x0: -12, z0: 160, x1: 12, z1: 340 }, // siege ramp (shortcut)
    { x0: -200, z0: 340, x1: 40, z1: 380 },
    { x0: 0, z0: 340, x1: 40, z1: 520 },
    { x0: 8, z0: 515, x1: 32, z1: 540 },
  ],
  arena: { x: 20, z: 592, r: 52, name: 'The Iron Throne' },
  zones: [
    { name: 'Barracks Row', rect: { x0: -200, z0: 120, x1: 25, z1: 160 } },
    { name: 'Outer Wall', rect: { x0: -25, z0: -25, x1: 25, z1: 120 } },
    { name: 'Armory Lift', rect: { x0: -200, z0: 160, x1: -160, z1: 340 } },
    { name: 'High Rampart', rect: { x0: -200, z0: 340, x1: 40, z1: 380 } },
    { name: 'Throne Causeway', rect: { x0: 0, z0: 380, x1: 40, z1: 540 } },
    { name: 'Siege Ramp', rect: { x0: -12, z0: 160, x1: 12, z1: 340 } },
  ],
  start: { x: 0, z: -8, heading: 0 },
  beacons: [
    { id: 'wall', name: 'Outer Wall Beacon', x: 0, z: 2, heading: 0 },
    { id: 'barracks', name: 'Barracks Beacon', x: -180, z: 140, heading: 0 },
    { id: 'causeway', name: 'Causeway Beacon', x: 20, z: 505, heading: 0 },
  ],
  gates: [
    { id: 'sc_ramp', x: 0, z: 332, w: 24, d: 2, kind: 'shortcut', side: [0, 1], label: 'Lower the siege ramp' },
    { id: 'boss', x: 20, z: 528, w: 26, d: 2, kind: 'boss', side: [0, -1], label: 'Enter the Iron Throne' },
  ],
  enemies: [
    { arch: 'heavy', x: 0, z: 60, heading: P, leash: 40, aggro: 50 },
    { arch: 'lancer', x: 10, z: 130, heading: P, leash: 30, aggro: 110 },
    { arch: 'rampart', x: -60, z: 140, heading: P / 2, leash: 35, aggro: 80 },
    { arch: 'reaver', x: -95, z: 145, heading: P / 2, leash: 45, aggro: 70 },
    { arch: 'marshal', x: -130, z: 140, heading: P / 2, leash: 35, aggro: 40, elite: true },
    { arch: 'spotter', x: -180, z: 220, heading: P, leash: 35, aggro: 70 },
    { arch: 'ravager', x: -185, z: 270, heading: P, leash: 35, aggro: 70 },
    { arch: 'tactical', x: -175, z: 320, heading: P, leash: 40, aggro: 70 },
    { arch: 'mimic_templar', x: -140, z: 360, heading: -P / 2, leash: 40, aggro: 70, elite: true },
    { arch: 'lancer', x: -90, z: 370, heading: -P / 2, leash: 30, aggro: 110 },
    { arch: 'mimic_blade', x: -40, z: 355, heading: -P / 2, leash: 45, aggro: 70 },
    { arch: 'sniper', x: 25, z: 400, heading: P, leash: 35, aggro: 80 },
    { arch: 'reaver', x: 25, z: 435, heading: P, leash: 40, aggro: 55, elite: true },
    { arch: 'rampart', x: 15, z: 455, heading: P, leash: 30, aggro: 40 },
  ],
  boss: { arch: 'boss_colossus', x: 20, z: 608, heading: P, leash: 999, aggro: 70, power: 1.2 },
  cover: [
    { x: -12, z: 35, w: 8, d: 2, h: 5, kind: 'wall' },
    { x: 13, z: 80, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: -13, z: 105, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: -35, z: 150, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: -85, z: 128, w: 8, d: 2, h: 5, kind: 'wall' },
    { x: -130, z: 150, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: -168, z: 190, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: -192, z: 245, w: 2, d: 10, h: 5, kind: 'wall' },
    { x: -170, z: 295, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: -110, z: 350, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: -65, z: 372, w: 8, d: 2, h: 5, kind: 'wall' },
    { x: -25, z: 348, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: 8, z: 415, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: 32, z: 455, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: 20, z: 425, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: -5, z: 575, w: 4, d: 4, h: 9, kind: 'pillar' },
    { x: 45, z: 575, w: 4, d: 4, h: 9, kind: 'pillar' },
    { x: -5, z: 615, w: 4, d: 4, h: 9, kind: 'pillar' },
    { x: 45, z: 615, w: 4, d: 4, h: 9, kind: 'pillar' },
  ],
  bounds: { x0: -240, z0: -60, x1: 80, z1: 660 },
  briefing: 'The Iron Citadel: Varek\'s last stronghold. Every elite he has left walks these walls, and his war machine waits on the Iron Throne. Win here and the war is over.',
  tips: [
    ...COMMON_TIPS,
    'From the High Rampart, a siege ramp leads straight back down to the Outer Wall. Lower it before you push on.',
    'Elites here hit like bosses. Use the pillars and fight them one at a time.',
    'The Colossus fires mortar barrages: keep moving and get under its guns, then punish its back.',
  ],
};

// ───────────────────────── V · Frostline Reservoir (Act II) ─────────────────────────
const FROSTLINE: RegionDef = {
  id: 'frostline',
  name: 'Frostline Reservoir',
  tagline: 'The frozen dam that cools the Anvil. Its custodian never thawed.',
  difficulty: 7,
  reward: 20000,
  bossScrap: 6500,
  theme: {
    sky: ['#4f6a86', '#aebfd0', '#5f6e7e'], sunColor: '#e8f4ff', sunIntensity: 1.9, sunDir: [-0.35, 0.38, 0.55],
    background: '#93a5b6', fog: ['#9cadbd', 90, 460], hemi: ['#d2deea', '#36424e', 0.8],
    ground: { base: '#a2adb8', dark: '60,74,90', light: '205,215,226', crack: 'rgba(60,85,110,0.4)' },
    rock: { base: '#5a6672', joint: '40,50,62', fleck: '200,215,230', style: 'strata' },
    cover: '#6a7884', crate: '#3e4c5a', glow: '#7fe8ff', seams: 40, fire: '#9fe8ff', atmosphere: 'snow',
  },
  rects: [
    { x0: -25, z0: -25, x1: 25, z1: 200 },
    { x0: -25, z0: 160, x1: 230, z1: 200 },
    { x0: 190, z0: 160, x1: 230, z1: 420 },
    { x0: -12, z0: 200, x1: 12, z1: 380 }, // frozen culvert (shortcut)
    { x0: -40, z0: 380, x1: 230, z1: 420 },
    { x0: -40, z0: 420, x1: 5, z1: 560 },
    { x0: -30, z0: 555, x1: -6, z1: 580 },
  ],
  arena: { x: -18, z: 630, r: 50, name: 'The Frozen Sluice' },
  zones: [
    { name: 'Dam Crest', rect: { x0: -25, z0: 160, x1: 230, z1: 200 } },
    { name: 'Intake Road', rect: { x0: -25, z0: -25, x1: 25, z1: 160 } },
    { name: 'Spillway', rect: { x0: 190, z0: 200, x1: 230, z1: 420 } },
    { name: 'Pump Hall', rect: { x0: -40, z0: 380, x1: 190, z1: 420 } },
    { name: 'Ice Stair', rect: { x0: -40, z0: 420, x1: 5, z1: 580 } },
    { name: 'Frozen Culvert', rect: { x0: -12, z0: 200, x1: 12, z1: 380 } },
  ],
  start: { x: 0, z: -8, heading: 0 },
  beacons: [
    { id: 'intake', name: 'Intake Beacon', x: 0, z: 2, heading: 0 },
    { id: 'crest', name: 'Dam Crest Beacon', x: 100, z: 180, heading: P / 2 },
    { id: 'stair', name: 'Ice Stair Beacon', x: -18, z: 545, heading: 0 },
  ],
  gates: [
    { id: 'sc_culvert', x: 0, z: 372, w: 24, d: 2, kind: 'shortcut', side: [0, 1], label: 'Break the culvert ice' },
    { id: 'boss', x: -18, z: 568, w: 26, d: 2, kind: 'boss', side: [0, -1], label: 'Enter the Frozen Sluice' },
  ],
  enemies: [
    { arch: 'mimic_rifle', x: 0, z: 70, heading: P, leash: 40, aggro: 60 },
    { arch: 'scout', x: 12, z: 115, heading: P, leash: 45, aggro: 55 },
    { arch: 'mimic_blade', x: -12, z: 150, heading: P, leash: 40, aggro: 55 },
    { arch: 'lancer', x: 60, z: 192, heading: -P / 2, leash: 30, aggro: 110 },
    { arch: 'rampart', x: 135, z: 172, heading: -P / 2, leash: 35, aggro: 70 },
    { arch: 'mimic_rifle', x: 175, z: 190, heading: -P / 2, leash: 40, aggro: 70 },
    { arch: 'spotter', x: 212, z: 245, heading: P, leash: 35, aggro: 75 },
    { arch: 'mimic_templar', x: 205, z: 300, heading: P, leash: 35, aggro: 60, elite: true },
    { arch: 'ravager', x: 215, z: 360, heading: P, leash: 35, aggro: 70 },
    { arch: 'mimic_blade', x: 160, z: 402, heading: P / 2, leash: 40, aggro: 65 },
    { arch: 'heavy', x: 95, z: 395, heading: P / 2, leash: 40, aggro: 70, elite: true },
    { arch: 'mimic_rifle', x: 35, z: 408, heading: P / 2, leash: 40, aggro: 75 },
    { arch: 'sniper', x: -25, z: 470, heading: P, leash: 30, aggro: 90 },
    { arch: 'mimic_templar', x: -28, z: 488, heading: P, leash: 30, aggro: 45 },
  ],
  boss: { arch: 'boss_glacier', x: -18, z: 645, heading: P, leash: 999, aggro: 70, power: 1.3 },
  cover: [
    { x: -12, z: 40, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: 13, z: 90, w: 4, d: 8, h: 4, kind: 'crate' },
    { x: -13, z: 125, w: 3, d: 3, h: 10, kind: 'pillar' },
    { x: 30, z: 170, w: 3, d: 3, h: 10, kind: 'pillar' },
    { x: 80, z: 190, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: 160, z: 168, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: 198, z: 230, w: 4, d: 8, h: 4, kind: 'crate' },
    { x: 222, z: 275, w: 3, d: 3, h: 11, kind: 'pillar' },
    { x: 200, z: 330, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: 220, z: 395, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: 130, z: 388, w: 3, d: 3, h: 11, kind: 'pillar' },
    { x: 130, z: 412, w: 3, d: 3, h: 11, kind: 'pillar' },
    { x: 60, z: 400, w: 2, d: 8, h: 4, kind: 'wall' },
    { x: -30, z: 440, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: -5, z: 490, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: -45, z: 610, w: 4, d: 4, h: 9, kind: 'pillar' },
    { x: 9, z: 610, w: 4, d: 4, h: 9, kind: 'pillar' },
    { x: -45, z: 655, w: 4, d: 4, h: 9, kind: 'pillar' },
    { x: 9, z: 655, w: 4, d: 4, h: 9, kind: 'pillar' },
  ],
  bounds: { x0: -100, z0: -60, x1: 270, z1: 700 },
  briefing: 'North of the Citadel, the Frostline Reservoir freezes the coolant that keeps the Anvil from melting itself. Its custodian still walks the sluice, and the Anvil has started printing frames shaped like pilots.',
  tips: [
    ...COMMON_TIPS,
    'From the Pump Hall, the frozen culvert runs straight back to the Intake. Break the ice gate on your way past.',
    'Mimics fight like pilots: they strafe, dash and flank. Kill them for their parts.',
    'Hoarfrost sends ice lances along the floor in a line. Step sideways, not back.',
  ],
};

// ───────────────────────── VI · Tempest Spires (Act II) ─────────────────────────
const TEMPEST: RegionDef = {
  id: 'tempest',
  name: 'Tempest Spires',
  tagline: 'Relay towers in a storm that never ends. The Anvil is calling out.',
  difficulty: 8,
  reward: 24000,
  bossScrap: 7500,
  theme: {
    sky: ['#0f1220', '#3a3f5a', '#14161f'], sunColor: '#9aa8ff', sunIntensity: 1.5, sunDir: [0.3, 0.55, 0.4], stars: 0.3,
    background: '#1a1d2a', fog: ['#262a3a', 50, 280], hemi: ['#7a84b0', '#14161f', 0.85],
    ground: { base: '#3a3d48', dark: '15,16,22', light: '100,105,125', crack: 'rgba(0,0,0,0.5)', plates: true },
    rock: { base: '#3a3c48', joint: '18,18,26', fleck: '120,130,170', style: 'columns' },
    cover: '#4a4e5c', crate: '#2a2e3c', glow: '#8ab8ff', seams: 50, fire: '#8ab8ff', atmosphere: 'storm',
  },
  rects: [
    { x0: -25, z0: -25, x1: 25, z1: 150 },
    { x0: -260, z0: 110, x1: 25, z1: 150 },
    { x0: -260, z0: 110, x1: -220, z1: 370 },
    { x0: -12, z0: 150, x1: 12, z1: 330 }, // maintenance lift (shortcut)
    { x0: -260, z0: 330, x1: 40, z1: 370 },
    { x0: 0, z0: 370, x1: 45, z1: 520 },
    { x0: 10, z0: 515, x1: 35, z1: 540 },
  ],
  arena: { x: 22, z: 592, r: 52, name: 'The Crown of Storms' },
  zones: [
    { name: 'Conductor Bridge', rect: { x0: -260, z0: 110, x1: 25, z1: 150 } },
    { name: 'Relay Road', rect: { x0: -25, z0: -25, x1: 25, z1: 110 } },
    { name: 'Spire Climb', rect: { x0: -260, z0: 150, x1: -220, z1: 330 } },
    { name: 'Storm Gallery', rect: { x0: -260, z0: 330, x1: 40, z1: 370 } },
    { name: 'Lightning Stair', rect: { x0: 0, z0: 370, x1: 45, z1: 540 } },
    { name: 'Maintenance Lift', rect: { x0: -12, z0: 150, x1: 12, z1: 330 } },
  ],
  start: { x: 0, z: -8, heading: 0 },
  beacons: [
    { id: 'relay', name: 'Relay Beacon', x: 0, z: 2, heading: 0 },
    { id: 'bridge', name: 'Conductor Beacon', x: -120, z: 130, heading: -P / 2 },
    { id: 'stair', name: 'Lightning Stair Beacon', x: 22, z: 505, heading: 0 },
  ],
  gates: [
    { id: 'sc_lift', x: 0, z: 322, w: 24, d: 2, kind: 'shortcut', side: [0, 1], label: 'Call the maintenance lift' },
    { id: 'boss', x: 22, z: 528, w: 26, d: 2, kind: 'boss', side: [0, -1], label: 'Climb to the Crown of Storms' },
  ],
  enemies: [
    { arch: 'mimic_rifle', x: 0, z: 60, heading: P, leash: 40, aggro: 55 },
    { arch: 'mimic_blade', x: 12, z: 100, heading: P, leash: 40, aggro: 55 },
    { arch: 'marshal', x: -50, z: 130, heading: P / 2, leash: 35, aggro: 50, elite: true },
    { arch: 'mimic_rifle', x: -170, z: 120, heading: P / 2, leash: 40, aggro: 70 },
    { arch: 'lancer', x: -205, z: 140, heading: P / 2, leash: 30, aggro: 110 },
    { arch: 'mimic_templar', x: -240, z: 200, heading: P, leash: 35, aggro: 60 },
    { arch: 'reaver', x: -232, z: 255, heading: P, leash: 40, aggro: 65 },
    { arch: 'mimic_blade', x: -248, z: 300, heading: P, leash: 40, aggro: 65 },
    { arch: 'tactical', x: -200, z: 350, heading: -P / 2, leash: 40, aggro: 70 },
    { arch: 'mimic_templar', x: -130, z: 345, heading: -P / 2, leash: 35, aggro: 60, elite: true },
    { arch: 'mimic_rifle', x: -70, z: 360, heading: -P / 2, leash: 40, aggro: 75 },
    { arch: 'spotter', x: -20, z: 340, heading: -P / 2, leash: 35, aggro: 70 },
    { arch: 'mimic_blade', x: 30, z: 400, heading: P, leash: 40, aggro: 60 },
    { arch: 'ravager', x: 12, z: 440, heading: P, leash: 35, aggro: 65, elite: true },
    { arch: 'mimic_rifle', x: 35, z: 470, heading: P, leash: 30, aggro: 50 },
  ],
  boss: { arch: 'boss_herald', x: 22, z: 610, heading: P, leash: 999, aggro: 70, power: 1.35 },
  cover: [
    { x: 12, z: 35, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: -13, z: 80, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: -30, z: 140, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: -90, z: 118, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: -150, z: 142, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: -228, z: 175, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: -252, z: 230, w: 2, d: 10, h: 5, kind: 'wall' },
    { x: -230, z: 285, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: -250, z: 340, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: -165, z: 362, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: -100, z: 338, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: -45, z: 360, w: 4, d: 4, h: 3, kind: 'crate' },
    { x: 8, z: 420, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: 38, z: 455, w: 3, d: 3, h: 12, kind: 'pillar' },
    { x: 20, z: 485, w: 8, d: 2, h: 4, kind: 'wall' },
    { x: -5, z: 575, w: 4, d: 4, h: 10, kind: 'pillar' },
    { x: 49, z: 575, w: 4, d: 4, h: 10, kind: 'pillar' },
    { x: -5, z: 615, w: 4, d: 4, h: 10, kind: 'pillar' },
    { x: 49, z: 615, w: 4, d: 4, h: 10, kind: 'pillar' },
  ],
  bounds: { x0: -300, z0: -60, x1: 90, z1: 660 },
  briefing: 'The Tempest Spires are the old Consortium relays: the towers that once talked to orbit. The Anvil has woken them in a storm of its own making, and something human-shaped and enormous stands at the top.',
  tips: [
    ...COMMON_TIPS,
    'At the end of the Storm Gallery, call the maintenance lift: it drops you back by the Relay beacon.',
    'The storm hides snipers. Fight from cover and use the lightning flashes to spot them.',
    'The Herald\'s lightning lands where you were a moment ago. Keep moving and never stop in the open.',
  ],
};

/** The whole world is laid out larger than the hand-drawn data, so enemies stand further apart (mete). */
export const WORLD_SCALE = 1.35;
/** An enemy never notices you from a beacon: its aggro range stops this far short of every beacon. */
export const BEACON_CALM = 30;

const sc = (v: number) => v * WORLD_SCALE;
export const scaleRect = (r: Rect): Rect => ({ x0: sc(r.x0), z0: sc(r.z0), x1: sc(r.x1), z1: sc(r.z1) });
/** Thin gate slabs keep their thickness; their span grows with the corridor. */
export const scaleGate = <G extends GateDef>(g: G): G => ({ ...g, x: sc(g.x), z: sc(g.z), w: g.w > 4 ? sc(g.w) : g.w, d: g.d > 4 ? sc(g.d) : g.d });
export const scaleEnemy = (e: EnemyDef): EnemyDef => ({ ...e, x: sc(e.x), z: sc(e.z), leash: sc(e.leash) });
export const scaleCover = (c: CoverDef): CoverDef => ({ ...c, x: sc(c.x), z: sc(c.z) });

/** Keep enemies from spotting you while you stand at a beacon. */
export function calmNear(e: EnemyDef, beacons: { x: number; z: number }[]): EnemyDef {
  const d = Math.min(...beacons.map((b) => Math.hypot(b.x - e.x, b.z - e.z)));
  return d - BEACON_CALM < e.aggro ? { ...e, aggro: Math.max(22, d - BEACON_CALM) } : e;
}

function scaleRegion(r: RegionDef): RegionDef {
  const beacons = r.beacons.map((b) => ({ ...b, x: sc(b.x), z: sc(b.z) }));
  const spots = [...beacons, { x: sc(r.start.x), z: sc(r.start.z) }];
  return {
    ...r,
    rects: r.rects.map(scaleRect),
    zones: r.zones.map((z) => ({ ...z, rect: scaleRect(z.rect) })),
    arena: { ...r.arena, x: sc(r.arena.x), z: sc(r.arena.z), r: sc(r.arena.r) },
    start: { ...r.start, x: sc(r.start.x), z: sc(r.start.z) },
    beacons,
    gates: r.gates.map(scaleGate),
    enemies: r.enemies.map((e) => calmNear(scaleEnemy(e), spots)),
    boss: scaleEnemy(r.boss),
    cover: r.cover.map(scaleCover),
    bounds: scaleRect(r.bounds),
  };
}

export const REGIONS: RegionDef[] = [RUSTGATE, ASHFALL, MIRAGE, CITADEL, FROSTLINE, TEMPEST].map(scaleRegion);

export function getRegion(id: string | undefined): RegionDef {
  return REGIONS.find((r) => r.id === id) ?? ASHFALL;
}
