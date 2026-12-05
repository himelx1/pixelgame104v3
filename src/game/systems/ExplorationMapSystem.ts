import { WORLD_CONFIG } from '../config/worldConfig';
import { clamp } from '../math/Noise';
import {
  BIOME_MAP_COLORS,
  BiomeId,
  ExplorationSnapshot,
  TileFlag,
  WaterDepth,
  WaterType,
  WorldData,
  WorldLandmark,
} from '../world/types';

export interface SerializedExplorationState {
  gridSize: number;
  exploredRle: string;
  discoveredLandmarks: string[];
}

const POPCOUNT_LUT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let v = i;
  let c = 0;
  while (v > 0) {
    c += v & 1;
    v >>= 1;
  }
  POPCOUNT_LUT[i] = c;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const BIOME_RGB_LUT: Array<[number, number, number]> = [
  hexToRgb(BIOME_MAP_COLORS[BiomeId.Forest]),
  hexToRgb(BIOME_MAP_COLORS[BiomeId.Desert]),
  hexToRgb(BIOME_MAP_COLORS[BiomeId.SnowyMountains]),
  hexToRgb(BIOME_MAP_COLORS[BiomeId.Meadow]),
  hexToRgb(BIOME_MAP_COLORS[BiomeId.FruitGrove]),
  hexToRgb(BIOME_MAP_COLORS[BiomeId.Jungle]),
  hexToRgb(BIOME_MAP_COLORS[BiomeId.Swamp]),
  hexToRgb(BIOME_MAP_COLORS[BiomeId.RockyHighlands]),
  hexToRgb(BIOME_MAP_COLORS[BiomeId.Volcanic]),
];

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x4000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const end = Math.min(bytes.length, i + chunk);
    let part = '';
    for (let j = i; j < end; j++) {
      part += String.fromCharCode(bytes[j]);
    }
    binary += part;
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

function base64ToBytes(b64: string): Uint8Array | null {
  try {
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  } catch {
    return null;
  }
}

/** Encode arbitrary Uint8Array into compact RLE pairs [runLenMinus1 (0..255), value]. */
export function encodeBitsetRle(raw: Uint8Array): string {
  const packed: number[] = [];
  let i = 0;
  while (i < raw.length) {
    const val = raw[i];
    let run = 1;
    while (i + run < raw.length && raw[i + run] === val && run < 256) {
      run++;
    }
    packed.push(run - 1, val);
    i += run;
  }
  return bytesToBase64(new Uint8Array(packed));
}

export function decodeBitsetRle(b64: string, expectedLength: number): Uint8Array | null {
  if (!b64 || typeof b64 !== 'string') return null;
  const packed = base64ToBytes(b64);
  if (!packed || packed.length % 2 !== 0) return null;

  const out = new Uint8Array(expectedLength);
  let cursor = 0;
  for (let i = 0; i < packed.length; i += 2) {
    const run = packed[i] + 1;
    const val = packed[i + 1];
    if (cursor + run > expectedLength) return null;
    out.fill(val, cursor, cursor + run);
    cursor += run;
  }
  return cursor === expectedLength ? out : null;
}

/**
 * Exploration map, persistent 512x512 bitset Fog of War (2:1 downsampled over 1024x1024 world),
 * landmark discovery tracker, and minimap/full-map pixel rasterizer.
 */
export class ExplorationMapSystem {
  public readonly world: WorldData;
  public readonly gridSize: number;
  public readonly ratio: number;
  public readonly totalCells: number;
  public readonly explored: Uint8Array;
  public readonly baseRgba: Uint8ClampedArray;
  public exploredCount = 0;
  public readonly discoveredLandmarkIds = new Set<string>();
  private revision = 1;

  constructor(world: WorldData, saved?: SerializedExplorationState | null) {
    this.world = world;
    this.gridSize = WORLD_CONFIG.EXPLORATION.GRID_SIZE;
    this.ratio = Math.max(1, Math.round(world.size / this.gridSize));
    this.totalCells = this.gridSize * this.gridSize;
    this.explored = new Uint8Array(Math.ceil(this.totalCells / 8));
    this.baseRgba = new Uint8ClampedArray(this.totalCells * 4);

    this.buildBaseTerrainOverview();
    if (saved) {
      this.restore(saved);
    }
  }

  public getRevision(): number {
    return this.revision;
  }

  public getExploredPercentage(): number {
    return Math.min(100, Math.round((this.exploredCount / this.totalCells) * 1000) / 10);
  }

  public getSnapshot(): ExplorationSnapshot {
    return {
      gridSize: this.gridSize,
      exploredPct: this.getExploredPercentage(),
      discoveredLandmarks: Array.from(this.discoveredLandmarkIds),
    };
  }

  public isCellExplored(cx: number, cy: number): boolean {
    if (cx < 0 || cy < 0 || cx >= this.gridSize || cy >= this.gridSize) return false;
    const bitIdx = cy * this.gridSize + cx;
    return (this.explored[bitIdx >> 3] & (1 << (bitIdx & 7))) !== 0;
  }

