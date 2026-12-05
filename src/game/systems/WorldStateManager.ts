import { BALANCE_CONFIG } from '../config/balanceConfig';
import { getItemDef, isFuelItem, WorkstationKind } from '../data/ItemRegistry';
import {
  findFurnaceRecipeForInput,
  getRecipeDef,
  isValidFurnaceInputItem,
} from '../data/RecipeRegistry';
import {
  addItemToSlots,
  cloneSlot,
  cloneSlots,
  createEmptySlots,
  InventorySlot,
  sanitizeSingleSlot,
  sanitizeSlots,
} from './InventorySystem';

export interface ResourceNodeState {
  nodeId: string;
  /** Remaining hits for choppable/mineable nodes */
  hp?: number;
  /** Permanently felled/mined (true for chopped trees & mined rocks) */
  depleted?: boolean;
  /** True when a tree was chopped and replaced by a persistent stump */
  isStump?: boolean;
  /** Game-clock totalGameMinutes timestamp when fruit/berries/vegetables were harvested */
  harvestedAtGameMin?: number;
}

export interface CampfireCookJob {
  recipeId: string;
  elapsedSec: number;
  durationSec: number;
}

export interface CampfireState {
  burnRemainingSec: number;
  maxBurnSec: number;
  isLit: boolean;
  cookJob: CampfireCookJob | null;
  /** Ready cooked items waiting for pickup or auto-collection */
  readySlot: InventorySlot;
}

export interface FurnaceState {
  inputSlot: InventorySlot;
  fuelSlot: InventorySlot;
  outputSlot: InventorySlot;
  burnRemainingSec: number;
  maxBurnSec: number;
  processElapsedSec: number;
  processDurationSec: number;
  activeRecipeId: string | null;
}

export interface ChestState {
  /** Strictly 16 independent slots per chest (max 64 per stack = 1,024 items) */
  slots: InventorySlot[];
}

export interface PlacedObject {
  id: string;
  kind: WorkstationKind;
  tileX: number;
  tileY: number;
  elevTier: number;
  campfire?: CampfireState;
  furnace?: FurnaceState;
  chest?: ChestState;
}

export interface DroppedItem {
  id: string;
  itemId: string;
  quantity: number;
  tileX: number;
  tileY: number;
  elevTier: number;
  /** Transient local timestamp (performance.now ms) before auto-pickup triggers */
  pickupReadyAtMs?: number;
}

export interface SerializedWorldChanges {
  nodes: ResourceNodeState[];
  placedObjects: PlacedObject[];
  droppedItems: DroppedItem[];
  nextIdCounter: number;
}

/**
 * Persistent player-created modifications separated cleanly from deterministic V1 WorldData.
 * Unloading/reloading chunks NEVER erases chopped trees, mined rocks, chests, or workstation state.
 */
export class WorldStateManager {
  public readonly nodes = new Map<string, ResourceNodeState>();
  public readonly placedObjects = new Map<string, PlacedObject>();
  public readonly droppedItems = new Map<string, DroppedItem>();
  private nextIdCounter = 1;

  public clear(): void {
    this.nodes.clear();
    this.placedObjects.clear();
    this.droppedItems.clear();
    this.nextIdCounter = 1;
  }

  public generateId(prefix: string): string {
    return `${prefix}_${this.nextIdCounter++}_${Date.now().toString(36).slice(-3)}`;
  }

  public getNodeState(nodeId: string): ResourceNodeState | undefined {
    return this.nodes.get(nodeId);
  }

  public setNodeState(state: ResourceNodeState): void {
    this.nodes.set(state.nodeId, state);
  }

  /**
   * Check whether a regenerating resource node (berries, apples, carrots, potatoes, ground twig)
   * is currently harvested/empty based on the global game clock.
   */
  public isHarvestedEmpty(
    nodeId: string,
    regenGameMinutes: number,
    currentTotalGameMin: number
  ): boolean {
    const st = this.nodes.get(nodeId);
    if (!st || st.harvestedAtGameMin === undefined) return false;
    return currentTotalGameMin - st.harvestedAtGameMin < regenGameMinutes;
  }

  /**
   * Clear expired regeneration timestamps and return nodeIds that just regrew
   * so visible chunks can swap their sprites back seamlessly.
   */
  public collectRegrownNodes(
    currentTotalGameMin: number,
    getRegenForNode: (nodeId: string) => number
  ): string[] {
    const regrown: string[] = [];
    for (const [id, st] of this.nodes) {
      if (st.harvestedAtGameMin === undefined || st.depleted) continue;
      const regen = getRegenForNode(id);
      if (regen > 0 && currentTotalGameMin - st.harvestedAtGameMin >= regen) {
        st.harvestedAtGameMin = undefined;
        if (st.hp === undefined && !st.isStump) {
          this.nodes.delete(id);
        }
        regrown.push(id);
      }
    }
    return regrown;
  }

