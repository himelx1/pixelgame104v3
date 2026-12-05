import Phaser from 'phaser';
import { WORLD_CONFIG } from '../config/worldConfig';
import { createMulberry32 } from '../math/SeedManager';
import { TREE_SILHOUETTE_COUNT } from '../world/VegetationGenerator';
import { TreeVariant } from '../world/types';
import {
  hexToPacked,
  SNOW_CAP_COLORS,
  TREE_PALETTES,
  TreePalette,
} from './palettes';
import { bayerThreshold, PixelBuffer } from './PixelCanvas';
import { registerExpandedPlayerAnimations } from './PlayerSpriteBuilder';
import { registerV2WorldTextures } from './V2PropsBuilder';

const ART_SCALE = WORLD_CONFIG.ART_SCALE; // 2x uniform pixel density

interface TreeSpec {
  artW: number;
  artH: number;
  groundY: number; // art-pixel baseline where trunk meets ground
  trunkH: number;
  trunkBaseR: number;
  trunkTopR: number;
  lean: number;
  /** Leaf canopy cluster templates relative to crown center (ox, oy, rx, ry) */
  clusters: ReadonlyArray<readonly [number, number, number, number]>;
  /** Forking branches relative to (cx, crownBaseY): [ox0, oy0, ox1, oy1, r0, r1] */
  branches: ReadonlyArray<readonly [number, number, number, number, number, number]>;
}

/**
 * Four natural silhouettes of our ONE reusable primary tree design.
 * Heights scale from 54..74 art-px -> 108..148 texture px (matching the 96-160 px guideline).
 */
const PRIMARY_TREE_SPECS: readonly TreeSpec[] = [
  // Silhouette 0: Classic balanced full-crowned woodland tree (128 x 136 px)
  {
    artW: 60,
    artH: 68,
    groundY: 63,
    trunkH: 20,
    trunkBaseR: 5.2,
    trunkTopR: 3.1,
    lean: 0,
    branches: [
      [0, -2, -13, -15, 2.3, 0.7],
      [-7, -9, -15, -8, 1.3, 0.55],
      [-8, -10, -10, -22, 1.3, 0.55],
      [0, -4, 13, -16, 2.2, 0.7],
      [7, -10, 16, -9, 1.2, 0.55],
      [7, -11, 10, -23, 1.2, 0.55],
      [0, -5, -1, -26, 2.0, 0.6],
      [-1, -16, 5, -26, 1.1, 0.5],
      [-1, -18, -6, -27, 1.0, 0.5],
    ],
    clusters: [
      [-12, -10, 10.5, 8.2],
      [12, -9, 10.2, 8.0],
      [0, -8, 12.5, 8.5],
      [-10, -19, 10.5, 8.5],
      [10, -18, 10.2, 8.5],
      [0, -19, 12.2, 9.2],
      [-5, -27, 8.5, 7.2],
      [5, -26, 8.2, 7.0],
      [0, -31, 8.8, 6.8],
    ],
  },
  // Silhouette 1: Tall lofty elder tree (124 x 152 px)
  {
    artW: 62,
    artH: 76,
    groundY: 71,
    trunkH: 24,
    trunkBaseR: 5.6,
    trunkTopR: 3.2,
    lean: 1.0,
    branches: [
      [0, -2, -15, -16, 2.4, 0.7],
      [-8, -9, -17, -10, 1.3, 0.55],
      [-9, -11, -12, -25, 1.4, 0.55],
      [0, -3, 14, -15, 2.4, 0.7],
      [8, -9, 17, -11, 1.3, 0.55],
      [8, -11, 12, -26, 1.3, 0.55],
      [0, -6, 0, -32, 2.1, 0.6],
      [0, -18, -7, -30, 1.2, 0.55],
      [0, -20, 7, -31, 1.2, 0.55],
    ],
    clusters: [
      [-13, -10, 10.5, 8.0],
      [13, -10, 10.5, 8.0],
      [0, -9, 13.0, 8.5],
      [-12, -20, 10.5, 8.8],
      [11, -20, 10.5, 8.8],
      [0, -21, 12.5, 9.5],
      [-7, -30, 9.2, 7.8],
      [6, -30, 9.0, 7.6],
      [0, -36, 9.2, 7.2],
    ],
  },
  // Silhouette 2: Young compact rounded tree (104 x 112 px)
  {
    artW: 52,
    artH: 56,
    groundY: 51,
    trunkH: 15,
    trunkBaseR: 4.1,
    trunkTopR: 2.5,
    lean: -0.8,
    branches: [
      [0, -2, -10, -13, 1.8, 0.6],
      [-5, -7, -12, -6, 1.0, 0.5],
      [0, -3, 10, -12, 1.8, 0.6],
      [5, -8, 12, -7, 1.0, 0.5],
      [0, -4, 0, -21, 1.7, 0.55],
      [0, -12, -5, -20, 1.0, 0.5],
      [0, -13, 5, -21, 1.0, 0.5],
    ],
    clusters: [
      [-9, -8, 8.5, 6.8],
      [9, -8, 8.5, 6.8],
      [0, -7, 10.5, 7.2],
      [-7, -16, 8.8, 7.4],
      [7, -15, 8.6, 7.2],
      [0, -17, 10.2, 8.0],
      [0, -24, 8.2, 6.4],
    ],
  },
  // Silhouette 3: Wide split-bough meadow tree (132 x 132 px)
  {
    artW: 66,
    artH: 66,
    groundY: 61,
    trunkH: 19,
    trunkBaseR: 5.5,
    trunkTopR: 3.3,
    lean: -1.2,
    branches: [
      [0, -2, -18, -14, 2.5, 0.7],
      [-10, -8, -18, -5, 1.3, 0.55],
      [-11, -9, -14, -22, 1.4, 0.55],
      [0, -3, 16, -15, 2.4, 0.7],
      [9, -9, 19, -8, 1.3, 0.55],
      [10, -11, 13, -23, 1.3, 0.55],
      [0, -5, 1, -24, 2.0, 0.6],
      [0, -14, -6, -24, 1.2, 0.5],
      [1, -15, 7, -25, 1.1, 0.5],
    ],
    clusters: [
      [-16, -10, 10.2, 7.8],
      [15, -10, 10.2, 7.8],
      [-4, -8, 11.5, 8.0],
      [6, -9, 10.5, 7.8],
      [-14, -19, 10.4, 8.2],
      [12, -19, 10.5, 8.2],
      [-1, -19, 11.8, 8.6],
      [-7, -26, 8.5, 6.8],
      [6, -26, 8.6, 6.8],
      [0, -29, 8.5, 6.4],
    ],
  },
];

