import { WORLD_CONFIG } from '../config/worldConfig';
import { clamp01, SeededNoise2D } from '../math/Noise';
import { hashCoordsFloat, SeedManager } from '../math/SeedManager';
import { TileFlag, WaterDepth, WaterType } from './types';

// D8 neighbor offsets (clockwise from East)
const D8_DX = new Int8Array([1, 1, 0, -1, -1, -1, 0, 1]);
const D8_DY = new Int8Array([0, 1, 1, 1, 0, -1, -1, -1]);
const D8_INV_DIST = new Float32Array([
  1,
  Math.SQRT1_2,
  1,
  Math.SQRT1_2,
  1,
  Math.SQRT1_2,
  1,
  Math.SQRT1_2,
]);

/**
 * Compact binary min-heap for Priority-Flood depression filling on 1024 x 1024 grids.
 */
class FlatMinHeap {
  private keys: Float32Array;
  private vals: Int32Array;
  public size = 0;

  constructor(capacity: number) {
    this.keys = new Float32Array(capacity);
    this.vals = new Int32Array(capacity);
  }

  public push(key: number, val: number): void {
    let i = this.size++;
    if (i >= this.keys.length) {
      const nextCap = Math.floor(this.keys.length * 1.6) + 1024;
      const nk = new Float32Array(nextCap);
      const nv = new Int32Array(nextCap);
      nk.set(this.keys);
      nv.set(this.vals);
      this.keys = nk;
      this.vals = nv;
    }
    const keys = this.keys;
    const vals = this.vals;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = key;
    vals[i] = val;
  }

