import Phaser from 'phaser';
import {
  BIOME_TERRAIN_LIST,
  BIOME_WATER_LIST,
  mixRgb,
  packRgba,
  RGB,
  SPECIAL_SURFACE_PALETTE,
} from '../assets/palettes';
import { bayerThreshold, PixelBuffer } from '../assets/PixelCanvas';
import { WORLD_CONFIG } from '../config/worldConfig';
import {
  computeChunkGroundDepth,
  computeGroundDepth,
  tileToScreen,
} from '../math/Isometric';
import { hashCoordsFloat, hashCoordsUint32 } from '../math/SeedManager';
import { WorldStateManager } from '../systems/WorldStateManager';
import { generateChunkVegetation } from '../world/VegetationGenerator';
import {
  BiomeId,
  TileFlag,
  VegetationInstance,
  WaterDepth,
  WaterType,
  WorldData,
} from '../world/types';

const CS = WORLD_CONFIG.CHUNK_SIZE; // 32
const ART_SCALE = WORLD_CONFIG.ART_SCALE; // 2
const HALF_W = WORLD_CONFIG.ART_TILE_HALF_W; // 16
const HALF_H = WORLD_CONFIG.ART_TILE_HALF_H; // 8
const ELEV_STEP_ART = WORLD_CONFIG.ELEV_STEP_ART_PX; // 4
const MAX_TIER = WORLD_CONFIG.MAX_ELEV_TIER; // 12

// Exact art-pixel canvas dimensions for a 32x32 isometric chunk at 12 tiers
const TOP_PAD = MAX_TIER * ELEV_STEP_ART + 10; // 58
const BOT_PAD = MAX_TIER * ELEV_STEP_ART + 16; // 64
const CHUNK_ART_W = CS * WORLD_CONFIG.ART_TILE_W; // 1024
const CHUNK_ART_H = TOP_PAD + CS * WORLD_CONFIG.ART_TILE_H + BOT_PAD; // 634
const CHUNK_ORIGIN_X = CS * HALF_W; // 512

const ISO_ROW_HALF = new Int8Array([
  2, 4, 6, 8, 10, 12, 14, 16,
  16, 14, 12, 10, 8, 6, 4, 2,
]);

// Reusable scratch pixel buffer to avoid heap allocation on every chunk bake
const scratchBuffer = new PixelBuffer(CHUNK_ART_W, CHUNK_ART_H);

export interface WaterfallNode {
  tileX: number;
  tileY: number;
  elevTier: number;
}

export interface LoadedChunk {
  key: string;
  cx: number;
  cy: number;
  textureKey: string;
  groundImage: Phaser.GameObjects.Image;
  props: VegetationInstance[];
  propSprites: Phaser.GameObjects.Image[];
  shadowSprites: Phaser.GameObjects.Image[];
  waterfallSprites: Phaser.GameObjects.Sprite[];
  waterfalls: WaterfallNode[];
  nodeSpriteMap: Map<
    string,
    {
      prop: VegetationInstance;
      sprite: Phaser.GameObjects.Image;
      shadow: Phaser.GameObjects.Image;
      baseX: number;
    }
  >;
}

export function chunkKey(cx: number, cy: number): string {
  return `${cx}_${cy}`;
}

function getBiomePair(
  world: WorldData,
  gx: number,
  gy: number
): { b1: number; b2: number; w2: number } {
  const cx = gx < 0 ? 0 : gx >= world.size ? world.size - 1 : gx;
  const cy = gy < 0 ? 0 : gy >= world.size ? world.size - 1 : gy;
  const idx = cy * world.size + cx;
  return {
    b1: world.biome[idx],
    b2: world.secondaryBiome[idx],
    w2: world.secondaryBlend[idx] / 255,
  };
}

/**
 * Sample blended RGB palette color for a tile's primary & secondary biomes.
 */
function samplePaletteColor(
  b1: number,
  b2: number,
  w2: number,
  pick: (c: (typeof BIOME_TERRAIN_LIST)[number]) => RGB
): RGB {
  const c1 = pick(BIOME_TERRAIN_LIST[b1] ?? BIOME_TERRAIN_LIST[0]);
  if (w2 <= 0.02 || b1 === b2) return c1;
  const c2 = pick(BIOME_TERRAIN_LIST[b2] ?? BIOME_TERRAIN_LIST[0]);
  return mixRgb(c1, c2, w2);
}

/**
 * Rasterize a stepped isometric front-left or front-right cliff wall with natural
 * horizontal rock/earth strata, crisp shading, dark rim, and overhanging top lip.
 */
function drawCliffSide(
  buf: PixelBuffer,
  topX: number,
  topY: number,
  dropPx: number,
  side: 'left' | 'right',
  b1: number,
  b2: number,
  w2: number,
  gx: number,
  gy: number,
  seed: number
): void {
  const baseRgb = samplePaletteColor(b1, b2, w2, (p) =>
    side === 'left' ? p.cliffLeft : p.cliffRight
  );
  const darkRgb = samplePaletteColor(b1, b2, w2, (p) =>
    side === 'left' ? p.cliffLeftDark : p.cliffRightDark
  );
  const lipRgb = samplePaletteColor(b1, b2, w2, (p) => p.cliffLip);
  const outRgb = samplePaletteColor(b1, b2, w2, (p) => p.cliffOutline);

  const cBase = packRgba(baseRgb[0], baseRgb[1], baseRgb[2]);
  const cDark = packRgba(darkRgb[0], darkRgb[1], darkRgb[2]);
  const cLip = packRgba(lipRgb[0], lipRgb[1], lipRgb[2]);
  const cOut = packRgba(outRgb[0], outRgb[1], outRgb[2]);

  for (let i = 0; i < 16; i++) {
    const px = side === 'left' ? topX - 16 + i : topX + i;
    const edgeY = side === 'left' ? topY + 8 + (i >> 1) : topY + 15 - (i >> 1);
    const lipExtra = ((gx * 5 + gy * 7 + i * 3 + seed) & 3) === 0 ? 1 : 0;

    for (let d = 0; d < dropPx; d++) {
      const py = edgeY + 1 + d;
      if (d === dropPx - 1) {
        buf.set(px, py, cOut);
      } else if (d <= lipExtra && dropPx >= 3) {
        buf.set(px, py, cLip);
      } else {
        const strata = ((d + ((i + gx + gy) >> 2)) % 3) === 0;
        const crack = (i === 5 || i === 11) && d >= 2 && ((gx + gy + d) & 1) === 0;
        buf.set(px, py, strata || crack ? cDark : cBase);
      }
    }
  }
}