/** Broad, gnarled, thick-trunked Oak silhouettes (136 x 144 px) */
const OAK_TREE_SPECS: readonly TreeSpec[] = [
  {
    artW: 68,
    artH: 72,
    groundY: 67,
    trunkH: 21,
    trunkBaseR: 6.6,
    trunkTopR: 4.1,
    lean: 0.4,
    branches: [
      [0, -2, -19, -15, 2.9, 0.9],
      [-10, -9, -22, -7, 1.7, 0.65],
      [-11, -11, -15, -24, 1.6, 0.6],
      [0, -3, 18, -14, 2.8, 0.9],
      [10, -8, 22, -6, 1.7, 0.65],
      [10, -10, 14, -23, 1.6, 0.6],
      [0, -5, 0, -28, 2.5, 0.8],
    ],
    clusters: [
      [-17, -11, 11.5, 8.8],
      [17, -10, 11.5, 8.8],
      [-6, -9, 12.2, 8.8],
      [6, -9, 12.0, 8.6],
      [-14, -20, 11.2, 8.8],
      [13, -20, 11.2, 8.8],
      [0, -20, 13.5, 9.6],
      [-7, -29, 9.5, 7.6],
      [7, -29, 9.5, 7.6],
      [0, -33, 10.2, 7.2],
    ],
  },
  {
    artW: 70,
    artH: 70,
    groundY: 65,
    trunkH: 19,
    trunkBaseR: 6.8,
    trunkTopR: 4.2,
    lean: -1.0,
    branches: [
      [0, -2, -20, -13, 3.0, 0.9],
      [0, -3, 19, -14, 2.9, 0.9],
      [-11, -8, -17, -23, 1.7, 0.65],
      [11, -9, 16, -24, 1.7, 0.65],
      [0, -5, -1, -26, 2.4, 0.75],
    ],
    clusters: [
      [-19, -10, 11.2, 8.4],
      [18, -10, 11.2, 8.4],
      [-8, -8, 12.5, 8.8],
      [8, -8, 12.2, 8.6],
      [-15, -19, 11.0, 8.8],
      [14, -19, 11.0, 8.8],
      [0, -19, 13.8, 9.4],
      [-6, -28, 9.8, 7.4],
      [6, -28, 9.8, 7.4],
      [0, -31, 9.8, 6.8],
    ],
  },
  {
    artW: 64,
    artH: 68,
    groundY: 63,
    trunkH: 18,
    trunkBaseR: 6.2,
    trunkTopR: 3.9,
    lean: 0.9,
    branches: [
      [0, -2, -16, -14, 2.7, 0.85],
      [0, -3, 16, -15, 2.7, 0.85],
      [0, -5, 1, -26, 2.3, 0.7],
    ],
    clusters: [
      [-14, -10, 11.0, 8.5],
      [14, -10, 11.0, 8.5],
      [0, -8, 13.0, 8.8],
      [-11, -19, 10.8, 8.5],
      [11, -19, 10.8, 8.5],
      [0, -20, 12.8, 9.2],
      [0, -29, 10.4, 7.6],
    ],
  },
  {
    artW: 68,
    artH: 74,
    groundY: 69,
    trunkH: 22,
    trunkBaseR: 6.5,
    trunkTopR: 4.0,
    lean: -0.6,
    branches: [
      [0, -2, -18, -16, 2.8, 0.85],
      [0, -3, 17, -15, 2.8, 0.85],
      [-9, -10, -14, -25, 1.5, 0.6],
      [9, -10, 14, -25, 1.5, 0.6],
      [0, -6, 0, -29, 2.4, 0.75],
    ],
    clusters: [
      [-16, -11, 11.0, 8.4],
      [15, -11, 11.0, 8.4],
      [0, -10, 13.0, 9.0],
      [-13, -21, 11.2, 8.8],
      [12, -21, 11.2, 8.8],
      [0, -22, 13.2, 9.4],
      [-7, -30, 9.0, 7.2],
      [7, -30, 9.0, 7.2],
      [0, -35, 9.6, 7.0],
    ],
  },
];

/** Slender, airy, tall white-barked Birch silhouettes */
const BIRCH_TREE_SPECS: readonly TreeSpec[] = [
  {
    artW: 48,
    artH: 74,
    groundY: 69,
    trunkH: 25,
    trunkBaseR: 3.1,
    trunkTopR: 1.9,
    lean: 1.2,
    branches: [
      [0, -2, -10, -17, 1.3, 0.5],
      [0, -4, 10, -18, 1.3, 0.5],
      [0, -8, -1, -30, 1.4, 0.45],
      [0, -17, 7, -28, 0.9, 0.4],
      [0, -19, -7, -29, 0.9, 0.4],
    ],
    clusters: [
      [-8, -13, 7.8, 6.4],
      [9, -14, 7.6, 6.4],
      [0, -11, 8.2, 6.2],
      [-7, -23, 8.2, 7.0],
      [8, -22, 8.0, 6.8],
      [0, -24, 9.0, 7.8],
      [-3, -32, 6.8, 6.0],
      [3, -31, 6.4, 5.8],
      [0, -36, 6.8, 5.6],
    ],
  },
  {
    artW: 50,
    artH: 70,
    groundY: 65,
    trunkH: 23,
    trunkBaseR: 2.9,
    trunkTopR: 1.8,
    lean: -1.4,
    branches: [
      [0, -3, -11, -16, 1.2, 0.45],
      [0, -5, 11, -15, 1.2, 0.45],
      [0, -7, 0, -28, 1.3, 0.45],
    ],
    clusters: [
      [-9, -12, 7.6, 6.2],
      [9, -11, 7.6, 6.2],
      [0, -16, 8.8, 7.2],
      [-6, -24, 7.8, 6.8],
      [7, -23, 7.6, 6.6],
      [0, -30, 7.8, 6.4],
    ],
  },
  {
    artW: 46,
    artH: 66,
    groundY: 61,
    trunkH: 21,
    trunkBaseR: 2.8,
    trunkTopR: 1.7,
    lean: 0.7,
    branches: [
      [0, -2, -9, -14, 1.1, 0.45],
      [0, -4, 9, -15, 1.1, 0.45],
      [0, -6, 0, -24, 1.2, 0.45],
    ],
    clusters: [
      [-8, -11, 7.4, 6.0],
      [8, -11, 7.4, 6.0],
      [0, -15, 8.4, 6.8],
      [-5, -22, 7.0, 6.0],
      [5, -22, 7.0, 6.0],
      [0, -28, 7.0, 5.6],
    ],
  },
  {
    artW: 52,
    artH: 76,
    groundY: 71,
    trunkH: 26,
    trunkBaseR: 3.3,
    trunkTopR: 1.9,
    lean: -0.9,
    branches: [
      [0, -2, -11, -18, 1.4, 0.5],
      [0, -5, 11, -17, 1.4, 0.5],
      [0, -8, 1, -31, 1.4, 0.45],
    ],
    clusters: [
      [-9, -14, 7.8, 6.5],
      [9, -13, 7.8, 6.5],
      [0, -18, 9.2, 7.6],
      [-7, -25, 8.0, 7.0],
      [7, -25, 8.0, 7.0],
      [0, -33, 8.0, 6.6],
      [0, -37, 6.2, 5.0],
    ],
  },
];

/**
 * Build ONE reusable layered pixel-art tree:
 *   Layer 1: Rooted trunk with vertical bark texture (or horizontal lenticels for Birch) & flares
 *   Layer 2: Tapered forking branch structure
 *   Layer 3: Layered scalloped leaf canopy with directional top-left lighting & Bayer texture
 *   Layer 4: Colored pixel-art outlines
 *   Layer 5: Optional snow-cap or winter frost overlay
 */