  public popVal(): number {
    const out = this.vals[0];
    const n = --this.size;
    if (n > 0) {
      const key = this.keys[n];
      const val = this.vals[n];
      const keys = this.keys;
      const vals = this.vals;
      let i = 0;
      const half = n >> 1;
      while (i < half) {
        let c = (i << 1) + 1;
        const r = c + 1;
        if (r < n && keys[r] < keys[c]) c = r;
        if (key <= keys[c]) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = key;
      vals[i] = val;
    }
    return out;
  }
}

export interface VolcanicCenter {
  tileX: number;
  tileY: number;
  radius: number;
  craterRadius: number;
}

export interface HydrologyResult {
  waterType: Uint8Array;
  waterDepth: Uint8Array;
  waterfallMask: Uint8Array;
  flowAccum: Uint16Array;
  riverTiles: number;
  lakeTiles: number;
  pondTiles: number;
  waterfallTiles: number;
}

/**
 * Stage A: Barnes Priority-Flood depression filling with strict epsilon gradient.
 * Produces a pit-free drainage surface across the entire 1024 x 1024 map so rivers
 * always flow strictly downhill without stalling, while preserving lake basins.
 */
export function fillDepressionsPriorityFlood(
  elevation: Float32Array,
  size: number
): Float32Array {
  const n = size * size;
  const filled = new Float32Array(n);
  const visited = new Uint8Array(n);
  const heap = new FlatMinHeap(Math.floor(n * 0.16));
  const EPS = 1.2e-5;

  for (let x = 0; x < size; x++) {
    const top = x;
    const bot = (size - 1) * size + x;
    filled[top] = elevation[top];
    visited[top] = 1;
    heap.push(filled[top], top);

    filled[bot] = elevation[bot];
    visited[bot] = 1;
    heap.push(filled[bot], bot);
  }
  for (let y = 1; y < size - 1; y++) {
    const left = y * size;
    const right = y * size + (size - 1);
    filled[left] = elevation[left];
    visited[left] = 1;
    heap.push(filled[left], left);

    filled[right] = elevation[right];
    visited[right] = 1;
    heap.push(filled[right], right);
  }

  const pitQueue = new Int32Array(n);
  let pitHead = 0;
  let pitTail = 0;

  while (heap.size > 0 || pitHead < pitTail) {
    const idx = pitHead < pitTail ? pitQueue[pitHead++] : heap.popVal();
    const cx = idx % size;
    const cy = (idx - cx) / size;
    const cElev = filled[idx];

    for (let d = 0; d < 8; d++) {
      const nx = cx + D8_DX[d];
      const ny = cy + D8_DY[d];
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      const nIdx = ny * size + nx;
      if (visited[nIdx]) continue;
      visited[nIdx] = 1;

      const raw = elevation[nIdx];
      const minNext = cElev + EPS;
      if (raw <= minNext) {
        filled[nIdx] = minNext;
        pitQueue[pitTail++] = nIdx;
      } else {
        filled[nIdx] = raw;
        heap.push(raw, nIdx);
      }
    }
  }

  return filled;
}

/**
 * Stage B: Connected D8 drainage, rivers, basin lakes, desert oases, swamp marsh pools,
 * ponds, multi-tier waterfalls, shoreline beveling, and riparian humidity boost.
 */
export function generateHydrology(
  elevation: Float32Array,
  filledElevation: Float32Array,
  moisture: Float32Array,
  temperature: Float32Array,
  volcanicHeat: Uint8Array,
  elevTier: Uint8Array,
  size: number,
  seedManager: SeedManager
): HydrologyResult {
  const cfg = WORLD_CONFIG.WATER;
  const n = size * size;
  const waterSeed = seedManager.getStreamSeed('water');
  const shoreNoise = new SeededNoise2D(seedManager.getStreamSeed('water_shore'));

  const waterType = new Uint8Array(n);
  const waterDepth = new Uint8Array(n);
  const flowDir = new Int8Array(n);
  flowDir.fill(-1);

  // 1. D8 steepest-descent downhill flow direction on filled surface
  const inDegree = new Uint8Array(n);
  for (let y = 1; y < size - 1; y++) {
    const row = y * size;
    for (let x = 1; x < size - 1; x++) {
      const idx = row + x;
      const e0 = filledElevation[idx];
      let bestSlope = 0;
      let bestDir = -1;

      for (let d = 0; d < 8; d++) {
        const nIdx = (y + D8_DY[d]) * size + (x + D8_DX[d]);
        const drop = e0 - filledElevation[nIdx];
        if (drop > 0) {
          const slope = drop * D8_INV_DIST[d];
          const tieBias = hashCoordsFloat(waterSeed, x, y, d) * 1e-7;
          if (slope + tieBias > bestSlope) {
            bestSlope = slope + tieBias;
            bestDir = d;
          }
        }
      }

      flowDir[idx] = bestDir;
      if (bestDir !== -1) {
        const tIdx = (y + D8_DY[bestDir]) * size + (x + D8_DX[bestDir]);
        inDegree[tIdx]++;
      }
    }
  }

  // 2. Topological Kahn's BFS for exact O(N) D8 flow accumulation
  const accum = new Uint32Array(n);
  accum.fill(1);
  const queue = new Int32Array(n);
  let qHead = 0;
  let qTail = 0;
  for (let i = 0; i < n; i++) {
    if (inDegree[i] === 0) queue[qTail++] = i;
  }
  while (qHead < qTail) {
    const idx = queue[qHead++];
    const d = flowDir[idx];
    if (d === -1) continue;
    const x = idx % size;
    const y = (idx - x) / size;
    const tIdx = (y + D8_DY[d]) * size + (x + D8_DX[d]);
    accum[tIdx] += accum[idx];
    if (--inDegree[tIdx] === 0) queue[qTail++] = tIdx;
  }

  // 3. Lake generation from natural basins & depressions (excluding hot volcanic cores)
  const rawLakeMask = new Uint8Array(n);
  for (let y = 5; y < size - 5; y++) {
    const row = y * size;
    for (let x = 5; x < size - 5; x++) {
      const idx = row + x;
      if (volcanicHeat[idx] > 110) continue;
      const e = elevation[idx];
      const dep = filledElevation[idx] - e;
      const m = moisture[idx];
      const edgeJitter = (shoreNoise.noise2D(x * 0.055, y * 0.055) + 0.25) * 0.018;

      const isLowBasin = e + edgeJitter < cfg.lakeElevationThreshold && m > 0.27;
      const isDepressionLake =
        dep > cfg.depressionLakeMinDepth && e < 0.58 && m > 0.40;

      if (isLowBasin || isDepressionLake) {
        rawLakeMask[idx] = 1;
      }
    }
  }

  const seenLake = new Uint8Array(n);
  const compBuf = queue; // Reuse pre-allocated Int32Array buffer!
  for (let i = 0; i < n; i++) {
    if (!rawLakeMask[i] || seenLake[i]) continue;
    let cHead = 0;
    let cTail = 0;
    seenLake[i] = 1;
    compBuf[cTail++] = i;

    while (cHead < cTail) {
      const cur = compBuf[cHead++];
      const cx = cur % size;
      const cy = (cur - cx) / size;
      if (cx > 1) {
        const l = cur - 1;
        if (rawLakeMask[l] && !seenLake[l]) {
          seenLake[l] = 1;
          compBuf[cTail++] = l;
        }
      }
      if (cx < size - 2) {
        const r = cur + 1;
        if (rawLakeMask[r] && !seenLake[r]) {
          seenLake[r] = 1;
          compBuf[cTail++] = r;
        }
      }
      if (cy > 1) {
        const u = cur - size;
        if (rawLakeMask[u] && !seenLake[u]) {
          seenLake[u] = 1;
          compBuf[cTail++] = u;
        }
      }
      if (cy < size - 2) {
        const dn = cur + size;
        if (rawLakeMask[dn] && !seenLake[dn]) {
          seenLake[dn] = 1;
          compBuf[cTail++] = dn;
        }
      }
    }

    if (cTail >= cfg.minLakeTiles) {
      let minTier: number = WORLD_CONFIG.MAX_ELEV_TIER;
      for (let k = 0; k < cTail; k++) {
        const t = elevTier[compBuf[k]];
        if (t < minTier) minTier = t;
      }
      for (let k = 0; k < cTail; k++) {
        const tileIdx = compBuf[k];
        waterType[tileIdx] = WaterType.Lake;
        elevTier[tileIdx] = minTier;
      }
    }
  }

  // 4. Trace connected downhill rivers from headwaters & mountain meltwater
  const riverMask = seenLake; // Reuse buffer safely
  riverMask.fill(0);

  const paintRiverDisc = (cx: number, cy: number, radius: number, surfaceTier: number) => {
    const rCeil = Math.ceil(radius);
    const rSq = radius * radius;
    for (let dy = -rCeil; dy <= rCeil; dy++) {
      const ny = cy + dy;
      if (ny < 1 || ny >= size - 1) continue;
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        const nx = cx + dx;
        if (nx < 1 || nx >= size - 1) continue;
        const jitter = shoreNoise.noise2D(nx * 0.14, ny * 0.14) * 0.35;
        if (dx * dx + dy * dy <= rSq + jitter) {
          const nIdx = ny * size + nx;
          if (volcanicHeat[nIdx] > 140) continue;
          if (waterType[nIdx] === WaterType.None) {
            waterType[nIdx] = WaterType.River;
            riverMask[nIdx] = 1;
            if (elevTier[nIdx] > surfaceTier) {
              elevTier[nIdx] = surfaceTier;
            }
          }
        }
      }
    }
  };

