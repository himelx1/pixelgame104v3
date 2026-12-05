import { BALANCE_CONFIG } from '../config/balanceConfig';
import { getItemDef, ToolType, WorkstationKind } from '../data/ItemRegistry';
import { clamp } from '../math/Noise';
import { DroppedItem, PlacedObject, WorldStateManager } from '../systems/WorldStateManager';
import { BiomeId, TileFlag, VegetationInstance, WaterDepth, WaterType, WorldData } from '../world/types';
import { FacingDirection } from './PlayerController';

export type NodeActionKind = 'harvest' | 'pickup' | 'chop' | 'mine';

export type InteractionTarget =
  | {
      kind: 'workstation';
      object: PlacedObject;
      tileX: number;
      tileY: number;
      elevTier: number;
      dist: number;
      label: string;
      sublabel: string;
    }
  | {
      kind: 'dropped';
      dropped: DroppedItem;
      tileX: number;
      tileY: number;
      elevTier: number;
      dist: number;
      label: string;
      sublabel: string;
    }
  | {
      kind: 'node';
      prop: VegetationInstance;
      action: NodeActionKind;
      needsTool?: ToolType;
      tileX: number;
      tileY: number;
      elevTier: number;
      dist: number;
      label: string;
      sublabel: string;
    }
  | {
      kind: 'water';
      waterType: WaterType;
      tileX: number;
      tileY: number;
      elevTier: number;
      dist: number;
      label: string;
      sublabel: string;
    }
  | {
      kind: 'sand';
      tileX: number;
      tileY: number;
      elevTier: number;
      dist: number;
      label: string;
      sublabel: string;
    };

export interface TargetSummary {
  kind: InteractionTarget['kind'];
  label: string;
  sublabel: string;
  needsTool?: ToolType;
  blockedHint?: string;
}

const WS_LABELS: Record<WorkstationKind, { label: string; sub: string }> = {
  campfire: { label: 'Campfire', sub: 'Cook & warm' },
  crafting_table: { label: 'Craft Table', sub: 'Workstation' },
  storage_chest: { label: 'Open Chest', sub: '16 slots' },
  bed: { label: 'Use Bed', sub: 'Sleep 8PM–6AM' },
  furnace: { label: 'Furnace', sub: 'Smelt & bake' },
};

const WATER_NAMES: Record<WaterType, string> = {
  [WaterType.None]: 'Water',
  [WaterType.River]: 'Fresh river',
  [WaterType.Lake]: 'Fresh lake',
  [WaterType.Pond]: 'Fresh pond',
};

/**
 * Compute crisp 4-direction isometric facing from (fromX, fromY) toward (toX, toY).
 */
export function directionToward(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  fallback: FacingDirection = 'down'
): FacingDirection {
  const dx = toX - fromX;
  const dy = toY - fromY;
  if (Math.hypot(dx, dy) < 0.05) return fallback;
  // Project into 2:1 isometric screen axes
  const sx = dx - dy;
  const sy = (dx + dy) * 0.5;
  if (Math.abs(sx) >= Math.abs(sy) * 1.15) {
    return sx < 0 ? 'left' : 'right';
  }
  return sy < 0 ? 'up' : 'down';
}

/**
 * Find the closest reachable fresh water tile around the player (used for both
 * primary drinking and secondary waterskin filling button).
 */