function buildLayeredTree(
  spec: TreeSpec,
  palette: TreePalette,
  seed: number,
  isBirch = false
): HTMLCanvasElement {
  const rng = createMulberry32(seed);
  const w = spec.artW;
  const h = spec.artH;
  const cx = Math.floor(w * 0.5);
  const gy = spec.groundY;
  const crownBaseY = gy - spec.trunkH;

  const barkOut = hexToPacked(palette.barkOutline);
  const barkDark = hexToPacked(palette.barkDark);
  const barkMid = hexToPacked(palette.barkMid);
  const barkLight = hexToPacked(palette.barkLight);

  const leafOut = hexToPacked(palette.outline);
  const leafDeep = hexToPacked(palette.leafDeep);
  const leafDark = hexToPacked(palette.leafDark);
  const leafMid = hexToPacked(palette.leafMid);
  const leafLight = hexToPacked(palette.leafLight);
  const leafHi = hexToPacked(palette.leafHighlight);

  // --- Layer 1 & 2: Trunk + Flared Roots + Forking Branches ---
  const woodBuf = new PixelBuffer(w, h);

  // Draw flared isometric roots anchoring the trunk firmly onto the tile
  woodBuf.drawTaperedBranch(cx - 2, gy - 4, cx - spec.trunkBaseR - 3.2, gy + 0.5, 2.2, 0.65, barkDark, barkMid, barkLight);
  woodBuf.drawTaperedBranch(cx + 2, gy - 4, cx + spec.trunkBaseR + 3.0, gy + 0.5, 2.1, 0.65, barkDark, barkMid, barkLight);
  woodBuf.drawTaperedBranch(cx - 1, gy - 3, cx - 2.5, gy + 2.0, 2.0, 0.7, barkDark, barkMid, barkLight);
  woodBuf.drawTaperedBranch(cx + 1, gy - 3, cx + 2.5, gy + 1.8, 1.9, 0.7, barkDark, barkMid, barkLight);

  // Main trunk column with subtle lean & striated bark ridges
  for (let y = crownBaseY; y <= gy + 1; y++) {
    const t = (y - crownBaseY) / Math.max(1, gy - crownBaseY); // 0 top -> 1 base
    const flare = t > 0.65 ? Math.pow((t - 0.65) / 0.35, 2) * 2.2 : 0;
    const r = spec.trunkTopR + (spec.trunkBaseR - spec.trunkTopR) * t + flare;
    const xCenter = cx + spec.lean * (1 - t);
    const x0 = Math.floor(xCenter - r);
    const x1 = Math.ceil(xCenter + r);

    for (let x = x0; x <= x1; x++) {
      const nx = (x - xCenter) / Math.max(1, r); // -1 left .. +1 right
      const barkGroove = isBirch
        ? (y % 4 === 0 && nx > -0.6 && ((x + y * 3) & 3) !== 0)
        : ((x * 7 + Math.floor(y * 0.5) * 3) & 7) === 0;
      const crownShadow = palette.hasLeaves && !palette.sparseLeaves && t < 0.28;
      let col = barkMid;
      if (crownShadow) {
        col = nx < -0.15 ? barkDark : barkOut;
        if (t > 0.16 && nx < 0.1) col = barkDark;
      } else if (isBirch && barkGroove) {
        col = barkOut;
      } else if (nx < -0.22 && !barkGroove) {
        col = barkLight;
      } else if (nx > 0.32 || barkGroove) {
        col = barkDark;
      }
      woodBuf.set(x, y, col);
    }
  }

  // Forking tapered branch structure
  const topCx = cx + spec.lean;
  for (const [ox0, oy0, ox1, oy1, r0, r1] of spec.branches) {
    woodBuf.drawTaperedBranch(
      topCx + ox0,
      crownBaseY + oy0,
      topCx + ox1,
      crownBaseY + oy1,
      r0,
      r1,
      barkDark,
      barkMid,
      barkLight
    );
    // Add extra fine crooked twigs on bare/desert/winter silhouettes for rich character
    if (!palette.hasLeaves || palette.sparseLeaves) {
      const twigAng = Math.atan2(oy1 - oy0, ox1 - ox0) + (rng() > 0.5 ? 0.62 : -0.62);
      const twigLen = 4 + rng() * 3.5;
      const mx = topCx + ox0 + (ox1 - ox0) * 0.62;
      const my = crownBaseY + oy0 + (oy1 - oy0) * 0.62;
      woodBuf.drawTaperedBranch(
        mx,
        my,
        mx + Math.cos(twigAng) * twigLen,
        my + Math.sin(twigAng) * twigLen,
        0.75,
        0.35,
        barkDark,
        barkMid,
        barkLight
      );
    }
  }

  // Add subtle frost/snow specks sitting on top of bare winter branches
  if (palette.hasFrostSpecks) {
    const frostLight = hexToPacked(SNOW_CAP_COLORS.light);
    const frostMid = hexToPacked(SNOW_CAP_COLORS.mid);
    for (let x = 2; x < w - 2; x++) {
      for (let y = 2; y < gy - 4; y++) {
        if (woodBuf.isOpaque(x, y) && !woodBuf.isOpaque(x, y - 1)) {
          if (rng() < 0.52) {
            woodBuf.set(x, y - 1, rng() < 0.5 ? frostLight : frostMid);
          }
        }
      }
    }
  }

  woodBuf.addOutline(barkOut);

  const finalBuf = new PixelBuffer(w, h);
  finalBuf.blitFrom(woodBuf);

  // --- Layer 3: Reusable Scalloped Leaf Canopy ---
  if (palette.hasLeaves) {
    const canopyBuf = new PixelBuffer(w, h);
    const clusterList = palette.sparseLeaves
      ? spec.clusters.filter((_, idx) => idx % 2 === 0 || idx === spec.clusters.length - 1)
      : spec.clusters;

    // Build global crown bounding center for coherent top-left directional lighting
    const crownCy = crownBaseY - 19;

    for (let ci = 0; ci < clusterList.length; ci++) {
      const [ox, oy, baseRx, baseRy] = clusterList[ci];
      const rx = palette.sparseLeaves ? baseRx * 0.52 : baseRx;
      const ry = palette.sparseLeaves ? baseRy * 0.48 : baseRy;
      const ccx = topCx + ox;
      const ccy = crownBaseY + oy;

      const x0 = Math.max(2, Math.floor(ccx - rx - 1));
      const x1 = Math.min(w - 3, Math.ceil(ccx + rx + 1));
      const y0 = Math.max(2, Math.floor(ccy - ry - 1));
      const y1 = Math.min(h - 3, Math.ceil(ccy + ry + 1));

      for (let py = y0; py <= y1; py++) {
        const ldy = (py - ccy) / ry;
        for (let px = x0; px <= x1; px++) {
          const ldx = (px - ccx) / rx;
          // Scalloped organic leaf-tuft edge perturbation
          const ang = Math.atan2(ldy, ldx);
          const scallop = Math.sin(ang * 5 + ci * 1.9) * 0.12 + Math.cos(ang * 3 - ci) * 0.08;
          const dist = ldx * ldx + ldy * ldy + scallop;
          if (dist > 1.0) continue;

          // Combine local tuft lighting + global crown top-left lighting
          const localLight = -ldx * 0.42 - ldy * 0.58 + (1 - dist) * 0.35;
          const globalLight = -(px - topCx) / 26 * 0.38 - (py - crownCy) / 24 * 0.62;
          // Tiny scalloped leaf-tile pattern (gives the charming layered indie leaf clusters!)
          const leafWave =
            Math.sin((px + (py & 2)) * 0.85) * 0.11 +
            Math.cos((py - px * 0.35) * 0.95) * 0.09;
          const dith = (bayerThreshold(px, py) - 0.5) * 0.14;

          const shade = localLight * 0.52 + globalLight * 0.48 + leafWave + dith;

          let col = leafMid;
          if (shade < -0.36) col = leafDeep;
          else if (shade < -0.06) col = leafDark;
          else if (shade < 0.25) col = leafMid;
          else if (shade < 0.52) col = leafLight;
          else col = leafHi;

          // Subtle underside scalloped leaf shadow lip separating overlapping tiers
          if (ldy > 0.52 && dist > 0.64 && ci >= 2) {
            col = shade < 0.05 ? leafDeep : leafDark;
          }

          canopyBuf.set(px, py, col);
        }
      }
    }

    // --- Layer 5: Sculpted Snow Overlay for Snow biome trees ---
    if (palette.hasSnowCap) {
      const sHi = hexToPacked(SNOW_CAP_COLORS.highlight);
      const sLight = hexToPacked(SNOW_CAP_COLORS.light);
      const sMid = hexToPacked(SNOW_CAP_COLORS.mid);
      const sShad = hexToPacked(SNOW_CAP_COLORS.shadow);

      // Copy occupancy mask so snow lays naturally over upper-facing cluster shelves
      const occ = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) occ[i] = (canopyBuf.data[i] >>> 24) > 16 ? 1 : 0;

      for (let x = 2; x < w - 2; x++) {
        let runAir = 10;
        for (let y = 2; y < h - 4; y++) {
          const isLeaf = occ[y * w + x] === 1;
          if (!isLeaf) {
            runAir++;
            continue;
          }
          // Paint snow shelf on top exposed surfaces of the crown
          if (runAir >= 3 && y < crownBaseY - 12) {
            const topDepth = 3 + ((x * 5 + y) % 3) + (x < topCx ? 1 : 0);
            for (let d = 0; d < topDepth && y + d < h - 2; d++) {
              if (!occ[(y + d) * w + x]) break;
              const col =
                d === 0
                  ? x < topCx + 4
                    ? sHi
                    : sLight
                  : d === topDepth - 1
                    ? sShad
                    : sMid;
              canopyBuf.set(x, y + d, col);
            }
          }
          runAir = 0;
        }
      }

      // Add secondary mid-crown snow drifts resting on upper tuft ledges
      for (const [ox, oy, rx, ry] of clusterList) {
        if (oy > -14) continue;
        const ccx = Math.round(topCx + ox);
        const ccy = Math.round(crownBaseY + oy - ry * 0.42);
        const sw = Math.round(rx * 0.72);
        for (let dx = -sw; dx <= sw; dx++) {
          const px = ccx + dx;
          const arch = Math.round((dx * dx) / Math.max(1, sw * sw) * 2.2);
          const py = ccy + arch;
          if (occ[py * w + px]) {
            canopyBuf.set(px, py, dx < 1 ? sLight : sMid);
            if (occ[(py + 1) * w + px] && Math.abs(dx) < sw - 1) {
              canopyBuf.set(px, py + 1, sMid);
            }
            if (occ[(py + 2) * w + px] && Math.abs(dx) < sw - 2 && bayerThreshold(px, py) > 0.4) {
              canopyBuf.set(px, py + 2, sShad);
            }
          }
        }
      }
    }

    // Crisp dark hue-shifted contour outline on leaf canopy
    canopyBuf.addOutline(leafOut);

    // Subtle colored top snow outline for extra icy crispness
    if (palette.hasSnowCap) {
      const sOut = hexToPacked(SNOW_CAP_COLORS.outline);
      for (let y = 1; y < crownBaseY - 14; y++) {
        for (let x = 1; x < w - 1; x++) {
          if (canopyBuf.get(x, y) === leafOut) {
            const below = canopyBuf.get(x, y + 1);
            if (
              below === hexToPacked(SNOW_CAP_COLORS.highlight) ||
              below === hexToPacked(SNOW_CAP_COLORS.light) ||
              below === hexToPacked(SNOW_CAP_COLORS.mid)
            ) {
              canopyBuf.set(x, y, sOut);
            }
          }
        }
      }
    }

    finalBuf.blitFrom(canopyBuf);
  }

  return finalBuf.toCanvas(ART_SCALE);
}

