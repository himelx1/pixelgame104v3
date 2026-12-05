import { BALANCE_CONFIG } from '../config/balanceConfig';

export type ItemCategory =
  | 'material'
  | 'food'
  | 'drink'
  | 'tool'
  | 'fuel'
  | 'workstation'
  | 'container';

export type ToolType = 'axe' | 'pickaxe';

export type WorkstationKind =
  | 'campfire'
  | 'crafting_table'
  | 'storage_chest'
  | 'bed'
  | 'furnace';

export interface ItemConsumeEffect {
  hunger?: number;
  thirst?: number;
  stamina?: number;
  health?: number;
  temperature?: number;
  /** Item returned after consuming (e.g. waterskin_full -> waterskin_empty) */
  returnItemId?: string;
}

export interface ItemDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: ItemCategory;
  readonly stackable: boolean;
  readonly maxStack: number;
  readonly toolType?: ToolType;
  readonly fuelBurnSec?: number;
  readonly workstationKind?: WorkstationKind;
  readonly consume?: ItemConsumeEffect;
  readonly accentColor: string;
}

const MAX_STACK = BALANCE_CONFIG.INVENTORY.MAX_STACK_SIZE; // 64
const FUEL = BALANCE_CONFIG.WORKSTATIONS.FUEL_BURN_SEC;

