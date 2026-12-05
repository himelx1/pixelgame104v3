import { BALANCE_CONFIG } from '../config/balanceConfig';
import { WORLD_CONFIG } from '../config/worldConfig';
import { hashCoordsFloat, hashCoordsUint32 } from '../math/SeedManager';
import {
  BiomeId,
  ResourceNodeKind,
  TileFlag,
  TreeVariant,
  VegetationInstance,
  WaterType,
  WorldData,
} from './types';

export const TREE_SILHOUETTE_COUNT = 4;

interface TreeCandidate {
  cellX: number;
  cellY: number;
  tileX: number;
  tileY: number;
  priority: number;
  minDist: number;
  valid: boolean;
}

function getTreeProbabilityForBiome(
  biome: BiomeId,
  density: number,
  moist: number
): number {
  switch (biome) {
    case BiomeId.Jungle:
      return 0.44 + density * 0.48 + moist * 0.08;
    case BiomeId.Forest:
      return 0.24 + density * 0.60 + moist * 0.14;
    case BiomeId.FruitGrove:
      return 0.28 + density * 0.48 + moist * 0.1;
    case BiomeId.Meadow:
      return 0.05 + density * 0.14;
    case BiomeId.Swamp:
      return 0.14 + density * 0.24;
    case BiomeId.SnowyMountains:
      return 0.14 + density * 0.36;
    case BiomeId.RockyHighlands:
      return 0.06 + density * 0.18;
    case BiomeId.Desert:
      return 0.025 + density * 0.08 + (moist > 0.38 ? 0.14 : 0);
    case BiomeId.Volcanic:
      return 0.025 + density * 0.06;
  }
}

function getTreeMinDistForBiome(biome: BiomeId): number {
  const v = WORLD_CONFIG.VEGETATION;
  switch (biome) {
    case BiomeId.Jungle:
      return v.treeMinDistJungle;
    case BiomeId.FruitGrove:
      return v.treeMinDistOrchard;
    case BiomeId.Desert:
    case BiomeId.Volcanic:
      return v.treeMinDistDesert;
    case BiomeId.SnowyMountains:
    case BiomeId.RockyHighlands:
      return v.treeMinDistSnow;
    case BiomeId.Swamp:
      return v.treeMinDistSwamp;
    default:
      return v.treeMinDistForest;
  }
}

/**
 * Evaluate a single deterministic spatial hash cell for tree placement across all 9 V3 biomes.
 * Keeps paths, clearings, landmarks, lava, and steep cliffs unobstructed.
 */
function evalTreeCandidate(
  world: WorldData,
  treeSeed: number,
  cellX: number,
  cellY: number
): TreeCandidate {
  const cellSize = WORLD_CONFIG.VEGETATION.treeCellSize;
  const baseX = cellX * cellSize;
  const baseY = cellY * cellSize;

  const jx = hashCoordsFloat(treeSeed, cellX, cellY, 1) * (cellSize - 0.15) + 0.075;
  const jy = hashCoordsFloat(treeSeed, cellX, cellY, 2) * (cellSize - 0.15) + 0.075;
  const tileX = baseX + jx;
  const tileY = baseY + jy;
  const gx = Math.floor(tileX);
  const gy = Math.floor(tileY);

  const invalid: TreeCandidate = {
    cellX,
    cellY,
    tileX,
    tileY,
    priority: -1,
    minDist: 2.5,
    valid: false,
  };

  const margin = 3;
  if (gx < margin || gy < margin || gx >= world.size - margin || gy >= world.size - margin) {
    return invalid;
  }

  const idx = gy * world.size + gx;
  if (world.waterType[idx] !== WaterType.None) return invalid;

  const flags = world.tileFlags[idx];
  // Never spawn blocking trees on paths, mountain trails, pass ramps, lava, landmarks, or natural clearings
  if (
    (flags &
      (TileFlag.Lava |
        TileFlag.Path |
        TileFlag.MountainTrail |
        TileFlag.PassRamp |
        TileFlag.Landmark |
        TileFlag.Clearing)) !==
    0
  ) {
    return invalid;
  }

  const t0 = world.elevTier[idx];
  const nearWater =
    world.waterType[idx - 1] !== WaterType.None ||
    world.waterType[idx + 1] !== WaterType.None ||
    world.waterType[idx - world.size] !== WaterType.None ||
    world.waterType[idx + world.size] !== WaterType.None;
  if (nearWater && hashCoordsFloat(treeSeed, cellX, cellY, 9) < 0.42) {
    return invalid;
  }

  const steepCliff =
    Math.abs(t0 - world.elevTier[idx + 1]) >= 2 ||
    Math.abs(t0 - world.elevTier[idx - 1]) >= 2 ||
    Math.abs(t0 - world.elevTier[idx + world.size]) >= 2 ||
    Math.abs(t0 - world.elevTier[idx - world.size]) >= 2;
  if (steepCliff) return invalid;

  const sdx = tileX - world.spawn.tileX;
  const sdy = tileY - world.spawn.tileY;
  if (sdx * sdx + sdy * sdy < 5.5) return invalid;

  const elev = world.elevation[idx];
  if (elev > 0.90) return invalid;

  const b1 = world.biome[idx] as BiomeId;
  const b2 = world.secondaryBiome[idx] as BiomeId;
  const w2 = world.secondaryBlend[idx] / 255;
  const w1 = 1 - w2;
  const density = world.vegDensity[idx] / 255;
  const moist = world.moisture[idx];

  const probability =
    getTreeProbabilityForBiome(b1, density, moist) * w1 +
    getTreeProbabilityForBiome(b2, density, moist) * w2;

  const probFinal = nearWater ? Math.min(0.92, probability * 1.15) : probability;
  const roll = hashCoordsFloat(treeSeed, cellX, cellY, 3);
  if (roll > probFinal) return invalid;

  const minDist =
    getTreeMinDistForBiome(b1) * w1 + getTreeMinDistForBiome(b2) * w2;

  return {
    cellX,
    cellY,
    tileX,
    tileY,
    priority: hashCoordsFloat(treeSeed, cellX, cellY, 4),
    minDist,
    valid: true,
  };
}