  public createPlacedObject(
    kind: WorkstationKind,
    tileX: number,
    tileY: number,
    elevTier: number
  ): PlacedObject {
    const obj: PlacedObject = {
      id: this.generateId(kind),
      kind,
      tileX,
      tileY,
      elevTier,
    };

    if (kind === 'campfire') {
      obj.campfire = {
        burnRemainingSec: 0,
        maxBurnSec: 0,
        isLit: false,
        cookJob: null,
        readySlot: null,
      };
    } else if (kind === 'furnace') {
      obj.furnace = {
        inputSlot: null,
        fuelSlot: null,
        outputSlot: null,
        burnRemainingSec: 0,
        maxBurnSec: 0,
        processElapsedSec: 0,
        processDurationSec: 0,
        activeRecipeId: null,
      };
    } else if (kind === 'storage_chest') {
      obj.chest = {
        slots: createEmptySlots(BALANCE_CONFIG.INVENTORY.CHEST_SLOTS),
      };
    }

    this.placedObjects.set(obj.id, obj);
    return obj;
  }

  public spawnDroppedItem(
    itemId: string,
    quantity: number,
    tileX: number,
    tileY: number,
    elevTier: number,
    pickupDelayMs = 0
  ): DroppedItem {
    const item: DroppedItem = {
      id: this.generateId('drop'),
      itemId,
      quantity,
      tileX,
      tileY,
      elevTier,
      pickupReadyAtMs:
        pickupDelayMs > 0 && typeof performance !== 'undefined'
          ? performance.now() + pickupDelayMs
          : undefined,
    };
    this.droppedItems.set(item.id, item);
    return item;
  }

  /**
   * Add fuel directly to a campfire and ignite it.
   */
  public addCampfireFuel(objId: string, itemId: string): boolean {
    const obj = this.placedObjects.get(objId);
    if (!obj?.campfire) return false;
    const def = getItemDef(itemId);
    if (!def?.fuelBurnSec || def.fuelBurnSec <= 0) return false;

    obj.campfire.burnRemainingSec += def.fuelBurnSec;
    obj.campfire.maxBurnSec = Math.max(obj.campfire.maxBurnSec, obj.campfire.burnRemainingSec);
    obj.campfire.isLit = true;
    return true;
  }

