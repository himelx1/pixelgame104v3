import { WORLD_CONFIG } from '../config/worldConfig';
import {
  clamp01,
  normalizeFieldPercentile,
  SeededNoise2D,
  smoothstep,
} from '../math/Noise';
import { SeedManager } from '../math/SeedManager';
import { classifyWorldBiomes } from './BiomeClassifier';
import { generatePathsClearingsAndLandmarks } from './PathAndLandmarkGenerator';
import {
  BiomeCoverageStats,
  BiomeId,
  GenerationStageCallback,
  SpawnPoint,
  TileFlag,
  WaterType,
  WorldData,
} from './types';
import {
  applyFrozenWaterFlags,
  fillDepressionsPriorityFlood,
  generateHydrology,
  generateVolcanicLava,
  VolcanicCenter,
} from './WaterGenerator';

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * Convert continuous normalized elevation [0, 1] into 13 discrete isometric elevation tiers (0..12).
 * Lowlands stay open and gently undulating while plateaus, hills, volcanic cones, and alpine ridges climb naturally.
 */
function elevationToTier(e: number): number {
  if (e < 0.19) return 0;
  if (e < 0.28) return 1;
  if (e < 0.37) return 2;
  if (e < 0.46) return 3;
  if (e < 0.54) return 4;
  if (e < 0.61) return 5;
  if (e < 0.68) return 6;
  if (e < 0.74) return 7;
  if (e < 0.80) return 8;
  if (e < 0.86) return 9;
  if (e < 0.91) return 10;
  if (e < 0.96) return 11;
  return 12;
}

/**
 * Place 2..4 distinct volcanic centers away from the immediate central spawn zone
 * so volcanic formations feel like dramatic geographic destinations.
 */