  const traceDownstream = (startIdx: number, baseAccumBoost: number) => {
    let cur = startIdx;
    let steps = 0;
    let maxAllowedTier = elevTier[cur];
    const maxSteps = size * 3;

    while (cur >= 0 && steps++ < maxSteps) {
      const cx = cur % size;
      const cy = (cur - cx) / size;
      if (cx <= 0 || cx >= size - 1 || cy <= 0 || cy >= size - 1) break;
      if (volcanicHeat[cur] > 145) break;

      if (waterType[cur] === WaterType.Lake) {
        paintRiverDisc(cx, cy, 2.0, Math.min(maxAllowedTier, elevTier[cur]));
        break;
      }

      const flow = accum[cur] + baseAccumBoost;
      let radius = 0.85;
      if (flow >= cfg.wideRiverAccumThreshold) {
        radius = 3.0;
      } else if (flow >= cfg.majorRiverAccumThreshold) {
        radius = 2.2;
      } else if (flow >= cfg.riverAccumThreshold * 2.0) {
        radius = 1.5;
      } else if (flow >= cfg.riverAccumThreshold) {
        radius = 1.05;
      }

      if (elevTier[cur] < maxAllowedTier) {
        maxAllowedTier = elevTier[cur];
      }

      paintRiverDisc(cx, cy, radius, maxAllowedTier);

      const d = flowDir[cur];
      if (d === -1) break;
      const ndx = D8_DX[d];
      const ndy = D8_DY[d];
      if (ndx !== 0 && ndy !== 0) {
        const bIdx = cy * size + (cx + ndx);
        if (waterType[bIdx] === WaterType.None && volcanicHeat[bIdx] <= 145) {
          waterType[bIdx] = WaterType.River;
          riverMask[bIdx] = 1;
          if (elevTier[bIdx] > maxAllowedTier) elevTier[bIdx] = maxAllowedTier;
        }
      }

      const nextIdx = (cy + ndy) * size + (cx + ndx);
      if (filledElevation[nextIdx] >= filledElevation[cur]) break;
      cur = nextIdx;
    }
  };