/**
 * Conical tiered evergreen Pine tree builder (distinct triangular bough silhouette + spire apex).
 */
function buildPineTree(
  silhouette: number,
  palette: TreePalette
): HTMLCanvasElement {
  const sizes: ReadonlyArray<{ w: number; h: number; trunkH: number; tiers: number; maxHalfW: number }> = [
    { w: 48, h: 74, trunkH: 13, tiers: 5, maxHalfW: 16.5 },
    { w: 44, h: 80, trunkH: 15, tiers: 6, maxHalfW: 15.0 },
    { w: 42, h: 62, trunkH: 10, tiers: 4, maxHalfW: 14.0 },
    { w: 50, h: 72, trunkH: 12, tiers: 5, maxHalfW: 17.5 },
  ];
  const cfg = sizes[silhouette % sizes.length];
  const w = cfg.w;
  const h = cfg.h;
  const cx = Math.floor(w * 0.5);
  const gy = h - 5;

  const barkOut = hexToPacked(palette.barkOutline);
  const barkDark = hexToPacked(palette.barkDark);
  const barkMid = hexToPacked(palette.barkMid);
  const barkLight = hexToPacked(palette.barkLight);
  const leafOut = hexToPacked(palette.outline);
  const leafDeep = hexToPacked(palette.leafDeep);
  const leafDark = hexToPacked(palette.leafDark);
  const leafMid = hexToPacked(palette.leafMid);
  const leafLight = hexToPacked(palette.leafLight);
  const leafHi = hexToPacked(palette.leafHighlight);

  const woodBuf = new PixelBuffer(w, h);
  const trunkTopY = gy - cfg.trunkH;
  woodBuf.drawTaperedBranch(cx - 1, gy - 2, cx - 5, gy + 1, 1.7, 0.6, barkDark, barkMid, barkLight);
  woodBuf.drawTaperedBranch(cx + 1, gy - 2, cx + 5, gy + 1, 1.7, 0.6, barkDark, barkMid, barkLight);
  for (let y = trunkTopY; y <= gy + 1; y++) {
    const t = (y - trunkTopY) / Math.max(1, gy - trunkTopY);
    const r = 2.0 + t * 1.8;
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const nx = (x - cx) / r;
      woodBuf.set(x, y, nx < -0.25 ? barkLight : nx > 0.3 ? barkDark : barkMid);
    }
  }
  woodBuf.addOutline(barkOut);

  const finalBuf = new PixelBuffer(w, h);
  finalBuf.blitFrom(woodBuf);

  const canopyBuf = new PixelBuffer(w, h);
  const crownStartTop = 5;
  const crownBot = trunkTopY + 3;
  const totalCrownH = crownBot - crownStartTop;

  // Draw overlapping conical bough tiers from bottom up so upper needles overlap lower shelves
  for (let ti = 0; ti < cfg.tiers; ti++) {
    const frac = ti / Math.max(1, cfg.tiers - 1); // 0 bottom .. 1 apex
    const tierBot = Math.round(crownBot - frac * (totalCrownH * 0.72));
    const tierH = Math.round(13 + (1 - frac) * 5);
    const tierTop = Math.max(3, tierBot - tierH);
    const tierHalfW = cfg.maxHalfW * (1 - frac * 0.62);

    for (let py = tierTop; py <= tierBot; py++) {
      const v = (py - tierTop) / Math.max(1, tierBot - tierTop); // 0 tip -> 1 bottom skirt
      const baseSpan = Math.max(1.2, tierHalfW * Math.pow(v, 0.84));
      const x0 = Math.max(2, Math.floor(cx - baseSpan));
      const x1 = Math.min(w - 3, Math.ceil(cx + baseSpan));

      for (let px = x0; px <= x1; px++) {
        const ldx = (px - cx) / Math.max(1, baseSpan);
        // Serrated evergreen needle skirt bottom edge
        const serrate = v > 0.78 ? Math.abs(Math.sin((px - cx) * 1.15 + ti * 1.7)) * 0.16 : 0;
        if (v + serrate > 1.04) continue;

        const shade =
          -ldx * 0.48 +
          (1 - v) * 0.42 +
          (bayerThreshold(px, py) - 0.5) * 0.16;
        let col = leafMid;
        if (v > 0.84) col = leafDeep;
        else if (shade < -0.22) col = leafDeep;
        else if (shade < 0.05) col = leafDark;
        else if (shade < 0.34) col = leafMid;
        else if (shade < 0.62) col = leafLight;
        else col = leafHi;

        canopyBuf.set(px, py, col);
      }
    }

    if (palette.hasSnowCap) {
      const sHi = hexToPacked(SNOW_CAP_COLORS.highlight);
      const sL = hexToPacked(SNOW_CAP_COLORS.light);
      const sM = hexToPacked(SNOW_CAP_COLORS.mid);
      const sD = hexToPacked(SNOW_CAP_COLORS.shadow);
      const snowEndY = Math.min(tierBot - 2, tierTop + Math.round(tierH * 0.54));
      for (let py = tierTop; py <= snowEndY; py++) {
        const v = (py - tierTop) / Math.max(1, tierBot - tierTop);
        const span = Math.max(1, tierHalfW * Math.pow(v, 0.84) * 0.82);
        for (let px = Math.floor(cx - span); px <= Math.ceil(cx + span); px++) {
          if (px <= 1 || px >= w - 2) continue;
          const drip = ((px * 5 + ti) & 3) === 0 ? 1 : 0;
          if (py > snowEndY - drip) continue;
          canopyBuf.set(
            px,
            py,
            py <= tierTop + 2 ? sHi : px < cx + 2 ? sL : py === snowEndY - drip ? sD : sM
          );
        }
      }
    }
  }

  canopyBuf.addOutline(leafOut);
  finalBuf.blitFrom(canopyBuf);
  return finalBuf.toCanvas(ART_SCALE);
}

