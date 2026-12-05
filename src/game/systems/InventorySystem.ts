import { BALANCE_CONFIG } from '../config/balanceConfig';
import { getItemDef, ToolType } from '../data/ItemRegistry';

export interface ItemStack {
  itemId: string;
  quantity: number;
}

export type InventorySlot = ItemStack | null;

export interface EquipmentState {
  mainHand: InventorySlot;
  offHand: InventorySlot;
}

export interface PlayerInventorySnapshot {
  slots: InventorySlot[];
  equipment: EquipmentState;
}

export function createEmptySlots(count: number): InventorySlot[] {
  return Array.from({ length: count }, () => null);
}

export function cloneSlot(slot: InventorySlot): InventorySlot {
  return slot ? { itemId: slot.itemId, quantity: slot.quantity } : null;
}

export function cloneSlots(slots: readonly InventorySlot[]): InventorySlot[] {
  return slots.map(cloneSlot);
}

export function sanitizeSlots(
  raw: unknown,
  expectedLength: number
): InventorySlot[] {
  const out = createEmptySlots(expectedLength);
  if (!Array.isArray(raw)) return out;
  const limit = Math.min(expectedLength, raw.length);
  for (let i = 0; i < limit; i++) {
    const entry = raw[i] as Partial<ItemStack> | null | undefined;
    if (!entry || typeof entry.itemId !== 'string') continue;
    const def = getItemDef(entry.itemId);
    if (!def) continue;
    const qty = Math.floor(Number(entry.quantity) || 0);
    if (qty <= 0) continue;
    out[i] = {
      itemId: def.id,
      quantity: Math.min(def.maxStack, qty),
    };
  }
  return out;
}

export function sanitizeSingleSlot(raw: unknown): InventorySlot {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Partial<ItemStack>;
  if (typeof entry.itemId !== 'string') return null;
  const def = getItemDef(entry.itemId);
  if (!def) return null;
  const qty = Math.floor(Number(entry.quantity) || 0);
  if (qty <= 0) return null;
  return { itemId: def.id, quantity: Math.min(def.maxStack, qty) };
}

/**
 * Count how many of itemId can still fit into a slot array (stack limit 64).
 */
export function getAvailableCapacity(
  slots: readonly InventorySlot[],
  itemId: string
): number {
  const def = getItemDef(itemId);
  if (!def) return 0;
  let room = 0;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s) {
      room += def.maxStack;
    } else if (def.stackable && s.itemId === itemId && s.quantity < def.maxStack) {
      room += def.maxStack - s.quantity;
    }
  }
  return room;
}

/**
 * Add items to a slot array following strict rules:
 * 1. Merge into matching existing stacks up to maxStack (64).
 * 2. Fill empty slots up to maxStack.
 * 3. Return uncollected overflow quantity (NEVER silently deletes overflow!).
 */
export function addItemToSlots(
  slots: InventorySlot[],
  itemId: string,
  quantity: number
): { added: number; overflow: number } {
  const def = getItemDef(itemId);
  const req = Math.floor(quantity);
  if (!def || req <= 0) return { added: 0, overflow: Math.max(0, req) };

  let remaining = req;

  // Pass 1: top up matching stacks
  if (def.stackable) {
    for (let i = 0; i < slots.length && remaining > 0; i++) {
      const s = slots[i];
      if (s && s.itemId === itemId && s.quantity < def.maxStack) {
        const take = Math.min(remaining, def.maxStack - s.quantity);
        s.quantity += take;
        remaining -= take;
      }
    }
  }

  // Pass 2: occupy empty slots
  for (let i = 0; i < slots.length && remaining > 0; i++) {
    if (!slots[i]) {
      const take = Math.min(remaining, def.maxStack);
      slots[i] = { itemId, quantity: take };
      remaining -= take;
    }
  }

  return { added: req - remaining, overflow: remaining };
}

/**
 * Count total items of itemId across a slot array.
 */