function createVolcanicCenters(size: number, seedManager: SeedManager): VolcanicCenter[] {
  const rng = seedManager.createStream('volcano_centers');
  const countRange =
    WORLD_CONFIG.ELEVATION.volcanicCountMax - WORLD_CONFIG.ELEVATION.volcanicCountMin + 1;
  const targetCount = WORLD_CONFIG.ELEVATION.volcanicCountMin + Math.floor(rng() * countRange);
  const centers: VolcanicCenter[] = [];
  const half = size * 0.5;

  for (let attempt = 0; attempt < 240 && centers.length < targetCount; attempt++) {
    const angle = rng() * Math.PI * 2;
    const dist = size * (0.24 + rng() * 0.19); // Mid-outer continents away from exact spawn center
    const tx = Math.round(half + Math.cos(angle) * dist);
    const ty = Math.round(half + Math.sin(angle) * dist);
    if (tx < 120 || tx >= size - 120 || ty < 120 || ty >= size - 120) continue;

    let tooClose = false;
    for (let i = 0; i < centers.length; i++) {
      const dx = centers[i].tileX - tx;
      const dy = centers[i].tileY - ty;
      if (dx * dx + dy * dy < 260 * 260) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    centers.push({
      tileX: tx,
      tileY: ty,
      radius: 56 + rng() * 26,
      craterRadius: 4.5 + rng() * 3.5,
    });
  }

  return centers;
}

/**
 * Select a validated, scenic starting location inside habitable temperate terrain (Forest or Meadow):
 * - Walkable dry terrain (not water, lava, or steep cliff)
 * - Flat 5x5 landing pad
 * - Safely away from world borders & volcanic zones
 * - Scenic water within comfortable walking exploration range
 */
function findValidForestSpawn(
  size: number,
  elevation: Float32Array,
  elevTier: Uint8Array,
  biome: Uint8Array,
  secondaryBlend: Uint8Array,
  waterType: Uint8Array,
  tileFlags: Uint8Array,
  vegDensity: Uint8Array,
  seedManager: SeedManager
): SpawnPoint {
  const margin = WORLD_CONFIG.PLAYER.spawnEdgeMargin;
  const center = size * 0.5;
  let bestScore = -Infinity;
  let bestX = Math.floor(center);
  let bestY = Math.floor(center);

  const rng = seedManager.createStream('spawn_jitter');
  const stride = 6;
  for (let y = margin; y < size - margin; y += stride) {
    for (let x = margin; x < size - margin; x += stride) {
      const idx = y * size + x;
      const b = biome[idx] as BiomeId;
      if (b !== BiomeId.Forest && b !== BiomeId.Meadow) continue;
      if (secondaryBlend[idx] > 48) continue;
      if (waterType[idx] !== WaterType.None) continue;
      if ((tileFlags[idx] & TileFlag.Lava) !== 0) continue;

      const t0 = elevTier[idx];
      if (t0 < 1 || t0 > 5) continue;

      let clearPad = true;
      let flatScore = 0;
      for (let dy = -2; dy <= 2 && clearPad; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nIdx = (y + dy) * size + (x + dx);
          if (waterType[nIdx] !== WaterType.None || (tileFlags[nIdx] & TileFlag.Lava) !== 0) {
            clearPad = false;
            break;
          }
          const diff = Math.abs(elevTier[nIdx] - t0);
          if (diff > 1) {
            clearPad = false;
            break;
          }
          if (diff === 0) flatScore++;
        }
      }
      if (!clearPad) continue;

      let habitableNeighbors = 0;
      let scenicWaterBonus = 0;
      let trailBonus = 0;
      for (let oy = -20; oy <= 20; oy += 5) {
        for (let ox = -20; ox <= 20; ox += 5) {
          const nIdx = (y + oy) * size + (x + ox);
          const nb = biome[nIdx] as BiomeId;
          if (nb === BiomeId.Forest || nb === BiomeId.Meadow || nb === BiomeId.FruitGrove) {
            habitableNeighbors++;
          }
          if ((tileFlags[nIdx] & TileFlag.Lava) === 0 && waterType[nIdx] !== WaterType.None) {
            const d = Math.hypot(ox, oy);
            if (d >= 7 && d <= 22) scenicWaterBonus = Math.max(scenicWaterBonus, 14);
          }
          if ((tileFlags[nIdx] & (TileFlag.Path | TileFlag.Clearing)) !== 0) {
            trailBonus = Math.max(trailBonus, 6);
          }
        }
      }

      const dens = vegDensity[idx] / 255;
      const densScore = 10 * (1 - Math.abs(dens - 0.52) * 1.7);
      const distCenter = Math.hypot(x - center, y - center) / (size * 0.5);
      const centerScore = (1 - distCenter) * 16;

      const slope =
        Math.abs(elevation[idx + 1] - elevation[idx - 1]) +
        Math.abs(elevation[idx + size] - elevation[idx - size]);
      const slopeScore = Math.max(0, 8 - slope * 220);

      const score =
        (b === BiomeId.Forest ? 6 : 3) +
        flatScore * 0.9 +
        habitableNeighbors * 0.4 +
        scenicWaterBonus +
        trailBonus +
        densScore +
        centerScore +
        slopeScore +
        rng() * 0.5;

      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestY = y;
      }
    }
  }

  if (bestScore === -Infinity) {
    for (let r = 0; r < size / 2 - 12; r += 2) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const tx = Math.floor(center + Math.cos(ang) * r);
        const ty = Math.floor(center + Math.sin(ang) * r);
        const idx = ty * size + tx;
        if (waterType[idx] === WaterType.None && (tileFlags[idx] & TileFlag.Lava) === 0) {
          return { tileX: tx + 0.5, tileY: ty + 0.5, elevTier: elevTier[idx] };
        }
      }
    }
  }

  return {
    tileX: bestX + 0.5,
    tileY: bestY + 0.5,
    elevTier: elevTier[bestY * size + bestX],
  };
}

/**
 * Compute summary coverage metrics across all 9 biomes, water, ice, lava, waterfalls, paths & landmarks.
 */