  const riverHeads: number[] = [];
  for (let y = 8; y < size - 8; y++) {
    const row = y * size;
    for (let x = 8; x < size - 8; x++) {
      const idx = row + x;
      if (
        accum[idx] >= cfg.riverAccumThreshold &&
        waterType[idx] === WaterType.None &&
        volcanicHeat[idx] <= 125
      ) {
        if (moisture[idx] > 0.23 || accum[idx] >= cfg.majorRiverAccumThreshold) {
          riverHeads.push(idx);
        }
      }
    }
  }
  riverHeads.sort((a, b) => filledElevation[b] - filledElevation[a]);
  for (let i = 0; i < riverHeads.length; i++) {
    const idx = riverHeads[i];
    if (riverMask[idx]) continue;
    traceDownstream(idx, 0);
  }

  // Extra scenic mountain-spring rivers for richer 1024x1024 hydrology & waterfalls
  const rng = seedManager.createStream('river_sources');
  let addedSources = 0;
  for (let attempt = 0; attempt < 600 && addedSources < cfg.maxExtraSources; attempt++) {
    const sx = 32 + Math.floor(rng() * (size - 64));
    const sy = 32 + Math.floor(rng() * (size - 64));
    const sIdx = sy * size + sx;
    if (
      elevation[sIdx] >= cfg.minSourceElevation &&
      moisture[sIdx] >= 0.42 &&
      volcanicHeat[sIdx] < 90 &&
      waterType[sIdx] === WaterType.None &&
      accum[sIdx] >= 22
    ) {
      traceDownstream(sIdx, cfg.riverAccumThreshold);
      addedSources++;
    }
  }

  // 5. Ponds in lush flats, marsh pools in moist lowlands, and desert oases
  const pondRng = seedManager.createStream('ponds');
  const placedPonds: Array<[number, number]> = [];
  const minPondDistSq = cfg.pondMinSpacing * cfg.pondMinSpacing;

