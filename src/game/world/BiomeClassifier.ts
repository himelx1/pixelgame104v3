import { BALANCE_CONFIG } from '../config/balanceConfig';
import { WORLD_CONFIG } from '../config/worldConfig';
import { clamp01, SeededNoise2D, smoothstep } from '../math/Noise';
import { SeedManager } from '../math/SeedManager';
import { BiomeId, TileFlag, WorldData } from './types';

export interface BiomeSampleResult {
  primary: BiomeId;
  secondary: BiomeId;
  secondaryBlend: number; // [0, 1], max 0.5 at exact boundary
}

export interface BiomeMovementClimate {
  baseTemp: number;
  speedMult: number;
}

const BIOME_COUNT = 9;

const BIOME_TEMP_LUT = new Float32Array([
  BALANCE_CONFIG.SURVIVAL.BIOME_BASE_TEMP.forest,
  BALANCE_CONFIG.SURVIVAL.BIOME_BASE_TEMP.desert,
  BALANCE_CONFIG.SURVIVAL.BIOME_BASE_TEMP.snow,
  BALANCE_CONFIG.SURVIVAL.BIOME_BASE_TEMP.meadow,
  BALANCE_CONFIG.SURVIVAL.BIOME_BASE_TEMP.fruit_grove,
  BALANCE_CONFIG.SURVIVAL.BIOME_BASE_TEMP.jungle,
  BALANCE_CONFIG.SURVIVAL.BIOME_BASE_TEMP.swamp,
  BALANCE_CONFIG.SURVIVAL.BIOME_BASE_TEMP.rocky_highlands,
  BALANCE_CONFIG.SURVIVAL.BIOME_BASE_TEMP.volcanic,
]);

const BIOME_SPEED_LUT = new Float32Array([
  BALANCE_CONFIG.MOVEMENT.BIOME_MOD.forest,
  BALANCE_CONFIG.MOVEMENT.BIOME_MOD.desert,
  BALANCE_CONFIG.MOVEMENT.BIOME_MOD.snow,
  BALANCE_CONFIG.MOVEMENT.BIOME_MOD.meadow,
  BALANCE_CONFIG.MOVEMENT.BIOME_MOD.fruit_grove,
  BALANCE_CONFIG.MOVEMENT.BIOME_MOD.jungle,
  BALANCE_CONFIG.MOVEMENT.BIOME_MOD.swamp,
  BALANCE_CONFIG.MOVEMENT.BIOME_MOD.rocky_highlands,
  BALANCE_CONFIG.MOVEMENT.BIOME_MOD.volcanic,
]);

/**
 * Compute blended baseline temperature & movement multiplier for any tile using
 * primary + secondary biome transition weights.
 */
export function getTileBiomeClimate(
  world: WorldData,
  idx: number
): BiomeMovementClimate {
  const b1 = world.biome[idx];
  const b2 = world.secondaryBiome[idx];
  const w2 = world.secondaryBlend[idx] / 255;
  const w1 = 1 - w2;
  let baseTemp = BIOME_TEMP_LUT[b1] * w1 + BIOME_TEMP_LUT[b2] * w2;
  let speedMult = BIOME_SPEED_LUT[b1] * w1 + BIOME_SPEED_LUT[b2] * w2;

  // Higher elevation subtly cools ambient temperature (capped so warm lowlands stay comfy)
  const tier = world.elevTier[idx];
  if (tier > 4) {
    baseTemp += (tier - 4) * BALANCE_CONFIG.SURVIVAL.ALTITUDE_COOL_PER_TIER;
  }
  // Volcanic geothermal proximity raises heat even on neighboring rocks
  const vHeat = world.volcanicHeat[idx] / 255;
  if (vHeat > 0.2) {
    baseTemp += vHeat * 18;
  }

  // Paths & trails make travel brisk and confident across rough biomes
  const flags = world.tileFlags[idx];
  if ((flags & (TileFlag.Path | TileFlag.MountainTrail | TileFlag.PassRamp)) !== 0) {
    speedMult = Math.max(speedMult, 1.0) * BALANCE_CONFIG.MOVEMENT.PATH_SPEED_MULT;
  }

  return {
    baseTemp: Math.max(4, Math.min(96, baseTemp)),
    speedMult,
  };
}

/**
 * Evaluate continuous biome suitability across all 9 V3 biomes from climate,
 * elevation, local slope, volcanic heat, and localized orchard/meadow pockets.
 */