function pickTreeVariant(
  world: WorldData,
  idx: number,
  rollA: number,
  rollB: number
): { variant: TreeVariant; activeBiome: BiomeId } {
  const b1 = world.biome[idx] as BiomeId;
  const b2 = world.secondaryBiome[idx] as BiomeId;
  const w2 = world.secondaryBlend[idx] / 255;
  const activeBiome = rollA < w2 ? b2 : b1;
  const autumn = world.autumnField[idx] / 255;
  const temp = world.temperature[idx];
  const elev = world.elevation[idx];

  switch (activeBiome) {
    case BiomeId.Jungle:
      if (rollB < 0.56) return { variant: 'jungle_canopy', activeBiome };
      if (rollB < 0.82) return { variant: 'normal_deep', activeBiome };
      return { variant: 'oak', activeBiome };

    case BiomeId.FruitGrove:
      if (rollB < 0.58) return { variant: 'normal_green', activeBiome };
      if (rollB < 0.82) return { variant: 'oak', activeBiome };
      return { variant: 'birch', activeBiome };

    case BiomeId.Meadow:
      if (rollB < 0.45) return { variant: 'birch', activeBiome };
      if (rollB < 0.78) return { variant: 'oak', activeBiome };
      return { variant: 'normal_green', activeBiome };

    case BiomeId.Swamp:
      if (rollB < 0.65) return { variant: 'swamp_willow', activeBiome };
      if (rollB < 0.85) return { variant: 'normal_deep', activeBiome };
      return { variant: 'winter_bare', activeBiome };

    case BiomeId.Desert:
      return {
        variant: rollB < 0.55 ? 'desert_dry' : 'desert_sparse',
        activeBiome,
      };

    case BiomeId.SnowyMountains:
      if (rollB < 0.54) return { variant: 'pine_snow', activeBiome };
      return {
        variant: rollB < (temp < 0.18 ? 0.86 : 0.74) ? 'winter_bare' : 'snow_frosted',
        activeBiome,
      };

    case BiomeId.RockyHighlands:
      if (rollB < 0.58) return { variant: 'pine', activeBiome };
      if (rollB < 0.82) return { variant: 'birch', activeBiome };
      return { variant: 'winter_bare', activeBiome };

    case BiomeId.Volcanic:
      return {
        variant: rollB < 0.72 ? 'volcanic_scorched' : 'winter_bare',
        activeBiome,
      };

    case BiomeId.Forest:
    default:
      if ((temp < 0.44 || elev > 0.60) && rollB < 0.34) {
        return { variant: 'pine', activeBiome };
      }
      if (autumn > 0.64 && rollB < (autumn - 0.56) * 2.1) {
        return {
          variant: rollB < 0.36 ? 'autumn_orange' : 'autumn_yellow',
          activeBiome,
        };
      }
      if (rollB < 0.34) return { variant: 'normal_green', activeBiome };
      if (rollB < 0.58) return { variant: 'oak', activeBiome };
      if (rollB < 0.80) return { variant: 'birch', activeBiome };
      return { variant: 'normal_deep', activeBiome };
  }
}

/**
 * Resolve natural regeneration duration (in game minutes) directly from a stable nodeId prefix.
 */
export function getRegenMinutesForNodeId(nodeId: string): number {
  const ic = BALANCE_CONFIG.INTERACTION;
  if (
    nodeId.startsWith('tf_') ||
    nodeId.startsWith('tfb_') ||
    nodeId.startsWith('tfc_')
  ) {
    return ic.FRUIT_REGEN_GAME_MIN;
  }
  if (nodeId.startsWith('bb_')) return ic.BERRY_REGEN_GAME_MIN;
  if (nodeId.startsWith('vg_')) return ic.VEG_REGEN_GAME_MIN;
  if (nodeId.startsWith('gr_')) return ic.GROUND_REGEN_GAME_MIN;
  return 0;
}

/**
 * Deterministically generate all V3 trees, fruit/jungle palms, desert cacti, swamp cattails,
 * icy spires, volcanic obsidian/coal rocks, berry bushes, wild vegetables & pickups for a 32x32 chunk.
 */