  const tryPlaceBasin = (
    px: number,
    py: number,
    rx: number,
    ry: number,
    waterKind: WaterType
  ): boolean => {
    const pIdx = py * size + px;
    if (waterType[pIdx] !== WaterType.None || volcanicHeat[pIdx] > 105) return false;
    const slopeX = Math.abs(elevation[pIdx + 1] - elevation[pIdx - 1]);
    const slopeY = Math.abs(elevation[pIdx + size] - elevation[pIdx - size]);
    if (slopeX > cfg.pondMaxSlope || slopeY > cfg.pondMaxSlope) return false;

    for (let k = 0; k < placedPonds.length; k++) {
      const dx = placedPonds[k][0] - px;
      const dy = placedPonds[k][1] - py;
      if (dx * dx + dy * dy < minPondDistSq) return false;
    }

    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        if (waterType[(py + dy) * size + (px + dx)] !== WaterType.None) return false;
      }
    }

    const pondTier = elevTier[pIdx];
    let tilesPainted = 0;
    const rMax = Math.ceil(Math.max(rx, ry)) + 1;
    for (let dy = -rMax; dy <= rMax; dy++) {
      for (let dx = -rMax; dx <= rMax; dx++) {
        const nx = px + dx;
        const ny = py + dy;
        if (nx < 2 || nx >= size - 2 || ny < 2 || ny >= size - 2) continue;
        const normDist = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
        const wobble = shoreNoise.noise2D(nx * 0.28, ny * 0.28) * 0.42;
        if (normDist + wobble <= 1.0) {
          const nIdx = ny * size + nx;
          if (Math.abs(elevTier[nIdx] - pondTier) <= 1 && volcanicHeat[nIdx] <= 105) {
            waterType[nIdx] = waterKind;
            elevTier[nIdx] = pondTier;
            tilesPainted++;
          }
        }
      }
    }
    if (tilesPainted >= 5) {
      placedPonds.push([px, py]);
      return true;
    }
    return false;
  };

  // Standard ponds
  for (let attempt = 0; attempt < 4200 && placedPonds.length < cfg.pondCountTarget; attempt++) {
    const px = 20 + Math.floor(pondRng() * (size - 40));
    const py = 20 + Math.floor(pondRng() * (size - 40));
    const pIdx = py * size + px;
    const e = elevation[pIdx];
    if (e < cfg.pondMinElev || e > cfg.pondMaxElev) continue;
    if (moisture[pIdx] < cfg.pondMinMoisture) continue;
    tryPlaceBasin(px, py, 1.9 + pondRng() * 1.9, 1.7 + pondRng() * 1.8, WaterType.Pond);
  }

  // Lowland Swamp marsh pools (shallow broad wet pools)
  let swampPlaced = 0;
  for (let attempt = 0; attempt < 2600 && swampPlaced < cfg.swampPoolCountTarget; attempt++) {
    const px = 24 + Math.floor(pondRng() * (size - 48));
    const py = 24 + Math.floor(pondRng() * (size - 48));
    const pIdx = py * size + px;
    if (elevation[pIdx] < 0.16 || elevation[pIdx] > 0.36) continue;
    if (moisture[pIdx] < 0.62 || temperature[pIdx] < 0.34) continue;
    if (tryPlaceBasin(px, py, 2.4 + pondRng() * 2.1, 2.1 + pondRng() * 1.9, WaterType.Pond)) {
      swampPlaced++;
    }
  }

  // Desert oases in warm dry basins (elevates local riparian moisture later for palm rings!)
  let oasisPlaced = 0;
  for (let attempt = 0; attempt < 2800 && oasisPlaced < cfg.oasisCountTarget; attempt++) {
    const px = 28 + Math.floor(pondRng() * (size - 56));
    const py = 28 + Math.floor(pondRng() * (size - 56));
    const pIdx = py * size + px;
    if (elevation[pIdx] > 0.44 || moisture[pIdx] > 0.36 || temperature[pIdx] < 0.56) continue;
    if (tryPlaceBasin(px, py, 2.5 + pondRng() * 1.8, 2.1 + pondRng() * 1.6, WaterType.Lake)) {
      // Seed lush oasis moisture pocket around water
      for (let dy = -8; dy <= 8; dy++) {
        for (let dx = -8; dx <= 8; dx++) {
          const dist = Math.hypot(dx, dy);
          if (dist <= 8) {
            const idx = (py + dy) * size + (px + dx);
            moisture[idx] = clamp01(moisture[idx] + (1 - dist / 8.5) * 0.42);
          }
        }
      }
      oasisPlaced++;
    }
  }

  // 5b. Smooth steep accidental shoreline cliffs except mountain gorges
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 2; y < size - 2; y++) {
      const row = y * size;
      for (let x = 2; x < size - 2; x++) {
        const idx = row + x;
        if (waterType[idx] !== WaterType.None) continue;
        if (elevation[idx] >= 0.72) continue;

        let lowestWaterTier = 255;
        let touchesLakeOrPond = false;
        let touchesWater = false;
        for (let d = 0; d < 8; d++) {
          const nIdx = (y + D8_DY[d]) * size + (x + D8_DX[d]);
          const nWt = waterType[nIdx];
          if (nWt !== WaterType.None) {
            touchesWater = true;
            if (nWt === WaterType.Lake || nWt === WaterType.Pond) touchesLakeOrPond = true;
            if (elevTier[nIdx] < lowestWaterTier) lowestWaterTier = elevTier[nIdx];
          }
        }
        if (!touchesWater) continue;

        const diff = elevTier[idx] - lowestWaterTier;
        if (diff >= 2 && (touchesLakeOrPond || diff === 2)) {
          elevTier[idx] = lowestWaterTier + 1;
        }
      }
    }
  }

  for (let y = 2; y < size - 2; y++) {
    const row = y * size;
    for (let x = 2; x < size - 2; x++) {
      const idx = row + x;
      if (waterType[idx] !== WaterType.None || elevation[idx] >= 0.72) continue;
      let minAdjWaterBankTier = 255;
      for (let d = 0; d < 8; d += 2) {
        const nx = x + D8_DX[d];
        const ny = y + D8_DY[d];
        const nIdx = ny * size + nx;
        if (waterType[nIdx] !== WaterType.None) continue;
        let adjWater = false;
        for (let k = 0; k < 4; k++) {
          const wIdx = (ny + D8_DY[k * 2]) * size + (nx + D8_DX[k * 2]);
          if (waterType[wIdx] !== WaterType.None) {
            adjWater = true;
            break;
          }
        }
        if (adjWater && elevTier[nIdx] < minAdjWaterBankTier) {
          minAdjWaterBankTier = elevTier[nIdx];
        }
      }
      if (minAdjWaterBankTier < 255 && elevTier[idx] - minAdjWaterBankTier >= 2) {
        elevTier[idx] = minAdjWaterBankTier + 1;
      }
    }
  }

  // 6. Compute water depth rings
  const shoreDist = rawLakeMask; // Reuse Uint8Array safely
  shoreDist.fill(0);
  const dQueue = queue;
  let dHead = 0;
  let dTail = 0;

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const idx = row + x;
      if (waterType[idx] === WaterType.None) continue;
      let nearLand = false;
      for (let d = 0; d < 8; d++) {
        const nx = x + D8_DX[d];
        const ny = y + D8_DY[d];
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
        if (waterType[ny * size + nx] === WaterType.None) {
          nearLand = true;
          break;
        }
      }
      if (nearLand) {
        shoreDist[idx] = 1;
        dQueue[dTail++] = idx;
      }
    }
  }

  while (dHead < dTail) {
    const cur = dQueue[dHead++];
    const nextDist = shoreDist[cur] + 1;
    if (nextDist > 5) continue;
    const cx = cur % size;
    const cy = (cur - cx) / size;
    for (let d = 0; d < 8; d += 2) {
      const nx = cx + D8_DX[d];
      const ny = cy + D8_DY[d];
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      const nIdx = ny * size + nx;
      if (waterType[nIdx] !== WaterType.None && shoreDist[nIdx] === 0) {
        shoreDist[nIdx] = nextDist;
        dQueue[dTail++] = nIdx;
      }
    }
  }

  let riverTiles = 0;
  let lakeTiles = 0;
  let pondTiles = 0;

  for (let i = 0; i < n; i++) {
    const wt = waterType[i];
    if (wt === WaterType.None) continue;
    if (wt === WaterType.River) riverTiles++;
    else if (wt === WaterType.Lake) lakeTiles++;
    else if (wt === WaterType.Pond) pondTiles++;

    const dist = shoreDist[i];
    if (dist === 1) {
      waterDepth[i] = WaterDepth.Shallow;
    } else if (wt === WaterType.Pond) {
      waterDepth[i] = WaterDepth.Medium;
    } else if (wt === WaterType.River) {
      if (dist === 2) {
        waterDepth[i] =
          accum[i] >= cfg.majorRiverAccumThreshold ? WaterDepth.Deep : WaterDepth.Medium;
      } else {
        waterDepth[i] = WaterDepth.Deep;
      }
    } else {
      waterDepth[i] = dist === 2 ? WaterDepth.Medium : WaterDepth.Deep;
    }
  }

  // 6b. Multi-tier waterfall drops where elevated water descends across steep tiers
  const waterfallMask = new Uint8Array(n);
  let waterfallTiles = 0;
  for (let y = 1; y < size - 1; y++) {
    const row = y * size;
    for (let x = 1; x < size - 1; x++) {
      const idx = row + x;
      if (waterType[idx] === WaterType.None) continue;
      const tier = elevTier[idx];
      const nDown = idx + size;
      const nRight = idx + 1;
      if (waterType[nDown] !== WaterType.None && tier > elevTier[nDown]) {
        waterfallMask[idx] |= 1;
      }
      if (waterType[nRight] !== WaterType.None && tier > elevTier[nRight]) {
        waterfallMask[idx] |= 2;
      }
      if (waterfallMask[idx] !== 0) waterfallTiles++;
    }
  }

  // 7. Gentle riverbank/lakeshore moisture boost
  const mCfg = WORLD_CONFIG.MOISTURE;
  const maxR = mCfg.waterHumidityRadius;
  const mDist = shoreDist;
  mDist.fill(255);
  let mHead = 0;
  let mTail = 0;

  for (let i = 0; i < n; i++) {
    if (waterType[i] !== WaterType.None) {
      mDist[i] = 0;
      dQueue[mTail++] = i;
    }
  }
  while (mHead < mTail) {
    const cur = dQueue[mHead++];
    const nd = mDist[cur] + 1;
    if (nd > maxR) continue;
    const cx = cur % size;
    const cy = (cur - cx) / size;
    if (cx > 0 && mDist[cur - 1] > nd) {
      mDist[cur - 1] = nd;
      dQueue[mTail++] = cur - 1;
    }
    if (cx < size - 1 && mDist[cur + 1] > nd) {
      mDist[cur + 1] = nd;
      dQueue[mTail++] = cur + 1;
    }
    if (cy > 0 && mDist[cur - size] > nd) {
      mDist[cur - size] = nd;
      dQueue[mTail++] = cur - size;
    }
    if (cy < size - 1 && mDist[cur + size] > nd) {
      mDist[cur + size] = nd;
      dQueue[mTail++] = cur + size;
    }
  }

  for (let i = 0; i < n; i++) {
    const d = mDist[i];
    if (d > 0 && d <= maxR) {
      const falloff = 1 - d / (maxR + 1);
      moisture[i] = clamp01(moisture[i] + falloff * falloff * mCfg.waterHumidityBoost);
    }
  }

  const flowAccum = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    flowAccum[i] = accum[i] > 65535 ? 65535 : accum[i];
  }

  return {
    waterType,
    waterDepth,
    waterfallMask,
    flowAccum,
    riverTiles,
    lakeTiles,
    pondTiles,
    waterfallTiles,
  };
}