export function evaluateBiomeSuitability(
  temp: number,
  moisture: number,
  elevation: number,
  slope: number,
  volcanicHeat: number,
  meadowPocket: number,
  grovePocket: number,
  scoresOut: Float32Array
): BiomeSampleResult {
  // 0. Volcanic: coherent geothermal cones, craters, and basalt flanks (rare)
  const volcScore =
    smoothstep(0.46, 0.72, volcanicHeat) *
    (0.75 + 0.35 * smoothstep(0.32, 0.85, elevation)) *
    1.55;

  // 1. Snowy Mountains: cold regions + high alpine elevations
  const tempCold = 1 - smoothstep(0.22, 0.38, temp);
  const alpineCold =
    smoothstep(0.68, 0.86, elevation) * (1 - smoothstep(0.46, 0.68, temp));
  const snowScore =
    clamp01(Math.max(tempCold, alpineCold)) * (1 - volcScore * 0.85) * 1.18;

  // 2. Rocky Highlands: steep slopes or elevated stone plateaus too temperate/dry for full snow
  const plateauRock =
    smoothstep(0.56, 0.76, elevation) *
    (1 - smoothstep(0.78, 0.94, elevation)) *
    (0.45 + 0.55 * (1 - moisture));
  const slopeRock = smoothstep(0.022, 0.056, slope) * smoothstep(0.34, 0.62, elevation);
  const rockyScore =
    clamp01(Math.max(plateauRock, slopeRock * 0.92)) *
    (1 - snowScore * 0.78) *
    (1 - volcScore * 0.85) *
    0.96;

  // 3. Desert: dry & warm lowlands/midlands (never on alpine ridges or snow)
  const dryness = 1 - smoothstep(0.28, 0.48, moisture);
  const warmth = smoothstep(0.38, 0.58, temp);
  const notAlpine = 1 - smoothstep(0.64, 0.82, elevation);
  const desertScore =
    clamp01(dryness * warmth * notAlpine) *
    (1 - snowScore * 0.9) *
    (1 - volcScore * 0.7) *
    1.15;

  // 4. Swamp: low-elevation high-moisture basins (rare, temperate-to-warm)
  const lowBasin = 1 - smoothstep(0.22, 0.42, elevation);
  const wetSwamp = smoothstep(0.58, 0.78, moisture);
  const swampTemp = smoothstep(0.28, 0.46, temp) * (1 - smoothstep(0.76, 0.92, temp));
  const swampScore =
    clamp01(lowBasin * wetSwamp * swampTemp) *
    (1 - volcScore * 0.9) *
    1.12;

  // 5. Jungle: hot + humid tropical lowlands & foothills
  const hotJungle = smoothstep(0.54, 0.76, temp);
  const humidJungle = smoothstep(0.54, 0.76, moisture);
  const jungleElev = 1 - smoothstep(0.58, 0.76, elevation);
  const jungleScore =
    clamp01(hotJungle * humidJungle * jungleElev) *
    (1 - swampScore * 0.62) *
    (1 - volcScore * 0.85) *
    1.16;

  // 6. Temperate habitable base factors (shared by Forest, Meadow, Fruit Grove)
  const midTemp = smoothstep(0.26, 0.42, temp) * (1 - smoothstep(0.64, 0.86, temp));
  const midMoist = smoothstep(0.34, 0.50, moisture);
  const habitableElev = 1 - smoothstep(0.62, 0.80, elevation);
  const baseHabitable = clamp01(
    Math.max(0.18, midTemp * midMoist * habitableElev) *
      (1 - snowScore * 0.82) *
      (1 - desertScore * 0.82) *
      (1 - jungleScore * 0.76) *
      (1 - swampScore * 0.76) *
      (1 - rockyScore * 0.7) *
      (1 - volcScore * 0.9)
  );

  // 7. Fruit Grove: sunlit fertile glades inside temperate-warm midlands
  const groveFit =
    smoothstep(0.42, 0.68, temp) *
    smoothstep(0.46, 0.70, moisture) *
    (1 - smoothstep(0.46, 0.66, elevation));
  const fruitScore =
    baseHabitable *
    groveFit *
    smoothstep(0.56, 0.80, grovePocket) *
    1.28;

  // 8. Meadow: open rolling grasslands, gentler slopes, warm sunny pockets
  const gentleSlope = 1 - smoothstep(0.014, 0.036, slope);
  const meadowScore =
    baseHabitable *
    (0.36 + 0.64 * gentleSlope) *
    smoothstep(0.40, 0.74, meadowPocket) *
    1.04;

  // 9. Forest: rich temperate woodland anchor (most reliable common biome)
  const forestScore =
    baseHabitable * (0.58 + 0.42 * moisture) * (1 - fruitScore * 0.25);

  scoresOut[BiomeId.Forest] = forestScore;
  scoresOut[BiomeId.Desert] = desertScore;
  scoresOut[BiomeId.SnowyMountains] = snowScore;
  scoresOut[BiomeId.Meadow] = meadowScore;
  scoresOut[BiomeId.FruitGrove] = fruitScore;
  scoresOut[BiomeId.Jungle] = jungleScore;
  scoresOut[BiomeId.Swamp] = swampScore;
  scoresOut[BiomeId.RockyHighlands] = rockyScore;
  scoresOut[BiomeId.Volcanic] = volcScore;

  // Pick top-2 scoring biomes for smooth organic edge transitions
  let bestId = 0;
  let bestScore = scoresOut[0];
  let secondId = 1;
  let secondScore = -1;

  for (let b = 1; b < BIOME_COUNT; b++) {
    const s = scoresOut[b];
    if (s > bestScore) {
      secondId = bestId;
      secondScore = bestScore;
      bestId = b;
      bestScore = s;
    } else if (s > secondScore) {
      secondId = b;
      secondScore = s;
    }
  }

  // Smooth power-ratio blend between primary & runner-up only along narrow transition margins
  const p = WORLD_CONFIG.BIOME.blendSharpness;
  const w1 = Math.pow(Math.max(1e-4, bestScore), p);
  const w2 = Math.pow(Math.max(1e-4, secondScore), p);
  const secondaryBlend = secondScore > 0.04 ? clamp01(w2 / (w1 + w2)) : 0;

  return {
    primary: bestId as BiomeId,
    secondary: secondId as BiomeId,
    secondaryBlend,
  };
}