/**
 * Build lush pixel-art bushes matching the references (leafy, flower, berry, desert scrub, snowy bush).
 */
function buildBush(
  style: 'green_0' | 'green_1' | 'flower' | 'berry' | 'desert_0' | 'desert_1' | 'snow_0' | 'snow_1'
): HTMLCanvasElement {
  const w = 24;
  const h = 19;
  const buf = new PixelBuffer(w, h);

  if (style === 'desert_0' || style === 'desert_1') {
    const out = hexToPacked('#3a2c1d');
    const twigD = hexToPacked('#6f5438');
    const twigL = hexToPacked('#9c7952');
    const leafD = hexToPacked('#6b773f');
    const leafM = hexToPacked('#8c9b52');
    const leafL = hexToPacked('#b0be6d');
    const cx = 12;
    const by = 16;

    if (style === 'desert_0') {
      // Dry desert sage scrub bush
      buf.drawTaperedBranch(cx, by, cx - 6, by - 8, 1.1, 0.5, twigD, twigD, twigL);
      buf.drawTaperedBranch(cx, by, cx + 6, by - 7, 1.1, 0.5, twigD, twigD, twigL);
      buf.drawTaperedBranch(cx, by, cx - 1, by - 10, 1.2, 0.5, twigD, twigD, twigL);
      const puffs: Array<[number, number, number, number]> = [
        [cx - 6, by - 7, 3.6, 2.8],
        [cx + 5, by - 6, 3.6, 2.8],
        [cx, by - 9, 4.2, 3.2],
        [cx - 2, by - 4, 3.8, 2.5],
      ];
      for (const [px, py, rx, ry] of puffs) {
        buf.fillEllipse(px, py, rx, ry, leafM);
        buf.fillEllipse(px - 0.8, py - 0.8, rx * 0.65, ry * 0.55, leafL);
        buf.fillEllipse(px + 0.8, py + 1.0, rx * 0.65, ry * 0.45, leafD);
      }
    } else {
      // Desert bare thorn-scrub bramble
      buf.drawTaperedBranch(cx, by, cx - 7, by - 6, 1.1, 0.4, twigD, twigD, twigL);
      buf.drawTaperedBranch(cx, by, cx - 4, by - 10, 1.0, 0.4, twigD, twigD, twigL);
      buf.drawTaperedBranch(cx, by, cx + 2, by - 11, 1.0, 0.4, twigD, twigD, twigL);
      buf.drawTaperedBranch(cx, by, cx + 7, by - 7, 1.0, 0.4, twigD, twigD, twigL);
      buf.drawTaperedBranch(cx + 3, by - 5, cx + 8, by - 3, 0.7, 0.3, twigD, twigD, twigL);
    }
    buf.addOutline(out);
    return buf.toCanvas(ART_SCALE);
  }

  const isSnow = style === 'snow_0' || style === 'snow_1';
  const out = hexToPacked(isSnow ? '#1e3545' : '#163529');
  const deep = hexToPacked(isSnow ? '#244b52' : '#1f5436');
  const dark = hexToPacked(isSnow ? '#35696e' : '#2f8043');
  const mid = hexToPacked(isSnow ? '#4b8787' : '#4db34b');
  const light = hexToPacked(isSnow ? '#73aba8' : '#7bdb58');
  const hi = hexToPacked(isSnow ? '#9ec9c5' : '#aff078');

  const clusters: Array<[number, number, number, number]> =
    style === 'green_1' || style === 'snow_1'
      ? [
          [7, 12, 5.2, 4.2],
          [16, 12, 5.2, 4.2],
          [12, 13, 6.4, 4.2],
          [9, 8, 5.0, 4.4],
          [15, 9, 4.6, 4.0],
        ]
      : [
          [6, 12, 4.8, 3.8],
          [17, 12, 4.8, 3.8],
          [12, 12, 6.2, 4.5],
          [11, 8, 5.8, 4.6],
          [15, 9, 4.2, 3.6],
        ];

  for (let ci = 0; ci < clusters.length; ci++) {
    const [ccx, ccy, rx, ry] = clusters[ci];
    for (let y = 2; y < h - 2; y++) {
      const dy = (y - ccy) / ry;
      for (let x = 2; x < w - 2; x++) {
        const dx = (x - ccx) / rx;
        if (dx * dx + dy * dy > 1.0) continue;
        const shade = -dx * 0.4 - dy * 0.65 + (bayerThreshold(x, y) - 0.5) * 0.2;
        let col = mid;
        if (shade < -0.35 || y >= 15) col = deep;
        else if (shade < -0.05) col = dark;
        else if (shade < 0.28) col = mid;
        else if (shade < 0.55) col = light;
        else col = hi;
        buf.set(x, y, col);
      }
    }
  }

  // Tiny warm woody twigs peeking at bush base (inspired by reference #19)
  buf.setHex(11, 15, '#523120');
  buf.setHex(12, 15, '#6b422b');
  buf.setHex(12, 14, '#523120');

  if (style === 'flower') {
    // Cozy warm orange-coral blossoms (inspired by reference #8)
    const blooms: Array<[number, number]> = [
      [7, 9],
      [14, 8],
      [10, 12],
      [16, 12],
    ];
    for (const [bx, by] of blooms) {
      buf.setHex(bx, by, '#f5c749');
      buf.setHex(bx - 1, by, '#ee7733');
      buf.setHex(bx + 1, by, '#e04f4f');
      buf.setHex(bx, by - 1, '#f49a42');
      buf.setHex(bx, by + 1, '#d44248');
    }
  } else if (style === 'berry') {
    // Red woodland berries (inspired by reference #16)
    const berries: Array<[number, number]> = [
      [7, 10],
      [12, 7],
      [16, 10],
      [10, 13],
      [14, 13],
    ];
    for (const [bx, by] of berries) {
      buf.setHex(bx, by, '#c9323b');
      buf.setHex(bx + 1, by, '#99212a');
      buf.setHex(bx, by - 1, '#f05b5b');
    }
  } else if (isSnow) {
    // Crisp snow cushion resting atop the snowy shrub
    const sHi = hexToPacked('#ffffff');
    const sL = hexToPacked('#e6f2fa');
    const sM = hexToPacked('#c5dbec');
    for (let x = 4; x < w - 4; x++) {
      for (let y = 2; y < 12; y++) {
        if (buf.isOpaque(x, y) && !buf.isOpaque(x, y - 1)) {
          buf.set(x, y, x < 12 ? sHi : sL);
          if (buf.isOpaque(x, y + 1)) buf.set(x, y + 1, sL);
          if (buf.isOpaque(x, y + 2) && (x & 1) === 0) buf.set(x, y + 2, sM);
          break;
        }
      }
    }
  }

  buf.addOutline(out);
  return buf.toCanvas(ART_SCALE);
}