export function generateChunkVegetation(
  world: WorldData,
  chunkX: number,
  chunkY: number
): VegetationInstance[] {
  const cs = world.chunkSize;
  const startX = chunkX * cs;
  const startY = chunkY * cs;
  const endX = startX + cs;
  const endY = startY + cs;

  const treeSeed = (world.rootSeed ^ 0x51a7c291) >>> 0;
  const bushSeed = (world.rootSeed ^ 0x2b9e44d3) >>> 0;
  const rockSeed = (world.rootSeed ^ 0x7c318fa5) >>> 0;
  const logSeed = (world.rootSeed ^ 0x19d6b3e7) >>> 0;
  const forageSeed = (world.rootSeed ^ 0x4f83a15b) >>> 0;
  const tropicalSeed = (world.rootSeed ^ 0x6a92e51d) >>> 0;

  const ic = BALANCE_CONFIG.INTERACTION;
  const instances: VegetationInstance[] = [];
  const treePositions: Array<[number, number]> = [];

  // 1. Primary trees across all biomes (+ abundant apple fruit trees in Fruit Grove & Forest)
  const cellSize = WORLD_CONFIG.VEGETATION.treeCellSize;
  const minCellX = Math.floor(startX / cellSize) - 1;
  const maxCellX = Math.floor((endX - 1) / cellSize) + 1;
  const minCellY = Math.floor(startY / cellSize) - 1;
  const maxCellY = Math.floor((endY - 1) / cellSize) + 1;

  const cw = maxCellX - minCellX + 1;
  const ch = maxCellY - minCellY + 1;
  const cands = new Array<TreeCandidate>(cw * ch);

  for (let cy = minCellY; cy <= maxCellY; cy++) {
    for (let cx = minCellX; cx <= maxCellX; cx++) {
      cands[(cy - minCellY) * cw + (cx - minCellX)] = evalTreeCandidate(
        world,
        treeSeed,
        cx,
        cy
      );
    }
  }

  for (let cy = minCellY; cy <= maxCellY; cy++) {
    for (let cx = minCellX; cx <= maxCellX; cx++) {
      const c = cands[(cy - minCellY) * cw + (cx - minCellX)];
      if (!c.valid) continue;

      let blocked = false;
      for (let ny = -1; ny <= 1 && !blocked; ny++) {
        const ry = cy + ny;
        if (ry < minCellY || ry > maxCellY) continue;
        for (let nx = -1; nx <= 1; nx++) {
          if (nx === 0 && ny === 0) continue;
          const rx = cx + nx;
          if (rx < minCellX || rx > maxCellX) continue;
          const other = cands[(ry - minCellY) * cw + (rx - minCellX)];
          if (!other.valid) continue;
          const req = Math.max(c.minDist, other.minDist);
          const dx = c.tileX - other.tileX;
          const dy = c.tileY - other.tileY;
          if (dx * dx + dy * dy < req * req) {
            if (
              other.priority > c.priority ||
              (other.priority === c.priority &&
                (other.cellY < c.cellY || (other.cellY === c.cellY && other.cellX < c.cellX)))
            ) {
              blocked = true;
              break;
            }
          }
        }
      }
      if (blocked) continue;

      treePositions.push([c.tileX, c.tileY]);

      if (c.tileX < startX || c.tileX >= endX || c.tileY < startY || c.tileY >= endY) {
        continue;
      }

      const gx = Math.floor(c.tileX);
      const gy = Math.floor(c.tileY);
      const idx = gy * world.size + gx;
      const rollA = hashCoordsFloat(treeSeed, cx, cy, 5);
      const rollB = hashCoordsFloat(treeSeed, cx, cy, 6);
      const { variant, activeBiome } = pickTreeVariant(world, idx, rollA, rollB);
      const silhouette = hashCoordsUint32(treeSeed, cx, cy, 7) % TREE_SILHOUETTE_COUNT;
      let scaleJitter = 0.88 + hashCoordsFloat(treeSeed, cx, cy, 8) * 0.24;
      if (variant === 'jungle_canopy') {
        scaleJitter *= 1.12;
      }
      const flipX = (hashCoordsUint32(treeSeed, cx, cy, 10) & 1) === 1;

      const fruitChance = activeBiome === BiomeId.FruitGrove ? 0.65 : 0.28;
      const isFruitTree =
        variant === 'normal_green' &&
        hashCoordsFloat(forageSeed, cx, cy, 31) < fruitChance;

      const baseTex = `tree_${variant}_${silhouette}`;

      instances.push({
        id: hashCoordsUint32(treeSeed, cx, cy, 11),
        nodeId: isFruitTree ? `tf_${cx}_${cy}` : `tr_${cx}_${cy}`,
        kind: 'tree',
        resourceKind: isFruitTree ? 'fruit_tree' : 'tree',
        textureKey: isFruitTree ? `tree_apple_${silhouette}` : baseTex,
        emptyTextureKey: isFruitTree ? baseTex : undefined,
        shadowKey:
          variant === 'desert_dry' ||
          variant === 'winter_bare' ||
          variant === 'volcanic_scorched'
            ? 'shadow_tree_sparse'
            : 'shadow_tree',
        tileX: c.tileX,
        tileY: c.tileY,
        elevTier: world.elevTier[idx],
        scale: scaleJitter,
        flipX,
        collisionRadius: variant === 'jungle_canopy' ? 0.38 : 0.34,
        shadowScale: scaleJitter * (silhouette === 2 ? 0.92 : 1.0),
        maxHp: ic.TREE_HP,
        regenGameMin: isFruitTree ? ic.FRUIT_REGEN_GAME_MIN : undefined,
      });
    }
  }

  const tooCloseToTree = (tx: number, ty: number, minR: number): boolean => {
    const rSq = minR * minR;
    for (let i = 0; i < treePositions.length; i++) {
      const dx = treePositions[i][0] - tx;
      const dy = treePositions[i][1] - ty;
      if (dx * dx + dy * dy < rSq) return true;
    }
    return false;
  };

  // 1b. Tropical Palms & Fruit Trees (Banana trees in Jungle & Fruit Grove, Coconut palms along Jungle & Desert oases)
  const tropCellSize = 5;
  const tMinX = Math.floor(startX / tropCellSize);
  const tMaxX = Math.floor((endX - 1) / tropCellSize);
  const tMinY = Math.floor(startY / tropCellSize);
  const tMaxY = Math.floor((endY - 1) / tropCellSize);

  for (let cy = tMinY; cy <= tMaxY; cy++) {
    for (let cx = tMinX; cx <= tMaxX; cx++) {
      const jx = 0.4 + hashCoordsFloat(tropicalSeed, cx, cy, 1) * (tropCellSize - 0.8);
      const jy = 0.4 + hashCoordsFloat(tropicalSeed, cx, cy, 2) * (tropCellSize - 0.8);
      const tx = cx * tropCellSize + jx;
      const ty = cy * tropCellSize + jy;
      if (tx < startX || tx >= endX || ty < startY || ty >= endY) continue;

      const gx = Math.floor(tx);
      const gy = Math.floor(ty);
      if (gx < 3 || gy < 3 || gx >= world.size - 3 || gy >= world.size - 3) continue;

      const idx = gy * world.size + gx;
      if (world.waterType[idx] !== WaterType.None) continue;
      if (
        (world.tileFlags[idx] &
          (TileFlag.Lava | TileFlag.Path | TileFlag.MountainTrail | TileFlag.Landmark)) !==
        0
      ) {
        continue;
      }

      const b = world.biome[idx] as BiomeId;
      if (b === BiomeId.SnowyMountains || b === BiomeId.Volcanic || b === BiomeId.RockyHighlands) {
        continue;
      }

      const t0 = world.elevTier[idx];
      const steepCliff =
        Math.abs(t0 - world.elevTier[idx + 1]) >= 2 ||
        Math.abs(t0 - world.elevTier[idx - 1]) >= 2 ||
        Math.abs(t0 - world.elevTier[idx + world.size]) >= 2 ||
        Math.abs(t0 - world.elevTier[idx - world.size]) >= 2;
      if (steepCliff) continue;

      const sdx = tx - world.spawn.tileX;
      const sdy = ty - world.spawn.tileY;
      if (sdx * sdx + sdy * sdy < 9) continue;
      if (tooCloseToTree(tx, ty, 1.38)) continue;

      let nearWater2 = false;
      for (let oy = -3; oy <= 3 && !nearWater2; oy++) {
        for (let ox = -3; ox <= 3; ox++) {
          if (world.waterType[(gy + oy) * world.size + (gx + ox)] !== WaterType.None) {
            nearWater2 = true;
            break;
          }
        }
      }

      const roll = hashCoordsFloat(tropicalSeed, cx, cy, 3);
      const flipX = (hashCoordsUint32(tropicalSeed, cx, cy, 4) & 1) === 1;
      const scaleJitter = 0.94 + hashCoordsFloat(tropicalSeed, cx, cy, 5) * 0.14;

      const coconutEligible =
        nearWater2 &&
        (b === BiomeId.Jungle || b === BiomeId.Desert || (b === BiomeId.FruitGrove && roll < 0.25));
      if (coconutEligible && roll < 0.44) {
        treePositions.push([tx, ty]);
        instances.push({
          id: hashCoordsUint32(tropicalSeed, cx, cy, 6),
          nodeId: `tfc_${cx}_${cy}`,
          kind: 'tree',
          resourceKind: 'coconut_palm',
          textureKey: 'tree_coconut_ready',
          emptyTextureKey: 'tree_coconut_empty',
          shadowKey: 'shadow_tree_sparse',
          tileX: tx,
          tileY: ty,
          elevTier: t0,
          scale: scaleJitter,
          flipX,
          collisionRadius: 0.28,
          shadowScale: scaleJitter * 0.92,
          maxHp: ic.TREE_HP,
          regenGameMin: ic.FRUIT_REGEN_GAME_MIN,
        });
        continue;
      }

      const bananaChance =
        b === BiomeId.Jungle ? 0.34 : b === BiomeId.FruitGrove ? 0.28 : b === BiomeId.Forest ? 0.08 : 0;
      if (bananaChance > 0 && roll < bananaChance) {
        treePositions.push([tx, ty]);
        instances.push({
          id: hashCoordsUint32(tropicalSeed, cx, cy, 7),
          nodeId: `tfb_${cx}_${cy}`,
          kind: 'tree',
          resourceKind: 'banana_tree',
          textureKey: 'tree_banana_ready',
          emptyTextureKey: 'tree_banana_empty',
          shadowKey: 'shadow_tree',
          tileX: tx,
          tileY: ty,
          elevTier: t0,
          scale: scaleJitter,
          flipX,
          collisionRadius: 0.28,
          shadowScale: scaleJitter * 0.9,
          maxHp: ic.TREE_HP,
          regenGameMin: ic.FRUIT_REGEN_GAME_MIN,
        });
      }
    }
  }

  // 2. Per-tile Rocks, Cacti, Ice Formations, Swamp Cattails, Bushes, Logs & Forage
  for (let ly = 0; ly < cs; ly++) {
    const gy = startY + ly;
    if (gy < 3 || gy >= world.size - 3) continue;
    const row = gy * world.size;
    for (let lx = 0; lx < cs; lx++) {
      const gx = startX + lx;
      if (gx < 3 || gx >= world.size - 3) continue;
      const idx = row + gx;

      if (world.waterType[idx] !== WaterType.None) continue;
      const flags = world.tileFlags[idx];
      if ((flags & TileFlag.Lava) !== 0) continue;

      const t0 = world.elevTier[idx];
      const onCliff =
        t0 !== world.elevTier[idx + 1] || t0 !== world.elevTier[idx + world.size];

      const sdx = gx + 0.5 - world.spawn.tileX;
      const sdy = gy + 0.5 - world.spawn.tileY;
      const spawnDistSq = sdx * sdx + sdy * sdy;
      if (spawnDistSq < 4.0) continue;

      const dominant = world.biome[idx] as BiomeId;
      const density = world.vegDensity[idx] / 255;
      const elev = world.elevation[idx];
      const onTrail = (flags & (TileFlag.Path | TileFlag.MountainTrail | TileFlag.PassRamp)) !== 0;

      // Keep trails walkable; only allow sparse ground pickups near clearings
      if (onTrail) continue;

      // Landmark stone cairn placed beside plaza edge without blocking center
      if ((flags & TileFlag.Landmark) !== 0) {
        if (!onCliff && hashCoordsFloat(rockSeed, gx, gy, 99) < 0.08) {
          instances.push({
            id: hashCoordsUint32(rockSeed, gx, gy, 98),
            nodeId: `lm_cairn_${gx}_${gy}`,
            kind: 'rock',
            resourceKind: 'decor',
            textureKey: 'prop_cairn',
            shadowKey: 'shadow_small',
            tileX: gx + 0.5,
            tileY: gy + 0.5,
            elevTier: t0,
            scale: 1.0,
            flipX: false,
            collisionRadius: 0.25,
            shadowScale: 0.9,
          });
        }
        continue;
      }

      // --- Rocks & Coal / Volcanic Basalt Formations ---
      let rockChance = 0.008 + (elev > 0.58 ? (elev - 0.58) * 0.075 : 0);
      if (dominant === BiomeId.RockyHighlands) rockChance = 0.044 + (elev - 0.45) * 0.04;
      else if (dominant === BiomeId.Volcanic) rockChance = 0.036;
      else if (dominant === BiomeId.Desert) rockChance = 0.015;
      else if (dominant === BiomeId.SnowyMountains) rockChance = 0.022;
      else if (dominant === BiomeId.Meadow || dominant === BiomeId.FruitGrove) rockChance = 0.006;

      if (!onCliff && (flags & TileFlag.Clearing) === 0 && hashCoordsFloat(rockSeed, gx, gy, 1) < rockChance) {
        const tx = gx + 0.25 + hashCoordsFloat(rockSeed, gx, gy, 2) * 0.5;
        const ty = gy + 0.25 + hashCoordsFloat(rockSeed, gx, gy, 3) * 0.5;
        if (!tooCloseToTree(tx, ty, 0.95)) {
          const v = hashCoordsUint32(rockSeed, gx, gy, 4) % 3;
          const isLarge = v === 0;

          // Snowy Mountains occasionally form crystalline ice formations
          if (
            dominant === BiomeId.SnowyMountains &&
            hashCoordsFloat(rockSeed, gx, gy, 19) < 0.28
          ) {
            const iv = hashCoordsUint32(rockSeed, gx, gy, 20) % 2;
            instances.push({
              id: hashCoordsUint32(rockSeed, gx, gy, 5),
              nodeId: `rk_${gx}_${gy}`,
              kind: 'rock',
              resourceKind: 'rock',
              textureKey: `prop_ice_${iv}`,
              shadowKey: 'shadow_med',
              tileX: tx,
              tileY: ty,
              elevTier: t0,
              scale: 0.96 + hashCoordsFloat(rockSeed, gx, gy, 6) * 0.18,
              flipX: (hashCoordsUint32(rockSeed, gx, gy, 7) & 1) === 1,
              collisionRadius: 0.30,
              shadowScale: 0.95,
              maxHp: ic.ROCK_HP,
            });
            continue;
          }

          const rockStyle =
            dominant === BiomeId.Desert
              ? 'desert'
              : dominant === BiomeId.SnowyMountains
                ? 'snow'
                : dominant === BiomeId.Volcanic
                  ? 'volcanic'
                  : 'normal';
          const coalChance =
            dominant === BiomeId.RockyHighlands
              ? 0.42
              : dominant === BiomeId.Volcanic
                ? 0.38
                : elev > 0.55
                  ? 0.34
                  : 0.22;
          const isCoal =
            rockStyle !== 'desert' &&
            rockStyle !== 'volcanic' &&
            hashCoordsFloat(forageSeed, gx, gy, 41) < coalChance;

          instances.push({
            id: hashCoordsUint32(rockSeed, gx, gy, 5),
            nodeId: `rk_${gx}_${gy}`,
            kind: 'rock',
            resourceKind: isCoal ? 'coal_rock' : 'rock',
            textureKey: isCoal ? `rock_coal_${v}` : `rock_${rockStyle}_${v}`,
            shadowKey: isLarge ? 'shadow_med' : 'shadow_small',
            tileX: tx,
            tileY: ty,
            elevTier: t0,
            scale: 0.92 + hashCoordsFloat(rockSeed, gx, gy, 6) * 0.18,
            flipX: (hashCoordsUint32(rockSeed, gx, gy, 7) & 1) === 1,
            collisionRadius: isLarge ? 0.36 : 0.22,
            shadowScale: 1,
            maxHp: isCoal ? ic.COAL_ROCK_HP : ic.ROCK_HP,
          });
          continue;
        }
      }

      // --- Desert Cacti ---
      if (
        !onCliff &&
        dominant === BiomeId.Desert &&
        world.moisture[idx] < 0.38 &&
        hashCoordsFloat(bushSeed, gx, gy, 21) < 0.022
      ) {
        const tx = gx + 0.25 + hashCoordsFloat(bushSeed, gx, gy, 22) * 0.5;
        const ty = gy + 0.25 + hashCoordsFloat(bushSeed, gx, gy, 23) * 0.5;
        if (!tooCloseToTree(tx, ty, 0.9)) {
          const cv = hashCoordsUint32(bushSeed, gx, gy, 24) % 3;
          instances.push({
            id: hashCoordsUint32(bushSeed, gx, gy, 25),
            nodeId: `bs_${gx}_${gy}`,
            kind: 'bush',
            resourceKind: 'decor',
            textureKey: `prop_cactus_${cv}`,
            shadowKey: 'shadow_small',
            tileX: tx,
            tileY: ty,
            elevTier: t0,
            scale: 0.95 + hashCoordsFloat(bushSeed, gx, gy, 26) * 0.18,
            flipX: (hashCoordsUint32(bushSeed, gx, gy, 27) & 1) === 1,
            collisionRadius: 0.20,
            shadowScale: 0.85,
          });
          continue;
        }
      }

      // --- Swamp & Shoreline Cattails / Reeds ---
      if (!onCliff && (dominant === BiomeId.Swamp || dominant === BiomeId.Jungle)) {
        const adjWater =
          world.waterType[idx - 1] !== WaterType.None ||
          world.waterType[idx + 1] !== WaterType.None ||
          world.waterType[idx - world.size] !== WaterType.None ||
          world.waterType[idx + world.size] !== WaterType.None;
        if (adjWater && hashCoordsFloat(bushSeed, gx, gy, 33) < 0.24) {
          const tv = hashCoordsUint32(bushSeed, gx, gy, 34) % 2;
          instances.push({
            id: hashCoordsUint32(bushSeed, gx, gy, 35),
            nodeId: `bs_${gx}_${gy}`,
            kind: 'plant',
            resourceKind: 'fiber',
            textureKey: `prop_cattail_${tv}`,
            shadowKey: 'shadow_small',
            tileX: gx + 0.25 + hashCoordsFloat(bushSeed, gx, gy, 36) * 0.5,
            tileY: gy + 0.25 + hashCoordsFloat(bushSeed, gx, gy, 37) * 0.5,
            elevTier: t0,
            scale: 1.0,
            flipX: (hashCoordsUint32(bushSeed, gx, gy, 38) & 1) === 1,
            collisionRadius: 0,
            shadowScale: 0.55,
          });
          continue;
        }
      }

      // --- Bushes & Harvestable Berry Bushes ---
      let bushChance = 0.02 + density * 0.044;
      if (dominant === BiomeId.FruitGrove) bushChance = 0.045 + density * 0.05;
      else if (dominant === BiomeId.Jungle) bushChance = 0.052 + density * 0.055;
      else if (dominant === BiomeId.Meadow) bushChance = 0.028 + density * 0.032;
      else if (dominant === BiomeId.Desert || dominant === BiomeId.Volcanic) bushChance = 0.01 + density * 0.014;
      else if (dominant === BiomeId.SnowyMountains || dominant === BiomeId.RockyHighlands) bushChance = 0.012 + density * 0.02;

      if (!onCliff && (flags & TileFlag.Clearing) === 0 && hashCoordsFloat(bushSeed, gx, gy, 1) < bushChance) {
        const tx = gx + 0.2 + hashCoordsFloat(bushSeed, gx, gy, 2) * 0.6;
        const ty = gy + 0.2 + hashCoordsFloat(bushSeed, gx, gy, 3) * 0.6;
        if (!tooCloseToTree(tx, ty, 0.85)) {
          let key = 'bush_green_0';
          let resKind: ResourceNodeKind = 'decor';
          let emptyKey: string | undefined;
          let nodeId = `bs_${gx}_${gy}`;
          let regen: number | undefined;
          const sub = hashCoordsFloat(bushSeed, gx, gy, 5);

          if (dominant === BiomeId.Desert || dominant === BiomeId.Volcanic) {
            key = `bush_desert_${sub < 0.5 ? 0 : 1}`;
          } else if (dominant === BiomeId.SnowyMountains || dominant === BiomeId.RockyHighlands) {
            key = `bush_snow_${sub < 0.5 ? 0 : 1}`;
          } else {
            const berryThresh = dominant === BiomeId.FruitGrove ? 0.42 : 0.68;
            if (sub >= berryThresh) {
              key = 'bush_berry';
              resKind = 'berry_bush';
              emptyKey = 'bush_berry_empty';
              nodeId = `bb_${gx}_${gy}`;
              regen = ic.BERRY_REGEN_GAME_MIN;
            } else if (sub < (dominant === BiomeId.Meadow ? 0.48 : 0.28)) {
              key = 'bush_flower';
            } else if (sub < 0.52) {
              key = 'bush_green_0';
            } else {
              key = 'bush_green_1';
            }
          }

          instances.push({
            id: hashCoordsUint32(bushSeed, gx, gy, 6),
            nodeId,
            kind: 'bush',
            resourceKind: resKind,
            textureKey: key,
            emptyTextureKey: emptyKey,
            shadowKey: 'shadow_small',
            tileX: tx,
            tileY: ty,
            elevTier: t0,
            scale: 0.9 + hashCoordsFloat(bushSeed, gx, gy, 7) * 0.2,
            flipX: (hashCoordsUint32(bushSeed, gx, gy, 8) & 1) === 1,
            collisionRadius: 0.16,
            shadowScale: 0.95,
            regenGameMin: regen,
          });
          continue;
        }
      }

      // --- Fallen hollow logs (Forest, Jungle, Swamp) ---
      if (
        !onCliff &&
        (dominant === BiomeId.Forest ||
          dominant === BiomeId.Jungle ||
          dominant === BiomeId.Swamp) &&
        density > 0.45
      ) {
        if (hashCoordsFloat(logSeed, gx, gy, 1) < 0.0052) {
          const tx = gx + 0.3 + hashCoordsFloat(logSeed, gx, gy, 2) * 0.4;
          const ty = gy + 0.3 + hashCoordsFloat(logSeed, gx, gy, 3) * 0.4;
          if (!tooCloseToTree(tx, ty, 1.15)) {
            instances.push({
              id: hashCoordsUint32(logSeed, gx, gy, 4),
              nodeId: `lg_${gx}_${gy}`,
              kind: 'log',
              resourceKind: 'tree',
              textureKey: 'prop_log_0',
              shadowKey: 'shadow_med',
              tileX: tx,
              tileY: ty,
              elevTier: t0,
              scale: 1,
              flipX: (hashCoordsUint32(logSeed, gx, gy, 5) & 1) === 1,
              collisionRadius: 0.28,
              shadowScale: 0.95,
              maxHp: 2,
            });
            continue;
          }
        }
      }

      if (onCliff) continue;

      // --- V2/V3 Wild Vegetables, Mushrooms & Herbs ---
      const fRoll = hashCoordsFloat(forageSeed, gx, gy, 1);
      const spawnBonus = spawnDistSq < 225 ? 1.8 : 1.0;
      const vegBiomeMult =
        dominant === BiomeId.FruitGrove
          ? 1.9
          : dominant === BiomeId.Meadow
            ? 1.35
            : dominant === BiomeId.Forest || dominant === BiomeId.Jungle
              ? 1.0
              : dominant === BiomeId.Swamp
                ? 0.65
                : 0;

      if (vegBiomeMult > 0 && fRoll < 0.022 * vegBiomeMult * spawnBonus) {
        const tx = gx + 0.28 + hashCoordsFloat(forageSeed, gx, gy, 2) * 0.44;
        const ty = gy + 0.28 + hashCoordsFloat(forageSeed, gx, gy, 3) * 0.44;
        if (!tooCloseToTree(tx, ty, 0.72)) {
          const pick = hashCoordsFloat(forageSeed, gx, gy, 4);
          const idHash = hashCoordsUint32(forageSeed, gx, gy, 5);
          const flipX = (hashCoordsUint32(forageSeed, gx, gy, 6) & 1) === 1;

          // Swamp strongly favors mushrooms
          if (dominant === BiomeId.Swamp || pick >= 0.88) {
            instances.push({
              id: idHash,
              nodeId: `gr_m_${gx}_${gy}`,
              kind: 'plant',
              resourceKind: 'mushroom',
              textureKey: 'plant_mushroom_ready',
              shadowKey: 'shadow_small',
              tileX: tx,
              tileY: ty,
              elevTier: t0,
              scale: 0.95,
              flipX,
              collisionRadius: 0,
              shadowScale: 0.45,
              regenGameMin: ic.VEG_REGEN_GAME_MIN,
            });
          } else if (pick < 0.16) {
            instances.push({
              id: idHash,
              nodeId: `vg_c_${gx}_${gy}`,
              kind: 'plant',
              resourceKind: 'carrot',
              textureKey: 'plant_carrot_ready',
              emptyTextureKey: 'plant_carrot_empty',
              shadowKey: 'shadow_small',
              tileX: tx,
              tileY: ty,
              elevTier: t0,
              scale: 0.96,
              flipX,
              collisionRadius: 0,
              shadowScale: 0.55,
              regenGameMin: ic.VEG_REGEN_GAME_MIN,
            });
          } else if (pick < 0.32) {
            instances.push({
              id: idHash,
              nodeId: `vg_p_${gx}_${gy}`,
              kind: 'plant',
              resourceKind: 'potato',
              textureKey: 'plant_potato_ready',
              emptyTextureKey: 'plant_potato_empty',
              shadowKey: 'shadow_small',
              tileX: tx,
              tileY: ty,
              elevTier: t0,
              scale: 0.96,
              flipX,
              collisionRadius: 0,
              shadowScale: 0.55,
              regenGameMin: ic.VEG_REGEN_GAME_MIN,
            });
          } else if (pick < 0.47) {
            instances.push({
              id: idHash,
              nodeId: `vg_t_${gx}_${gy}`,
              kind: 'plant',
              resourceKind: 'tomato',
              textureKey: 'plant_tomato_ready',
              emptyTextureKey: 'plant_tomato_empty',
              shadowKey: 'shadow_small',
              tileX: tx,
              tileY: ty,
              elevTier: t0,
              scale: 0.98,
              flipX,
              collisionRadius: 0,
              shadowScale: 0.58,
              regenGameMin: ic.VEG_REGEN_GAME_MIN,
            });
          } else if (pick < 0.62) {
            instances.push({
              id: idHash,
              nodeId: `vg_b_${gx}_${gy}`,
              kind: 'plant',
              resourceKind: 'cabbage',
              textureKey: 'plant_cabbage_ready',
              emptyTextureKey: 'plant_cabbage_empty',
              shadowKey: 'shadow_small',
              tileX: tx,
              tileY: ty,
              elevTier: t0,
              scale: 0.96,
              flipX,
              collisionRadius: 0,
              shadowScale: 0.56,
              regenGameMin: ic.VEG_REGEN_GAME_MIN,
            });
          } else if (pick < 0.76) {
            instances.push({
              id: idHash,
              nodeId: `vg_n_${gx}_${gy}`,
              kind: 'plant',
              resourceKind: 'corn',
              textureKey: 'plant_corn_ready',
              emptyTextureKey: 'plant_corn_empty',
              shadowKey: 'shadow_small',
              tileX: tx,
              tileY: ty,
              elevTier: t0,
              scale: 1.04,
              flipX,
              collisionRadius: 0,
              shadowScale: 0.58,
              regenGameMin: ic.VEG_REGEN_GAME_MIN,
            });
          } else {
            instances.push({
              id: idHash,
              nodeId: `vg_o_${gx}_${gy}`,
              kind: 'plant',
              resourceKind: 'onion',
              textureKey: 'plant_onion_ready',
              emptyTextureKey: 'plant_onion_empty',
              shadowKey: 'shadow_small',
              tileX: tx,
              tileY: ty,
              elevTier: t0,
              scale: 0.92,
              flipX,
              collisionRadius: 0,
              shadowScale: 0.52,
              regenGameMin: ic.VEG_REGEN_GAME_MIN,
            });
          }
          continue;
        }
      }

      // Ground collectible branches, stones, fiber & herbs
      const gRoll = hashCoordsFloat(forageSeed, gx, gy, 10);
      const isAridOrHigh =
        dominant === BiomeId.Desert ||
        dominant === BiomeId.Volcanic ||
        dominant === BiomeId.RockyHighlands ||
        dominant === BiomeId.SnowyMountains;
      const groundChance = (isAridOrHigh ? 0.015 : 0.025) * spawnBonus;

      if (gRoll < groundChance) {
        const tx = gx + 0.25 + hashCoordsFloat(forageSeed, gx, gy, 11) * 0.5;
        const ty = gy + 0.25 + hashCoordsFloat(forageSeed, gx, gy, 12) * 0.5;
        if (!tooCloseToTree(tx, ty, 0.65)) {
          const gPick = hashCoordsFloat(forageSeed, gx, gy, 13);
          let resKind: ResourceNodeKind = 'branch';
          let texKey = 'ground_branch';
          let prefix = 'gr_b';
          if (isAridOrHigh) {
            if (gPick < 0.62) {
              resKind = 'stone_pickup';
              texKey = 'ground_stone';
              prefix = 'gr_s';
            } else {
              resKind = 'branch';
              texKey = 'ground_branch';
              prefix = 'gr_b';
            }
          } else if (gPick < 0.34) {
            resKind = 'branch';
            texKey = 'ground_branch';
            prefix = 'gr_b';
          } else if (gPick < 0.62) {
            resKind = 'stone_pickup';
            texKey = 'ground_stone';
            prefix = 'gr_s';
          } else if (gPick < 0.84) {
            resKind = 'fiber';
            texKey = 'ground_fiber';
            prefix = 'gr_f';
          } else {
            resKind = 'herb';
            texKey = 'ground_herb';
            prefix = 'gr_h';
          }

          instances.push({
            id: hashCoordsUint32(forageSeed, gx, gy, 14),
            nodeId: `${prefix}_${gx}_${gy}`,
            kind: 'ground',
            resourceKind: resKind,
            textureKey: texKey,
            shadowKey: 'shadow_small',
            tileX: tx,
            tileY: ty,
            elevTier: t0,
            scale: 0.94,
            flipX: (hashCoordsUint32(forageSeed, gx, gy, 15) & 1) === 1,
            collisionRadius: 0,
            shadowScale: 0.42,
            regenGameMin: ic.GROUND_REGEN_GAME_MIN,
          });
        }
      }
    }
  }

  return instances;
}