/**
 * Draw micro ground decorations across all 9 V3 biomes (meadow wildflowers, jungle ferns,
 * swamp moss, highland pebbles, volcanic cinders, desert ripples, snow sparkles).
 */
function drawTileDecal(
  buf: PixelBuffer,
  cx: number,
  topY: number,
  gx: number,
  gy: number,
  biome: BiomeId,
  vegDens: number,
  nearWater: boolean,
  seed: number
): void {
  const r0 = hashCoordsFloat(seed, gx, gy, 21);
  const ox = Math.floor((hashCoordsFloat(seed, gx, gy, 22) - 0.5) * 14);
  const oy = Math.floor((hashCoordsFloat(seed, gx, gy, 23) - 0.5) * 5);
  const px = cx + ox;
  const py = topY + 8 + oy;

  if (
    biome === BiomeId.Forest ||
    biome === BiomeId.Meadow ||
    biome === BiomeId.FruitGrove ||
    biome === BiomeId.Jungle ||
    biome === BiomeId.Swamp
  ) {
    const baseProb =
      biome === BiomeId.Meadow
        ? 0.42
        : biome === BiomeId.Jungle
          ? 0.38
          : biome === BiomeId.Swamp
            ? 0.30
            : 0.25;
    if (r0 < baseProb + vegDens * 0.22 + (nearWater ? 0.14 : 0)) {
      const dark =
        biome === BiomeId.Swamp
          ? packRgba(52, 74, 42)
          : biome === BiomeId.Jungle
            ? packRgba(22, 92, 46)
            : packRgba(45, 118, 52);
      const mid =
        biome === BiomeId.Swamp
          ? packRgba(78, 102, 56)
          : biome === BiomeId.Jungle
            ? packRgba(38, 134, 62)
            : packRgba(62, 154, 62);
      const light =
        biome === BiomeId.Swamp
          ? packRgba(114, 136, 76)
          : packRgba(158, 232, 118);

      const kind = hashCoordsUint32(seed, gx, gy, 24) % 5;
      const flowerThresh =
        biome === BiomeId.Meadow ? 0.32 : biome === BiomeId.FruitGrove ? 0.22 : 0.09;

      if (kind === 4 && r0 < flowerThresh) {
        const sub = hashCoordsUint32(seed, gx, gy, 25) & 3;
        const petal =
          biome === BiomeId.Jungle
            ? packRgba(240, 86, 98)
            : sub === 0
              ? packRgba(248, 214, 110)
              : sub === 1
                ? packRgba(174, 198, 252)
                : packRgba(252, 250, 240);
        const core = packRgba(242, 184, 52);
        buf.set(px, py, core);
        buf.set(px - 1, py, petal);
        buf.set(px + 1, py, petal);
        buf.set(px, py - 1, petal);
        buf.set(px, py + 1, petal);
      } else if (kind === 3 && nearWater) {
        const reedD = packRgba(42, 102, 54);
        const reedL = packRgba(92, 168, 78);
        buf.set(px, py, reedD);
        buf.set(px, py - 1, reedD);
        buf.set(px, py - 2, reedL);
        buf.set(px, py - 3, packRgba(122, 82, 48));
        buf.set(px + 2, py, reedD);
        buf.set(px + 2, py - 1, reedL);
      } else if (kind === 2) {
        buf.set(px - 1, py, dark);
        buf.set(px, py, dark);
        buf.set(px + 1, py, dark);
        buf.set(px - 1, py - 1, mid);
        buf.set(px, py - 2, light);
        buf.set(px + 1, py - 1, mid);
      } else {
        buf.set(px, py, dark);
        buf.set(px - 1, py - 1, mid);
        buf.set(px + 1, py - 1, mid);
        buf.set(px - 2, py - 2, light);
        buf.set(px + 2, py - 2, mid);
      }
      return;
    }
  } else if (biome === BiomeId.Desert) {
    if (r0 < 0.17) {
      const kind = hashCoordsUint32(seed, gx, gy, 26) % 3;
      if (kind === 0) {
        buf.set(px, py, packRgba(142, 106, 62));
        buf.set(px + 1, py, packRgba(118, 86, 48));
        buf.set(px, py - 1, packRgba(184, 146, 94));
      } else if (kind === 1) {
        const hi = packRgba(249, 234, 184);
        const sh = packRgba(196, 156, 82);
        buf.set(px - 2, py, hi);
        buf.set(px - 1, py, hi);
        buf.set(px, py + 1, hi);
        buf.set(px + 1, py + 1, hi);
        buf.set(px - 1, py + 1, sh);
        buf.set(px, py + 2, sh);
      } else {
        const dryD = packRgba(136, 118, 56);
        const dryL = packRgba(176, 158, 78);
        buf.set(px, py, dryD);
        buf.set(px - 1, py - 1, dryL);
        buf.set(px + 1, py - 1, dryD);
      }
    }
  } else if (biome === BiomeId.SnowyMountains) {
    if (r0 < 0.18) {
      const kind = hashCoordsUint32(seed, gx, gy, 27) % 3;
      if (kind === 0) {
        const drift = packRgba(158, 186, 214);
        buf.set(px - 2, py, drift);
        buf.set(px - 1, py, drift);
        buf.set(px, py + 1, drift);
        buf.set(px + 1, py + 1, drift);
      } else if (kind === 1) {
        buf.set(px, py, packRgba(255, 255, 255));
        buf.set(px + 1, py, packRgba(240, 248, 255));
      } else {
        buf.set(px, py, packRgba(110, 124, 145));
        buf.set(px + 1, py, packRgba(86, 98, 118));
      }
    }
  } else if (biome === BiomeId.RockyHighlands) {
    if (r0 < 0.22) {
      buf.set(px, py, packRgba(124, 122, 116));
      buf.set(px + 1, py, packRgba(92, 90, 88));
      buf.set(px, py - 1, packRgba(156, 154, 146));
    }
  } else if (biome === BiomeId.Volcanic) {
    if (r0 < 0.20) {
      // Glowing warm cinder speck or jagged basalt shard
      const glowing = (hashCoordsUint32(seed, gx, gy, 28) & 7) === 0;
      buf.set(px, py, glowing ? packRgba(235, 92, 34) : packRgba(44, 34, 34));
      buf.set(px + 1, py, glowing ? packRgba(255, 168, 56) : packRgba(84, 70, 68));
    }
  }
}