/**
 * Build faceted pixel-art rocks & boulders (purple-grey like refs #1/#6/#16, desert sandstone, snowy slate).
 */
function buildRock(style: 'normal' | 'desert' | 'snow' | 'volcanic', variant: number): HTMLCanvasElement {
  const isLarge = variant === 0;
  const w = isLarge ? 24 : 18;
  const h = isLarge ? 19 : 14;
  const buf = new PixelBuffer(w, h);

  const pal =
    style === 'desert'
      ? { out: '#3b2617', dark: '#805a39', mid: '#a87d50', light: '#cfa674', hi: '#ebd0a2' }
      : style === 'snow'
        ? { out: '#222b38', dark: '#546175', mid: '#78889e', light: '#a2b2c7', hi: '#edf5fc' }
        : style === 'volcanic'
          ? { out: '#171214', dark: '#382d30', mid: '#544447', light: '#736064', hi: '#9c786e' }
          : { out: '#27293b', dark: '#6d6b85', mid: '#9493ab', light: '#bab9c9', hi: '#dedee6' };

  const pOut = hexToPacked(pal.out);
  const pDark = hexToPacked(pal.dark);
  const pMid = hexToPacked(pal.mid);
  const pLight = hexToPacked(pal.light);
  const pHi = hexToPacked(pal.hi);

  const cx = w * 0.5;
  const cy = h - (isLarge ? 6.5 : 4.8);
  const rx = isLarge ? 8.8 : variant === 1 ? 6.4 : 5.2;
  const ry = isLarge ? 6.6 : variant === 1 ? 4.8 : 3.8;

  for (let y = 2; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      // Flat resting bottom edge + chunky faceted top dome
      const flatBot = y > h - 3 ? 0.8 : 0;
      const facet = Math.abs(Math.sin(Math.atan2(dy, dx) * 3 + variant * 1.4)) * 0.16;
      const d = dx * dx + dy * dy + facet + flatBot;
      if (d > 1.0) continue;

      // Crisp planar pixel-art facet shading (top-left bright, right cool shadowed)
      const plane = -dx * 0.65 - dy * 0.72;
      const crack = ((x * 3 - y * 2) === 4 && x > cx - 2 && x < cx + 3 && isLarge);
      let col = pMid;
      if (crack || plane < -0.25) col = pDark;
      else if (plane < 0.18) col = pMid;
      else if (plane < 0.58) col = pLight;
      else col = pHi;

      buf.set(x, y, col);
    }
  }

  // Optional secondary pebble tucked right beside large boulder (like ref #5)
  if (isLarge) {
    buf.fillEllipse(cx + 6.5, h - 4, 2.8, 2.0, pMid);
    buf.fillEllipse(cx + 5.8, h - 4.6, 1.5, 1.1, pLight);
  }

  // Tiny moss tufts on normal boulders, snow dusting on snow boulders
  if (style === 'normal' && variant < 2) {
    buf.setHex(Math.floor(cx - rx * 0.5), h - 3, '#4da848');
    buf.setHex(Math.floor(cx - rx * 0.5) + 1, h - 3, '#367f3a');
    buf.setHex(Math.floor(cx + 1), h - 3, '#4da848');
  } else if (style === 'snow') {
    for (let x = 2; x < w - 2; x++) {
      for (let y = 2; y < Math.floor(cy); y++) {
        if (buf.isOpaque(x, y) && !buf.isOpaque(x, y - 1)) {
          buf.set(x, y, hexToPacked('#f4f9fe'));
          if (buf.isOpaque(x, y + 1)) buf.set(x, y + 1, hexToPacked('#cde0f0'));
          break;
        }
      }
    }
  }

  buf.addOutline(pOut);
  return buf.toCanvas(ART_SCALE);
}

/**
 * Build a fallen hollow woodland log aligned along the isometric axis (inspired by refs #1 & #18).
 */
function buildFallenLog(): HTMLCanvasElement {
  const w = 26;
  const h = 18;
  const buf = new PixelBuffer(w, h);
  const out = hexToPacked('#2b170e');
  const bDark = hexToPacked('#593521');
  const bMid = hexToPacked('#825032');
  const bLight = hexToPacked('#ab7048');
  const cutWood = hexToPacked('#c78f5c');
  const hole = hexToPacked('#3b2419');

  // Isometric cylinder body from (7, 12) up-right to (19, 6)
  for (let s = 0; s <= 18; s++) {
    const t = s / 18;
    const px = 7 + t * 12;
    const py = 12 - t * 6;
    for (let oy = -3; oy <= 3; oy++) {
      const ix = Math.round(px);
      const iy = Math.round(py + oy);
      let col = bMid;
      if (oy <= -2) col = bLight;
      else if (oy >= 2) col = bDark;
      else if (((ix + iy) & 3) === 0) col = bDark;
      buf.set(ix, iy, col);
    }
  }
  // Cut hollow log face at lower-left end
  buf.fillEllipse(6.5, 12, 3.0, 3.4, cutWood);
  buf.fillEllipse(6.3, 12.2, 1.8, 2.1, hole);
  // Small broken branch stub sticking up
  buf.set(13, 5, bLight);
  buf.set(14, 5, bMid);
  buf.set(14, 6, bMid);
  // Subtle green moss touch at ground seam
  buf.setHex(11, 13, '#4eb04c');
  buf.setHex(12, 12, '#3a8b3d');
  buf.setHex(16, 10, '#4eb04c');

  buf.addOutline(out);
  return buf.toCanvas(ART_SCALE);
}