const ITEM_LIST: readonly ItemDefinition[] = [
  // --- Natural Materials & Fuels ---
  {
    id: 'wood',
    name: 'Wood Log',
    description: 'Sturdy timber felled with a woodcutting axe. Used for crafting and fuel.',
    category: 'material',
    stackable: true,
    maxStack: MAX_STACK,
    fuelBurnSec: FUEL.wood,
    accentColor: '#9c623a',
  },
  {
    id: 'plank',
    name: 'Wood Plank',
    description: 'Split timber boards for sturdy workstations, chests, and beds.',
    category: 'material',
    stackable: true,
    maxStack: MAX_STACK,
    fuelBurnSec: FUEL.plank,
    accentColor: '#c98e55',
  },
  {
    id: 'branch',
    name: 'Branch',
    description: 'Fallen twig gathered by hand. Useful for starter tools and kindling.',
    category: 'material',
    stackable: true,
    maxStack: MAX_STACK,
    fuelBurnSec: FUEL.branch,
    accentColor: '#825534',
  },
  {
    id: 'stone',
    name: 'Stone',
    description: 'Solid rock collected from loose pebbles or mined boulders.',
    category: 'material',
    stackable: true,
    maxStack: MAX_STACK,
    accentColor: '#9899ad',
  },
  {
    id: 'stone_brick',
    name: 'Cut Stone',
    description: 'Kiln-dressed stone block forged in a furnace for heavy masonry.',
    category: 'material',
    stackable: true,
    maxStack: MAX_STACK,
    accentColor: '#b5b8c9',
  },
  {
    id: 'fiber',
    name: 'Plant Fiber',
    description: 'Tough wild stalks woven into bindings, blankets, and waterskins.',
    category: 'material',
    stackable: true,
    maxStack: MAX_STACK,
    accentColor: '#6cb852',
  },
  {
    id: 'sand',
    name: 'Dry Sand',
    description: 'Warm fine desert sand gathered from arid flats and riverbanks.',
    category: 'material',
    stackable: true,
    maxStack: MAX_STACK,
    accentColor: '#e5c579',
  },
  {
    id: 'herb',
    name: 'Wild Herb',
    description: 'Fragrant meadow plant used in restorative soups and mixes.',
    category: 'material',
    stackable: true,
    maxStack: MAX_STACK,
    accentColor: '#54b878',
  },
  {
    id: 'coal',
    name: 'Coal',
    description: 'Dense black mineral fuel mined from coal-veined boulders.',
    category: 'fuel',
    stackable: true,
    maxStack: MAX_STACK,
    fuelBurnSec: FUEL.coal,
    accentColor: '#3f4450',
  },
  {
    id: 'charcoal',
    name: 'Charcoal',
    description: 'Clean-burning fuel made by charring wood logs inside a furnace.',
    category: 'fuel',
    stackable: true,
    maxStack: MAX_STACK,
    fuelBurnSec: FUEL.charcoal,
    accentColor: '#52525c',
  },

  // --- Raw Gatherable Foods ---
  {
    id: 'berry',
    name: 'Wild Berries',
    description: 'Tart red woodland berries. Restores a touch of hunger and thirst.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 10, thirst: 4 },
    accentColor: '#d94149',
  },
  {
    id: 'apple',
    name: 'Apple',
    description: 'Crisp orchard fruit picked from fruit-bearing forest trees.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 14, thirst: 7, stamina: 5 },
    accentColor: '#e0483e',
  },
  {
    id: 'carrot',
    name: 'Carrot',
    description: 'Fresh wild root vegetable. Tasty raw and even better cooked.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 12, thirst: 3 },
    accentColor: '#ed8432',
  },
  {
    id: 'potato',
    name: 'Potato',
    description: 'Earthy wild tuber. Filling when roasted on a campfire or furnace.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 10 },
    accentColor: '#c9a165',
  },
  {
    id: 'mushroom',
    name: 'Mushroom',
    description: 'Woodland cap mushroom. Best cooked over a warm fire.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 8 },
    accentColor: '#c9624c',
  },
  {
    id: 'banana',
    name: 'Banana',
    description: 'Sweet golden fruit picked from lush riverside banana trees.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 16, stamina: 9, health: 2 },
    accentColor: '#f2cc4b',
  },
  {
    id: 'coconut',
    name: 'Coconut',
    description: 'Hard-shelled coastal palm fruit. Crack into a refreshing coconut drink.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 12, thirst: 18, stamina: 6 },
    accentColor: '#7a5234',
  },
  {
    id: 'tomato',
    name: 'Tomato',
    description: 'Juicy red meadow tomato. Great raw or simmered into tomato soup.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 10, thirst: 8 },
    accentColor: '#e04238',
  },
  {
    id: 'cabbage',
    name: 'Cabbage',
    description: 'Crisp leafy green head. Ideal in mixed salads and hot soups.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 13, thirst: 5 },
    accentColor: '#7ac756',
  },
  {
    id: 'corn',
    name: 'Corn',
    description: 'Golden sweetcorn cob. Delicious roasted over campfire embers.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 12, stamina: 4 },
    accentColor: '#f2c849',
  },
  {
    id: 'onion',
    name: 'Onion',
    description: 'Sharp aromatic bulb that enriches soups and cooked vegetables.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 9 },
    accentColor: '#c988a8',
  },

  // --- Prepared & Cooked Foods ---
  {
    id: 'berry_mix',
    name: 'Berry Mix',
    description: 'Hand-pressed mix of berries and herbs for quick trail energy.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 22, thirst: 10, stamina: 12 },
    accentColor: '#cc3b66',
  },
  {
    id: 'fruit_salad',
    name: 'Fruit Salad',
    description: 'Refreshing chopped apples and berries. Cools slightly in desert heat.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 32, thirst: 18, stamina: 14, temperature: -4 },
    accentColor: '#f08746',
  },
  {
    id: 'baked_potato',
    name: 'Baked Potato',
    description: 'Steaming roasted potato. Hearty warmth for chilly evenings.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 26, stamina: 10, temperature: 4 },
    accentColor: '#d9a452',
  },
  {
    id: 'cooked_mushroom',
    name: 'Cooked Mushroom',
    description: 'Savory fire-seared mushrooms rich in trail energy.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 20, stamina: 12, temperature: 3 },
    accentColor: '#b56e43',
  },
  {
    id: 'cooked_veggies',
    name: 'Cooked Veggies',
    description: 'Campfire-roasted carrots and potatoes. Balanced, filling meal.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 38, thirst: 5, stamina: 18, health: 6, temperature: 5 },
    accentColor: '#e3943b',
  },
  {
    id: 'veggie_soup',
    name: 'Vegetable Soup',
    description: 'Hot broth packed with vegetables and herbs. Restores warmth and health.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 44, thirst: 30, stamina: 22, health: 14, temperature: 10 },
    accentColor: '#d97836',
  },
  {
    id: 'tomato_soup',
    name: 'Tomato Soup',
    description: 'Rich slow-simmered tomato and onion broth. Deeply warming and restorative.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 38, thirst: 26, stamina: 16, health: 12, temperature: 11 },
    accentColor: '#d94836',
  },
  {
    id: 'cooked_corn',
    name: 'Cooked Corn',
    description: 'Char-roasted sweetcorn cob bursting with smoky trail energy.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 28, stamina: 14, temperature: 5 },
    accentColor: '#f2be3a',
  },
  {
    id: 'veggie_mix',
    name: 'Vegetable Mix',
    description: 'Freshly chopped medley of tomato, cabbage, and onion for crisp hydration.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 30, thirst: 14, stamina: 12 },
    accentColor: '#78bf4e',
  },
  {
    id: 'banana_dish',
    name: 'Banana Dish',
    description: 'Caramelized roasted bananas with subtle sweetness and fast stamina recovery.',
    category: 'food',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { hunger: 34, stamina: 22, health: 8, temperature: 4 },
    accentColor: '#ebad3b',
  },

  // --- Water & Drinks ---
  {
    id: 'waterskin_empty',
    name: 'Empty Waterskin',
    description: 'Woven flask. Interact with a river, lake, or pond to fill with fresh water.',
    category: 'container',
    stackable: true,
    maxStack: MAX_STACK,
    accentColor: '#9c7852',
  },
  {
    id: 'waterskin_full',
    name: 'Fresh Waterskin',
    description: 'Safe fresh water collected from a river, lake, or pond. Returns empty flask.',
    category: 'drink',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { thirst: 36, stamina: 6, temperature: -4, returnItemId: 'waterskin_empty' },
    accentColor: '#4dbde0',
  },
  {
    id: 'coconut_drink',
    name: 'Coconut Drink',
    description: 'Cool refreshing coconut water tapped from a fresh coastal palm.',
    category: 'drink',
    stackable: true,
    maxStack: MAX_STACK,
    consume: { thirst: 34, hunger: 6, stamina: 10, temperature: -6 },
    accentColor: '#66d1c4',
  },

  // --- Equipment / Tools ---
  {
    id: 'wood_axe',
    name: 'Woodcutting Axe',
    description: 'Equip in Main Hand to chop down trees for wood logs.',
    category: 'tool',
    stackable: false,
    maxStack: 1,
    toolType: 'axe',
    accentColor: '#b58453',
  },
  {
    id: 'stone_pickaxe',
    name: 'Stone Pickaxe',
    description: 'Equip in Main Hand to mine rocks for stone and coal.',
    category: 'tool',
    stackable: false,
    maxStack: 1,
    toolType: 'pickaxe',
    accentColor: '#939ab0',
  },

  // --- Placeable Workstations ---
  {
    id: 'campfire',
    name: 'Campfire',
    description: 'Placeable stone hearth. Burns fuel for warm night light and cooking food.',
    category: 'workstation',
    stackable: true,
    maxStack: 8,
    workstationKind: 'campfire',
    accentColor: '#f08230',
  },
  {
    id: 'crafting_table',
    name: 'Crafting Table',
    description: 'Placeable workbench unlocking chests, beds, furnaces, and advanced recipes.',
    category: 'workstation',
    stackable: true,
    maxStack: 8,
    workstationKind: 'crafting_table',
    accentColor: '#b57b45',
  },
  {
    id: 'storage_chest',
    name: 'Storage Chest',
    description: 'Placeable oak chest holding 16 independent slots (up to 1,024 items).',
    category: 'workstation',
    stackable: true,
    maxStack: 8,
    workstationKind: 'storage_chest',
    accentColor: '#c48f47',
  },
  {
    id: 'bed',
    name: 'Survival Bed',
    description: 'Placeable bed. Sleep between 8:00 PM and 6:00 AM to rest until morning.',
    category: 'workstation',
    stackable: true,
    maxStack: 4,
    workstationKind: 'bed',
    accentColor: '#b83c4c',
  },
  {
    id: 'furnace',
    name: 'Stone Furnace',
    description: 'Placeable kiln. Uses wood or coal to smelt charcoal, cut stone, and food.',
    category: 'workstation',
    stackable: true,
    maxStack: 8,
    workstationKind: 'furnace',
    accentColor: '#818796',
  },
];

const ITEM_MAP = new Map<string, ItemDefinition>();
for (const item of ITEM_LIST) {
  ITEM_MAP.set(item.id, item);
}

export function getItemDef(id: string): ItemDefinition | undefined {
  return ITEM_MAP.get(id);
}

export function getAllItems(): readonly ItemDefinition[] {
  return ITEM_LIST;
}

export function isFuelItem(id: string): boolean {
  const def = ITEM_MAP.get(id);
  return Boolean(def?.fuelBurnSec && def.fuelBurnSec > 0);
}
