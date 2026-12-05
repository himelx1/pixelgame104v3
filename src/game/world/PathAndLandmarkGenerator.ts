import { WORLD_CONFIG } from '../config/worldConfig';
import { SeededNoise2D } from '../math/Noise';
import { SeedManager } from '../math/SeedManager';
import { BiomeId, TileFlag, WaterType, WorldLandmark } from './types';
import type { VolcanicCenter } from './WaterGenerator';

const CARDINAL_DX = [1, 0, -1, 0];
const CARDINAL_DY = [0, 1, 0, -1];

class MacroMinHeap {
  private keys: Float32Array;
  private vals: Int32Array;
  public size = 0;

  constructor(cap: number) {
    this.keys = new Float32Array(cap);
    this.vals = new Int32Array(cap);
  }

  public push(key: number, val: number): void {
    let i = this.size++;
    if (i >= this.keys.length) {
      const next = this.keys.length * 2;
      const nk = new Float32Array(next);
      const nv = new Int32Array(next);
      nk.set(this.keys);
      nv.set(this.vals);
      this.keys = nk;
      this.vals = nv;
    }
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= key) break;
      this.keys[i] = this.keys[p];
      this.vals[i] = this.vals[p];
      i = p;
    }
    this.keys[i] = key;
    this.vals[i] = val;
  }

  public pop(): number {
    const res = this.vals[0];
    const n = --this.size;
    if (n > 0) {
      const key = this.keys[n];
      const val = this.vals[n];
      let i = 0;
      const half = n >> 1;
      while (i < half) {
        let c = (i << 1) + 1;
        const r = c + 1;
        if (r < n && this.keys[r] < this.keys[c]) c = r;
        if (key <= this.keys[c]) break;
        this.keys[i] = this.keys[c];
        this.vals[i] = this.vals[c];
        i = c;
      }
      this.keys[i] = key;
      this.vals[i] = val;
    }
    return res;
  }
}

function paintDiscFlag(
  tileFlags: Uint8Array,
  waterType: Uint8Array,
  size: number,
  cx: number,
  cy: number,
  radius: number,
  flag: number,
  skipWater = true
): void {
  const rCeil = Math.ceil(radius);
  const rSq = radius * radius;
  for (let dy = -rCeil; dy <= rCeil; dy++) {
    const ny = cy + dy;
    if (ny < 2 || ny >= size - 2) continue;
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      const nx = cx + dx;
      if (nx < 2 || nx >= size - 2) continue;
      if (dx * dx + dy * dy <= rSq) {
        const idx = ny * size + nx;
        if ((tileFlags[idx] & TileFlag.Lava) !== 0) continue;
        if (skipWater && waterType[idx] !== WaterType.None) continue;
        tileFlags[idx] |= flag;
      }
    }
  }
}

/**
 * Carve smooth terrain-stepped mountain passes (<= 1 tier delta between adjacent trail tiles)
 * and lay organic wandering dirt paths / alpine trails connecting major hubs, clearings,
 * passes, and landmarks across the 1024 x 1024 world.
 */
