import { duelPart, isDuelRules } from './duelBalance';
import type { PartCategory, PartDef } from '../mech/types';

// Balance data for every mech component. All gameplay-relevant numbers live here.

export const PARTS: PartDef[] = [
  // ───────────── HEADS ─────────────
  {
    id: 'head_vx1', category: 'head', name: 'VX-1 Sentinel', maker: 'Halvard Dynamics', tier: 1, price: 0,
    weight: 2.5, structure: 60, energyDraw: 1, style: 'visor',
    description: 'Standard-issue sensor head with a wide combat visor.',
    stats: { sensorRange: 260, lockTime: 1.6, accuracy: 1.0 },
  },
  {
    id: 'head_nightmare', category: 'head', name: 'NM-0 Nightmare Eye', maker: 'Unknown', tier: 4, price: 15000, rare: true,
    weight: 2.5, structure: 80, energyDraw: 2, style: 'mono',
    description: 'Torn from the Nightmare. Extreme sensor range, near-instant lock, razor-tight grouping.',
    stats: { sensorRange: 520, lockTime: 0.55, accuracy: 0.7 },
  },
  {
    id: 'head_cyclops', category: 'head', name: 'MK-3 Cyclops', maker: 'Orrin Armaments', tier: 2, price: 5200,
    weight: 2.0, structure: 45, energyDraw: 2, style: 'mono',
    description: 'Mono-optic precision unit. Tighter weapon grouping, fragile housing.',
    stats: { sensorRange: 320, lockTime: 1.4, accuracy: 0.78 },
  },
  {
    id: 'head_oracle', category: 'head', name: 'OR-9 Oracle', maker: 'Seraph Systems', tier: 3, price: 9800,
    weight: 3.5, structure: 70, energyDraw: 4, style: 'dome',
    description: 'Sensor dome with long-range radar and fast missile lock.',
    stats: { sensorRange: 450, lockTime: 0.8, accuracy: 0.9 },
  },
  {
    id: 'head_bulwark', category: 'head', name: 'HB-6 Bulwark', maker: 'Kessler Heavy Industries', tier: 2, price: 4800,
    weight: 4.5, structure: 120, energyDraw: 1, style: 'crest',
    description: 'Armoured command head. Slow lock, very hard to break.',
    stats: { sensorRange: 240, lockTime: 2.0, accuracy: 1.05 },
  },
  {
    id: 'head_raptor', category: 'head', name: 'HR-2 Raptor Eye', maker: 'Orrin Armaments', tier: 2, price: 6100,
    weight: 2.0, structure: 55, energyDraw: 2, style: 'slit',
    description: 'Swept hunter helm with a narrow sensor slit. Quick lock, good grouping.',
    stats: { sensorRange: 300, lockTime: 1.1, accuracy: 0.85 },
  },
  {
    id: 'head_argus', category: 'head', name: 'AG-4 Argus Array', maker: 'Seraph Systems', tier: 3, price: 10400,
    weight: 3.0, structure: 65, energyDraw: 3, style: 'array',
    description: 'Rotary drum with four optics. Long sensor range and very fast missile lock.',
    stats: { sensorRange: 420, lockTime: 0.7, accuracy: 0.95 },
  },  {
    id: 'head_vertex', category: 'head', name: 'VX-Δ Vertex Eye', maker: 'Vertex Dynamics', tier: 5, price: 18500,
    weight: 3, structure: 90, energyDraw: 3, style: 'facet',
    description: 'Endgame cut-gem sensor helm. Long sight, very fast lock and steady aim.',
    stats: { sensorRange: 500, lockTime: 0.6, accuracy: 0.8 },
  },
  {
    id: 'head_breakwater', category: 'head', name: 'BW-7 Breakwater Helm', maker: 'Tidewater Yards', tier: 5, price: 16500,
    weight: 3.5, structure: 120, energyDraw: 2, style: 'breaker',
    description: 'Low, heavily armoured helm set deep between the shoulders, with one wide visor. Tough, quick lock, steady aim.',
    stats: { sensorRange: 380, lockTime: 0.9, accuracy: 0.9 },
  },


  // ───────────── TORSOS ─────────────
  {
    id: 'torso_t40', category: 'torso', name: 'T-40 Warden', maker: 'Halvard Dynamics', tier: 1, price: 0,
    weight: 16, structure: 420, energyDraw: 2, style: 'standard',
    description: 'Balanced combat core with good twist range.',
    stats: { twistLimit: 1.9, cooling: 6 },
  },
  {
    id: 'torso_goliath', category: 'torso', name: 'GX-1 Goliath Core', maker: 'Foundry 7 Black Works', tier: 4, price: 16000, rare: true,
    weight: 20, structure: 760, energyDraw: 2, style: 'heavy',
    description: 'Salvaged from the Goliath. Fortress-grade structure with a reinforced reactor jacket.',
    stats: { twistLimit: 1.7, cooling: 10 },
  },
  {
    id: 'torso_wasp', category: 'torso', name: 'LT-22 Wasp', maker: 'Orrin Armaments', tier: 2, price: 6400,
    weight: 10, structure: 300, energyDraw: 1, style: 'light',
    description: 'Lightweight sloped frame for fast skirmishers.',
    stats: { twistLimit: 2.6, cooling: 8 },
  },
  {
    id: 'torso_titan', category: 'torso', name: 'HT-90 Colossus', maker: 'Kessler Heavy Industries', tier: 3, price: 12500,
    weight: 26, structure: 680, energyDraw: 3, style: 'heavy',
    description: 'Fortress-class torso. Massive structure, limited twist.',
    stats: { twistLimit: 1.2, cooling: 5 },
  },
  {
    id: 'torso_aegis', category: 'torso', name: 'AX-5 Aegis', maker: 'Seraph Systems', tier: 3, price: 11000,
    weight: 15, structure: 470, energyDraw: 4, style: 'angular',
    description: 'Faceted stealth chassis with integrated heat sinks.',
    stats: { twistLimit: 2.0, cooling: 12 },
  },
  {
    id: 'torso_halo', category: 'torso', name: 'OR-7 Halo', maker: 'Seraph Systems', tier: 2, price: 7800,
    weight: 13, structure: 380, energyDraw: 2, style: 'orb',
    description: 'Rounded pressure-hull core. Wide twist and good cooling for its weight.',
    stats: { twistLimit: 2.4, cooling: 10 },
  },
  {
    id: 'torso_raptor', category: 'torso', name: 'RW-5 Raptor', maker: 'Orrin Armaments', tier: 3, price: 11800,
    weight: 14, structure: 430, energyDraw: 2, style: 'wedge',
    description: 'Arrowhead hunter frame. Fast twist and a strong, sloped front.',
    stats: { twistLimit: 2.5, cooling: 8 },
  },
  {
    id: 'torso_bastille', category: 'torso', name: 'HX-12 Bastille', maker: 'Kessler Heavy Industries', tier: 3, price: 13600,
    weight: 22, structure: 620, energyDraw: 2, style: 'hex',
    description: 'Hexagonal armoured keep. Heavy structure with better twist than the Colossus.',
    stats: { twistLimit: 1.6, cooling: 7 },
  },  {
    id: 'torso_apex', category: 'torso', name: 'TX-Δ Apex', maker: 'Vertex Dynamics', tier: 5, price: 26000,
    weight: 17, structure: 640, energyDraw: 3, style: 'prism',
    description: 'Endgame faceted core: a diamond hull inside an inverted pyramid shell. Strong, light for its armour, wide twist, best cooling.',
    stats: { twistLimit: 2.4, cooling: 14 },
  },
  {
    id: 'torso_breakwater', category: 'torso', name: 'BW-7 Breakwater Core', maker: 'Tidewater Yards', tier: 5, price: 27000,
    weight: 21, structure: 700, energyDraw: 2.5, style: 'breaker',
    description: 'Harbour-defence giant: a broad barrel chest around a spinning reactor turbine, with a high shoulder yoke. Huge structure and strong cooling.',
    stats: { twistLimit: 1.8, cooling: 11 },
  },


  // ───────────── ARMS ─────────────
  {
    id: 'arm_a10', category: 'arm', name: 'A-10 Workhorse', maker: 'Halvard Dynamics', tier: 1, price: 0,
    weight: 6, structure: 150, energyDraw: 0.5, style: 'standard',
    description: 'Reliable medium arm. Mounts up to medium weapons.',
    stats: { hardpoint: 2, accuracy: 1.0, meleeBonus: 1.0 },
  },
  {
    id: 'arm_finch', category: 'arm', name: 'AL-3 Finch', maker: 'Orrin Armaments', tier: 2, price: 3600,
    weight: 3.5, structure: 100, energyDraw: 0.5, style: 'light',
    description: 'Precision servos for steady aim. Light weapons only.',
    stats: { hardpoint: 1, accuracy: 0.8, meleeBonus: 0.7 },
  },
  {
    id: 'arm_crusher', category: 'arm', name: 'AH-8 Crusher', maker: 'Kessler Heavy Industries', tier: 2, price: 5800,
    weight: 10, structure: 230, energyDraw: 1, style: 'heavy',
    description: 'Hydraulic heavy arm. Mounts heavy weapons, brutal in melee.',
    stats: { hardpoint: 3, accuracy: 1.12, meleeBonus: 1.4 },
  },
  {
    id: 'arm_viper', category: 'arm', name: 'AV-6 Viper', maker: 'Seraph Systems', tier: 3, price: 6900,
    weight: 5, structure: 140, energyDraw: 1, style: 'tube',
    description: 'Segmented cylindrical arm with stabilised servos. Medium weapons, steady aim.',
    stats: { hardpoint: 2, accuracy: 0.88, meleeBonus: 1.1 },
  },  {
    id: 'arm_vertex', category: 'arm', name: 'AX-Δ Vertex', maker: 'Vertex Dynamics', tier: 5, price: 16000,
    weight: 7.5, structure: 220, energyDraw: 1.5, style: 'prism',
    description: 'Endgame triangular-section arm. Mounts heavy weapons with near-light-arm accuracy; strong in melee.',
    stats: { hardpoint: 3, accuracy: 0.86, meleeBonus: 1.3 },
  },
  {
    id: 'arm_breakwater', category: 'arm', name: 'BW-7 Breakwater Arm', maker: 'Tidewater Yards', tier: 5, price: 17000,
    weight: 9, structure: 260, energyDraw: 1, style: 'breaker',
    description: 'Massive armoured arm with a charge-coil forearm housing. Heavy weapons, steady aim, crushing in melee.',
    stats: { hardpoint: 3, accuracy: 0.95, meleeBonus: 1.5 },
  },


  // ───────────── SHOULDERS ─────────────
  {
    id: 'sh_s20', category: 'shoulder', name: 'S-20 Pauldron', maker: 'Halvard Dynamics', tier: 1, price: 0,
    weight: 3, structure: 90, energyDraw: 0, style: 'plate',
    description: 'Standard shoulder pylon. Medium hardpoint.',
    stats: { hardpoint: 2 },
  },
  {
    id: 'sh_light', category: 'shoulder', name: 'SL-1 Sparrow Rail', maker: 'Orrin Armaments', tier: 1, price: 1800,
    weight: 1.5, structure: 50, energyDraw: 0, style: 'rail',
    description: 'Minimal rail mount for light systems.',
    stats: { hardpoint: 1 },
  },
  {
    id: 'sh_heavy', category: 'shoulder', name: 'SH-7 Rampart', maker: 'Kessler Heavy Industries', tier: 2, price: 5200,
    weight: 6, structure: 160, energyDraw: 0.5, style: 'heavy',
    description: 'Reinforced pylon able to carry heavy artillery.',
    stats: { hardpoint: 3 },
  },
  {
    id: 'sh_halo', category: 'shoulder', name: 'SD-3 Halo Dome', maker: 'Seraph Systems', tier: 2, price: 4100,
    weight: 3.5, structure: 110, energyDraw: 0, style: 'dome',
    description: 'Domed pauldron ring. Medium hardpoint with extra structure.',
    stats: { hardpoint: 2 },
  },
  {
    id: 'sh_breakwater', category: 'shoulder', name: 'BW-7 Breakwater Pauldron', maker: 'Tidewater Yards', tier: 5, price: 8000,
    weight: 5.5, structure: 180, energyDraw: 0.5, style: 'breaker',
    description: 'Tiered harbour-wall pauldron with a running light. Carries heavy artillery.',
    stats: { hardpoint: 3 },
  },

  // ───────────── LEGS ─────────────
  {
    id: 'legs_stalker', category: 'legs', name: 'SK-7 Stalker', maker: 'Orrin Armaments', tier: 3, price: 12600,
    weight: 11, structure: 220, energyDraw: 2, style: 'stalker',
    description: 'Long tube-frame reverse legs with spring dampers. The fastest legs in the shop, light load.',
    stats: { speed: 16, capacity: 85, mobility: 'dash', jumpPower: 10, turnRate: 3.6, legStyle: 'stalker' },
  },
  {
    id: 'legs_pillar', category: 'legs', name: 'PX-30 Pillar', maker: 'Kessler Heavy Industries', tier: 3, price: 12400,
    weight: 21, structure: 440, energyDraw: 2, style: 'pillar',
    description: 'Round armoured columns with flared greaves. Carries heavy builds and moves faster than the Bastion.',
    stats: { speed: 9.5, capacity: 160, mobility: 'jump', jumpPower: 9, turnRate: 1.9, legStyle: 'pillar' },
  },
  {
    id: 'legs_strider', category: 'legs', name: 'LG-20 Strider', maker: 'Halvard Dynamics', tier: 1, price: 0,
    weight: 14, structure: 300, energyDraw: 1, style: 'biped',
    description: 'All-round bipedal legs with jump jets.',
    stats: { speed: 11, capacity: 105, mobility: 'jump', jumpPower: 13, turnRate: 2.4, legStyle: 'biped' },
  },
  {
    id: 'legs_kestrel', category: 'legs', name: 'RJ-5 Kestrel', maker: 'Orrin Armaments', tier: 2, price: 7400,
    weight: 10, structure: 200, energyDraw: 1, style: 'reverse',
    description: 'Reverse-joint sprinter legs with lateral evade thrusters.',
    stats: { speed: 15, capacity: 78, mobility: 'dash', jumpPower: 9, turnRate: 3.4, legStyle: 'reverse' },
  },
  {
    id: 'legs_bastion', category: 'legs', name: 'HL-40 Bastion', maker: 'Kessler Heavy Industries', tier: 3, price: 11800,
    weight: 24, structure: 480, energyDraw: 2, style: 'heavy',
    description: 'Siege legs with enormous load capacity.',
    stats: { speed: 8, capacity: 175, mobility: 'jump', jumpPower: 8, turnRate: 1.6, legStyle: 'heavy' },
  },
  {
    id: 'legs_vanguard', category: 'legs', name: 'RJ-9 Vanguard', maker: 'Seraph Systems', tier: 3, price: 13200,
    weight: 14, structure: 280, energyDraw: 2, style: 'reverse',
    description: 'Advanced reverse-joint legs balancing load and agility.',
    stats: { speed: 13, capacity: 110, mobility: 'dash', jumpPower: 11, turnRate: 3.0, legStyle: 'reverse' },
  },  {
    id: 'legs_vertex', category: 'legs', name: 'LX-Δ Vertex', maker: 'Vertex Dynamics', tier: 5, price: 23000,
    weight: 16, structure: 400, energyDraw: 2.5, style: 'tri',
    description: 'Endgame faceted legs. Fast for their load, with a quick dash and good turning.',
    stats: { speed: 14, capacity: 140, mobility: 'dash', jumpPower: 11, turnRate: 3.0, legStyle: 'tri' },
  },


  // ───────────── FEET ─────────────
  {
    id: 'feet_std', category: 'feet', name: 'F-1 Standard Pads', maker: 'Halvard Dynamics', tier: 1, price: 0,
    weight: 3, structure: 60, energyDraw: 0, style: 'standard',
    description: 'General purpose articulated feet.',
    stats: { traction: 1.0, stability: 0.3 },
  },
  {
    id: 'feet_talon', category: 'feet', name: 'FT-4 Talons', maker: 'Orrin Armaments', tier: 2, price: 2600,
    weight: 2, structure: 45, energyDraw: 0, style: 'talon',
    description: 'Clawed feet for sharp acceleration and turns.',
    stats: { traction: 1.35, stability: 0.15 },
  },
  {
    id: 'feet_anchor', category: 'feet', name: 'FA-9 Anchors', maker: 'Kessler Heavy Industries', tier: 2, price: 3000,
    weight: 5, structure: 90, energyDraw: 0, style: 'wide',
    description: 'Wide stabiliser feet. Shrug off recoil and impacts.',
    stats: { traction: 0.85, stability: 0.65 },
  },  {
    id: 'feet_skid', category: 'feet', name: 'FS-3 Skids', maker: 'Orrin Armaments', tier: 2, price: 3200,
    weight: 4, structure: 70, energyDraw: 0, style: 'skid',
    description: 'Long sled feet with shock struts. Good grip and steady footing.',
    stats: { traction: 1.15, stability: 0.4 },
  },
  {
    id: 'feet_tripod', category: 'feet', name: 'FT-9 Tripods', maker: 'Seraph Systems', tier: 3, price: 4600,
    weight: 3.5, structure: 75, energyDraw: 0, style: 'tri',
    description: 'Three pyramid toes around a faceted hub. Grip and stability in one.',
    stats: { traction: 1.22, stability: 0.45 },
  },
  {
    id: 'feet_vertex', category: 'feet', name: 'FX-Δ Vertex Soles', maker: 'Vertex Dynamics', tier: 5, price: 9000,
    weight: 3, structure: 85, energyDraw: 0, style: 'facet',
    description: 'Endgame cut-gem soles. Best grip with strong stability.',
    stats: { traction: 1.3, stability: 0.55 },
  },


  // ───────────── ENGINES ─────────────
  {
    id: 'eng_e400', category: 'engine', name: 'E-400 Drumfire', maker: 'Halvard Dynamics', tier: 1, price: 0,
    weight: 8, structure: 0, energyDraw: 0, style: 'standard',
    description: 'Dependable fusion engine.',
    stats: { power: 620, cooling: 10, boostThrust: 1.7, boostCost: 22 },
  },
  {
    id: 'eng_ion', category: 'engine', name: 'EX-6 Ion Burner', maker: 'Seraph Systems', tier: 2, price: 8200,
    weight: 7, structure: 0, energyDraw: 2, style: 'twin',
    description: 'High-thrust engine with superb boost, runs hot.',
    stats: { power: 760, cooling: 7, boostThrust: 2.1, boostCost: 26 },
  },
  {
    id: 'eng_reactor', category: 'engine', name: 'RX-12 Leviathan', maker: 'Kessler Heavy Industries', tier: 3, price: 14500,
    weight: 14, structure: 0, energyDraw: 0, style: 'reactor',
    description: 'Heavy reactor. Moves enormous frames, excellent cooling.',
    stats: { power: 1050, cooling: 14, boostThrust: 1.6, boostCost: 20 },
  },

  // ───────────── POWER SYSTEMS ─────────────
  {
    id: 'pwr_cell', category: 'power', name: 'PC-1 Cell Bank', maker: 'Halvard Dynamics', tier: 1, price: 0,
    weight: 3, structure: 0, energyDraw: 0, style: 'cell',
    description: 'Basic capacitor bank.',
    stats: { energyCapacity: 100, energyRegen: 22 },
  },
  {
    id: 'pwr_capacitor', category: 'power', name: 'PX-4 Surge Capacitor', maker: 'Seraph Systems', tier: 2, price: 6000,
    weight: 4, structure: 0, energyDraw: 0, style: 'capacitor',
    description: 'Large reservoir for energy weapons and boosting.',
    stats: { energyCapacity: 170, energyRegen: 24 },
  },
  {
    id: 'pwr_fusion', category: 'power', name: 'PF-8 Fusion Core', maker: 'Kessler Heavy Industries', tier: 3, price: 10500,
    weight: 6, structure: 0, energyDraw: 0, style: 'fusion',
    description: 'Fast-recharging fusion core.',
    stats: { energyCapacity: 130, energyRegen: 40 },
  },

  // ───────────── ARMOUR ─────────────
  {
    id: 'arm_composite', category: 'armor', name: 'Composite Plating', maker: 'Halvard Dynamics', tier: 1, price: 0,
    weight: 8, structure: 0, energyDraw: 0, style: 'composite',
    description: 'Layered composite plates.',
    stats: { armorPoints: 320, resist: 0.12 },
  },
  {
    id: 'arm_light', category: 'armor', name: 'Ceramic Skin', maker: 'Orrin Armaments', tier: 1, price: 2400,
    weight: 4, structure: 0, energyDraw: 0, style: 'light',
    description: 'Thin ceramic armour for speed builds.',
    stats: { armorPoints: 190, resist: 0.08 },
  },
  {
    id: 'arm_reactive', category: 'armor', name: 'Reactive Bulwark', maker: 'Kessler Heavy Industries', tier: 2, price: 7800,
    weight: 15, structure: 0, energyDraw: 0, style: 'reactive',
    description: 'Thick reactive blocks. Heavy, very resistant.',
    stats: { armorPoints: 560, resist: 0.22 },
  },
  {
    id: 'arm_ablative', category: 'armor', name: 'Ablative Lattice', maker: 'Seraph Systems', tier: 3, price: 11200,
    weight: 9, structure: 0, energyDraw: 1, style: 'ablative',
    description: 'Advanced lattice with excellent weight-to-protection.',
    stats: { armorPoints: 430, resist: 0.2 },
  },

  // ───────────── UTILITY ─────────────
  {
    id: 'util_none', category: 'utility', name: 'Empty Bay', maker: '—', tier: 1, price: 0,
    weight: 0, structure: 0, energyDraw: 0, style: 'none',
    description: 'No utility module installed.',
    stats: { effect: 'none', effectValue: 0 },
  },
  {
    id: 'util_coolant', category: 'utility', name: 'CX Coolant Loop', maker: 'Halvard Dynamics', tier: 1, price: 2200,
    weight: 2, structure: 0, energyDraw: 1, style: 'coolant',
    description: 'Extra radiators: +8 heat dissipation per second.',
    stats: { effect: 'coolant', effectValue: 8 },
  },
  {
    id: 'util_repair', category: 'utility', name: 'RN Nanite Repair', maker: 'Seraph Systems', tier: 2, price: 7600,
    weight: 3, structure: 0, energyDraw: 3, style: 'repair',
    description: 'Restores 6 structure per second out of combat damage.',
    stats: { effect: 'repair', effectValue: 6 },
  },
  {
    id: 'util_shield', category: 'utility', name: 'SG Deflector', maker: 'Seraph Systems', tier: 3, price: 9800,
    weight: 3, structure: 0, energyDraw: 2, style: 'shield',
    description: 'Energy deflector: absorbs 35% of damage using energy.',
    stats: { effect: 'shield', effectValue: 0.35 },
  },
  {
    id: 'util_targeting', category: 'utility', name: 'TC Targeting Computer', maker: 'Orrin Armaments', tier: 2, price: 5400,
    weight: 1.5, structure: 0, energyDraw: 2, style: 'targeting',
    description: '25% tighter spread and faster missile lock.',
    stats: { effect: 'targeting', effectValue: 0.25 },
  },
  {
    id: 'util_ammo', category: 'utility', name: 'AF Autoloader', maker: 'Kessler Heavy Industries', tier: 1, price: 3000,
    weight: 2.5, structure: 0, energyDraw: 0, style: 'ammo',
    description: 'Reload times reduced by 35%.',
    stats: { effect: 'ammo', effectValue: 0.35 },
  },
  {
    id: 'util_jammer', category: 'utility', name: 'EW-4 Missile Jammer', maker: 'Seraph Systems', tier: 2, price: 6400,
    weight: 2, structure: 0, energyDraw: 2, style: 'jammer',
    description: 'ECM jammer: 40% of guided missiles fired at you lose their lock and fly off.',
    stats: { effect: 'jammer', effectValue: 0.4 },
  },

  // ───────────── MIMIC SALVAGE (humanoid frames printed by the Anvil; only dropped by Mimics) ─────────────
  {
    id: 'head_mimic', category: 'head', name: 'MX-1 Mimic Helm', maker: 'The Anvil', tier: 4, price: 9000, rare: true, salvage: true,
    weight: 2.5, structure: 85, energyDraw: 1.5, style: 'mimic',
    description: 'A human-shaped helm with a T-visor. Salvaged from Mimic frames. Quick lock and steady aim.',
    stats: { sensorRange: 430, lockTime: 0.75, accuracy: 0.84 },
  },
  {
    id: 'torso_mimic', category: 'torso', name: 'MX-1 Mimic Chest', maker: 'The Anvil', tier: 4, price: 15000, rare: true, salvage: true,
    weight: 13, structure: 560, energyDraw: 2, style: 'mimic',
    description: 'Humanoid chest with a segmented abdomen. Salvaged from Mimic frames. Very wide twist, cool-running.',
    stats: { twistLimit: 2.7, cooling: 13 },
  },
  {
    id: 'arm_mimic', category: 'arm', name: 'MX-1 Mimic Arm', maker: 'The Anvil', tier: 4, price: 9500, rare: true, salvage: true,
    weight: 5.5, structure: 190, energyDraw: 1, style: 'mimic',
    description: 'A jointed arm with a working hand. Salvaged from Mimic frames. Precise, and the best arm for melee.',
    stats: { hardpoint: 2, accuracy: 0.86, meleeBonus: 1.5 },
  },
  {
    id: 'sh_mimic', category: 'shoulder', name: 'MX-1 Mimic Pauldron', maker: 'The Anvil', tier: 4, price: 5000, rare: true, salvage: true,
    weight: 3, structure: 130, energyDraw: 0, style: 'mimic',
    description: 'Layered knightly pauldron. Salvaged from Mimic frames. Medium hardpoint with extra structure.',
    stats: { hardpoint: 2 },
  },
  {
    id: 'legs_mimic', category: 'legs', name: 'MX-1 Mimic Legs', maker: 'The Anvil', tier: 4, price: 16000, rare: true, salvage: true,
    weight: 12, structure: 330, energyDraw: 2, style: 'mimic',
    description: 'Long human legs with forward knees. Salvaged from Mimic frames. Fast, agile, with a quick dash.',
    stats: { speed: 15, capacity: 118, mobility: 'dash', jumpPower: 12, turnRate: 3.4, legStyle: 'mimic' },
  },
  {
    id: 'feet_mimic', category: 'feet', name: 'MX-1 Mimic Boots', maker: 'The Anvil', tier: 4, price: 5000, rare: true, salvage: true,
    weight: 2.5, structure: 75, energyDraw: 0, style: 'boot',
    description: 'Armoured boots with heel spurs. Salvaged from Mimic frames. Strong grip.',
    stats: { traction: 1.25, stability: 0.45 },
  },

  // ───────────── ACT II BOSS REWARDS ─────────────
  {
    id: 'pwr_cryo', category: 'power', name: 'CR-0 Cryo Heart', maker: 'Frostline Reservoir', tier: 4, price: 16000, rare: true,
    weight: 5, structure: 0, energyDraw: 0, style: 'capacitor',
    description: 'Torn from Hoarfrost. A supercooled cell: large capacity and the fastest recharge of any power system.',
    stats: { energyCapacity: 165, energyRegen: 46 },
  },
  {
    id: 'arm_pearl', category: 'armor', name: 'PL-0 Pearl Lattice', maker: 'The Sunken Works', tier: 4, price: 17000, rare: true,
    weight: 8, structure: 0, energyDraw: 1, style: 'ablative',
    description: 'Torn from Maelstrom. Pressure-pearl armour: the most protection for its weight of any plating.',
    stats: { armorPoints: 520, resist: 0.26 },
  },
  {
    id: 'torso_anvil', category: 'torso', name: 'AX-0 Anvil Heart', maker: 'The Anvil', tier: 5, price: 30000, rare: true,
    weight: 17, structure: 760, energyDraw: 3, style: 'prism',
    description: 'The forge-mind\'s own core, still warm. The strongest torso on Harrow, with superb cooling.',
    stats: { twistLimit: 2.5, cooling: 17 },
  },

  // ───────────── LAMPLIGHTER RELICS (Expedition caches) ─────────────
  {
    id: 'feet_lamp', category: 'feet', name: 'LL-1 Lamplighter Treads', maker: 'The Lamplighters', tier: 3, price: 6000, rare: true, cache: true,
    weight: 2.5, structure: 90, energyDraw: 0, style: 'talon',
    description: 'Clawed walking feet from the old Lamplighter frames. Built to keep footing on slag and ice.',
    stats: { traction: 1.35, stability: 0.6 },
  },
  {
    id: 'sh_lamp', category: 'shoulder', name: 'LL-2 Lantern Mount', maker: 'The Lamplighters', tier: 3, price: 6500, rare: true, cache: true,
    weight: 3.5, structure: 150, energyDraw: 0, style: 'dome',
    description: 'A domed pauldron that once carried a signal lantern. Takes heavy launchers without complaint.',
    stats: { hardpoint: 3 },
  },
  {
    id: 'head_lamp', category: 'head', name: 'LL-3 Watchman Crest', maker: 'The Lamplighters', tier: 4, price: 10000, rare: true, cache: true,
    weight: 2.5, structure: 100, energyDraw: 1.5, style: 'crest',
    description: 'The crested head of a Lamplighter scout. Long sight, fast locks, steady hands.',
    stats: { sensorRange: 520, lockTime: 0.6, accuracy: 0.86 },
  },
  {
    id: 'arm_lamp', category: 'arm', name: 'LL-5 Keeper Arm', maker: 'The Lamplighters', tier: 4, price: 11000, rare: true, cache: true,
    weight: 6, structure: 230, energyDraw: 1, style: 'tube',
    description: 'A Lamplighter work arm, rebuilt for war. Heavy hardpoint and a firm grip on a blade.',
    stats: { hardpoint: 3, accuracy: 0.87, meleeBonus: 1.35 },
  },
  {
    id: 'legs_lamp', category: 'legs', name: 'LL-6 Pathfinder Legs', maker: 'The Lamplighters', tier: 5, price: 22000, rare: true, cache: true,
    weight: 13, structure: 380, energyDraw: 2, style: 'stalker',
    description: 'Long reverse-jointed legs that walked the Belt between lanterns. Fast, sure-footed and strong.',
    stats: { speed: 15.5, capacity: 132, mobility: 'dash', jumpPower: 12.5, turnRate: 3.3, legStyle: 'stalker' },
  },
  {
    id: 'torso_lamp', category: 'torso', name: 'LL-7 Lamplighter Core', maker: 'The Lamplighters', tier: 5, price: 28000, rare: true, cache: true,
    weight: 15, structure: 700, energyDraw: 2.5, style: 'hex',
    description: 'The chest of the frame the Anvil copied. Wide twist, cool-running, and very hard to break.',
    stats: { twistLimit: 2.8, cooling: 16 },
  },
];

/** Parts dropped by Mimic frames (humanoid enemies). */
export const MIMIC_PARTS = PARTS.filter((p) => p.salvage).map((p) => p.id);

const PART_MAP = new Map(PARTS.map((p) => [p.id, p]));

export function getPart(id: string): PartDef {
  const p = PART_MAP.get(id);
  if (!p) throw new Error(`Unknown part: ${id}`);
  return isDuelRules() ? duelPart(p) : p;
}

export function hasPart(id: string): boolean {
  return PART_MAP.has(id);
}

export function partsByCategory(cat: PartCategory): PartDef[] {
  return PARTS.filter((p) => p.category === cat).map((p) => getPart(p.id));
}