  private setCellExplored(cx: number, cy: number): boolean {
    const bitIdx = cy * this.gridSize + cx;
    const byteIdx = bitIdx >> 3;
    const mask = 1 << (bitIdx & 7);
    if ((this.explored[byteIdx] & mask) !== 0) return false;
    this.explored[byteIdx] |= mask;
    this.exploredCount++;
    return true;
  }

  /**
   * Reveal fog of war around the player tile position, scaling subtly with elevation tier,
   * and discover any newly reached geographical landmarks.
   */
  public revealAround(
    tileX: number,
    tileY: number,
    elevTier: number
  ): { revealedAny: boolean; newlyDiscovered: WorldLandmark[] } {
    const cfg = WORLD_CONFIG.EXPLORATION;
    const radiusTiles =
      cfg.BASE_REVEAL_RADIUS_TILES +
      Math.max(0, elevTier - 3) * cfg.HIGHLAND_REVEAL_BONUS_PER_TIER;
    const radiusCells = radiusTiles / this.ratio;
    const rCeil = Math.ceil(radiusCells);
    const rSq = radiusCells * radiusCells;

    const pCellX = clamp(Math.floor(tileX / this.ratio), 0, this.gridSize - 1);
    const pCellY = clamp(Math.floor(tileY / this.ratio), 0, this.gridSize - 1);

    let revealedAny = false;
    for (let oy = -rCeil; oy <= rCeil; oy++) {
      const cy = pCellY + oy;
      if (cy < 0 || cy >= this.gridSize) continue;
      for (let ox = -rCeil; ox <= rCeil; ox++) {
        if (ox * ox + oy * oy > rSq) continue;
        const cx = pCellX + ox;
        if (cx < 0 || cx >= this.gridSize) continue;
        if (this.setCellExplored(cx, cy)) {
          revealedAny = true;
        }
      }
    }

    const newlyDiscovered: WorldLandmark[] = [];
    for (let i = 0; i < this.world.landmarks.length; i++) {
      const lm = this.world.landmarks[i];
      if (this.discoveredLandmarkIds.has(lm.id)) continue;
      const dist = Math.hypot(lm.tileX - tileX, lm.tileY - tileY);
      const discoverRange = Math.max(cfg.LANDMARK_DISCOVER_RADIUS_TILES, lm.radius + 8);
      if (dist <= discoverRange) {
        this.discoveredLandmarkIds.add(lm.id);
        newlyDiscovered.push(lm);
        revealedAny = true;
      }
    }

    if (revealedAny) {
      this.revision++;
    }
    return { revealedAny, newlyDiscovered };
  }

  public serialize(): SerializedExplorationState {
    return {
      gridSize: this.gridSize,
      exploredRle: encodeBitsetRle(this.explored),
      discoveredLandmarks: Array.from(this.discoveredLandmarkIds),
    };
  }

  public restore(saved: SerializedExplorationState): void {
    this.explored.fill(0);
    this.exploredCount = 0;
    this.discoveredLandmarkIds.clear();

    if (saved.gridSize === this.gridSize && saved.exploredRle) {
      const decoded = decodeBitsetRle(saved.exploredRle, this.explored.length);
      if (decoded) {
        this.explored.set(decoded);
        let count = 0;
        for (let i = 0; i < this.explored.length; i++) {
          count += POPCOUNT_LUT[this.explored[i]];
        }
        this.exploredCount = Math.min(this.totalCells, count);
      }
    }

    if (Array.isArray(saved.discoveredLandmarks)) {
      const validIds = new Set(this.world.landmarks.map((l) => l.id));
      for (const id of saved.discoveredLandmarks) {
        if (typeof id === 'string' && validIds.has(id)) {
          this.discoveredLandmarkIds.add(id);
        }
      }
    }
    this.revision++;
  }