  /**
   * Advance all active campfires and furnaces using real elapsed seconds.
   * Returns true if any visual lit state or recipe completion changed.
   */
  public tickWorkstations(dtSec: number): {
    litStateChangedIds: string[];
    anyUiDirty: boolean;
  } {
    const litStateChangedIds: string[] = [];
    let anyUiDirty = false;
    if (dtSec <= 0) return { litStateChangedIds, anyUiDirty };

    for (const obj of this.placedObjects.values()) {
      // --- Campfire simulation ---
      if (obj.campfire) {
        const cf = obj.campfire;
        if (cf.isLit && cf.burnRemainingSec > 0) {
          cf.burnRemainingSec = Math.max(0, cf.burnRemainingSec - dtSec);
          anyUiDirty = true;

          if (cf.cookJob) {
            cf.cookJob.elapsedSec += dtSec;
            if (cf.cookJob.elapsedSec >= cf.cookJob.durationSec) {
              const recipe = getRecipeDef(cf.cookJob.recipeId);
              if (recipe) {
                const outDef = getItemDef(recipe.outputItemId);
                const maxS = outDef?.maxStack ?? 64;
                if (!cf.readySlot) {
                  cf.readySlot = {
                    itemId: recipe.outputItemId,
                    quantity: recipe.outputQuantity,
                  };
                } else if (
                  cf.readySlot.itemId === recipe.outputItemId &&
                  cf.readySlot.quantity + recipe.outputQuantity <= maxS
                ) {
                  cf.readySlot.quantity += recipe.outputQuantity;
                } else {
                  // Safely drop overflow beside campfire rather than deleting
                  this.spawnDroppedItem(
                    recipe.outputItemId,
                    recipe.outputQuantity,
                    obj.tileX + 0.4,
                    obj.tileY + 0.4,
                    obj.elevTier
                  );
                }
              }
              cf.cookJob = null;
            }
          }

          if (cf.burnRemainingSec <= 0) {
            cf.isLit = false;
            cf.maxBurnSec = 0;
            litStateChangedIds.push(obj.id);
          }
        }
      }

      // --- Furnace simulation (input slot + fuel slot -> output slot) ---
      if (obj.furnace) {
        const fn = obj.furnace;
        const wasLit = fn.burnRemainingSec > 0;

        // Check if current input matches a valid furnace recipe and output slot can accept result
        const recipe = fn.inputSlot
          ? findFurnaceRecipeForInput(fn.inputSlot.itemId, fn.inputSlot.quantity)
          : undefined;
        const canAcceptOutput = (() => {
          if (!recipe) return false;
          if (!fn.outputSlot) return true;
          const outDef = getItemDef(recipe.outputItemId);
          return (
            fn.outputSlot.itemId === recipe.outputItemId &&
            fn.outputSlot.quantity + recipe.outputQuantity <= (outDef?.maxStack ?? 64)
          );
        })();

        // Consume next fuel item ONLY when valid recipe + output space exist!
        if (fn.burnRemainingSec <= 0 && recipe && canAcceptOutput && fn.fuelSlot) {
          const fuelDef = getItemDef(fn.fuelSlot.itemId);
          if (fuelDef?.fuelBurnSec && fuelDef.fuelBurnSec > 0) {
            fn.fuelSlot.quantity -= 1;
            if (fn.fuelSlot.quantity <= 0) fn.fuelSlot = null;
            fn.burnRemainingSec = fuelDef.fuelBurnSec;
            fn.maxBurnSec = fuelDef.fuelBurnSec;
            anyUiDirty = true;
          }
        }

        if (fn.burnRemainingSec > 0) {
          fn.burnRemainingSec = Math.max(0, fn.burnRemainingSec - dtSec);
          anyUiDirty = true;

          if (recipe && canAcceptOutput) {
            if (fn.activeRecipeId !== recipe.id) {
              fn.activeRecipeId = recipe.id;
              fn.processElapsedSec = 0;
              fn.processDurationSec = recipe.durationSec;
            }
            fn.processElapsedSec += dtSec;
            if (fn.processElapsedSec >= fn.processDurationSec) {
              // Consume exact input once and produce exact output once
              const need = recipe.ingredients[0].quantity;
              if (fn.inputSlot && fn.inputSlot.quantity >= need) {
                fn.inputSlot.quantity -= need;
                if (fn.inputSlot.quantity <= 0) fn.inputSlot = null;

                if (!fn.outputSlot) {
                  fn.outputSlot = {
                    itemId: recipe.outputItemId,
                    quantity: recipe.outputQuantity,
                  };
                } else {
                  fn.outputSlot.quantity += recipe.outputQuantity;
                }
              }
              fn.processElapsedSec = 0;
              fn.activeRecipeId = null;
            }
          } else {
            fn.processElapsedSec = 0;
            fn.activeRecipeId = null;
          }
        } else {
          fn.maxBurnSec = 0;
          fn.processElapsedSec = 0;
          fn.activeRecipeId = null;
        }

        const isLitNow = fn.burnRemainingSec > 0;
        if (wasLit !== isLitNow) {
          litStateChangedIds.push(obj.id);
        }
      }
    }

    return { litStateChangedIds, anyUiDirty };
  }

  /**
   * Compute combined thermal warmth bonus from nearby burning campfires & furnaces.
   */
  public computeHeatBonusAt(tileX: number, tileY: number): number {
    const cfR = BALANCE_CONFIG.SURVIVAL.CAMPFIRE_WARM_RADIUS;
    const fnR = BALANCE_CONFIG.SURVIVAL.FURNACE_WARM_RADIUS;
    let best = 0;

    for (const obj of this.placedObjects.values()) {
      if (obj.campfire?.isLit) {
        const d = Math.hypot(tileX - obj.tileX, tileY - obj.tileY);
        if (d < cfR) {
          const bonus = (1 - d / cfR) * BALANCE_CONFIG.SURVIVAL.CAMPFIRE_WARM_BONUS;
          if (bonus > best) best = bonus;
        }
      } else if (obj.furnace && obj.furnace.burnRemainingSec > 0) {
        const d = Math.hypot(tileX - obj.tileX, tileY - obj.tileY);
        if (d < fnR) {
          const bonus = (1 - d / fnR) * BALANCE_CONFIG.SURVIVAL.FURNACE_WARM_BONUS;
          if (bonus > best) best = bonus;
        }
      }
    }
    return best;
  }