/**
 * Compute per-tile terrain color at a micro pixel given primary + secondary biome palettes.
 */
function pickBiomeSurfaceRgb(
  biomeIdx: number,
  isSoilPatch: boolean,
  isAlpineRock: boolean,
  patchTone: number,
  dith: number
): RGB {
  const pal = BIOME_TERRAIN_LIST[biomeIdx] ?? BIOME_TERRAIN_LIST[0];
  if (isSoilPatch) {
    return dith > 0.45 ? pal.soil : pal.soilDark;
  }
  if (biomeIdx === BiomeId.SnowyMountains && isAlpineRock) {
    return dith > 0.48 ? pal.soil : pal.soilDark;
  }
  if (patchTone > 0.67 - (dith - 0.5) * 0.16) return pal.light;
  if (patchTone < 0.28 + (dith - 0.5) * 0.16) return pal.dark;
  if (patchTone < 0.47 + (dith - 0.5) * 0.12) return pal.rich;
  return pal.mid;
}

/**
 * Bake all 32 x 32 isometric terrain tiles, 12-tier stepped cliffs, Bayer-dithered
 * 9-biome transitions, paths/mountain trails, frozen ice, glowing lava, and waterfalls.
 */
function bakeChunkGroundCanvas(
  world: WorldData,
  chunkX: number,
  chunkY: number
): HTMLCanvasElement {
  scratchBuffer.clear();
  const buf = scratchBuffer;
  const size = world.size;
  const startX = chunkX * CS;
  const startY = chunkY * CS;
  const texSeed = (world.rootSeed ^ 0x6a09e667) >>> 0;

  for (let ly = 0; ly < CS; ly++) {
    const gy = startY + ly;
    const rowIdx = gy * size;
    for (let lx = 0; lx < CS; lx++) {
      const gx = startX + lx;
      const idx = rowIdx + gx;

      const tier = world.elevTier[idx];
      const wt = world.waterType[idx] as WaterType;
      const flags = world.tileFlags[idx];
      const isWater = wt !== WaterType.None;
      const isFrozen = isWater && (flags & TileFlag.FrozenWater) !== 0;
      const isLava = !isWater && (flags & TileFlag.Lava) !== 0;
      const isPath = !isWater && !isLava && (flags & TileFlag.Path) !== 0;
      const isTrail =
        !isWater &&
        !isLava &&
        (flags & (TileFlag.MountainTrail | TileFlag.PassRamp)) !== 0;
      const isLandmark = !isWater && !isLava && (flags & TileFlag.Landmark) !== 0;

      const elev = world.elevation[idx];
      const vegDens = world.vegDensity[idx] / 255;

      const ox = (lx - ly) * HALF_W + CHUNK_ORIGIN_X;
      // Liquid water & molten lava sit slightly recessed below bank edges; frozen ice stays nearly flush
      const waterRecess = isFrozen ? 1 : isWater || isLava ? 2 : 0;
      const topY = (lx + ly) * HALF_H + TOP_PAD - tier * ELEV_STEP_ART + waterRecess;

      const centerB = getBiomePair(world, gx, gy);
      const bL = gx > 0 ? world.biome[idx - 1] : centerB.b1;
      const bR = gx < size - 1 ? world.biome[idx + 1] : centerB.b1;
      const bU = gy > 0 ? world.biome[idx - size] : centerB.b1;
      const bD = gy < size - 1 ? world.biome[idx + size] : centerB.b1;

      const wNegX = gx > 0 && world.waterType[idx - 1] !== WaterType.None;
      const wPosX = gx < size - 1 && world.waterType[idx + 1] !== WaterType.None;
      const wNegY = gy > 0 && world.waterType[idx - size] !== WaterType.None;
      const wPosY = gy < size - 1 && world.waterType[idx + size] !== WaterType.None;
      const nearWater = wNegX || wPosX || wNegY || wPosY;

      const lNegX = gx > 0 && (world.tileFlags[idx - 1] & TileFlag.Lava) !== 0;
      const lNegY = gy > 0 && (world.tileFlags[idx - size] & TileFlag.Lava) !== 0;

      const tPosX = gx < size - 1 ? world.elevTier[idx + 1] : tier;
      const tPosY = gy < size - 1 ? world.elevTier[idx + size] : tier;
      const tNegX = gx > 0 ? world.elevTier[idx - 1] : tier;
      const tNegY = gy > 0 ? world.elevTier[idx - size] : tier;

      // 1. Recessed upper bank lips when land lies behind water or lava
      if (isWater || isLava) {
        if ((!wNegX && !lNegX) && tNegX >= tier) {
          const bankRgb = samplePaletteColor(centerB.b1, centerB.b2, centerB.w2, (p) => p.cliffRight);
          const bankOut = samplePaletteColor(centerB.b1, centerB.b2, centerB.w2, (p) => p.cliffOutline);
          const cB = packRgba(bankRgb[0], bankRgb[1], bankRgb[2]);
          const cO = packRgba(bankOut[0], bankOut[1], bankOut[2]);
          for (let i = 0; i < 16; i++) {
            const px = ox - 16 + i;
            const ey = topY + 7 - (i >> 1);
            buf.set(px, ey - 2, cO);
            buf.set(px, ey - 1, cB);
            buf.set(px, ey, cB);
          }
        }
        if ((!wNegY && !lNegY) && tNegY >= tier) {
          const bankRgb = samplePaletteColor(centerB.b1, centerB.b2, centerB.w2, (p) => p.cliffLeft);
          const bankOut = samplePaletteColor(centerB.b1, centerB.b2, centerB.w2, (p) => p.cliffOutline);
          const cB = packRgba(bankRgb[0], bankRgb[1], bankRgb[2]);
          const cO = packRgba(bankOut[0], bankOut[1], bankOut[2]);
          for (let i = 0; i < 16; i++) {
            const px = ox + i;
            const ey = topY + (i >> 1);
            buf.set(px, ey - 2, cO);
            buf.set(px, ey - 1, cB);
            buf.set(px, ey, cB);
          }
        }
      }

      const tileVar = hashCoordsFloat(texSeed, gx, gy, 1);
      const macroVar = Math.sin(gx * 0.21 + Math.cos(gy * 0.17) * 1.4) * 0.5 + 0.5;
      const isSoilPatch = !isWater && !isLava && tileVar > 0.91 && macroVar < 0.34 && elev < 0.72;
      const isAlpineRock = !isWater && !isLava && elev > 0.78 && tileVar + (elev - 0.78) * 2.2 > 0.78;

      const dC = world.waterDepth[idx];
      const dL = gx > 0 ? world.waterDepth[idx - 1] : dC;
      const dR = gx < size - 1 ? world.waterDepth[idx + 1] : dC;
      const dU = gy > 0 ? world.waterDepth[idx - size] : dC;
      const dD = gy < size - 1 ? world.waterDepth[idx + size] : dC;

      const wPal = BIOME_WATER_LIST[centerB.b1] ?? BIOME_WATER_LIST[0];

      // 2. Rasterize the 32x16 isometric diamond surface
      for (let dy = 0; dy < 16; dy++) {
        const hw = ISO_ROW_HALF[dy];
        const py = topY + dy;
        const xStart = ox - hw;
        const xEnd = ox + hw;

        for (let px = xStart; px < xEnd; px++) {
          const rdx = px - ox + 0.5;
          const rdy = dy + 0.5;
          const u = rdx / 32 + rdy / 16;
          const v = rdy / 16 - rdx / 32;

          const gpx = gx * 16 + Math.floor(u * 16);
          const gpy = gy * 16 + Math.floor(v * 16);
          const dith = bayerThreshold(gpx, gpy);

          if (isLava) {
            const LP = SPECIAL_SURFACE_PALETTE.lava;
            const wave =
              Math.sin(gpx * 0.28 + Math.cos(gpy * 0.22) * 1.6) * 0.5 +
              Math.cos(gpy * 0.31 - gpx * 0.14) * 0.5;
            let rgb: RGB;
            if (wave > 0.72) rgb = LP.core;
            else if (wave > 0.35) rgb = LP.gold;
            else if (wave > -0.15) rgb = LP.orange;
            else if (wave > -0.62) rgb = LP.red;
            else rgb = LP.crust;
            buf.set(px, py, packRgba(rgb[0], rgb[1], rgb[2]));
            continue;
          }

          if (isFrozen) {
            const IP = SPECIAL_SURFACE_PALETTE.ice;
            const crack =
              Math.abs(((gpx * 3 + gpy * 5) % 23) - 11) === 0 ||
              Math.abs(((gpx * 2 - gpy * 4) % 29) - 14) === 0;
            const glint = Math.sin(gpx * 0.35 - gpy * 0.25) > 0.72;
            let rgb: RGB = dC === WaterDepth.Deep ? IP.deep : IP.mid;
            if (crack) rgb = IP.crack;
            else if (glint) rgb = IP.gleam;
            else if (dith > 0.62) rgb = IP.light;
            buf.set(px, py, packRgba(rgb[0], rgb[1], rgb[2]));
            continue;
          }

          if (isWater) {
            const depthVal =
              dC * 0.55 +
              (u < 0.5 ? dL : dR) * 0.225 +
              (v < 0.5 ? dU : dD) * 0.225;

            let rgb: RGB;
            if (depthVal < 1.45 - (dith - 0.5) * 0.35) rgb = wPal.shallow;
            else if (depthVal < 2.38 - (dith - 0.5) * 0.35) rgb = wPal.medium;
            else rgb = wPal.deep;

            const edgeFoam =
              (!wNegX && u < 0.17 + dith * 0.06) ||
              (!wPosX && u > 0.83 - dith * 0.06) ||
              (!wNegY && v < 0.17 + dith * 0.06) ||
              (!wPosY && v > 0.83 - dith * 0.06);

            if (edgeFoam) {
              rgb = mixRgb(rgb, wPal.foam, 0.72);
            } else {
              const waveA = Math.sin(gpx * 0.42 + gpy * 0.28);
              const waveB = Math.sin(gpx * 0.22 - gpy * 0.48 + 1.2);
              const ripple = waveA + waveB;
              if (dC === WaterDepth.Shallow && ripple > 1.48) {
                rgb = mixRgb(rgb, wPal.caustic, 0.62);
              } else if (dC === WaterDepth.Medium && ripple > 1.66) {
                rgb = mixRgb(rgb, wPal.caustic, 0.36);
              } else if (dC === WaterDepth.Deep && ripple > 1.78 && ((gpx + gpy) & 1) === 0) {
                rgb = mixRgb(rgb, wPal.causticDeep, 0.55);
              }
            }

            buf.set(px, py, packRgba(rgb[0], rgb[1], rgb[2]));
            continue;
          }

          // Land terrain shading with smooth 9-biome primary+secondary & neighbor Bayer blending
          const microWave = Math.sin(gpx * 0.31 + Math.cos(gpy * 0.27) * 1.2) * 0.5 + 0.5;
          const patchTone = macroVar * 0.62 + microWave * 0.25 + (tileVar - 0.5) * 0.22;

          let rgb = pickBiomeSurfaceRgb(centerB.b1, isSoilPatch, isAlpineRock, patchTone, dith);
          if (centerB.w2 > 0.04 && centerB.b1 !== centerB.b2) {
            const c2 = pickBiomeSurfaceRgb(centerB.b2, isSoilPatch, isAlpineRock, patchTone, dith);
            const useC2 = dith < centerB.w2;
            rgb = mixRgb(mixRgb(rgb, c2, centerB.w2), useC2 ? c2 : rgb, 0.42);
          }

          // Cross-tile border dither when neighboring tile has a different dominant biome
          if (u < 0.24 && bL !== centerB.b1 && dith < (0.24 - u) * 2.2) {
            rgb = mixRgb(
              rgb,
              pickBiomeSurfaceRgb(bL, isSoilPatch, isAlpineRock, patchTone, dith),
              0.72
            );
          } else if (u > 0.76 && bR !== centerB.b1 && dith < (u - 0.76) * 2.2) {
            rgb = mixRgb(
              rgb,
              pickBiomeSurfaceRgb(bR, isSoilPatch, isAlpineRock, patchTone, dith),
              0.72
            );
          } else if (v < 0.24 && bU !== centerB.b1 && dith < (0.24 - v) * 2.2) {
            rgb = mixRgb(
              rgb,
              pickBiomeSurfaceRgb(bU, isSoilPatch, isAlpineRock, patchTone, dith),
              0.72
            );
          } else if (v > 0.76 && bD !== centerB.b1 && dith < (v - 0.76) * 2.2) {
            rgb = mixRgb(
              rgb,
              pickBiomeSurfaceRgb(bD, isSoilPatch, isAlpineRock, patchTone, dith),
              0.72
            );
          }

          // Organic dirt path & mountain trail wear
          if (isPath || isTrail) {
            const centerDist = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5));
            const edgeFeather = 0.46 + (dith - 0.5) * 0.22;
            if (centerDist < edgeFeather) {
              if (isTrail) {
                const TP = SPECIAL_SURFACE_PALETTE.trail;
                const trailC =
                  dith > 0.72 ? TP.light : dith < 0.22 ? TP.stone : dith < 0.45 ? TP.dark : TP.mid;
                rgb = mixRgb(rgb, trailC, centerDist < 0.34 ? 0.88 : 0.55);
              } else {
                const PP = SPECIAL_SURFACE_PALETTE.path;
                const pathC =
                  dith > 0.72 ? PP.light : dith < 0.20 ? PP.pebble : dith < 0.44 ? PP.dark : PP.mid;
                rgb = mixRgb(rgb, pathC, centerDist < 0.34 ? 0.90 : 0.58);
              }
            }
          }

          // Landmark ancient flagstone plaza subtle detail
          if (isLandmark) {
            const edge = u < 0.14 || u > 0.86 || v < 0.14 || v > 0.86;
            const flagCol: RGB = edge ? [116, 114, 110] : dith > 0.5 ? [154, 152, 146] : [136, 134, 128];
            rgb = mixRgb(rgb, flagCol, 0.74);
          }

          // Natural shoreline bank
          if (nearWater) {
            const shoreW = 0.28 + (dith - 0.5) * 0.14;
            const onBank =
              (wNegX && u < shoreW) ||
              (wPosX && u > 1 - shoreW) ||
              (wNegY && v < shoreW) ||
              (wPosY && v > 1 - shoreW);
            if (onBank) {
              const bank = samplePaletteColor(centerB.b1, centerB.b2, centerB.w2, (p) => p.bank);
              rgb = mixRgb(rgb, bank, 0.78);
            }
          }

          if ((tNegX < tier && u < 0.1) || (tNegY < tier && v < 0.1)) {
            rgb = [
              Math.min(255, rgb[0] + 14),
              Math.min(255, rgb[1] + 14),
              Math.min(255, rgb[2] + 10),
            ];
          }
          if ((tPosX < tier && u > 0.9) || (tPosY < tier && v > 0.9)) {
            rgb = [
              Math.max(0, rgb[0] - 18),
              Math.max(0, rgb[1] - 16),
              Math.max(0, rgb[2] - 12),
            ];
          }

          if ((tNegX > tier && u < 0.22) || (tNegY > tier && v < 0.22)) {
            if (dith > 0.28) {
              rgb = [
                Math.max(0, Math.round(rgb[0] * 0.84)),
                Math.max(0, Math.round(rgb[1] * 0.86)),
                Math.max(0, Math.round(rgb[2] * 0.9)),
              ];
            }
          }

          buf.set(px, py, packRgba(rgb[0], rgb[1], rgb[2]));
        }
      }

      // 3. Micro Ground Decorations
      if (!isWater && !isLava && !isPath && !isTrail && !isLandmark && !isSoilPatch && !isAlpineRock) {
        drawTileDecal(buf, ox, topY, gx, gy, centerB.b1 as BiomeId, vegDens, nearWater, texSeed);
      }

      // 4. Stepped Isometric Cliff Faces
      if (!isWater && !isLava) {
        const dropLeftTiers = tier - tPosY;
        const dropLeftVoid = wPosY || (gx < size && gy + 1 < size && (world.tileFlags[idx + size] & TileFlag.Lava) !== 0);
        if (dropLeftTiers > 0 || (dropLeftTiers === 0 && dropLeftVoid)) {
          const dropPx = dropLeftTiers * ELEV_STEP_ART + (dropLeftVoid ? 2 : 0);
          drawCliffSide(buf, ox, topY, dropPx, 'left', centerB.b1, centerB.b2, centerB.w2, gx, gy, texSeed);
        }

        const dropRightTiers = tier - tPosX;
        const dropRightVoid = wPosX || (gx + 1 < size && (world.tileFlags[idx + 1] & TileFlag.Lava) !== 0);
        if (dropRightTiers > 0 || (dropRightTiers === 0 && dropRightVoid)) {
          const dropPx = dropRightTiers * ELEV_STEP_ART + (dropRightVoid ? 2 : 0);
          drawCliffSide(buf, ox, topY, dropPx, 'right', centerB.b1, centerB.b2, centerB.w2, gx, gy, texSeed);
        }
      } else if (isWater) {
        const wfMask = world.waterfallMask[idx];
        const dropL = tier - tPosY;
        const dropR = tier - tPosX;
        if ((wfMask & 1) !== 0 && dropL > 0) {
          const rockRgb = samplePaletteColor(centerB.b1, centerB.b2, centerB.w2, (p) => p.cliffLeftDark);
          const pRock = packRgba(rockRgb[0], rockRgb[1], rockRgb[2]);
          const pF = packRgba(wPal.foam[0], wPal.foam[1], wPal.foam[2]);
          const pM = packRgba(wPal.shallow[0], wPal.shallow[1], wPal.shallow[2]);
          const dropPx = dropL * ELEV_STEP_ART + 2;
          for (let i = 0; i < 16; i++) {
            const px = ox - 16 + i;
            const ey = topY + 8 + (i >> 1);
            const inChute = i >= 2 && i <= 13;
            for (let d = 0; d < dropPx; d++) {
              if (!inChute) buf.set(px, ey + 1 + d, pRock);
              else buf.set(px, ey + 1 + d, d === 0 || ((i + d) & 1) === 0 ? pF : pM);
            }
          }
        }
        if ((wfMask & 2) !== 0 && dropR > 0) {
          const rockRgb = samplePaletteColor(centerB.b1, centerB.b2, centerB.w2, (p) => p.cliffRightDark);
          const pRock = packRgba(rockRgb[0], rockRgb[1], rockRgb[2]);
          const pF = packRgba(wPal.foam[0], wPal.foam[1], wPal.foam[2]);
          const pM = packRgba(wPal.medium[0], wPal.medium[1], wPal.medium[2]);
          const dropPx = dropR * ELEV_STEP_ART + 2;
          for (let i = 0; i < 16; i++) {
            const px = ox + i;
            const ey = topY + 15 - (i >> 1);
            const inChute = i >= 2 && i <= 13;
            for (let d = 0; d < dropPx; d++) {
              if (!inChute) buf.set(px, ey + 1 + d, pRock);
              else buf.set(px, ey + 1 + d, d === 0 || ((i + d) & 1) === 0 ? pF : pM);
            }
          }
        }
      }
    }
  }

  return buf.toCanvas(1);
}