export function countItemInSlots(
  slots: readonly InventorySlot[],
  itemId: string
): number {
  let total = 0;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s && s.itemId === itemId) total += s.quantity;
  }
  return total;
}

/**
 * Remove exact quantity from a slot array if sufficient items exist.
 * Returns true if removed, false without mutating if insufficient.
 */
export function removeItemFromSlots(
  slots: InventorySlot[],
  itemId: string,
  quantity: number
): boolean {
  const req = Math.floor(quantity);
  if (req <= 0) return true;
  if (countItemInSlots(slots, itemId) < req) return false;

  let remaining = req;
  for (let i = slots.length - 1; i >= 0 && remaining > 0; i--) {
    const s = slots[i];
    if (!s || s.itemId !== itemId) continue;
    const take = Math.min(remaining, s.quantity);
    s.quantity -= take;
    remaining -= take;
    if (s.quantity <= 0) slots[i] = null;
  }
  return true;
}

/**
 * Move, merge matching stacks (up to 64), or swap different stacks between any two slot arrays.
 */
export function moveOrMergeBetweenSlots(
  srcSlots: InventorySlot[],
  srcIdx: number,
  dstSlots: InventorySlot[],
  dstIdx: number
): boolean {
  if (
    srcIdx < 0 ||
    srcIdx >= srcSlots.length ||
    dstIdx < 0 ||
    dstIdx >= dstSlots.length
  ) {
    return false;
  }
  if (srcSlots === dstSlots && srcIdx === dstIdx) return false;

  const src = srcSlots[srcIdx];
  if (!src) return false;
  const dst = dstSlots[dstIdx];
  const def = getItemDef(src.itemId);
  if (!def) return false;

  if (!dst) {
    dstSlots[dstIdx] = src;
    srcSlots[srcIdx] = null;
    return true;
  }

  // Merge if same stackable item type
  if (def.stackable && dst.itemId === src.itemId && dst.quantity < def.maxStack) {
    const take = Math.min(src.quantity, def.maxStack - dst.quantity);
    dst.quantity += take;
    src.quantity -= take;
    if (src.quantity <= 0) srcSlots[srcIdx] = null;
    return true;
  }

  // Otherwise swap the two slots cleanly (never mixes different item types)
  dstSlots[dstIdx] = src;
  srcSlots[srcIdx] = dst;
  return true;
}

/**
 * Split half of a stack into the first available empty slot inside the same container.
 */
export function splitStackInSlots(slots: InventorySlot[], idx: number): boolean {
  const src = slots[idx];
  if (!src || src.quantity < 2) return false;
  const emptyIdx = slots.findIndex((s) => s === null);
  if (emptyIdx === -1) return false;

  const moveQty = Math.floor(src.quantity / 2);
  src.quantity -= moveQty;
  slots[emptyIdx] = { itemId: src.itemId, quantity: moveQty };
  return true;
}

/**
 * Quick-transfer an entire slot from one container to another (merges first, then empty).
 */
export function quickTransferSlot(
  srcSlots: InventorySlot[],
  srcIdx: number,
  dstSlots: InventorySlot[]
): { moved: number; remaining: number } {
  const src = srcSlots[srcIdx];
  if (!src) return { moved: 0, remaining: 0 };
  const res = addItemToSlots(dstSlots, src.itemId, src.quantity);
  if (res.overflow <= 0) {
    srcSlots[srcIdx] = null;
  } else {
    src.quantity = res.overflow;
  }
  return { moved: res.added, remaining: res.overflow };
}

/**
 * Stateful player inventory + equipment manager (24 bag slots + Main Hand + Off Hand).
 */
export class PlayerInventory {
  public slots: InventorySlot[];
  public equipment: EquipmentState;

  constructor() {
    this.slots = createEmptySlots(BALANCE_CONFIG.INVENTORY.PLAYER_SLOTS);
    this.equipment = { mainHand: null, offHand: null };
  }