  /**
   * Safely remove a placed workstation without EVER deleting contained items.
   * Returns list of extra items to give to player or drop on the ground.
   */
  public removePlacedObject(objId: string): {
    removed: PlacedObject | null;
    returnedItems: Array<{ itemId: string; quantity: number }>;
  } {
    const obj = this.placedObjects.get(objId);
    if (!obj) return { removed: null, returnedItems: [] };

    const items: Array<{ itemId: string; quantity: number }> = [
      { itemId: obj.kind, quantity: 1 },
    ];

    if (obj.chest) {
      for (const s of obj.chest.slots) {
        if (s && s.quantity > 0) items.push({ itemId: s.itemId, quantity: s.quantity });
      }
    }
    if (obj.campfire?.readySlot) {
      items.push({
        itemId: obj.campfire.readySlot.itemId,
        quantity: obj.campfire.readySlot.quantity,
      });
    }
    if (obj.campfire?.cookJob) {
      const r = getRecipeDef(obj.campfire.cookJob.recipeId);
      if (r) {
        for (const ing of r.ingredients) {
          items.push({ itemId: ing.itemId, quantity: ing.quantity });
        }
      }
    }
    if (obj.furnace) {
      if (obj.furnace.inputSlot) items.push({ ...obj.furnace.inputSlot });
      if (obj.furnace.fuelSlot) items.push({ ...obj.furnace.fuelSlot });
      if (obj.furnace.outputSlot) items.push({ ...obj.furnace.outputSlot });
    }

    this.placedObjects.delete(objId);
    return { removed: obj, returnedItems: items };
  }

  public getLastPlacedBed(): PlacedObject | null {
    let last: PlacedObject | null = null;
    for (const obj of this.placedObjects.values()) {
      if (obj.kind === 'bed') last = obj;
    }
    return last;
  }

  public getNearestLitCampfireDist(tileX: number, tileY: number): number {
    let best = Infinity;
    for (const obj of this.placedObjects.values()) {
      if (obj.campfire?.isLit) {
        const d = Math.hypot(tileX - obj.tileX, tileY - obj.tileY);
        if (d < best) best = d;
      }
    }
    return best;
  }

  public getNearestLitFurnaceDist(tileX: number, tileY: number): number {
    let best = Infinity;
    for (const obj of this.placedObjects.values()) {
      if (obj.furnace && obj.furnace.burnRemainingSec > 0) {
        const d = Math.hypot(tileX - obj.tileX, tileY - obj.tileY);
        if (d < best) best = d;
      }
    }
    return best;
  }

  public insertFurnaceSlot(
    objId: string,
    target: 'input' | 'fuel',
    itemId: string,
    qty: number
  ): { added: number; overflow: number } {
    const obj = this.placedObjects.get(objId);
    if (!obj?.furnace || qty <= 0) return { added: 0, overflow: qty };
    if (target === 'fuel' && !isFuelItem(itemId)) return { added: 0, overflow: qty };
    if (target === 'input' && !isValidFurnaceInputItem(itemId)) {
      return { added: 0, overflow: qty };
    }
    const arr: InventorySlot[] = [
      target === 'input' ? obj.furnace.inputSlot : obj.furnace.fuelSlot,
    ];
    const res = addItemToSlots(arr, itemId, qty);
    if (target === 'input') obj.furnace.inputSlot = arr[0];
    else obj.furnace.fuelSlot = arr[0];
    return res;
  }

  public serialize(): SerializedWorldChanges {
    const placed: PlacedObject[] = [];
    for (const obj of this.placedObjects.values()) {
      placed.push({
        id: obj.id,
        kind: obj.kind,
        tileX: obj.tileX,
        tileY: obj.tileY,
        elevTier: obj.elevTier,
        campfire: obj.campfire
          ? {
              burnRemainingSec: Math.round(obj.campfire.burnRemainingSec * 100) / 100,
              maxBurnSec: obj.campfire.maxBurnSec,
              isLit: obj.campfire.isLit,
              cookJob: obj.campfire.cookJob ? { ...obj.campfire.cookJob } : null,
              readySlot: cloneSlot(obj.campfire.readySlot),
            }
          : undefined,
        furnace: obj.furnace
          ? {
              inputSlot: cloneSlot(obj.furnace.inputSlot),
              fuelSlot: cloneSlot(obj.furnace.fuelSlot),
              outputSlot: cloneSlot(obj.furnace.outputSlot),
              burnRemainingSec: Math.round(obj.furnace.burnRemainingSec * 100) / 100,
              maxBurnSec: obj.furnace.maxBurnSec,
              processElapsedSec: Math.round(obj.furnace.processElapsedSec * 100) / 100,
              processDurationSec: obj.furnace.processDurationSec,
              activeRecipeId: obj.furnace.activeRecipeId,
            }
          : undefined,
        chest: obj.chest ? { slots: cloneSlots(obj.chest.slots) } : undefined,
      });
    }

    return {
      nodes: Array.from(this.nodes.values()).map((n) => ({ ...n })),
      placedObjects: placed,
      droppedItems: Array.from(this.droppedItems.values()).map((d) => ({
        id: d.id,
        itemId: d.itemId,
        quantity: d.quantity,
        tileX: d.tileX,
        tileY: d.tileY,
        elevTier: d.elevTier,
      })),
      nextIdCounter: this.nextIdCounter,
    };
  }