/**
 * Manages visible 32x32 chunk loading across the 1024 x 1024 V3 world with bounded prop LRU caching,
 * ground texture baking, deterministic vegetation instantiation, collision queries, and GPU cleanup.
 */
export class ChunkManager {
  private readonly scene: Phaser.Scene;
  private world: WorldData;
  private worldState: WorldStateManager;
  private currentGameMin = 0;
  private readonly loaded = new Map<string, LoadedChunk>();
  private readonly propCache = new Map<string, VegetationInstance[]>();
  private generationToken = 0;

  constructor(
    scene: Phaser.Scene,
    world: WorldData,
    worldState: WorldStateManager,
    initialGameMin = 0
  ) {
    this.scene = scene;
    this.world = world;
    this.worldState = worldState;
    this.currentGameMin = initialGameMin;
  }

  public setWorld(nextWorld: WorldData, initialGameMin = 0): void {
    this.clearAll();
    this.world = nextWorld;
    this.currentGameMin = initialGameMin;
    this.generationToken++;
  }

  public setCurrentGameMin(totalGameMin: number): void {
    this.currentGameMin = totalGameMin;
  }

  public get loadedCount(): number {
    return this.loaded.size;
  }

  public getEffectiveCollisionRadius(prop: VegetationInstance): number {
    const st = this.worldState.getNodeState(prop.nodeId);
    if (st?.depleted || st?.isStump) return 0;
    return prop.collisionRadius;
  }