export function findNearestWaterTile(
  world: WorldData,
  playerX: number,
  playerY: number,
  maxRange: number = BALANCE_CONFIG.INTERACTION.WATER_RANGE_TILES
): { tileX: number; tileY: number; elevTier: number; waterType: WaterType; dist: number } | null {
  const px = Math.floor(playerX);
  const py = Math.floor(playerY);
  const searchR = Math.ceil(maxRange) + 1;
  let best: {
    tileX: number;
    tileY: number;
    elevTier: number;
    waterType: WaterType;
    dist: number;
  } | null = null;

  for (let oy = -searchR; oy <= searchR; oy++) {
    const gy = py + oy;
    if (gy < 0 || gy >= world.size) continue;
    for (let ox = -searchR; ox <= searchR; ox++) {
      const gx = px + ox;
      if (gx < 0 || gx >= world.size) continue;
      const idx = gy * world.size + gx;
      const flags = world.tileFlags[idx];
      if ((flags & (TileFlag.FrozenWater | TileFlag.Lava)) !== 0) continue;
      const wt = world.waterType[idx] as WaterType;
      if (wt === WaterType.None) continue;
      const cx = gx + 0.5;
      const cy = gy + 0.5;
      const d = Math.hypot(cx - playerX, cy - playerY);
      if (d <= maxRange && (!best || d < best.dist)) {
        best = {
          tileX: cx,
          tileY: cy,
          elevTier: world.elevTier[idx],
          waterType: wt,
          dist: d,
        };
      }
    }
  }
  return best;
}

/**
 * Evaluate a single VegetationInstance to see if the player can currently interact with it.
 */
export function classifyResourceProp(
  prop: VegetationInstance,
  worldState: WorldStateManager,
  totalGameMin: number
): { action: NodeActionKind; label: string; sublabel: string; needsTool?: ToolType } | null {
  if (prop.resourceKind === 'decor') return null;

  const st = worldState.getNodeState(prop.nodeId);
  if (st?.depleted || st?.isStump) return null;

  const regen = prop.regenGameMin ?? 0;
  const isHarvested =
    regen > 0 &&
    st?.harvestedAtGameMin !== undefined &&
    totalGameMin - st.harvestedAtGameMin < regen;

  switch (prop.resourceKind) {
    case 'fruit_tree':
      if (!isHarvested) {
        return {
          action: 'harvest',
          label: 'Pick Apples',
          sublabel: 'By hand · regrows',
        };
      }
      // Once apples are harvested, player can also chop the tree with an axe
      return {
        action: 'chop',
        label: 'Chop Tree',
        sublabel: formatHpSub(st?.hp, prop.maxHp ?? BALANCE_CONFIG.INTERACTION.TREE_HP, 'Axe'),
        needsTool: 'axe',
      };

    case 'banana_tree':
      if (isHarvested) return null;
      return {
        action: 'harvest',
        label: 'Pick Bananas',
        sublabel: 'By hand · regrows',
      };

    case 'coconut_palm':
      if (isHarvested) return null;
      return {
        action: 'harvest',
        label: 'Pick Coconuts',
        sublabel: 'By hand · regrows',
      };

    case 'tree':
      return {
        action: 'chop',
        label: prop.kind === 'log' ? 'Chop Log' : 'Chop Tree',
        sublabel: formatHpSub(st?.hp, prop.maxHp ?? BALANCE_CONFIG.INTERACTION.TREE_HP, 'Axe'),
        needsTool: 'axe',
      };

    case 'rock':
      return {
        action: 'mine',
        label: 'Mine Rock',
        sublabel: formatHpSub(st?.hp, prop.maxHp ?? BALANCE_CONFIG.INTERACTION.ROCK_HP, 'Pickaxe'),
        needsTool: 'pickaxe',
      };

    case 'coal_rock':
      return {
        action: 'mine',
        label: 'Mine Coal',
        sublabel: formatHpSub(
          st?.hp,
          prop.maxHp ?? BALANCE_CONFIG.INTERACTION.COAL_ROCK_HP,
          'Pickaxe'
        ),
        needsTool: 'pickaxe',
      };

    case 'berry_bush':
      if (isHarvested) return null;
      return { action: 'harvest', label: 'Pick Berries', sublabel: 'By hand · regrows' };

    case 'carrot':
      if (isHarvested) return null;
      return { action: 'harvest', label: 'Pull Carrot', sublabel: 'By hand · regrows' };

    case 'potato':
      if (isHarvested) return null;
      return { action: 'harvest', label: 'Dig Potato', sublabel: 'By hand · regrows' };

    case 'tomato':
      if (isHarvested) return null;
      return { action: 'harvest', label: 'Pick Tomato', sublabel: 'By hand · regrows' };

    case 'cabbage':
      if (isHarvested) return null;
      return { action: 'harvest', label: 'Cut Cabbage', sublabel: 'By hand · regrows' };

    case 'corn':
      if (isHarvested) return null;
      return { action: 'harvest', label: 'Pick Corn', sublabel: 'By hand · regrows' };

    case 'onion':
      if (isHarvested) return null;
      return { action: 'harvest', label: 'Pull Onion', sublabel: 'By hand · regrows' };

    case 'mushroom':
      if (isHarvested) return null;
      return { action: 'harvest', label: 'Pick Mushroom', sublabel: 'By hand' };

    case 'branch':
      if (isHarvested) return null;
      return { action: 'pickup', label: 'Grab Branch', sublabel: 'Material' };

    case 'stone_pickup':
      if (isHarvested) return null;
      return { action: 'pickup', label: 'Grab Stone', sublabel: 'Material' };

    case 'fiber':
      if (isHarvested) return null;
      return { action: 'pickup', label: 'Pull Fiber', sublabel: 'Material' };

    case 'herb':
      if (isHarvested) return null;
      return { action: 'pickup', label: 'Pick Herb', sublabel: 'Wild herb' };

    default:
      return null;
  }
}