/**
 * Build the placeholder pixel-art explorer spritesheet:
 * - Frame size: 64 x 96 px (32 x 48 art-px at 2x uniform scale)
 * - 4 rows (directions): 0=down, 1=up, 2=left, 3=right
 * - 6 columns per row: [idle0, idle1, walk0, walk1, walk2, walk3]
 * Aesthetic inspired by attached chibi-cloaked traveler references (#1, #2, #9).
 */
function buildPlayerSpritesheet(): HTMLCanvasElement {
  const frameW = 32;
  const frameH = 48;
  const cols = 6;
  const rows = 4;
  const sheet = new PixelBuffer(frameW * cols, frameH * rows);

  const P = {
    out: hexToPacked('#241612'),
    skin: hexToPacked('#f7e4cf'),
    skinShade: hexToPacked('#dfc1a5'),
    blush: hexToPacked('#e89993'),
    eye: hexToPacked('#241612'),
    hairD: hexToPacked('#593220'),
    hairM: hexToPacked('#824b2e'),
    hairL: hexToPacked('#a86942'),
    cloakD: hexToPacked('#5e1824'),
    cloakM: hexToPacked('#8f2737'),
    cloakL: hexToPacked('#b83c4c'),
    tunic: hexToPacked('#ece4d0'),
    tunicShade: hexToPacked('#cbbda3'),
    belt: hexToPacked('#593b25'),
    buckle: hexToPacked('#e6be53'),
    pants: hexToPacked('#444b5c'),
    pantsShade: hexToPacked('#2f3542'),
    boot: hexToPacked('#3a2519'),
    bootHi: hexToPacked('#593a27'),
  };

  type Dir = 'down' | 'up' | 'left' | 'right';
  const dirs: Dir[] = ['down', 'up', 'left', 'right'];

  for (let r = 0; r < rows; r++) {
    const dir = dirs[r];
    for (let c = 0; c < cols; c++) {
      const fb = new PixelBuffer(frameW, frameH);
      const isIdle = c < 2;
      const walkStep = isIdle ? 0 : c - 2; // 0, 1, 2, 3

      // Gentle pixel bob for breathing idle & snappy 4-frame walk stride
      const bobY = isIdle ? (c === 1 ? 1 : 0) : walkStep === 1 || walkStep === 3 ? -1 : 0;
      const stride = isIdle
        ? 0
        : walkStep === 0
          ? -1
          : walkStep === 2
            ? 1
            : 0;

      const cx = 16;
      const feetY = 43; // ground anchor near bottom of 32x48 frame

      // --- Legs & Boots ---
      if (dir === 'down' || dir === 'up') {
        const lOff = stride < 0 ? -2 : stride > 0 ? 1 : 0;
        const rOff = stride > 0 ? -2 : stride < 0 ? 1 : 0;
        // Left leg
        fb.fillRect(cx - 4, feetY - 8 + lOff, 3, 6, P.pants);
        fb.fillRect(cx - 4, feetY - 3 + lOff, 3, 3, P.boot);
        fb.set(cx - 3, feetY - 3 + lOff, P.bootHi);
        // Right leg
        fb.fillRect(cx + 1, feetY - 8 + rOff, 3, 6, P.pantsShade);
        fb.fillRect(cx + 1, feetY - 3 + rOff, 3, 3, P.boot);
        fb.set(cx + 2, feetY - 3 + rOff, P.bootHi);
      } else {
        const flip = dir === 'left' ? -1 : 1;
        const backX = cx - stride * 2 * flip - 1;
        const frontX = cx + stride * 2 * flip - 1;
        fb.fillRect(backX, feetY - 8, 3, 6, P.pantsShade);
        fb.fillRect(backX, feetY - 3, 3, 3, P.boot);
        fb.fillRect(frontX, feetY - 8, 3, 6, P.pants);
        fb.fillRect(frontX, feetY - 3, 3, 3, P.boot);
        fb.set(frontX + (flip > 0 ? 1 : 0), feetY - 3, P.bootHi);
      }

      // --- Back Cloak Drape (visible behind front view & flowing in side/up views) ---
      const bodyTop = feetY - 17 + bobY;
      if (dir === 'down') {
        const sway = stride;
        fb.fillRect(cx - 6, bodyTop + 3, 12, 8, P.cloakD);
        fb.fillRect(cx - 7 + (sway > 0 ? 1 : 0), bodyTop + 7, 14, 4, P.cloakD);
        // Tunic & belt
        fb.fillRect(cx - 4, bodyTop + 1, 8, 9, P.tunic);
        fb.fillRect(cx + 2, bodyTop + 1, 2, 9, P.tunicShade);
        fb.fillRect(cx - 4, bodyTop + 7, 8, 2, P.belt);
        fb.fillRect(cx - 1, bodyTop + 7, 2, 2, P.buckle);
        // Shoulder cloak mantle
        fb.fillRect(cx - 6, bodyTop, 12, 4, P.cloakM);
        fb.fillRect(cx - 5, bodyTop, 5, 2, P.cloakL);
        fb.fillRect(cx - 2, bodyTop + 2, 4, 2, P.tunic); // open collar V
        // Arms swinging lightly
        const armL = stride > 0 ? -1 : stride < 0 ? 1 : 0;
        const armR = -armL;
        fb.fillRect(cx - 6, bodyTop + 3 + armL, 2, 5, P.tunic);
        fb.fillRect(cx - 6, bodyTop + 7 + armL, 2, 2, P.skin);
        fb.fillRect(cx + 4, bodyTop + 3 + armR, 2, 5, P.tunicShade);
        fb.fillRect(cx + 4, bodyTop + 7 + armR, 2, 2, P.skinShade);
      } else if (dir === 'up') {
        // Full flowing crimson cloak from behind (like reference #9!)
        fb.fillRect(cx - 6, bodyTop, 12, 5, P.cloakM);
        fb.fillRect(cx - 5, bodyTop, 6, 2, P.cloakL);
        fb.fillRect(cx - 7, bodyTop + 4, 14, 7, P.cloakM);
        fb.fillRect(cx - 6, bodyTop + 10, 12, 2, P.cloakD);
        // Cloak pleat folds
        fb.fillRect(cx - 4, bodyTop + 5, 1, 6, P.cloakD);
        fb.fillRect(cx + 3, bodyTop + 5, 1, 6, P.cloakD);
        fb.fillRect(cx - 2, bodyTop + 4, 3, 6, P.cloakL);
        // Hands peeking at sides
        fb.fillRect(cx - 7, bodyTop + 6 - stride, 1, 2, P.skinShade);
        fb.fillRect(cx + 6, bodyTop + 6 + stride, 1, 2, P.skinShade);
      } else {
        // Side profile with trailing traveler cloak (inspired by reference #9!)
        const flip = dir === 'left' ? -1 : 1;
        const trail = -flip;
        // Trailing cloak cape
        fb.fillRect(cx + (trail > 0 ? 1 : -7), bodyTop + 1, 6, 10, P.cloakM);
        fb.fillRect(cx + (trail > 0 ? 4 : -9 + (stride !== 0 ? trail : 0)), bodyTop + 6, 5, 6, P.cloakD);
        fb.fillRect(cx + (trail > 0 ? 1 : -5), bodyTop + 2, 3, 6, P.cloakL);
        // Side tunic torso
        fb.fillRect(cx - 3, bodyTop + 1, 6, 9, P.tunic);
        fb.fillRect(cx - 3, bodyTop + 7, 6, 2, P.belt);
        // Shoulder mantle
        fb.fillRect(cx - 4, bodyTop, 8, 3, P.cloakM);
        fb.fillRect(cx - 3, bodyTop, 4, 2, P.cloakL);
        // Swinging side arm
        const ax = cx + stride * flip - 1;
        fb.fillRect(ax, bodyTop + 3, 2, 5, P.tunicShade);
        fb.fillRect(ax, bodyTop + 7, 2, 2, P.skin);
      }

      // --- Head & Cozy Tousled Hair ---
      const headCy = bodyTop - 6;
      fb.fillEllipse(cx, headCy, 6.2, 5.8, P.skin);
      // Chin/right shadow
      fb.fillRect(cx + 4, headCy - 1, 2, 4, P.skinShade);
      fb.fillRect(cx - 4, headCy + 4, 8, 1, P.skinShade);

      if (dir === 'down') {
        // Hair crown & bangs
        fb.fillEllipse(cx, headCy - 3.2, 6.8, 4.4, P.hairM);
        fb.fillEllipse(cx - 1.5, headCy - 4.6, 4.0, 2.2, P.hairL);
        fb.fillRect(cx - 6, headCy - 2, 2, 5, P.hairD);
        fb.fillRect(cx + 4, headCy - 2, 2, 5, P.hairD);
        // Side-swept bangs
        fb.fillRect(cx - 4, headCy - 2, 3, 2, P.hairM);
        fb.fillRect(cx + 1, headCy - 2, 3, 1, P.hairD);
        // Expressive eyes & rosy cheeks
        fb.fillRect(cx - 3, headCy + 1, 1, 2, P.eye);
        fb.fillRect(cx + 2, headCy + 1, 1, 2, P.eye);
        fb.set(cx - 4, headCy + 3, P.blush);
        fb.set(cx + 3, headCy + 3, P.blush);
      } else if (dir === 'up') {
        // Full back of tousled hair
        fb.fillEllipse(cx, headCy - 0.5, 6.8, 6.1, P.hairM);
        fb.fillEllipse(cx - 1.6, headCy - 3.5, 4.2, 2.6, P.hairL);
        fb.fillRect(cx - 5, headCy + 2, 10, 3, P.hairD);
      } else {
        const flip = dir === 'left' ? -1 : 1;
        // Profile face & swept hair
        fb.fillEllipse(cx - flip * 1.0, headCy - 2.6, 6.6, 4.8, P.hairM);
        fb.fillEllipse(cx - flip * 1.5, headCy - 4.4, 3.8, 2.2, P.hairL);
        fb.fillRect(cx + (flip > 0 ? -6 : 2), headCy - 2, 4, 6, P.hairD);
        // Eye & cheek facing movement direction
        fb.fillRect(cx + flip * 3, headCy + 1, 1, 2, P.eye);
        fb.set(cx + flip * 2, headCy + 3, P.blush);
      }

      // Crisp dark espresso exterior outline around entire character silhouette
      fb.addOutline(P.out);

      sheet.blitFrom(fb, c * frameW, r * frameH);
    }
  }

  return sheet.toCanvas(ART_SCALE);
}