  private buildBaseTerrainOverview(): void {
    const w = this.world;
    const gs = this.gridSize;
    const s = w.size;
    const step = this.ratio;

    for (let gy = 0; gy < gs; gy++) {
      const wy = Math.min(s - 1, gy * step);
      const wyUp = Math.max(0, wy - step);
      const row = wy * s;
      const rowUp = wyUp * s;

      for (let gx = 0; gx < gs; gx++) {
        const wx = Math.min(s - 1, gx * step);
        const wxL = Math.max(0, wx - step);
        const idx = row + wx;
        const p = (gy * gs + gx) * 4;

        const flags = w.tileFlags[idx];
        const wt = w.waterType[idx] as WaterType;
        const wd = w.waterDepth[idx] as WaterDepth;

        // 1. Lava glows clearly on map
        if ((flags & TileFlag.Lava) !== 0) {
          this.baseRgba[p] = 244;
          this.baseRgba[p + 1] = 104;
          this.baseRgba[p + 2] = 36;
          this.baseRgba[p + 3] = 255;
          continue;
        }

        // 2. Frozen glacial lakes/rivers vs liquid water
        if (wt !== WaterType.None) {
          if ((flags & TileFlag.FrozenWater) !== 0) {
            this.baseRgba[p] = 186;
            this.baseRgba[p + 1] = 228;
            this.baseRgba[p + 2] = 247;
          } else if (wd >= WaterDepth.Deep) {
            this.baseRgba[p] = 32;
            this.baseRgba[p + 1] = 98;
            this.baseRgba[p + 2] = 162;
          } else if (wd === WaterDepth.Medium) {
            this.baseRgba[p] = 48;
            this.baseRgba[p + 1] = 134;
            this.baseRgba[p + 2] = 194;
          } else {
            this.baseRgba[p] = 74;
            this.baseRgba[p + 1] = 172;
            this.baseRgba[p + 2] = 216;
          }
          this.baseRgba[p + 3] = 255;
          continue;
        }

        // 3. Blended primary/secondary biome color + isometric cliff hillshade
        const b1 = w.biome[idx];
        const b2 = w.secondaryBiome[idx];
        const w2 = w.secondaryBlend[idx] / 255;
        const rgb1 = BIOME_RGB_LUT[b1] ?? BIOME_RGB_LUT[0];
        const rgb2 = BIOME_RGB_LUT[b2] ?? BIOME_RGB_LUT[0];
        let r = rgb1[0] * (1 - w2) + rgb2[0] * w2;
        let g = rgb1[1] * (1 - w2) + rgb2[1] * w2;
        let b = rgb1[2] * (1 - w2) + rgb2[2] * w2;

        const tier = w.elevTier[idx];
        const tierL = w.elevTier[row + wxL];
        const tierUp = w.elevTier[rowUp + wx];
        const slopeLight = clamp((tier - tierL) * 0.08 + (tier - tierUp) * 0.08, -0.22, 0.22);
        const shade = 0.84 + (tier / WORLD_CONFIG.MAX_ELEV_TIER) * 0.26 + slopeLight;

        r = clamp(r * shade, 0, 255);
        g = clamp(g * shade, 0, 255);
        b = clamp(b * shade, 0, 255);

        // 4. Paths, mountain trails & stepped passes stand out gently
        if ((flags & TileFlag.MountainTrail) !== 0 || (flags & TileFlag.PassRamp) !== 0) {
          r = r * 0.45 + 174 * 0.55;
          g = g * 0.45 + 165 * 0.55;
          b = b * 0.45 + 150 * 0.55;
        } else if ((flags & TileFlag.Path) !== 0) {
          r = r * 0.42 + 206 * 0.58;
          g = g * 0.42 + 174 * 0.58;
          b = b * 0.42 + 122 * 0.58;
        }

        this.baseRgba[p] = Math.round(r);
        this.baseRgba[p + 1] = Math.round(g);
        this.baseRgba[p + 2] = Math.round(b);
        this.baseRgba[p + 3] = 255;
      }
    }
  }

  /**
   * Write a fog-masked RGBA pixel region [outW x outH] covering map cell bounds [cellX0..cellX0+cellSpan].
   * Used by both the live HUD Minimap and the zoomable Full Exploration Map modal.
   */
  public writeRegionImageData(
    out: Uint8ClampedArray,
    outW: number,
    outH: number,
    cellX0: number,
    cellY0: number,
    cellSpanX: number,
    cellSpanY: number
  ): void {
    const gs = this.gridSize;
    for (let py = 0; py < outH; py++) {
      const cy = Math.floor(cellY0 + ((py + 0.5) / outH) * cellSpanY);
      const outRow = py * outW;

      for (let px = 0; px < outW; px++) {
        const cx = Math.floor(cellX0 + ((px + 0.5) / outW) * cellSpanX);
        const p = (outRow + px) * 4;

        if (cx < 0 || cy < 0 || cx >= gs || cy >= gs) {
          out[p] = 14;
          out[p + 1] = 18;
          out[p + 2] = 16;
          out[p + 3] = 255;
          continue;
        }

        const bitIdx = cy * gs + cx;
        const isKnown = (this.explored[bitIdx >> 3] & (1 << (bitIdx & 7))) !== 0;

        if (!isKnown) {
          // Subtle parchment/slate fog texture with crisp pixel checker feel
          const fogChecker = ((cx >> 2) + (cy >> 2)) & 1;
          out[p] = fogChecker ? 20 : 17;
          out[p + 1] = fogChecker ? 24 : 21;
          out[p + 2] = fogChecker ? 22 : 19;
          out[p + 3] = 255;
          continue;
        }

        const srcIdx = bitIdx * 4;
        out[p] = this.baseRgba[srcIdx];
        out[p + 1] = this.baseRgba[srcIdx + 1];
        out[p + 2] = this.baseRgba[srcIdx + 2];
        out[p + 3] = 255;
      }
    }
  }
}