  private applyNodeVisual(
    prop: VegetationInstance,
    sprite: Phaser.GameObjects.Image,
    shadow: Phaser.GameObjects.Image
  ): void {
    const st = this.worldState.getNodeState(prop.nodeId);

    if (st?.isStump) {
      sprite.setTexture('tree_stump').setOrigin(0.5, 0.86).setScale(1).setVisible(true);
      shadow.setTexture('shadow_small').setScale(0.75).setVisible(true);
      return;
    }

    if (st?.depleted) {
      sprite.setVisible(false);
      shadow.setVisible(false);
      return;
    }

    const regen = prop.regenGameMin ?? 0;
    const isHarvested =
      regen > 0 &&
      st?.harvestedAtGameMin !== undefined &&
      this.currentGameMin - st.harvestedAtGameMin < regen;

    if (isHarvested) {
      if (prop.emptyTextureKey) {
        const anchorY = prop.kind === 'tree' ? 0.925 : 0.86;
        sprite
          .setTexture(prop.emptyTextureKey)
          .setOrigin(0.5, anchorY)
          .setScale(prop.scale)
          .setVisible(true);
        shadow.setVisible(true);
      } else {
        sprite.setVisible(false);
        shadow.setVisible(false);
      }
      return;
    }

    const anchorY = prop.kind === 'tree' ? 0.925 : prop.kind === 'log' ? 0.82 : 0.86;
    sprite
      .setTexture(prop.textureKey)
      .setOrigin(0.5, anchorY)
      .setScale(prop.scale)
      .setVisible(true);
    shadow.setTexture(prop.shadowKey).setScale(prop.shadowScale).setVisible(true);
  }

