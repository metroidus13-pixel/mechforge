import type { ArchetypeId } from '../data/archetypes';
import type { ItemId, MaterialId } from './crafting';

/**
 * Optional content off the main route of every region.
 *  - Champions: one named elite per region, far from the path. They hit harder, take far more punishment,
 *    never come back once felled, and each one is worth a Frame Core.
 *  - Caches: two sealed Lamplighter caches per region, tucked against the cliffs. One holds supplies,
 *    the other a relic: a piece of the old Lamplighter frame (parts and weapons found nowhere else).
 */
export interface ChampionDef {
  id: string;
  region: string;
  name: string;
  title: string;
  arch: ArchetypeId;
  /** Structure multiplier on top of the elite bonus. */
  power: number;
  /** Damage multiplier. */
  dmg: number;
  paint: { primary: string; secondary: string; glow: string };
  /** Wren's hint about where it hunts (radio, once you enter the region). */
  hint: string;
  /** Wren after it falls. */
  felled: string;
}

export const CHAMPIONS: ChampionDef[] = [
  {
    id: 'grit', region: 'rustgate', name: 'GRIT', title: 'The Yard Dog', arch: 'brawler', power: 2.6, dmg: 1.2,
    paint: { primary: '#3a3430', secondary: '#c9a227', glow: '#ffcf3a' },
    hint: 'Freight crews used to feed scrap to a brawler they called Grit. It still guards the far end of the yards. Leave it, or bring repair kits.',
    felled: 'Grit is down. The yard crews would have paid a year\'s wages to see that.',
  },
  {
    id: 'cinderwife', region: 'ashfall', name: 'THE CINDERWIFE', title: 'Keeper of the Kilns', arch: 'heavy', power: 2.4, dmg: 1.2,
    paint: { primary: '#2a1612', secondary: '#ff6a2a', glow: '#ffb03a' },
    hint: 'Something heavy walks the cold kilns in Ashfall. The foundry hands called her the Cinderwife and never went past the last furnace.',
    felled: 'The Cinderwife has stopped walking. The kilns will finally go cold.',
  },
  {
    id: 'sirocco', region: 'mirage', name: 'SIROCCO', title: 'The Glass Wind', arch: 'raider', power: 2.6, dmg: 1.25,
    paint: { primary: '#e6c79a', secondary: '#7a3a1a', glow: '#ffe28a' },
    hint: 'Survey teams in the Mirage lost rigs to a raider that moves like a dust devil. They named it Sirocco. It hunts the dead-end canyons.',
    felled: 'Sirocco is sand now. The survey teams can have their canyons back.',
  },
  {
    id: 'castellan', region: 'citadel', name: 'THE CASTELLAN', title: 'Varek\'s Last Guard', arch: 'marshal', power: 2.4, dmg: 1.2,
    paint: { primary: '#1c2230', secondary: '#9aa6c0', glow: '#7fd0ff' },
    hint: 'Varek kept one guard back when the Citadel fell. The Castellan still holds a side hall up there, waiting for orders that will never come.',
    felled: 'The Castellan finally stood down. I think Varek would have wanted that.',
  },
  {
    id: 'rime', region: 'frostline', name: 'RIME', title: 'The Pale Lancer', arch: 'lancer', power: 2.6, dmg: 1.25,
    paint: { primary: '#d8e6f0', secondary: '#3a5a7a', glow: '#bff3ff' },
    hint: 'Reservoir crews talk about a white lancer in the far pipe galleries. Rime. It snipes from the ice and never misses twice.',
    felled: 'Rime is broken. The pipe galleries are quiet for the first time in years.',
  },
  {
    id: 'ampere', region: 'tempest', name: 'AMPERE', title: 'The Spire Hound', arch: 'reaver', power: 2.4, dmg: 1.25,
    paint: { primary: '#22203a', secondary: '#c58bff', glow: '#e0b8ff' },
    hint: 'A reaver haunts the relay spires, charged so hot it crackles. The relay crews called it Ampere and wired their doors shut.',
    felled: 'Ampere\'s charge is spent. The relay crews can open their doors.',
  },
  {
    id: 'undertow', region: 'sunken', name: 'UNDERTOW', title: 'The Drowned Templar', arch: 'mimic_templar', power: 2.4, dmg: 1.2,
    paint: { primary: '#1a3a36', secondary: '#4fe0c0', glow: '#8affe8' },
    hint: 'The Anvil sent one Mimic into the flooded works and never called it back. Undertow. It wears a Lamplighter\'s face and fights like one.',
    felled: 'Undertow sank for good. It fought like one of us. That is the worst part.',
  },
  {
    id: 'proof', region: 'anvil', name: 'PROOF', title: 'The First Copy', arch: 'mimic_blade', power: 3.0, dmg: 1.3,
    paint: { primary: '#f0e8dc', secondary: '#ff3d6e', glow: '#ff8aa8' },
    hint: 'The Anvil kept its first copy of the Lamplighter frame. It calls it Proof. It waits in the moulds, and it knows every move you have made.',
    felled: 'Proof is gone. Whatever the Anvil learned from it, it learned from you first.',
  },
];

export const championDef = (id: string): ChampionDef | undefined => CHAMPIONS.find((c) => c.id === id);

/** What a cache holds. Supply caches give materials, items and scrap; relic caches give a Lamplighter part or weapon. */
export interface CacheReward {
  scrap?: number;
  materials?: Partial<Record<MaterialId, number>>;
  items?: Partial<Record<ItemId, number>>;
  /** Part or weapon id (relic). */
  relic?: string;
}

/** Two caches per region, in region order: [supplies, relic]. */
export const CACHE_REWARDS: Record<string, [CacheReward, CacheReward]> = {
  rustgate: [{ scrap: 900, materials: { alloy: 4 }, items: { gel: 1 } }, { relic: 'feet_lamp' }],
  ashfall: [{ scrap: 1200, materials: { cinder: 4, alloy: 2 }, items: { overcharge: 1 } }, { relic: 'sh_lamp' }],
  mirage: [{ scrap: 1500, materials: { glass: 4 }, items: { phase: 1 } }, { relic: 'head_lamp' }],
  citadel: [{ scrap: 1800, materials: { core: 4 }, items: { aegis: 1 } }, { relic: 'er_lantern' }],
  frostline: [{ scrap: 2200, materials: { frost: 4, core: 1 }, items: { coolant: 2 } }, { relic: 'arm_lamp' }],
  tempest: [{ scrap: 2600, materials: { volt: 4, frost: 1 }, items: { overcharge: 1, gel: 1 } }, { relic: 'legs_lamp' }],
  sunken: [{ scrap: 3000, materials: { pearl: 4, volt: 1 }, items: { aegis: 1, gel: 1 } }, { relic: 'torso_lamp' }],
  anvil: [{ scrap: 3600, materials: { slag: 4, pearl: 2 }, items: { aegis: 1, overcharge: 1 } }, { relic: 'ml_lamplighter' }],
};

/** Every relic, in the order the caches give them. */
export const RELICS = Object.values(CACHE_REWARDS).map((c) => c[1].relic!);