  public hydrate(raw: Partial<SerializedWorldChanges> | undefined): void {
    this.clear();
    if (!raw || typeof raw !== 'object') return;

    this.nextIdCounter = Math.max(1, Math.floor(Number(raw.nextIdCounter) || 1));

    if (Array.isArray(raw.nodes)) {
      for (const n of raw.nodes) {
        if (!n || typeof n.nodeId !== 'string') continue;
        this.nodes.set(n.nodeId, {
          nodeId: n.nodeId,
          hp: typeof n.hp === 'number' ? n.hp : undefined,
          depleted: Boolean(n.depleted),
          isStump: Boolean(n.isStump),
          harvestedAtGameMin:
            typeof n.harvestedAtGameMin === 'number' ? n.harvestedAtGameMin : undefined,
        });
      }
    }

    const validKinds = new Set<string>([
      'campfire',
      'crafting_table',
      'storage_chest',
      'bed',
      'furnace',
    ]);

    if (Array.isArray(raw.placedObjects)) {
      for (const o of raw.placedObjects) {
        if (!o || typeof o.id !== 'string' || !validKinds.has(o.kind)) continue;
        if (!Number.isFinite(o.tileX) || !Number.isFinite(o.tileY)) continue;

        const restored: PlacedObject = {
          id: o.id,
          kind: o.kind,
          tileX: o.tileX,
          tileY: o.tileY,
          elevTier: Math.max(0, Math.floor(Number(o.elevTier) || 0)),
        };
        if (o.kind === 'campfire') {
          const cf = o.campfire;
          restored.campfire = {
            burnRemainingSec: Math.max(0, Number(cf?.burnRemainingSec) || 0),
            maxBurnSec: Math.max(0, Number(cf?.maxBurnSec) || 0),
            isLit: Boolean(cf?.isLit && (Number(cf?.burnRemainingSec) || 0) > 0),
            cookJob:
              cf?.cookJob && getRecipeDef(cf.cookJob.recipeId)
                ? {
                    recipeId: cf.cookJob.recipeId,
                    elapsedSec: Math.max(0, Number(cf.cookJob.elapsedSec) || 0),
                    durationSec: Math.max(0.5, Number(cf.cookJob.durationSec) || 4),
                  }
                : null,
            readySlot: sanitizeSingleSlot(cf?.readySlot),
          };
        } else if (o.kind === 'furnace') {
          const fn = o.furnace;
          restored.furnace = {
            inputSlot: sanitizeSingleSlot(fn?.inputSlot),
            fuelSlot: sanitizeSingleSlot(fn?.fuelSlot),
            outputSlot: sanitizeSingleSlot(fn?.outputSlot),
            burnRemainingSec: Math.max(0, Number(fn?.burnRemainingSec) || 0),
            maxBurnSec: Math.max(0, Number(fn?.maxBurnSec) || 0),
            processElapsedSec: Math.max(0, Number(fn?.processElapsedSec) || 0),
            processDurationSec: Math.max(0, Number(fn?.processDurationSec) || 0),
            activeRecipeId:
              typeof fn?.activeRecipeId === 'string' && getRecipeDef(fn.activeRecipeId)
                ? fn.activeRecipeId
                : null,
          };
        } else if (o.kind === 'storage_chest') {
          restored.chest = {
            slots: sanitizeSlots(o.chest?.slots, BALANCE_CONFIG.INVENTORY.CHEST_SLOTS),
          };
        }

        this.placedObjects.set(restored.id, restored);
      }
    }

    if (Array.isArray(raw.droppedItems)) {
      for (const d of raw.droppedItems) {
        if (!d || typeof d.id !== 'string' || !getItemDef(d.itemId)) continue;
        const qty = Math.floor(Number(d.quantity) || 0);
        if (qty <= 0 || !Number.isFinite(d.tileX) || !Number.isFinite(d.tileY)) continue;
        this.droppedItems.set(d.id, {
          id: d.id,
          itemId: d.itemId,
          quantity: qty,
          tileX: d.tileX,
          tileY: d.tileY,
          elevTier: Math.max(0, Math.floor(Number(d.elevTier) || 0)),
        });
      }
    }
  }
}