/**
 * Register a scaled HTMLCanvasElement into Phaser TextureManager with strict NEAREST filtering.
 */
function registerNearestCanvas(
  scene: Phaser.Scene,
  key: string,
  canvas: HTMLCanvasElement
): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.addCanvas(key, canvas);
  if (tex) {
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  }
}

let texturesBuiltForGame = new WeakSet<Phaser.Game>();

/**
 * Generate and register all reusable nearest-neighbor pixel-art sprites and animations.
 * Executed once per Phaser.Game instance (~45-80ms total, reused across world regenerations).
 */
export function ensureGameTextures(scene: Phaser.Scene): void {
  if (texturesBuiltForGame.has(scene.game)) return;
  texturesBuiltForGame.add(scene.game);

  // 1. Layered primary, oak, birch, pine, jungle, swamp, and volcanic trees
  const variants: TreeVariant[] = [
    'normal_green',
    'normal_deep',
    'oak',
    'birch',
    'pine',
    'pine_snow',
    'autumn_orange',
    'autumn_yellow',
    'desert_dry',
    'desert_sparse',
    'snow_frosted',
    'winter_bare',
    'jungle_canopy',
    'swamp_willow',
    'volcanic_scorched',
  ];

  for (let vi = 0; vi < variants.length; vi++) {
    const variant = variants[vi];
    const palette = TREE_PALETTES[variant];
    for (let si = 0; si < TREE_SILHOUETTE_COUNT; si++) {
      let canvas: HTMLCanvasElement;
      if (variant === 'pine' || variant === 'pine_snow') {
        canvas = buildPineTree(si, palette);
      } else if (variant === 'oak' || variant === 'jungle_canopy') {
        canvas = buildLayeredTree(OAK_TREE_SPECS[si], palette, 2000 + vi * 53 + si * 37);
      } else if (variant === 'birch') {
        canvas = buildLayeredTree(BIRCH_TREE_SPECS[si], palette, 3000 + si * 41, true);
      } else {
        canvas = buildLayeredTree(PRIMARY_TREE_SPECS[si], palette, 1000 + vi * 97 + si * 31);
      }
      registerNearestCanvas(scene, `tree_${variant}_${si}`, canvas);
    }
  }

  // 2. Bushes & biome shrubs
  const bushStyles = [
    'green_0',
    'green_1',
    'flower',
    'berry',
    'desert_0',
    'desert_1',
    'snow_0',
    'snow_1',
  ] as const;
  for (const s of bushStyles) {
    registerNearestCanvas(scene, `bush_${s}`, buildBush(s));
  }

  // 3. Faceted boulders & rocks
  const rockStyles = ['normal', 'desert', 'snow', 'volcanic'] as const;
  for (const s of rockStyles) {
    for (let v = 0; v < 3; v++) {
      registerNearestCanvas(scene, `rock_${s}_${v}`, buildRock(s, v));
    }
  }

  // 4. Fallen hollow woodland log
  registerNearestCanvas(scene, 'prop_log_0', buildFallenLog());

  // 5. Consistent directional ground shadows (offset subtly bottom-right from top-left sun)
  registerNearestCanvas(
    scene,
    'shadow_tree',
    PixelBuffer.createShadow(44, 20, 18.5, 8.2, 82).toCanvas(ART_SCALE)
  );
  registerNearestCanvas(
    scene,
    'shadow_tree_sparse',
    PixelBuffer.createShadow(32, 14, 13.0, 5.5, 58).toCanvas(ART_SCALE)
  );
  registerNearestCanvas(
    scene,
    'shadow_med',
    PixelBuffer.createShadow(26, 12, 10.5, 4.8, 72).toCanvas(ART_SCALE)
  );
  registerNearestCanvas(
    scene,
    'shadow_small',
    PixelBuffer.createShadow(22, 10, 8.6, 4.0, 68).toCanvas(ART_SCALE)
  );
  registerNearestCanvas(
    scene,
    'shadow_player',
    PixelBuffer.createShadow(20, 10, 7.6, 3.6, 86).toCanvas(ART_SCALE)
  );

  // 6. V2 harvestable props, workstations, stumps, apple trees, coal rocks & effects
  registerV2WorldTextures(scene);

  // 7. Expanded 16-state 4-direction player spritesheet preserving the exact V1 character
  registerExpandedPlayerAnimations(scene);
}