function computeStats(
  biome: Uint8Array,
  waterType: Uint8Array,
  tileFlags: Uint8Array,
  riverTiles: number,
  lakeTiles: number,
  pondTiles: number,
  waterfallTiles: number,
  pathTiles: number,
  landmarkCount: number
): BiomeCoverageStats {
  const n = biome.length;
  const counts = new Int32Array(9);
  let water = 0;
  let frozen = 0;
  let lava = 0;

  for (let i = 0; i < n; i++) {
    counts[biome[i]]++;
    if (waterType[i] !== WaterType.None) {
      water++;
      if ((tileFlags[i] & TileFlag.FrozenWater) !== 0) frozen++;
    }
    if ((tileFlags[i] & TileFlag.Lava) !== 0) lava++;
  }

  const toPct = (v: number) => Math.round((v / n) * 1000) / 10;
  return {
    forestPct: toPct(counts[BiomeId.Forest]),
    desertPct: toPct(counts[BiomeId.Desert]),
    snowPct: toPct(counts[BiomeId.SnowyMountains]),
    meadowPct: toPct(counts[BiomeId.Meadow]),
    fruitGrovePct: toPct(counts[BiomeId.FruitGrove]),
    junglePct: toPct(counts[BiomeId.Jungle]),
    swampPct: toPct(counts[BiomeId.Swamp]),
    rockyPct: toPct(counts[BiomeId.RockyHighlands]),
    volcanicPct: toPct(counts[BiomeId.Volcanic]),
    waterPct: toPct(water),
    frozenWaterPct: toPct(frozen),
    lavaPct: toPct(lava),
    riverTiles,
    lakeTiles,
    pondTiles,
    waterfallTiles,
    pathTiles,
    landmarkCount,
  };
}

/**
 * Post-generation validation check ensuring world consistency & safe spawn pad.
 */
function validateGeneratedWorld(world: WorldData): void {
  const sx = Math.floor(world.spawn.tileX);
  const sy = Math.floor(world.spawn.tileY);
  const sIdx = sy * world.size + sx;
  if (world.waterType[sIdx] !== WaterType.None || (world.tileFlags[sIdx] & TileFlag.Lava) !== 0) {
    throw new Error('WORLD_VALIDATION_SPAWN_INVALID');
  }
}

/**
 * Full deterministic asynchronous 1024 x 1024 V3 procedural world generator.
 * Yields between heavy passes so mobile browsers stay responsive with zero UI stalls.
 */