function formatHpSub(curHp: number | undefined, maxHp: number, _toolName: string): string {
  const rem = curHp ?? maxHp;
  return `${rem}/${maxHp} hits`;
}

/**
 * Scan nearby workstations, dropped items, resource nodes, water, and desert sand
 * to select the highest-priority closest contextual target.
 */
export function findBestInteractionTarget(params: {
  world: WorldData;
  worldState: WorldStateManager;
  nearbyProps: readonly VegetationInstance[];
  playerX: number;
  playerY: number;
  playerFacing: FacingDirection;
  totalGameMin: number;
  equippedTool: ToolType | null;
  /** Optional explicit world tile clicked/tapped by player */
  pointerTile?: { tileX: number; tileY: number } | null;
}): InteractionTarget | null {
  const {
    world,
    worldState,
    nearbyProps,
    playerX,
    playerY,
    totalGameMin,
    equippedTool,
    pointerTile,
  } = params;

  const ic = BALANCE_CONFIG.INTERACTION;
  let bestTarget: InteractionTarget | null = null;
  let bestScore = Infinity;

  const focusX = pointerTile ? pointerTile.tileX : playerX;
  const focusY = pointerTile ? pointerTile.tileY : playerY;
  const pTier =
    world.elevTier[
      clamp(Math.floor(playerY), 0, world.size - 1) * world.size +
        clamp(Math.floor(playerX), 0, world.size - 1)
    ];

  const consider = (target: InteractionTarget, priorityBias: number) => {
    const focusDist = Math.hypot(target.tileX - focusX, target.tileY - focusY);
    if (pointerTile && focusDist > 1.6) return;
    const score = (pointerTile ? focusDist * 1.4 : target.dist) + priorityBias;
    if (score < bestScore) {
      bestScore = score;
      bestTarget = target;
    }
  };

  // 1. Placed workstations (highest usability priority when standing beside camp)
  for (const obj of worldState.placedObjects.values()) {
    const dist = Math.hypot(obj.tileX - playerX, obj.tileY - playerY);
    if (dist > ic.WORKSTATION_RANGE_TILES) continue;
    if (Math.abs(obj.elevTier - pTier) > 1) continue;
    const info = WS_LABELS[obj.kind];
    let sub = info.sub;
    if (obj.campfire) {
      sub = obj.campfire.readySlot
        ? 'Food ready!'
        : obj.campfire.isLit
          ? `Lit · ${Math.ceil(obj.campfire.burnRemainingSec)}s`
          : 'Unlit · add fuel';
    } else if (obj.furnace) {
      sub = obj.furnace.outputSlot
        ? 'Output ready!'
        : obj.furnace.burnRemainingSec > 0
          ? `Smelting · ${Math.ceil(obj.furnace.burnRemainingSec)}s`
          : 'Idle kiln';
    }
    consider(
      {
        kind: 'workstation',
        object: obj,
        tileX: obj.tileX,
        tileY: obj.tileY,
        elevTier: obj.elevTier,
        dist,
        label: info.label,
        sublabel: sub,
      },
      -0.45
    );
  }

  // 2. Dropped item bundles
  for (const drop of worldState.droppedItems.values()) {
    const dist = Math.hypot(drop.tileX - playerX, drop.tileY - playerY);
    if (dist > ic.RANGE_TILES) continue;
    const def = getItemDef(drop.itemId);
    const name = def?.name ?? drop.itemId;
    consider(
      {
        kind: 'dropped',
        dropped: drop,
        tileX: drop.tileX,
        tileY: drop.tileY,
        elevTier: drop.elevTier,
        dist,
        label: `Take ${name}`,
        sublabel: drop.quantity > 1 ? `×${drop.quantity} dropped` : 'Dropped item',
      },
      -0.38
    );
  }

  // 3. Natural resource nodes (prefer hand-gatherables & matching equipped tool slightly)
  for (let i = 0; i < nearbyProps.length; i++) {
    const prop = nearbyProps[i];
    const dist = Math.hypot(prop.tileX - playerX, prop.tileY - playerY);
    const maxR = prop.kind === 'tree' || prop.kind === 'rock' ? ic.RANGE_TILES + 0.2 : ic.RANGE_TILES;
    if (dist > maxR) continue;
    if (Math.abs(prop.elevTier - pTier) > 1) continue;

    const classified = classifyResourceProp(prop, worldState, totalGameMin);
    if (!classified) continue;

    let bias = 0;
    if (classified.action === 'pickup' || classified.action === 'harvest') {
      bias = -0.22;
    } else if (classified.needsTool && equippedTool === classified.needsTool) {
      bias = -0.2;
    } else if (classified.needsTool && equippedTool !== classified.needsTool) {
      bias = 0.35; // Let closer hand-gatherables win when tool isn't equipped
    }

    consider(
      {
        kind: 'node',
        prop,
        action: classified.action,
        needsTool: classified.needsTool,
        tileX: prop.tileX,
        tileY: prop.tileY,
        elevTier: prop.elevTier,
        dist,
        label: classified.label,
        sublabel: classified.sublabel,
      },
      bias
    );
  }

  // 4. Nearby safe fresh water (rivers, lakes, ponds)
  const water = findNearestWaterTile(world, playerX, playerY, ic.WATER_RANGE_TILES);
  if (water && Math.abs(water.elevTier - pTier) <= 1) {
    consider(
      {
        kind: 'water',
        waterType: water.waterType,
        tileX: water.tileX,
        tileY: water.tileY,
        elevTier: water.elevTier,
        dist: water.dist,
        label: 'Drink Water',
        sublabel: WATER_NAMES[water.waterType],
      },
      0.28
    );
  }

  // 5. Fallback dry desert sand scooping (no closer target and pointer isn't targeting something else)
  if (!bestTarget && !pointerTile) {
    const gx = clamp(Math.floor(playerX), 0, world.size - 1);
    const gy = clamp(Math.floor(playerY), 0, world.size - 1);
    const idx = gy * world.size + gx;
    if (
      world.waterDepth[idx] === WaterDepth.Land &&
      (world.tileFlags[idx] & TileFlag.Lava) === 0 &&
      world.biome[idx] === BiomeId.Desert
    ) {
      bestTarget = {
        kind: 'sand',
        tileX: gx + 0.5,
        tileY: gy + 0.5,
        elevTier: world.elevTier[idx],
        dist: 0.4,
        label: 'Scoop Sand',
        sublabel: 'Dry desert ground',
      };
    }
  }

  return bestTarget;
}