/**
 * Freeze high-altitude alpine & sub-zero lake/pond/stream water surfaces cleanly into solid ice,
 * leaving fast steep waterfall faces unfrozen or partially icy cascades.
 */
export function applyFrozenWaterFlags(
  size: number,
  temperature: Float32Array,
  elevTier: Uint8Array,
  waterType: Uint8Array,
  waterfallMask: Uint8Array,
  tileFlags: Uint8Array
): void {
  const n = size * size;
  for (let i = 0; i < n; i++) {
    if (waterType[i] === WaterType.None) continue;
    if (waterfallMask[i] !== 0) continue;
    const t = temperature[i];
    const tier = elevTier[i];
    if (t < 0.23 || (t < 0.30 && tier >= 6)) {
      tileFlags[i] |= TileFlag.FrozenWater;
    }
  }
}

/**
 * Generate volcanic caldera lava craters & lava flow channels down volcanic mountain flanks.
 * Sets TileFlag.Lava (and ensures waterType stays None so lava is never confused with drinkable water).
 */
export function generateVolcanicLava(
  size: number,
  centers: VolcanicCenter[],
  elevation: Float32Array,
  elevTier: Uint8Array,
  waterType: Uint8Array,
  waterfallMask: Uint8Array,
  tileFlags: Uint8Array,
  seedManager: SeedManager
): void {
  const noise = new SeededNoise2D(seedManager.getStreamSeed('lava_flow'));
  const rng = seedManager.createStream('lava_channels');

  for (let c = 0; c < centers.length; c++) {
    const center = centers[c];
    const cx = Math.floor(center.tileX);
    const cy = Math.floor(center.tileY);
    const r = Math.max(3, Math.floor(center.craterRadius));
    const craterIdx = cy * size + cx;
    const craterTier = Math.max(3, elevTier[craterIdx] - 1);

    // 1. Central glowing caldera magma lake
    for (let dy = -r - 1; dy <= r + 1; dy++) {
      const ny = cy + dy;
      if (ny < 3 || ny >= size - 3) continue;
      for (let dx = -r - 1; dx <= r + 1; dx++) {
        const nx = cx + dx;
        if (nx < 3 || nx >= size - 3) continue;
        const dist = Math.hypot(dx, dy);
        const wob = noise.noise2D(nx * 0.25, ny * 0.25) * 1.1;
        if (dist + wob <= r) {
          const idx = ny * size + nx;
          waterType[idx] = WaterType.None;
          waterfallMask[idx] = 0;
          tileFlags[idx] = (tileFlags[idx] & ~TileFlag.FrozenWater) | TileFlag.Lava;
          elevTier[idx] = craterTier;
        }
      }
    }

    // 2. Trace 2..3 downhill magma flow streams from caldera rim into volcanic slopes
    const streams = 2 + Math.floor(rng() * 2);
    for (let s = 0; s < streams; s++) {
      const angle = (s / streams) * Math.PI * 2 + rng() * 1.1;
      let fx = cx + Math.cos(angle) * (r + 0.5);
      let fy = cy + Math.sin(angle) * (r + 0.5);
      let prevElev = elevation[Math.floor(fy) * size + Math.floor(fx)];
      let maxLavaTier = elevTier[Math.floor(fy) * size + Math.floor(fx)];

      for (let step = 0; step < 34; step++) {
        const gx = Math.floor(fx);
        const gy = Math.floor(fy);
        if (gx < 4 || gx >= size - 4 || gy < 4 || gy >= size - 4) break;
        const idx = gy * size + gx;
        const dFromCenter = Math.hypot(gx - cx, gy - cy);
        if (dFromCenter > center.radius * 0.78) break;

        if (elevTier[idx] < maxLavaTier) maxLavaTier = elevTier[idx];

        const rad = step < 10 ? 1.15 : 0.78;
        const rCeil = Math.ceil(rad);
        for (let oy = -rCeil; oy <= rCeil; oy++) {
          for (let ox = -rCeil; ox <= rCeil; ox++) {
            if (ox * ox + oy * oy <= rad * rad) {
              const pIdx = (gy + oy) * size + (gx + ox);
              if (waterType[pIdx] !== WaterType.None) continue;
              tileFlags[pIdx] = (tileFlags[pIdx] & ~TileFlag.FrozenWater) | TileFlag.Lava;
              if (elevTier[pIdx] > maxLavaTier) elevTier[pIdx] = maxLavaTier;
            }
          }
        }

        // Follow steepest downhill neighbor biased slightly outward from crater center
        let bestDx = Math.cos(angle);
        let bestDy = Math.sin(angle);
        let bestScore = -Infinity;
        for (let d = 0; d < 8; d++) {
          const nx = gx + D8_DX[d];
          const ny = gy + D8_DY[d];
          const nIdx = ny * size + nx;
          if (waterType[nIdx] !== WaterType.None) continue;
          const drop = prevElev - elevation[nIdx];
          const outDot =
            (D8_DX[d] * (gx - cx) + D8_DY[d] * (gy - cy)) / Math.max(1, dFromCenter);
          const nWob = noise.noise2D(nx * 0.19, ny * 0.19) * 0.015;
          const score = drop * 6 + outDot * 0.025 + nWob;
          if (score > bestScore) {
            bestScore = score;
            bestDx = D8_DX[d];
            bestDy = D8_DY[d];
          }
        }

        fx += bestDx * 0.9;
        fy += bestDy * 0.9;
        prevElev = elevation[Math.floor(fy) * size + Math.floor(fx)];
      }
    }
  }
}