  public initNewGame(): void {
    this.slots = createEmptySlots(BALANCE_CONFIG.INVENTORY.PLAYER_SLOTS);
    this.equipment = { mainHand: null, offHand: null };
    // Starter trail kit: 1 fresh waterskin + 4 berries so eating/drinking works right away,
    // while players gather branches/stone/fiber by hand to craft their axe & pickaxe.
    addItemToSlots(this.slots, 'waterskin_full', 1);
    addItemToSlots(this.slots, 'berry', 4);
  }

  public loadFrom(rawSlots: unknown, rawEquip?: Partial<EquipmentState>): void {
    this.slots = sanitizeSlots(rawSlots, BALANCE_CONFIG.INVENTORY.PLAYER_SLOTS);
    this.equipment = {
      mainHand: sanitizeSingleSlot(rawEquip?.mainHand),
      offHand: sanitizeSingleSlot(rawEquip?.offHand),
    };
  }

  public canFit(itemId: string, quantity: number): boolean {
    return getAvailableCapacity(this.slots, itemId) >= quantity;
  }

  public addItem(itemId: string, quantity: number): { added: number; overflow: number } {
    return addItemToSlots(this.slots, itemId, quantity);
  }

  public countItem(itemId: string): number {
    return countItemInSlots(this.slots, itemId);
  }

  public removeItem(itemId: string, quantity: number): boolean {
    return removeItemFromSlots(this.slots, itemId, quantity);
  }

  public getEquippedTool(): ToolType | null {
    const main = this.equipment.mainHand;
    if (!main) return null;
    return getItemDef(main.itemId)?.toolType ?? null;
  }

  public equipFromSlot(slotIndex: number, target: 'mainHand' | 'offHand' = 'mainHand'): boolean {
    const s = this.slots[slotIndex];
    if (!s) return false;
    const def = getItemDef(s.itemId);
    if (!def) return false;

    if (target === 'mainHand' && !def.toolType) return false;
    if (target === 'offHand' && def.category !== 'drink' && def.category !== 'container' && !def.toolType) {
      return false;
    }

    const prev = this.equipment[target];
    if (s.quantity === 1) {
      this.equipment[target] = s;
      this.slots[slotIndex] = prev;
      return true;
    }

    // Equip 1 item from a stack (e.g. waterskin into offHand)
    if (prev && !this.canFit(prev.itemId, prev.quantity)) return false;
    s.quantity -= 1;
    this.equipment[target] = { itemId: s.itemId, quantity: 1 };
    if (prev) addItemToSlots(this.slots, prev.itemId, prev.quantity);
    return true;
  }

  public unequip(target: 'mainHand' | 'offHand'): boolean {
    const eq = this.equipment[target];
    if (!eq) return false;
    if (!this.canFit(eq.itemId, eq.quantity)) return false;
    addItemToSlots(this.slots, eq.itemId, eq.quantity);
    this.equipment[target] = null;
    return true;
  }

  public consumeFromSlot(slotIndex: number): string | null {
    const s = this.slots[slotIndex];
    if (!s) return null;
    const def = getItemDef(s.itemId);
    if (!def?.consume) return null;

    // Ensure return container (e.g. waterskin_empty) can fit safely before consuming
    if (def.consume.returnItemId) {
      const willFreeSlot = s.quantity === 1;
      if (!willFreeSlot && !this.canFit(def.consume.returnItemId, 1)) {
        return null;
      }
    }

    const consumedId = s.itemId;
    s.quantity -= 1;
    if (s.quantity <= 0) this.slots[slotIndex] = null;

    if (def.consume.returnItemId) {
      addItemToSlots(this.slots, def.consume.returnItemId, 1);
    }
    return consumedId;
  }

  public getSnapshot(): PlayerInventorySnapshot {
    return {
      slots: cloneSlots(this.slots),
      equipment: {
        mainHand: cloneSlot(this.equipment.mainHand),
        offHand: cloneSlot(this.equipment.offHand),
      },
    };
  }
}