/**
 * Classify all 1024 x 1024 tiles into 9 interconnected biomes with secondary border blends.
 */
export function classifyWorldBiomes(
  size: number,
  elevation: Float32Array,
  temperature: Float32Array,
  moisture: Float32Array,
  volcanicHeat: Uint8Array,
  seedManager: SeedManager,
  biomeOut: Uint8Array,
  secondaryOut: Uint8Array,
  secondaryBlendOut: Uint8Array
): void {
  const meadowNoise = new SeededNoise2D(seedManager.getStreamSeed('biome_meadow'));
  const groveNoise = new SeededNoise2D(seedManager.getStreamSeed('biome_grove'));
  const borderJitterNoise = new SeededNoise2D(seedManager.getStreamSeed('biome_jitter'));
  const scoresBuf = new Float32Array(BIOME_COUNT);

  for (let y = 0; y < size; y++) {
    const row = y * size;
    const yUp = y > 0 ? y - 1 : 0;
    const yDn = y < size - 1 ? y + 1 : size - 1;
    for (let x = 0; x < size; x++) {
      const idx = row + x;
      const xL = x > 0 ? x - 1 : 0;
      const xR = x < size - 1 ? x + 1 : size - 1;

      const slope =
        Math.abs(elevation[row + xR] - elevation[row + xL]) * 0.5 +
        Math.abs(elevation[yDn * size + x] - elevation[yUp * size + x]) * 0.5;

      const jit = borderJitterNoise.noise2D(x * 0.045, y * 0.045) * 0.035;
      const meadowPocket = meadowNoise.fbm(x, y, {
        frequency: 0.0058,
        octaves: 3,
        persistence: 0.5,
      });
      const grovePocket = groveNoise.fbm(x, y, {
        frequency: 0.0068,
        octaves: 3,
        persistence: 0.52,
      });

      const res = evaluateBiomeSuitability(
        clamp01(temperature[idx] + jit * 0.5),
        clamp01(moisture[idx] - jit * 0.5),
        elevation[idx],
        slope,
        volcanicHeat[idx] / 255,
        meadowPocket,
        grovePocket,
        scoresBuf
      );

      biomeOut[idx] = res.primary;
      secondaryOut[idx] = res.secondary;
      secondaryBlendOut[idx] = Math.min(127, Math.round(res.secondaryBlend * 255));
    }
  }
}