  public refreshNodeVisual(nodeId: string): void {
    for (const chunk of this.loaded.values()) {
      const entry = chunk.nodeSpriteMap.get(nodeId);
      if (entry) {
        this.applyNodeVisual(entry.prop, entry.sprite, entry.shadow);
        return;
      }
    }
  }

  public shakeNode(nodeId: string): void {
    for (const chunk of this.loaded.values()) {
      const entry = chunk.nodeSpriteMap.get(nodeId);
      if (!entry || !entry.sprite.visible) continue;
      this.scene.tweens.killTweensOf(entry.sprite);
      entry.sprite.x = entry.baseX;
      this.scene.tweens.add({
        targets: entry.sprite,
        x: { from: entry.baseX - 3, to: entry.baseX + 3 },
        duration: 42,
        yoyo: true,
        repeat: 2,
        onComplete: () => {
          if (entry.sprite.scene) entry.sprite.x = entry.baseX;
        },
      });
      return;
    }
  }

  public loadChunkImmediate(cx: number, cy: number): void {
    if (cx < 0 || cy < 0 || cx >= this.world.chunksPerSide || cy >= this.world.chunksPerSide) {
      return;
    }
    const key = chunkKey(cx, cy);
    if (this.loaded.has(key)) return;

    const texKey = `chunk_${this.generationToken}_${key}`;
    const canvas = bakeChunkGroundCanvas(this.world, cx, cy);
    const tex = this.scene.textures.addCanvas(texKey, canvas);
    if (tex) {
      tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }

    const startX = cx * CS;
    const startY = cy * CS;
    const originScreen = tileToScreen(startX, startY, 0);

    const groundImage = this.scene.add
      .image(
        Math.round(originScreen.x - CHUNK_ORIGIN_X * ART_SCALE),
        Math.round(originScreen.y - TOP_PAD * ART_SCALE),
        texKey
      )
      .setOrigin(0, 0)
      .setScale(ART_SCALE)
      .setDepth(computeChunkGroundDepth(cx, cy));

    const props = this.getChunkProps(cx, cy);

    const propSprites: Phaser.GameObjects.Image[] = [];
    const shadowSprites: Phaser.GameObjects.Image[] = [];
    const waterfallSprites: Phaser.GameObjects.Sprite[] = [];
    const waterfalls: WaterfallNode[] = [];
    const nodeSpriteMap: LoadedChunk['nodeSpriteMap'] = new Map();

    const wSize = this.world.size;
    if (this.scene.anims.exists('waterfall_l_anim') && this.scene.anims.exists('waterfall_r_anim')) {
      for (let ly = 0; ly < CS; ly++) {
        const gy = startY + ly;
        const row = gy * wSize;
        for (let lx = 0; lx < CS; lx++) {
          const gx = startX + lx;
          const idx = row + gx;
          const wf = this.world.waterfallMask[idx];
          if (wf === 0) continue;
          const tier = this.world.elevTier[idx];

          if ((wf & 1) !== 0 && gy + 1 < wSize) {
            const drop = Math.max(1, tier - this.world.elevTier[idx + wSize]);
            const topPos = tileToScreen(gx + 0.5, gy + 1.0, tier);
            const wfSprite = this.scene.add
              .sprite(Math.round(topPos.x), Math.round(topPos.y + 2), 'waterfall_l_0')
              .setOrigin(0.5, 0.12)
              .setScale(1, Math.max(1, drop * 0.72))
              .setDepth(computeGroundDepth(gx + 0.5, gy + 1.0, 2));
            wfSprite.play('waterfall_l_anim');
            waterfallSprites.push(wfSprite);
            waterfalls.push({ tileX: gx + 0.5, tileY: gy + 1.0, elevTier: this.world.elevTier[idx + wSize] });
          }

          if ((wf & 2) !== 0 && gx + 1 < wSize) {
            const drop = Math.max(1, tier - this.world.elevTier[idx + 1]);
            const topPos = tileToScreen(gx + 1.0, gy + 0.5, tier);
            const wfSprite = this.scene.add
              .sprite(Math.round(topPos.x), Math.round(topPos.y + 2), 'waterfall_r_0')
              .setOrigin(0.5, 0.12)
              .setScale(1, Math.max(1, drop * 0.72))
              .setDepth(computeGroundDepth(gx + 1.0, gy + 0.5, 2));
            wfSprite.play('waterfall_r_anim');
            waterfallSprites.push(wfSprite);
            waterfalls.push({ tileX: gx + 1.0, tileY: gy + 0.5, elevTier: this.world.elevTier[idx + 1] });
          }
        }
      }
    }

    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const sp = tileToScreen(p.tileX, p.tileY, p.elevTier);
      const anchorY = p.kind === 'tree' ? 0.925 : p.kind === 'log' ? 0.82 : 0.86;
      const rx = Math.round(sp.x);
      const ry = Math.round(sp.y);

      const shOffX = p.kind === 'tree' ? 12 : 4;
      const shOffY = p.kind === 'tree' ? 3 : 2;
      const shadow = this.scene.add
        .image(rx + shOffX, ry + shOffY, p.shadowKey)
        .setOrigin(0.5, 0.5)
        .setScale(p.shadowScale)
        .setDepth(-50000 + computeGroundDepth(p.tileX, p.tileY) * 0.01);
      shadowSprites.push(shadow);

      const sprite = this.scene.add
        .image(rx, ry, p.textureKey)
        .setOrigin(0.5, anchorY)
        .setScale(p.scale)
        .setFlipX(p.flipX)
        .setDepth(
          p.kind === 'ground'
            ? computeGroundDepth(p.tileX, p.tileY, -6)
            : computeGroundDepth(p.tileX, p.tileY)
        );
      propSprites.push(sprite);

      this.applyNodeVisual(p, sprite, shadow);
      nodeSpriteMap.set(p.nodeId, { prop: p, sprite, shadow, baseX: rx });
    }