export function generatePathsClearingsAndLandmarks(
  size: number,
  elevation: Float32Array,
  elevTier: Uint8Array,
  biome: Uint8Array,
  waterType: Uint8Array,
  waterfallMask: Uint8Array,
  tileFlags: Uint8Array,
  volcanicCenters: VolcanicCenter[],
  seedManager: SeedManager
): { landmarks: WorldLandmark[]; pathTiles: number } {
  const rng = seedManager.createStream('paths_landmarks');
  const noise = new SeededNoise2D(seedManager.getStreamSeed('trail_wobble'));
  const landmarks: WorldLandmark[] = [];
  const margin = 48;
  const minLmDistSq = WORLD_CONFIG.PATHS.minLandmarkSpacing * WORLD_CONFIG.PATHS.minLandmarkSpacing;

  const isFarEnoughFromLandmarks = (tx: number, ty: number, customMinSq = minLmDistSq): boolean => {
    for (let i = 0; i < landmarks.length; i++) {
      const dx = landmarks[i].tileX - tx;
      const dy = landmarks[i].tileY - ty;
      if (dx * dx + dy * dy < customMinSq) return false;
    }
    return true;
  };

  // --- 1. Place Signature Geographic Landmarks ---

  // A) Volcanic Caldera landmarks at primary volcanoes
  const calderaNames = ['Ashen Caldera', 'Cinder Rim Crater', 'Ember Peak Basin', 'Obsidian Vent'];
  for (let i = 0; i < volcanicCenters.length && i < 2; i++) {
    const vc = volcanicCenters[i];
    // Anchor slightly off lava crater center on safe basalt rim
    const lx = Math.max(margin, Math.min(size - margin, Math.round(vc.tileX + vc.craterRadius + 5)));
    const ly = Math.max(margin, Math.min(size - margin, Math.round(vc.tileY + 2)));
    const lIdx = ly * size + lx;
    if ((tileFlags[lIdx] & TileFlag.Lava) === 0 && waterType[lIdx] === WaterType.None) {
      landmarks.push({
        id: `lm_caldera_${i}`,
        name: calderaNames[i % calderaNames.length],
        kind: 'caldera',
        biome: BiomeId.Volcanic,
        tileX: lx,
        tileY: ly,
        elevTier: elevTier[lIdx],
        radius: 10,
      });
      paintDiscFlag(tileFlags, waterType, size, lx, ly, 2.2, TileFlag.Landmark);
    }
  }

  // B) Grand Waterfall Cascade landmark
  let bestFallScore = -1;
  let bestFallX = -1;
  let bestFallY = -1;
  for (let y = margin; y < size - margin; y += 3) {
    for (let x = margin; x < size - margin; x += 3) {
      const idx = y * size + x;
      if (waterfallMask[idx] === 0) continue;
      const drop =
        Math.max(
          elevTier[idx] - elevTier[idx + size],
          elevTier[idx] - elevTier[idx + 1]
        );
      if (drop > bestFallScore) {
        bestFallScore = drop;
        bestFallX = x;
        bestFallY = y;
      }
    }
  }
  if (bestFallX > 0) {
    // Place viewpoint on nearest dry shoreline bank beside waterfall
    let bankX = bestFallX;
    let bankY = bestFallY;
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const bIdx = (bestFallY + dy) * size + (bestFallX + dx);
        if (waterType[bIdx] === WaterType.None && (tileFlags[bIdx] & TileFlag.Lava) === 0) {
          bankX = bestFallX + dx;
          bankY = bestFallY + dy;
          break;
        }
      }
    }
    const bIdx = bankY * size + bankX;
    landmarks.push({
      id: 'lm_waterfall_0',
      name: 'Grand Cascade Falls',
      kind: 'waterfall_basin',
      biome: biome[bIdx] as BiomeId,
      tileX: bankX,
      tileY: bankY,
      elevTier: elevTier[bIdx],
      radius: 9,
    });
    paintDiscFlag(tileFlags, waterType, size, bankX, bankY, 2.2, TileFlag.Landmark);
  }

  // C) Biome-authentic landmarks by scanning candidate spots
  const biomeSpecs: Array<{
    targetBiome: BiomeId;
    kind: WorldLandmark['kind'];
    names: string[];
    minTier: number;
    maxTier: number;
    count: number;
  }> = [
    {
      targetBiome: BiomeId.SnowyMountains,
      kind: 'alpine_peaks',
      names: ['Frostspire Ridge', 'Silvercrest Pass', 'Glacier Overlook'],
      minTier: 6,
      maxTier: 12,
      count: 2,
    },
    {
      targetBiome: BiomeId.RockyHighlands,
      kind: 'highland_plateau',
      names: ['Granite Crown Plateau', 'Ironstone Crag'],
      minTier: 5,
      maxTier: 11,
      count: 2,
    },
    {
      targetBiome: BiomeId.FruitGrove,
      kind: 'fruit_glade',
      names: ['Sunlit Orchard Glade', 'Honeyapple Hollow'],
      minTier: 1,
      maxTier: 5,
      count: 1,
    },
    {
      targetBiome: BiomeId.Jungle,
      kind: 'jungle_canopy',
      names: ['Emerald Canopy Heart', 'Veridian Overgrowth'],
      minTier: 1,
      maxTier: 5,
      count: 1,
    },
    {
      targetBiome: BiomeId.Swamp,
      kind: 'sunken_marsh',
      names: ['Mossfen Basin', 'Misty Reed Mere'],
      minTier: 0,
      maxTier: 3,
      count: 1,
    },
    {
      targetBiome: BiomeId.Desert,
      kind: 'desert_oasis',
      names: ['Sunstone Mirage', 'Duneward Oasis'],
      minTier: 1,
      maxTier: 5,
      count: 2,
    },
    {
      targetBiome: BiomeId.Forest,
      kind: 'standing_stones',
      names: ['Whispering Stones', 'Elderwood Clearing'],
      minTier: 1,
      maxTier: 5,
      count: 1,
    },
    {
      targetBiome: BiomeId.Meadow,
      kind: 'meadow_clearing',
      names: ['Cloverwind Valley', 'Goldenflower Rise'],
      minTier: 1,
      maxTier: 5,
      count: 1,
    },
  ];

  for (const spec of biomeSpecs) {
    let placed = 0;
    for (let attempt = 0; attempt < 900 && placed < spec.count; attempt++) {
      const tx = margin + Math.floor(rng() * (size - margin * 2));
      const ty = margin + Math.floor(rng() * (size - margin * 2));
      const idx = ty * size + tx;
      if (biome[idx] !== spec.targetBiome) continue;
      if (waterType[idx] !== WaterType.None || (tileFlags[idx] & TileFlag.Lava) !== 0) continue;
      const t = elevTier[idx];
      if (t < spec.minTier || t > spec.maxTier) continue;
      if (!isFarEnoughFromLandmarks(tx, ty)) continue;

      // Special preference: desert oasis landmarks near desert water if available
      if (spec.kind === 'desert_oasis' && attempt < 500) {
        let nearWater = false;
        for (let oy = -8; oy <= 8 && !nearWater; oy += 2) {
          for (let ox = -8; ox <= 8; ox += 2) {
            if (waterType[(ty + oy) * size + (tx + ox)] !== WaterType.None) {
              nearWater = true;
              break;
            }
          }
        }
        if (!nearWater) continue;
      }

      // Flatten tiny 3x3 standing plaza so landmark stone cairn / monument always sits level
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const pIdx = (ty + dy) * size + (tx + dx);
          if (waterType[pIdx] === WaterType.None && (tileFlags[pIdx] & TileFlag.Lava) === 0) {
            elevTier[pIdx] = t;
          }
        }
      }

      landmarks.push({
        id: `lm_${spec.kind}_${placed}`,
        name: spec.names[placed % spec.names.length],
        kind: spec.kind,
        biome: spec.targetBiome,
        tileX: tx,
        tileY: ty,
        elevTier: t,
        radius: 8,
      });
      paintDiscFlag(tileFlags, waterType, size, tx, ty, 2.4, TileFlag.Landmark | TileFlag.Clearing);
      placed++;
    }
  }

  // --- 2. Natural Clearings across scenic habitable biomes ---
  const clearings: Array<{ x: number; y: number }> = [];
  for (
    let attempt = 0;
    attempt < 650 && clearings.length < WORLD_CONFIG.PATHS.clearingCountTarget;
    attempt++
  ) {
    const cx = margin + Math.floor(rng() * (size - margin * 2));
    const cy = margin + Math.floor(rng() * (size - margin * 2));
    const idx = cy * size + cx;
    const b = biome[idx] as BiomeId;
    if (
      b !== BiomeId.Forest &&
      b !== BiomeId.Meadow &&
      b !== BiomeId.FruitGrove &&
      b !== BiomeId.Jungle
    ) {
      continue;
    }
    if (waterType[idx] !== WaterType.None || (tileFlags[idx] & TileFlag.Lava) !== 0) continue;
    const slope =
      Math.abs(elevation[idx + 1] - elevation[idx - 1]) +
      Math.abs(elevation[idx + size] - elevation[idx - size]);
    if (slope > 0.03) continue;

    let tooClose = false;
    for (let k = 0; k < clearings.length; k++) {
      const dx = clearings[k].x - cx;
      const dy = clearings[k].y - cy;
      if (dx * dx + dy * dy < 88 * 88) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    clearings.push({ x: cx, y: cy });
    paintDiscFlag(tileFlags, waterType, size, cx, cy, 4.5 + rng() * 2.5, TileFlag.Clearing);
  }

  // --- 3. Macro-grid terrain-aware trail network connecting Landmarks & Clearings ---
  // Step 4 tiles -> 256 x 256 routing grid (super fast on mobile!)
  const STEP = 4;
  const gSize = size / STEP; // 256
  const gN = gSize * gSize;
  const gCost = new Float32Array(gN);

  for (let gy = 0; gy < gSize; gy++) {
    for (let gx = 0; gx < gSize; gx++) {
      const wx = gx * STEP + 2;
      const wy = gy * STEP + 2;
      const idx = wy * size + wx;
      const b = biome[idx] as BiomeId;
      const wt = waterType[idx];
      const hasLava = (tileFlags[idx] & TileFlag.Lava) !== 0;

      if (hasLava) {
        gCost[gy * gSize + gx] = 9999;
      } else if (wt !== WaterType.None) {
        // Discourage crossing deep lakes/rivers; allow shallow river crossings if necessary
        gCost[gy * gSize + gx] = wt === WaterType.Pond ? 28 : 48;
      } else {
        const slope =
          Math.abs(elevation[idx + 2] - elevation[idx - 2]) +
          Math.abs(elevation[idx + size * 2] - elevation[idx - size * 2]);
        let base = 1.0 + slope * 38;
        if (b === BiomeId.SnowyMountains || b === BiomeId.RockyHighlands) base += 1.4;
        if (b === BiomeId.Volcanic) base += 3.2;
        if (b === BiomeId.Swamp) base += 1.8;
        gCost[gy * gSize + gx] = base;
      }
    }
  }

  // Build Minimum Spanning Tree edges across landmarks + select clearings
  const nodes: Array<{ x: number; y: number }> = landmarks.map((l) => ({
    x: l.tileX,
    y: l.tileY,
  }));
  for (let i = 0; i < Math.min(8, clearings.length); i++) {
    nodes.push(clearings[i]);
  }

  const distCost = new Float32Array(gN);
  const parent = new Int32Array(gN);
  const heap = new MacroMinHeap(4096);

  const traceTrailSegment = (ax: number, ay: number, bx: number, by: number) => {
    const sgx = Math.max(1, Math.min(gSize - 2, Math.floor(ax / STEP)));
    const sgy = Math.max(1, Math.min(gSize - 2, Math.floor(ay / STEP)));
    const tgx = Math.max(1, Math.min(gSize - 2, Math.floor(bx / STEP)));
    const tgy = Math.max(1, Math.min(gSize - 2, Math.floor(by / STEP)));
    const sIdx = sgy * gSize + sgx;
    const tIdx = tgy * gSize + tgx;
    if (sIdx === tIdx) return;

    distCost.fill(1e9);
    parent.fill(-1);
    heap.size = 0;

    distCost[sIdx] = 0;
    heap.push(0, sIdx);

    let found = false;
    let expansions = 0;
    while (heap.size > 0 && expansions++ < 48000) {
      const cur = heap.pop();
      if (cur === tIdx) {
        found = true;
        break;
      }
      const cx = cur % gSize;
      const cy = (cur - cx) / gSize;
      const cDist = distCost[cur];

      for (let d = 0; d < 4; d++) {
        const nx = cx + CARDINAL_DX[d];
        const ny = cy + CARDINAL_DY[d];
        if (nx < 1 || nx >= gSize - 1 || ny < 1 || ny >= gSize - 1) continue;
        const nIdx = ny * gSize + nx;
        const stepC = gCost[nIdx];
        if (stepC > 500) continue; // Avoid lava
        const wob = noise.noise2D(nx * 0.22, ny * 0.22) * 0.4 + 0.4;
        const nextDist = cDist + stepC + wob;
        if (nextDist < distCost[nIdx]) {
          distCost[nIdx] = nextDist;
          parent[nIdx] = cur;
          const h = Math.hypot(tgx - nx, tgy - ny) * 0.85;
          heap.push(nextDist + h, nIdx);
        }
      }
    }

    if (!found) return;

    // Backtrack macro cells and stamp smooth organic 1.3-tile wide trail + carve walkable passes
    const spine: Array<[number, number]> = [];
    let walk = tIdx;
    while (walk !== -1) {
      const gx = walk % gSize;
      const gy = (walk - gx) / gSize;
      const wx = gx * STEP + 2 + Math.round(noise.noise2D(gx * 0.35, gy * 0.35) * 1.1);
      const wy = gy * STEP + 2 + Math.round(noise.noise2D(gx * 0.35 + 17, gy * 0.35) * 1.1);
      spine.push([
        Math.max(4, Math.min(size - 5, wx)),
        Math.max(4, Math.min(size - 5, wy)),
      ]);
      walk = parent[walk];
    }

    let prevTier = -1;
    for (let k = spine.length - 1; k >= 0; k--) {
      const [px, py] = spine[k];
      const next = k > 0 ? spine[k - 1] : [px, py];
      const steps = Math.max(Math.abs(next[0] - px), Math.abs(next[1] - py), 1);

      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const tx = Math.round(px + (next[0] - px) * t);
        const ty = Math.round(py + (next[1] - py) * t);
        const idx = ty * size + tx;

        // Skip painting dirt paths across water (natural ford stops at shoreline) or lava
        if (waterType[idx] !== WaterType.None || (tileFlags[idx] & TileFlag.Lava) !== 0) {
          prevTier = elevTier[idx];
          continue;
        }

        // Guarantee walkable stepped ramp along mountain trails (<= 1 tier jump!)
        let curTier = elevTier[idx];
        let isPassRamp = false;
        if (prevTier >= 0 && Math.abs(curTier - prevTier) > 1) {
          curTier = curTier > prevTier ? prevTier + 1 : prevTier - 1;
          elevTier[idx] = curTier;
          isPassRamp = true;
        }
        prevTier = curTier;

        const b = biome[idx] as BiomeId;
        const isHighTrail =
          curTier >= 5 ||
          b === BiomeId.SnowyMountains ||
          b === BiomeId.RockyHighlands ||
          b === BiomeId.Volcanic;
        const trailFlag = isHighTrail ? TileFlag.MountainTrail : TileFlag.Path;

        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            if (ox * ox + oy * oy > 1.2) continue;
            const nIdx = (ty + oy) * size + (tx + ox);
            if (waterType[nIdx] !== WaterType.None || (tileFlags[nIdx] & TileFlag.Lava) !== 0) {
              continue;
            }
            tileFlags[nIdx] |= trailFlag;
            if (isPassRamp || Math.abs(elevTier[nIdx] - curTier) > 1) {
              if (Math.abs(elevTier[nIdx] - curTier) >= 2) {
                elevTier[nIdx] = curTier;
                tileFlags[nIdx] |= TileFlag.PassRamp;
              }
            }
          }
        }
      }
    }
  };

  if (nodes.length >= 2) {
    // Prim's MST so trails form a coherent connected world backbone without spaghetti clutter
    const inTree = new Uint8Array(nodes.length);
    inTree[0] = 1;
    let treeCount = 1;
    while (treeCount < nodes.length) {
      let bestU = -1;
      let bestV = -1;
      let bestDist = Infinity;
      for (let u = 0; u < nodes.length; u++) {
        if (!inTree[u]) continue;
        for (let v = 0; v < nodes.length; v++) {
          if (inTree[v]) continue;
          const d = Math.hypot(nodes[u].x - nodes[v].x, nodes[u].y - nodes[v].y);
          if (d < bestDist) {
            bestDist = d;
            bestU = u;
            bestV = v;
          }
        }
      }
      if (bestU === -1 || bestV === -1) break;
      inTree[bestV] = 1;
      treeCount++;
      // Cap very long cross-ocean edges to keep trails organic and focused
      if (bestDist <= 420) {
        traceTrailSegment(nodes[bestU].x, nodes[bestU].y, nodes[bestV].x, nodes[bestV].y);
      }
    }
  }

  let pathTiles = 0;
  for (let i = 0; i < size * size; i++) {
    if ((tileFlags[i] & (TileFlag.Path | TileFlag.MountainTrail)) !== 0) {
      pathTiles++;
    }
  }

  return { landmarks, pathTiles };
}
