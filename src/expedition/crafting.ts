/**
 * Expedition crafting: materials found on the ground (and dropped by kills) are made into
 * consumable items at a beacon. Items are used in the field with keys 1 to 5.
 */

export type MaterialId = 'alloy' | 'cinder' | 'glass' | 'core' | 'frost' | 'volt' | 'pearl' | 'slag';
export type ItemId = 'gel' | 'coolant' | 'overcharge' | 'aegis' | 'phase';

export const MATERIALS: Record<MaterialId, { name: string; color: string; region: string; text: string }> = {
  alloy: { name: 'Scrap Alloy', color: '#9fb4c8', region: 'rustgate', text: 'Bent plating from the freight yards.' },
  cinder: { name: 'Cinder Ore', color: '#ff7a2a', region: 'ashfall', text: 'Still warm. Found in the foundry halls.' },
  glass: { name: 'Mirage Glass', color: '#ffc870', region: 'mirage', text: 'Fused sand from the canyon floor.' },
  core: { name: 'Iron Core', color: '#5ad0ff', region: 'citadel', text: 'Reactor slugs from the Citadel.' },
  frost: { name: 'Cryo Shard', color: '#bfefff', region: 'frostline', text: 'Coolant ice from the reservoir pipes.' },
  volt: { name: 'Storm Coil', color: '#c58bff', region: 'tempest', text: 'Charged windings from the relay spires.' },
  pearl: { name: 'Pressure Pearl', color: '#4fe0c0', region: 'sunken', text: 'Dense alloy beads from the flooded works.' },
  slag: { name: 'Anvil Slag', color: '#ff3d6e', region: 'anvil', text: 'Still glowing. It hums when you hold it.' },
};

export interface ItemDef {
  id: ItemId;
  name: string;
  key: number;
  /** Two or three letters for small buttons. */
  short: string;
  text: string;
  cost: Partial<Record<MaterialId, number>>;
  /** Seconds the effect lasts (0 = instant). */
  duration: number;
  max: number;
}

export const ITEMS: ItemDef[] = [
  { id: 'gel', name: 'Repair Gel', key: 1, short: 'GEL', text: 'Instantly restores 35% structure and armour.', cost: { alloy: 3 }, duration: 0, max: 5 },
  { id: 'coolant', name: 'Coolant Flask', key: 2, short: 'COOL', text: 'Dumps all heat and doubles cooling for 20 s.', cost: { alloy: 2, glass: 1 }, duration: 20, max: 5 },
  { id: 'overcharge', name: 'Overcharge Cell', key: 3, short: 'DMG', text: '+30% weapon damage for 30 s.', cost: { cinder: 2, alloy: 1 }, duration: 30, max: 5 },
  { id: 'aegis', name: 'Aegis Plating', key: 4, short: 'AEG', text: 'Take 35% less damage for 30 s.', cost: { core: 2, cinder: 1 }, duration: 30, max: 5 },
  { id: 'phase', name: 'Phase Fuel', key: 5, short: 'SPD', text: '+25% speed and boost for 30 s.', cost: { glass: 2, alloy: 1 }, duration: 30, max: 5 },
];

export const itemDef = (id: ItemId): ItemDef => ITEMS.find((i) => i.id === id)!;

export type Inventory = { materials: Partial<Record<MaterialId, number>>; items: Partial<Record<ItemId, number>> };
export const EMPTY_INVENTORY: Inventory = { materials: {}, items: {} };

export function canCraft(inv: Inventory, item: ItemDef): boolean {
  if ((inv.items[item.id] ?? 0) >= item.max) return false;
  return Object.entries(item.cost).every(([m, n]) => (inv.materials[m as MaterialId] ?? 0) >= (n ?? 0));
}

export function craft(inv: Inventory, item: ItemDef): Inventory {
  if (!canCraft(inv, item)) return inv;
  const materials = { ...inv.materials };
  for (const [m, n] of Object.entries(item.cost)) materials[m as MaterialId] = (materials[m as MaterialId] ?? 0) - (n ?? 0);
  return { materials, items: { ...inv.items, [item.id]: (inv.items[item.id] ?? 0) + 1 } };
}