    this.loaded.set(key, {
      key,
      cx,
      cy,
      textureKey: texKey,
      groundImage,
      props,
      propSprites,
      shadowSprites,
      waterfallSprites,
      waterfalls,
      nodeSpriteMap,
    });
  }

  public updateStreaming(
    minCx: number,
    maxCx: number,
    minCy: number,
    maxCy: number,
    focusCx: number,
    focusCy: number,
    unloadMargin: number,
    maxBakesThisFrame: number
  ): void {
    for (const [key, chunk] of this.loaded) {
      if (
        chunk.cx < minCx - unloadMargin ||
        chunk.cx > maxCx + unloadMargin ||
        chunk.cy < minCy - unloadMargin ||
        chunk.cy > maxCy + unloadMargin
      ) {
        this.unloadChunk(key, chunk);
      }
    }

    const missing: Array<{ cx: number; cy: number; distSq: number }> = [];
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        if (!this.loaded.has(chunkKey(cx, cy))) {
          const dx = cx - focusCx;
          const dy = cy - focusCy;
          missing.push({ cx, cy, distSq: dx * dx + dy * dy });
        }
      }
    }

    if (missing.length === 0) return;
    missing.sort((a, b) => a.distSq - b.distSq);

    const limit = Math.min(maxBakesThisFrame, missing.length);
    for (let i = 0; i < limit; i++) {
      this.loadChunkImmediate(missing[i].cx, missing[i].cy);
    }
  }

  public getNearbyProps(tileX: number, tileY: number): VegetationInstance[] {
    const cx = Math.floor(tileX / CS);
    const cy = Math.floor(tileY / CS);
    const lx = tileX - cx * CS;
    const ly = tileY - cy * CS;

    const minX = lx < 2 ? Math.max(0, cx - 1) : cx;
    const maxX = lx > CS - 2 ? Math.min(this.world.chunksPerSide - 1, cx + 1) : cx;
    const minY = ly < 2 ? Math.max(0, cy - 1) : cy;
    const maxY = ly > CS - 2 ? Math.min(this.world.chunksPerSide - 1, cy + 1) : cy;

    if (minX === maxX && minY === maxY) {
      return this.getChunkProps(cx, cy);
    }

    const out: VegetationInstance[] = [];
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const list = this.getChunkProps(x, y);
        for (let i = 0; i < list.length; i++) out.push(list[i]);
      }
    }
    return out;
  }

  private getChunkProps(cx: number, cy: number): VegetationInstance[] {
    const key = chunkKey(cx, cy);
    const existing = this.propCache.get(key);
    if (existing) {
      // Refresh LRU insertion order
      this.propCache.delete(key);
      this.propCache.set(key, existing);
      return existing;
    }
    const generated = generateChunkVegetation(this.world, cx, cy);
    this.propCache.set(key, generated);
    if (this.propCache.size > WORLD_CONFIG.STREAMING.maxCachedPropChunks) {
      const oldestKey = this.propCache.keys().next().value;
      if (oldestKey && !this.loaded.has(oldestKey)) {
        this.propCache.delete(oldestKey);
      }
    }
    return generated;
  }

  public getLoadedWaterfalls(): WaterfallNode[] {
    const out: WaterfallNode[] = [];
    for (const chunk of this.loaded.values()) {
      for (let i = 0; i < chunk.waterfalls.length; i++) {
        out.push(chunk.waterfalls[i]);
      }
    }
    return out;
  }

  private unloadChunk(key: string, chunk: LoadedChunk): void {
    chunk.groundImage.destroy();
    for (let i = 0; i < chunk.propSprites.length; i++) {
      chunk.propSprites[i].destroy();
    }
    for (let i = 0; i < chunk.shadowSprites.length; i++) {
      chunk.shadowSprites[i].destroy();
    }
    for (let i = 0; i < chunk.waterfallSprites.length; i++) {
      chunk.waterfallSprites[i].destroy();
    }
    if (this.scene.textures.exists(chunk.textureKey)) {
      this.scene.textures.remove(chunk.textureKey);
    }
    this.loaded.delete(key);
  }

  public clearAll(): void {
    for (const [key, chunk] of this.loaded) {
      this.unloadChunk(key, chunk);
    }
    this.loaded.clear();
    this.propCache.clear();
  }
}