export async function generateWorldAsync(
  seedInput?: string,
  onProgress?: GenerationStageCallback,
  abortSignal?: { cancelled: boolean }
): Promise<WorldData> {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const size = WORLD_CONFIG.WORLD_SIZE;
  const n = size * size;
  const seedManager = new SeedManager(seedInput);

  const report = async (stage: string, pct: number) => {
    onProgress?.(stage, pct);
    await yieldToBrowser();
    if (abortSignal?.cancelled) {
      throw new Error('WORLD_GEN_CANCELLED');
    }
  };

  await report('Forming continents & ranges', 8);

  // --- Stage 1: Global Geographical Foundation + Volcanic Cones + Plateaus ---
  const eCfg = WORLD_CONFIG.ELEVATION;
  const elevContinent = new SeededNoise2D(seedManager.getStreamSeed('elev_continent'));
  const elevWarpX = new SeededNoise2D(seedManager.getStreamSeed('elev_warp_x'));
  const elevWarpY = new SeededNoise2D(seedManager.getStreamSeed('elev_warp_y'));
  const elevHill = new SeededNoise2D(seedManager.getStreamSeed('elev_hill'));
  const elevRidge = new SeededNoise2D(seedManager.getStreamSeed('elev_ridge'));
  const elevPlateau = new SeededNoise2D(seedManager.getStreamSeed('elev_plateau'));
  const elevDetail = new SeededNoise2D(seedManager.getStreamSeed('elev_detail'));
  const volcanicCenters = createVolcanicCenters(size, seedManager);

  const elevation = new Float32Array(n);
  const volcanicHeat = new Uint8Array(n);

  for (let y = 0; y < size; y++) {
    const row = y * size;
    const nyEdge = (y / (size - 1)) * 2 - 1;
    for (let x = 0; x < size; x++) {
      const idx = row + x;
      const nxEdge = (x / (size - 1)) * 2 - 1;
      const [wx, wy] = elevWarpX.warp(x, y, elevWarpY, eCfg.warpFreq, eCfg.warpAmp);

      const cont = elevContinent.fbm(wx, wy, {
        frequency: eCfg.continentFreq,
        octaves: eCfg.continentOctaves,
        persistence: eCfg.continentPersistence,
        lacunarity: eCfg.continentLacunarity,
      });
      const hills = elevHill.fbm(x, y, {
        frequency: eCfg.hillFreq,
        octaves: eCfg.hillOctaves,
        persistence: 0.48,
        lacunarity: 2.0,
      });
      const ridges = elevRidge.ridged(wx * 0.9, wy * 0.9, {
        frequency: eCfg.ridgeFreq,
        octaves: eCfg.ridgeOctaves,
        persistence: 0.5,
        lacunarity: 2.1,
      });
      const plateauNoise = elevPlateau.fbm(wx * 0.7, wy * 0.7, {
        frequency: eCfg.plateauFreq,
        octaves: 2,
        persistence: 0.5,
      });
      const detail =
        elevDetail.noise2D(x * eCfg.detailFreq, y * eCfg.detailFreq) * 0.5 + 0.5;

      // Coherent mountain chains + flat-topped highland plateaus
      const ridgeMask = smoothstep(0.42, 0.76, cont);
      const terracePlateau =
        smoothstep(0.62, 0.74, plateauNoise) * smoothstep(0.42, 0.65, cont) * 0.14;

      let e =
        cont * 0.54 +
        hills * 0.20 +
        ridges * ridgeMask * 0.35 +
        terracePlateau +
        detail * eCfg.detailAmp;

      // Sculpt volcanic calderas & geothermal heat halos
      let vHeat = 0;
      for (let c = 0; c < volcanicCenters.length; c++) {
        const vc = volcanicCenters[c];
        const dx = x - vc.tileX;
        const dy = y - vc.tileY;
        const dist = Math.hypot(dx, dy);
        if (dist < vc.radius) {
          const wob = detail * 5.0;
          const u = Math.max(0, 1 - (dist + wob * 0.4) / vc.radius);
          // Rise up volcanic cone toward rim, then dip inside central crater!
          const craterRatio = vc.craterRadius / vc.radius;
          const distNorm = dist / vc.radius;
          if (distNorm < craterRatio * 1.15) {
            const bowl = 1 - distNorm / (craterRatio * 1.15);
            e = Math.max(e, 0.74 - bowl * 0.24);
          } else {
            const coneBoost = Math.pow(u, 1.35) * 0.46;
            e = Math.max(e, cont * 0.45 + 0.44 + coneBoost);
          }
          vHeat = Math.max(vHeat, Math.pow(u, 1.15));
        }
      }
      volcanicHeat[idx] = Math.round(clamp01(vHeat) * 255);

      const edgeDist = Math.max(Math.abs(nxEdge), Math.abs(nyEdge));
      if (edgeDist > 0.90) {
        const taper = smoothstep(0.90, 1.0, edgeDist);
        e -= taper * 0.17;
      }

      elevation[idx] = e;
    }
    if (y === 512) {
      await report('Sculpting mountains & plateaus', 18);
    }
  }

  normalizeFieldPercentile(elevation, 0.015, 0.988);

  const elevTier = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    elevTier[i] = elevationToTier(elevation[i]);
  }

  await report('Generating climate & rainshadows', 28);

  // --- Stage 2: Regional Climate, Latitude Gradient & Orographic Moisture ---
  const tCfg = WORLD_CONFIG.TEMPERATURE;
  const mCfg = WORLD_CONFIG.MOISTURE;

  const tempReg = new SeededNoise2D(seedManager.getStreamSeed('temp_regional'));
  const tempWarpX = new SeededNoise2D(seedManager.getStreamSeed('temp_warp_x'));
  const tempWarpY = new SeededNoise2D(seedManager.getStreamSeed('temp_warp_y'));
  const tempLocal = new SeededNoise2D(seedManager.getStreamSeed('temp_local'));

  const moistReg = new SeededNoise2D(seedManager.getStreamSeed('moist_regional'));
  const moistWarpX = new SeededNoise2D(seedManager.getStreamSeed('moist_warp_x'));
  const moistWarpY = new SeededNoise2D(seedManager.getStreamSeed('moist_warp_y'));
  const moistMed = new SeededNoise2D(seedManager.getStreamSeed('moist_medium'));
  const moistLocal = new SeededNoise2D(seedManager.getStreamSeed('moist_local'));

  const axisRng = seedManager.createStream('climate_axis');
  const tempAngle = axisRng() * Math.PI * 2;
  const tCos = Math.cos(tempAngle);
  const tSin = Math.sin(tempAngle);

  // Prevailing wind direction for simple orographic rainshadow effects
  const windAngle = axisRng() * Math.PI * 2;
  const windDx = Math.round(Math.cos(windAngle) * 14);
  const windDy = Math.round(Math.sin(windAngle) * 14);

  const temperature = new Float32Array(n);
  const moisture = new Float32Array(n);
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const row = y * size;
    const ny = y * invSize - 0.5;
    for (let x = 0; x < size; x++) {
      const idx = row + x;
      const nx = x * invSize - 0.5;

      const [twx, twy] = tempWarpX.warp(x, y, tempWarpY, tCfg.warpFreq, tCfg.warpAmp);
      const tRegional = tempReg.fbm(twx, twy, {
        frequency: tCfg.regionalFreq,
        octaves: tCfg.regionalOctaves,
        persistence: tCfg.regionalPersistence,
        lacunarity: tCfg.regionalLacunarity,
      });
      const tLocal =
        tempLocal.noise2D(x * tCfg.localFreq, y * tCfg.localFreq) * tCfg.localAmp;
      const latBand = clamp01(0.5 + (nx * tCos + ny * tSin) * 1.12);
      temperature[idx] =
        tRegional * (1 - tCfg.latitudeStrength) + latBand * tCfg.latitudeStrength + tLocal;

      const [mwx, mwy] = moistWarpX.warp(x, y, moistWarpY, mCfg.warpFreq, mCfg.warpAmp);
      const mRegional = moistReg.fbm(mwx, mwy, {
        frequency: mCfg.regionalFreq,
        octaves: mCfg.regionalOctaves,
        persistence: mCfg.regionalPersistence,
        lacunarity: mCfg.regionalLacunarity,
      });
      const mMed = moistMed.fbm(x, y, {
        frequency: mCfg.mediumFreq,
        octaves: 3,
        persistence: 0.5,
      });
      const mLoc =
        moistLocal.noise2D(x * mCfg.localFreq, y * mCfg.localFreq) * mCfg.localAmp;

      // Windward slopes collect moisture; leeward side behind high peaks gets drier rainshadow
      const upX = Math.max(0, Math.min(size - 1, x - windDx));
      const upY = Math.max(0, Math.min(size - 1, y - windDy));
      const upElev = elevation[upY * size + upX];
      const orographic = (elevation[idx] - upElev) * mCfg.orographicGain;

      moisture[idx] = mRegional * 0.78 + mMed * mCfg.mediumAmp + mLoc + orographic;
    }
    if (y === 512) {
      await report('Balancing climate zones', 38);
    }
  }

  normalizeFieldPercentile(temperature, 0.02, 0.98);
  normalizeFieldPercentile(moisture, 0.02, 0.98);

  // Altitude cooling + volcanic geothermal warming
  for (let i = 0; i < n; i++) {
    const e = elevation[i];
    if (e > tCfg.elevationCoolingStart) {
      const cool = (e - tCfg.elevationCoolingStart) * tCfg.elevationCoolingRate;
      temperature[i] = clamp01(temperature[i] - cool);
    }
    const vh = volcanicHeat[i] / 255;
    if (vh > 0.15) {
      temperature[i] = clamp01(temperature[i] + vh * 0.45);
      moisture[i] = clamp01(moisture[i] - vh * 0.25);
    }
  }

  await report('Filling drainage basins', 48);

  // --- Stage 3: Priority-Flood Depression Filling ---
  const filledElevation = fillDepressionsPriorityFlood(elevation, size);

  await report('Carving rivers, lakes & waterfalls', 62);

  // --- Stage 4: Connected Hydrology + Volcanic Lava + Frozen Water ---
  const hydro = generateHydrology(
    elevation,
    filledElevation,
    moisture,
    temperature,
    volcanicHeat,
    elevTier,
    size,
    seedManager
  );

  const tileFlags = new Uint8Array(n);
  generateVolcanicLava(
    size,
    volcanicCenters,
    elevation,
    elevTier,
    hydro.waterType,
    hydro.waterfallMask,
    tileFlags,
    seedManager
  );

  applyFrozenWaterFlags(
    size,
    temperature,
    elevTier,
    hydro.waterType,
    hydro.waterfallMask,
    tileFlags
  );

  await report('Classifying 9 biomes & transitions', 74);

  // --- Stage 5: 9-Biome Classification + Border Blending ---
  const biome = new Uint8Array(n);
  const secondaryBiome = new Uint8Array(n);
  const secondaryBlend = new Uint8Array(n);
  classifyWorldBiomes(
    size,
    elevation,
    temperature,
    moisture,
    volcanicHeat,
    seedManager,
    biome,
    secondaryBiome,
    secondaryBlend
  );

  await report('Carving mountain passes, trails & landmarks', 85);

  // --- Stage 6: Natural Paths, Mountain Trails, Passes & Landmarks ---
  const pathResult = generatePathsClearingsAndLandmarks(
    size,
    elevation,
    elevTier,
    biome,
    hydro.waterType,
    hydro.waterfallMask,
    tileFlags,
    volcanicCenters,
    seedManager
  );

  await report('Seeding ecosystems & validating world', 94);

  // --- Stage 7: Vegetation Density & Autumn Grove Fields ---
  const vCfg = WORLD_CONFIG.VEGETATION;
  const densNoise = new SeededNoise2D(seedManager.getStreamSeed('veg_density'));
  const microDensNoise = new SeededNoise2D(seedManager.getStreamSeed('veg_micro'));
  const autumnNoise = new SeededNoise2D(seedManager.getStreamSeed('veg_autumn'));

  const vegDensity = new Uint8Array(n);
  const autumnField = new Uint8Array(n);
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const idx = row + x;
      const macro = densNoise.fbm(x, y, {
        frequency: vCfg.densityFreq,
        octaves: vCfg.densityOctaves,
        persistence: 0.55,
      });
      const micro =
        microDensNoise.noise2D(x * vCfg.microDensityFreq, y * vCfg.microDensityFreq) * 0.5 + 0.5;
      const combined = smoothstep(0.16, 0.84, macro * 0.78 + micro * 0.22);
      vegDensity[idx] = Math.round(combined * 255);

      const aut = autumnNoise.fbm(x, y, {
        frequency: vCfg.autumnPatchFreq,
        octaves: 3,
        persistence: 0.5,
      });
      autumnField[idx] = Math.round(aut * 255);
    }
  }

  // --- Stage 8: Validated Spawn & Final Verification ---
  const spawn = findValidForestSpawn(
    size,
    elevation,
    elevTier,
    biome,
    secondaryBlend,
    hydro.waterType,
    tileFlags,
    vegDensity,
    seedManager
  );

  // Clear immediate 5x5 around spawn of any accidental lava/obstruction flag
  const sx = Math.floor(spawn.tileX);
  const sy = Math.floor(spawn.tileY);
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const pIdx = (sy + dy) * size + (sx + dx);
      tileFlags[pIdx] = (tileFlags[pIdx] & ~TileFlag.Lava) | TileFlag.Clearing;
    }
  }

  const stats = computeStats(
    biome,
    hydro.waterType,
    tileFlags,
    hydro.riverTiles,
    hydro.lakeTiles,
    hydro.pondTiles,
    hydro.waterfallTiles,
    pathResult.pathTiles,
    pathResult.landmarks.length
  );

  const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const world: WorldData = {
    seed: seedManager.seedString,
    rootSeed: seedManager.rootSeed,
    size,
    chunkSize: WORLD_CONFIG.CHUNK_SIZE,
    chunksPerSide: WORLD_CONFIG.CHUNKS_PER_SIDE,
    elevation,
    elevTier,
    temperature,
    moisture,
    volcanicHeat,
    biome,
    secondaryBiome,
    secondaryBlend,
    tileFlags,
    waterType: hydro.waterType,
    waterDepth: hydro.waterDepth,
    waterfallMask: hydro.waterfallMask,
    flowAccum: hydro.flowAccum,
    vegDensity,
    autumnField,
    landmarks: pathResult.landmarks,
    spawn,
    generationMs: Math.round(tEnd - tStart),
    stats,
  };

  validateGeneratedWorld(world);
  onProgress?.('World ready', 100);
  return world;
}
