import Phaser from 'phaser';
import { WORLD_CONFIG } from '../config/worldConfig';
import { getAllItems } from '../data/ItemRegistry';
import { buildItemIconCanvas } from './ItemIconBuilder';
import { hexToPacked, packRgba } from './palettes';
import { bayerThreshold, PixelBuffer } from './PixelCanvas';

const ART_SCALE = WORLD_CONFIG.ART_SCALE;

function reg(scene: Phaser.Scene, key: string, canvas: HTMLCanvasElement): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.addCanvas(key, canvas);
  if (tex) tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
}

/**
 * Clean felled tree stump (persists where a tree was chopped down; walkable footprint).
 */
function buildTreeStump(): HTMLCanvasElement {
  const b = new PixelBuffer(24, 18);
  const out = hexToPacked('#2a170f');
  const barkD = hexToPacked('#522f1d');
  const barkM = hexToPacked('#7d4c30');
  const barkL = hexToPacked('#a66d46');
  const ringO = hexToPacked('#cf9863');
  const ringI = hexToPacked('#b07948');
  const core = hexToPacked('#8c5934');

  // Flared roots matching the primary tree base
  b.drawTaperedBranch(9, 12, 4, 15, 2.0, 0.7, barkD, barkM, barkL);
  b.drawTaperedBranch(15, 12, 20, 15, 2.0, 0.7, barkD, barkM, barkL);
  b.drawTaperedBranch(11, 13, 9, 16, 1.5, 0.6, barkD, barkM, barkL);
  b.drawTaperedBranch(13, 13, 15, 16, 1.5, 0.6, barkD, barkM, barkL);
  // Stump trunk sides
  b.fillRect(7, 8, 10, 6, barkM);
  b.fillRect(7, 8, 3, 6, barkL);
  b.fillRect(14, 8, 3, 6, barkD);
  // Flat isometric cut wood top with growth rings
  b.fillEllipse(12, 8.2, 5.2, 2.6, ringO);
  b.fillEllipse(12, 8.2, 3.2, 1.5, ringI);
  b.set(12, 8, core);
  b.set(11, 8, core);

  b.addOutline(out);
  return b.toCanvas(ART_SCALE);
}

/**
 * Clone an existing normal_green tree canvas and stamp crisp red orchard apples on its canopy
 * so harvesting swaps smoothly back to the exact same leaf silhouette!
 */
function buildAppleTreeFromBase(scene: Phaser.Scene, silhouette: number): void {
  const baseKey = `tree_normal_green_${silhouette}`;
  const outKey = `tree_apple_${silhouette}`;
  if (scene.textures.exists(outKey) || !scene.textures.exists(baseKey)) return;

  const srcTex = scene.textures.get(baseKey);
  const srcImg = srcTex.getSourceImage() as HTMLCanvasElement;
  if (!srcImg) return;

  const c = document.createElement('canvas');
  c.width = srcImg.width;
  c.height = srcImg.height;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(srcImg, 0, 0);

  // Hand-placed apple clusters in art-pixel coordinates per silhouette
  const cx = Math.floor(srcImg.width / ART_SCALE / 2);
  const spotsBySil: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
    [[-10, 26], [8, 24], [-2, 18], [13, 33], [-13, 35], [2, 31], [-6, 13]],
    [[-11, 30], [9, 28], [-1, 20], [14, 38], [-14, 40], [3, 36], [-5, 14], [7, 17]],
    [[-7, 22], [7, 21], [0, 15], [9, 29], [-9, 30], [1, 27]],
    [[-15, 25], [13, 24], [-3, 20], [5, 29], [-11, 34], [15, 33], [1, 14]],
  ];
  const spots = spotsBySil[silhouette] ?? spotsBySil[0];

  for (const [ox, ay] of spots) {
    const ax = (cx + ox) * ART_SCALE;
    const py = ay * ART_SCALE;
    // Tiny dark outline rim
    ctx.fillStyle = '#381314';
    ctx.fillRect(ax - 2, py, 10, 6);
    ctx.fillRect(ax, py - 2, 6, 10);
    // Vibrant apple red body
    ctx.fillStyle = '#d93630';
    ctx.fillRect(ax, py, 6, 6);
    // Sunlit top-left specular gleam
    ctx.fillStyle = '#ff9c8f';
    ctx.fillRect(ax, py, 2, 2);
  }

  reg(scene, outKey, c);
}

/**
 * Empty berry bush (after berries are harvested — visually recognizable, never destroyed).
 */
function buildEmptyBerryBush(): HTMLCanvasElement {
  const w = 24;
  const h = 19;
  const buf = new PixelBuffer(w, h);
  const out = hexToPacked('#163529');
  const deep = hexToPacked('#1f5436');
  const dark = hexToPacked('#2f8043');
  const mid = hexToPacked('#46a346');
  const light = hexToPacked('#6ec454');

  const clusters: Array<[number, number, number, number]> = [
    [6, 12, 4.8, 3.8],
    [17, 12, 4.8, 3.8],
    [12, 12, 6.2, 4.5],
    [11, 8, 5.8, 4.6],
    [15, 9, 4.2, 3.6],
  ];
  for (const [ccx, ccy, rx, ry] of clusters) {
    for (let y = 2; y < h - 2; y++) {
      const dy = (y - ccy) / ry;
      for (let x = 2; x < w - 2; x++) {
        const dx = (x - ccx) / rx;
        if (dx * dx + dy * dy > 1) continue;
        const shade = -dx * 0.4 - dy * 0.65 + (bayerThreshold(x, y) - 0.5) * 0.2;
        buf.set(
          x,
          y,
          shade < -0.35 || y >= 15 ? deep : shade < 0 ? dark : shade < 0.32 ? mid : light
        );
      }
    }
  }
  buf.setHex(11, 15, '#523120');
  buf.setHex(12, 15, '#6b422b');
  // Tiny dark stem buds indicating harvested berry spots
  buf.setHex(7, 10, '#2a5934');
  buf.setHex(12, 7, '#2a5934');
  buf.setHex(16, 10, '#2a5934');
  buf.addOutline(out);
  return buf.toCanvas(ART_SCALE);
}

/**
 * Stamp gleaming dark coal mineral veins onto rock sprites for coal mining nodes.
 */
function buildCoalRockFromBase(scene: Phaser.Scene, variant: number): void {
  const baseKey = `rock_normal_${variant}`;
  const outKey = `rock_coal_${variant}`;
  if (scene.textures.exists(outKey) || !scene.textures.exists(baseKey)) return;

  const srcImg = scene.textures.get(baseKey).getSourceImage() as HTMLCanvasElement;
  if (!srcImg) return;
  const c = document.createElement('canvas');
  c.width = srcImg.width;
  c.height = srcImg.height;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(srcImg, 0, 0);

  const veins =
    variant === 0
      ? [[8, 9], [14, 8], [11, 12], [6, 13]]
      : [[6, 7], [10, 6], [8, 9]];
  for (const [vx, vy] of veins) {
    ctx.fillStyle = '#1e212b';
    ctx.fillRect(vx * ART_SCALE, vy * ART_SCALE, 3 * ART_SCALE, 2 * ART_SCALE);
    ctx.fillStyle = '#474e63';
    ctx.fillRect(vx * ART_SCALE, vy * ART_SCALE, ART_SCALE, ART_SCALE);
  }
  reg(scene, outKey, c);
}

function buildCarrotPlant(ready: boolean): HTMLCanvasElement {
  const b = new PixelBuffer(18, 16);
  const soilD = hexToPacked('#6e482b');
  const soilM = hexToPacked('#8f613d');
  const leafD = hexToPacked('#2b7537');
  const leafM = hexToPacked('#4db84b');
  const leafL = hexToPacked('#82e063');
  const org = hexToPacked('#f08229');
  const orgHi = hexToPacked('#ffae52');

  b.fillEllipse(9, 13, 6.2, 2.2, soilD);
  b.fillEllipse(9, 12.4, 4.6, 1.4, soilM);

  if (ready) {
    // 3 peeking orange carrot crowns + feathery tops
    const xs = [6, 9, 12];
    for (const x of xs) {
      b.fillRect(x - 1, 10, 2, 3, org);
      b.set(x - 1, 10, orgHi);
      b.set(x, 9, leafD);
      b.set(x - 1, 8, leafM);
      b.set(x + 1, 8, leafM);
      b.set(x, 7, leafL);
      b.set(x - 2, 6, leafL);
      b.set(x + 1, 6, leafM);
    }
  } else {
    // Small regrowing green shoots
    b.set(7, 11, leafD);
    b.set(7, 10, leafM);
    b.set(11, 11, leafD);
    b.set(11, 10, leafL);
  }
  b.addOutline(hexToPacked('#241810'));
  return b.toCanvas(ART_SCALE);
}

function buildPotatoPlant(ready: boolean): HTMLCanvasElement {
  const b = new PixelBuffer(18, 16);
  const soilD = hexToPacked('#664329');
  const soilM = hexToPacked('#875b39');
  const potM = hexToPacked('#cfa363');
  const potL = hexToPacked('#ebd08d');
  const leafD = hexToPacked('#2f7036');
  const leafM = hexToPacked('#57ab48');
  const leafL = hexToPacked('#8cd466');

  b.fillEllipse(9, 13, 6.4, 2.4, soilD);
  b.fillEllipse(8.5, 12.2, 4.8, 1.6, soilM);

  if (ready) {
    // Golden tubers peeking out of leafy potato mound
    b.fillEllipse(6.5, 12, 1.8, 1.3, potM);
    b.set(6, 11, potL);
    b.fillEllipse(11.5, 12.2, 1.8, 1.3, potM);
    b.set(11, 11, potL);
    b.fillEllipse(9, 8.5, 4.6, 2.8, leafM);
    b.fillEllipse(8, 7.4, 2.8, 1.6, leafL);
    b.fillRect(6, 10, 6, 1, leafD);
    // Tiny pale potato blossom
    b.setHex(10, 6, '#fff6e0');
    b.setHex(7, 8, '#f7e58b');
  } else {
    b.set(8, 11, leafD);
    b.set(9, 10, leafM);
  }
  b.addOutline(hexToPacked('#241810'));
  return b.toCanvas(ART_SCALE);
}

/** Tropical Banana Tree with thick ringed pseudostem, broad arching leaves, and optional hanging banana bunch */
function buildBananaTree(ready: boolean): HTMLCanvasElement {
  const w = 44;
  const h = 56;
  const b = new PixelBuffer(w, h);
  const cx = 22;
  const gy = 51;

  const stemOut = hexToPacked('#242b16');
  const stemD = hexToPacked('#5b6932');
  const stemM = hexToPacked('#829147');
  const stemL = hexToPacked('#a8b861');
  const leafOut = hexToPacked('#13331b');
  const leafD = hexToPacked('#246e36');
  const leafM = hexToPacked('#46ad45');
  const leafL = hexToPacked('#7cdb58');
  const leafHi = hexToPacked('#adf274');

  // Thick banded herbaceous banana trunk
  b.drawTaperedBranch(cx, gy, cx, gy - 23, 3.6, 2.3, stemD, stemM, stemL);
  b.drawTaperedBranch(cx - 2, gy - 2, cx - 5, gy + 1, 1.4, 0.6, stemD, stemM, stemL);
  b.drawTaperedBranch(cx + 2, gy - 2, cx + 5, gy + 1, 1.4, 0.6, stemD, stemM, stemL);

  const crownY = gy - 23;
  // 5 broad arching banana fronds radiating outward
  const fronds: Array<{ ex: number; ey: number; midY: number; wid: number }> = [
    { ex: cx - 17, ey: crownY - 2, midY: crownY - 12, wid: 3.4 },
    { ex: cx + 17, ey: crownY - 1, midY: crownY - 11, wid: 3.4 },
    { ex: cx - 14, ey: crownY - 13, midY: crownY - 18, wid: 3.1 },
    { ex: cx + 13, ey: crownY - 12, midY: crownY - 17, wid: 3.1 },
    { ex: cx, ey: crownY - 21, midY: crownY - 18, wid: 3.0 },
  ];

  for (const f of fronds) {
    const steps = 16;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const fx = cx + (f.ex - cx) * t;
      const arch = Math.sin(t * Math.PI) * 5.5;
      const fy = crownY + (f.ey - crownY) * t - arch;
      const r = f.wid * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.85 + 0.25);
      const col = t < 0.3 ? leafD : t < 0.72 ? leafM : leafL;
      b.fillEllipse(fx, fy, Math.max(1.2, r), Math.max(1.0, r * 0.7), col);
      if (t > 0.25 && t < 0.75) {
        b.set(Math.round(fx), Math.round(fy - 1), leafHi);
      }
      // Central leaf vein rib
      b.set(Math.round(fx), Math.round(fy), leafD);
    }
  }

  if (ready) {
    // Hanging cluster of bright yellow bananas tucked right below the crown
    const banOut = hexToPacked('#3b280d');
    const banD = hexToPacked('#c78f1c');
    const banM = hexToPacked('#f2c844');
    const banL = hexToPacked('#ffea85');
    b.drawTaperedBranch(cx + 2, crownY + 1, cx + 3, crownY + 9, 1.0, 0.6, stemD, stemM, stemL);
    const fingers: Array<[number, number]> = [
      [cx + 1, crownY + 4],
      [cx + 4, crownY + 4],
      [cx, crownY + 7],
      [cx + 3, crownY + 7],
      [cx + 5, crownY + 6],
    ];
    for (const [bx, by] of fingers) {
      b.fillEllipse(bx, by, 1.6, 2.5, banM);
      b.set(bx - 1, by - 1, banL);
      b.set(bx + 1, by + 1, banD);
      b.set(bx, by + 2, banOut);
    }
  }

  b.addOutline(leafOut);
  // Darken stem base edge
  for (let y = gy - 12; y <= gy + 2; y++) {
    if (b.get(cx - 4, y) === leafOut) b.set(cx - 4, y, stemOut);
    if (b.get(cx + 4, y) === leafOut) b.set(cx + 4, y, stemOut);
  }
  return b.toCanvas(ART_SCALE);
}

/** Graceful curved coastal Coconut Palm with ringed trunk, palm fronds, and optional coconuts */
function buildCoconutPalm(ready: boolean): HTMLCanvasElement {
  const w = 48;
  const h = 64;
  const b = new PixelBuffer(w, h);
  const cx = 21;
  const gy = 59;

  const barkOut = hexToPacked('#2b180e');
  const barkD = hexToPacked('#6b462d');
  const barkM = hexToPacked('#946542');
  const barkL = hexToPacked('#ba875c');
  const frondOut = hexToPacked('#133322');
  const frondD = hexToPacked('#266b3a');
  const frondM = hexToPacked('#46ab4a');
  const frondL = hexToPacked('#78d95b');

  // Curved slender ringed coconut palm trunk
  const crownX = cx + 6;
  const crownY = 17;
  const segs = 26;
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const curveX = cx + Math.sin(t * Math.PI * 0.65) * 6.5;
    const py = gy - t * (gy - crownY);
    const r = 3.0 - t * 1.3;
    const isRing = (s % 3) === 0;
    for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      const ix = Math.round(curveX + dx);
      const iy = Math.round(py);
      b.set(ix, iy, isRing ? barkD : dx < 0 ? barkL : dx > r * 0.4 ? barkD : barkM);
    }
  }
  b.drawTaperedBranch(cx - 1, gy - 1, cx - 5, gy + 1, 1.3, 0.6, barkD, barkM, barkL);
  b.drawTaperedBranch(cx + 2, gy - 1, cx + 6, gy + 1, 1.3, 0.6, barkD, barkM, barkL);

  // Radiating feathery palm fronds arching gracefully down at tips
  const palms: Array<[number, number, number]> = [
    [-16, -2, 6],
    [16, -1, 6],
    [-14, -10, 5],
    [14, -9, 5],
    [-6, -13, 4],
    [7, -12, 4],
  ];
  for (const [ox, oy, sag] of palms) {
    const steps = 16;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const fx = crownX + ox * t;
      const fy = crownY + oy * t + t * t * sag;
      const wLeaf = (1 - Math.abs(t - 0.45) * 1.2) * 2.4;
      b.fillEllipse(fx, fy, Math.max(0.8, wLeaf), Math.max(0.8, wLeaf * 0.8), t < 0.35 ? frondD : t < 0.7 ? frondM : frondL);
      // Hanging palm leaflet tips
      if (s > 4 && (s & 1) === 0) {
        b.set(Math.round(fx), Math.round(fy + 2), frondD);
        b.set(Math.round(fx), Math.round(fy + 3), frondM);
      }
    }
  }

  if (ready) {
    // Cluster of 3 rich brown coconuts tucked right underneath frond base
    const cocoD = hexToPacked('#4f2e18');
    const cocoM = hexToPacked('#784a2a');
    const cocoL = hexToPacked('#a36c43');
    const spots: Array<[number, number]> = [
      [crownX - 3, crownY + 2],
      [crownX + 2, crownY + 2],
      [crownX, crownY + 5],
    ];
    for (const [kx, ky] of spots) {
      b.fillEllipse(kx, ky, 2.2, 2.1, cocoM);
      b.set(kx - 1, ky - 1, cocoL);
      b.set(kx + 1, ky + 1, cocoD);
    }
  }

  b.addOutline(frondOut);
  for (let y = crownY + 7; y <= gy + 2; y++) {
    for (let x = cx - 8; x <= cx + 10; x++) {
      if (b.get(x, y) === frondOut) b.set(x, y, barkOut);
    }
  }
  return b.toCanvas(ART_SCALE);
}

function buildTomatoPlant(ready: boolean): HTMLCanvasElement {
  const b = new PixelBuffer(18, 18);
  const soilD = hexToPacked('#664329');
  const leafD = hexToPacked('#276b33');
  const leafM = hexToPacked('#47a844');
  const leafL = hexToPacked('#79d45c');
  const tomR = hexToPacked('#de362b');
  const tomHi = hexToPacked('#ff998a');

  b.fillEllipse(9, 15, 5.8, 2.0, soilD);
  b.fillRect(8, 7, 2, 7, leafD);
  if (ready) {
    b.fillEllipse(6, 10, 3.6, 3.2, leafM);
    b.fillEllipse(12, 10, 3.6, 3.2, leafM);
    b.fillEllipse(9, 6.5, 4.2, 3.2, leafL);
    const fruit: Array<[number, number]> = [[6, 11], [11, 10], [8, 7]];
    for (const [fx, fy] of fruit) {
      b.fillEllipse(fx, fy, 1.8, 1.6, tomR);
      b.set(fx - 1, fy - 1, tomHi);
    }
  } else {
    b.fillEllipse(9, 11, 3.2, 2.2, leafM);
    b.set(8, 9, leafL);
  }
  b.addOutline(hexToPacked('#1a2b17'));
  return b.toCanvas(ART_SCALE);
}

function buildCabbagePlant(ready: boolean): HTMLCanvasElement {
  const b = new PixelBuffer(18, 16);
  const soilD = hexToPacked('#664329');
  const leafD = hexToPacked('#2b6e35');
  const leafM = hexToPacked('#58b84e');
  const leafL = hexToPacked('#94e36d');
  const core = hexToPacked('#c8f59d');

  b.fillEllipse(9, 13, 6.2, 2.1, soilD);
  if (ready) {
    b.fillEllipse(5, 11, 3.0, 2.2, leafD);
    b.fillEllipse(13, 11, 3.0, 2.2, leafD);
    b.fillEllipse(9, 9.5, 4.6, 4.0, leafM);
    b.fillEllipse(8.2, 8.6, 3.0, 2.6, leafL);
    b.set(7, 7, core);
    b.set(8, 7, core);
  } else {
    b.fillEllipse(9, 11.5, 2.6, 1.6, leafD);
    b.set(8, 10, leafM);
    b.set(10, 10, leafL);
  }
  b.addOutline(hexToPacked('#172e19'));
  return b.toCanvas(ART_SCALE);
}

function buildCornPlant(ready: boolean): HTMLCanvasElement {
  const b = new PixelBuffer(18, 24);
  const soilD = hexToPacked('#664329');
  const stalkD = hexToPacked('#2b7333');
  const stalkM = hexToPacked('#4eb549');
  const stalkL = hexToPacked('#82de63');
  const cornM = hexToPacked('#f2c844');
  const cornL = hexToPacked('#ffea85');

  b.fillEllipse(9, 21, 5.4, 2.0, soilD);
  if (ready) {
    b.fillRect(6, 7, 2, 14, stalkD);
    b.fillRect(10, 5, 2, 16, stalkM);
    // Arching maize blades
    b.drawTaperedBranch(6, 15, 2, 12, 1.1, 0.5, stalkD, stalkM, stalkL);
    b.drawTaperedBranch(11, 14, 15, 11, 1.1, 0.5, stalkD, stalkM, stalkL);
    b.drawTaperedBranch(10, 9, 5, 7, 1.0, 0.5, stalkD, stalkM, stalkL);
    // Golden corn cobs
    b.fillEllipse(5, 12, 1.6, 2.4, cornM);
    b.set(5, 11, cornL);
    b.fillEllipse(12.5, 10, 1.6, 2.6, cornM);
    b.set(12, 9, cornL);
    // Top tassels
    b.setHex(10, 3, '#e3bd5c');
    b.setHex(11, 4, '#e3bd5c');
    b.setHex(6, 5, '#e3bd5c');
  } else {
    b.fillRect(6, 16, 2, 5, stalkD);
    b.fillRect(10, 15, 2, 6, stalkM);
    b.set(5, 15, stalkL);
    b.set(12, 14, stalkL);
  }
  b.addOutline(hexToPacked('#1a2b16'));
  return b.toCanvas(ART_SCALE);
}

function buildOnionPlant(ready: boolean): HTMLCanvasElement {
  const b = new PixelBuffer(18, 18);
  const soilD = hexToPacked('#664329');
  const soilM = hexToPacked('#875b39');
  const bulbM = hexToPacked('#a85985');
  const bulbL = hexToPacked('#d482b0');
  const shootM = hexToPacked('#53b84b');
  const shootL = hexToPacked('#8de66d');

  b.fillEllipse(9, 15, 6.0, 2.1, soilD);
  b.fillEllipse(8.8, 14.3, 4.4, 1.4, soilM);
  if (ready) {
    // 2 plump rose-purple onion bulbs peeking out of earth + tall green shoots
    const bulbs: Array<[number, number]> = [[6, 13], [11.5, 13.2]];
    for (const [bx, by] of bulbs) {
      b.fillRect(Math.round(bx), 5, 1, 7, shootM);
      b.fillRect(Math.round(bx) + 1, 6, 1, 6, shootL);
      b.fillEllipse(bx, by, 2.3, 2.0, bulbM);
      b.set(Math.round(bx - 1), Math.round(by - 1), bulbL);
    }
  } else {
    b.fillRect(7, 11, 1, 3, shootM);
    b.fillRect(11, 11, 1, 3, shootL);
  }
  b.addOutline(hexToPacked('#24151e'));
  return b.toCanvas(ART_SCALE);
}

/**
 * Animated waterfall cascade strip aligned with the 2:1 isometric cliff edge.
 */
function buildWaterfallFrame(side: 'left' | 'right', frame: number): HTMLCanvasElement {
  const b = new PixelBuffer(16, 16);
  const deep = packRgba(44, 152, 209, 232);
  const mid = packRgba(92, 203, 230, 240);
  const bright = packRgba(178, 240, 252, 248);
  const foam = packRgba(242, 251, 255, 255);

  for (let i = 2; i <= 13; i++) {
    const lipY = side === 'left' ? Math.floor((i - 2) * 0.5) : Math.floor((13 - i) * 0.5);
    const height = 8;
    for (let d = 0; d < height; d++) {
      const py = lipY + d;
      if (py < 0 || py >= 16) continue;
      // Scrolling downward pixel flow phase
      const phase = (d - frame * 2 + 16) & 3;
      let col = mid;
      if (d === 0) col = foam;
      else if (d >= height - 2) col = ((i + frame) & 1) === 0 ? foam : bright;
      else if (i === 2 || i === 13) col = deep;
      else if (phase === 0 && (i & 1) === 0) col = foam;
      else if (phase === 1) col = bright;
      else if (phase === 3) col = deep;
      b.set(i, py, col);
    }
  }
  return b.toCanvas(ART_SCALE);
}

function buildMushroomCluster(): HTMLCanvasElement {
  const b = new PixelBuffer(16, 14);
  const stem = hexToPacked('#f0e5d1');
  const stemS = hexToPacked('#c4b497');
  const cap = hexToPacked('#cf463a');
  const capD = hexToPacked('#9e2c25');
  const dot = hexToPacked('#fff6e8');

  // Larger mushroom
  b.fillRect(5, 8, 3, 4, stem);
  b.set(7, 9, stemS);
  b.fillEllipse(6.5, 6.8, 3.8, 2.5, cap);
  b.fillRect(4, 8, 5, 1, capD);
  b.set(5, 6, dot);
  b.set(8, 6, dot);
  // Smaller companion mushroom
  b.fillRect(10, 10, 2, 3, stem);
  b.fillEllipse(11, 9, 2.6, 1.8, cap);
  b.set(10, 8, dot);
  b.addOutline(hexToPacked('#2b1512'));
  return b.toCanvas(ART_SCALE);
}

function buildGroundBranch(): HTMLCanvasElement {
  const b = new PixelBuffer(18, 12);
  const d = hexToPacked('#4f2e1d');
  const m = hexToPacked('#825132');
  const l = hexToPacked('#ad7149');
  b.drawTaperedBranch(3, 9, 14, 4, 1.2, 0.7, d, m, l);
  b.drawTaperedBranch(8, 7, 6, 3, 0.8, 0.4, d, m, l);
  b.drawTaperedBranch(11, 5, 14, 8, 0.7, 0.4, d, m, l);
  b.addOutline(hexToPacked('#26150d'));
  return b.toCanvas(ART_SCALE);
}

function buildGroundStone(): HTMLCanvasElement {
  const b = new PixelBuffer(16, 12);
  b.fillEllipse(7, 8, 3.6, 2.4, hexToPacked('#8e90a6'));
  b.fillEllipse(6, 7, 2.0, 1.3, hexToPacked('#c4c5d6'));
  b.fillEllipse(11, 9, 2.2, 1.6, hexToPacked('#73758a'));
  b.setHex(10, 8, '#abacc0');
  b.addOutline(hexToPacked('#232536'));
  return b.toCanvas(ART_SCALE);
}

function buildGroundFiber(): HTMLCanvasElement {
  const b = new PixelBuffer(16, 16);
  const d = hexToPacked('#2d7335');
  const m = hexToPacked('#53b04c');
  const l = hexToPacked('#8ee067');
  b.drawTaperedBranch(8, 13, 4, 4, 0.9, 0.4, d, m, l);
  b.drawTaperedBranch(8, 13, 7, 2, 0.9, 0.4, d, m, l);
  b.drawTaperedBranch(9, 13, 11, 3, 0.9, 0.4, d, m, l);
  b.drawTaperedBranch(9, 13, 13, 6, 0.8, 0.4, d, m, l);
  b.addOutline(hexToPacked('#17331d'));
  return b.toCanvas(ART_SCALE);
}

function buildGroundHerb(): HTMLCanvasElement {
  const b = new PixelBuffer(16, 15);
  const d = hexToPacked('#206b42');
  const m = hexToPacked('#46ba73');
  const l = hexToPacked('#7ee89c');
  b.fillEllipse(8, 10, 4.5, 2.8, d);
  b.fillEllipse(6, 8, 2.8, 2.0, m);
  b.fillEllipse(10, 8, 2.8, 2.0, m);
  b.fillEllipse(8, 6, 2.4, 2.0, l);
  b.setHex(5, 6, '#f5e16e');
  b.setHex(11, 6, '#f5e16e');
  b.setHex(8, 4, '#fff8c7');
  b.addOutline(hexToPacked('#132e20'));
  return b.toCanvas(ART_SCALE);
}

// --- PLACEABLE WORKSTATIONS ---

function buildCampfire(litFrame: number): HTMLCanvasElement {
  // litFrame: -1 = unlit, 0/1/2 = animated burning flame
  const b = new PixelBuffer(26, 26);
  const stoneD = hexToPacked('#606378');
  const stoneM = hexToPacked('#8c8fa3');
  const stoneL = hexToPacked('#babcd0');
  const woodD = hexToPacked('#4f2e1c');
  const woodM = hexToPacked('#7e4e30');
  const ash = hexToPacked('#3b3736');

  // Back stone ring
  b.fillEllipse(13, 18, 9.2, 4.4, ash);
  const stones: Array<[number, number]> = [
    [6, 17], [9, 15], [13, 14.5], [17, 15], [20, 17],
    [19, 20], [15, 21.5], [11, 21.5], [7, 20],
  ];
  for (const [sx, sy] of stones) {
    b.fillEllipse(sx, sy, 2.3, 1.7, stoneM);
    b.set(Math.round(sx - 1), Math.round(sy - 1), stoneL);
    b.set(Math.round(sx + 1), Math.round(sy + 1), stoneD);
  }
  // Crossed logs
  b.drawTaperedBranch(8, 19, 18, 15, 1.4, 1.2, woodD, woodM, hexToPacked('#a66e46'));
  b.drawTaperedBranch(8, 15, 18, 19, 1.4, 1.2, woodD, woodM, hexToPacked('#a66e46'));

  if (litFrame >= 0) {
    const fRed = hexToPacked('#e3531e');
    const fOrg = hexToPacked('#f58c24');
    const fYel = hexToPacked('#ffd247');
    const fCore = hexToPacked('#fff7b8');
    const sway = litFrame === 0 ? -1 : litFrame === 2 ? 1 : 0;
    const hBoost = litFrame === 1 ? 2 : 0;

    // Glowing embers at log base
    b.fillEllipse(13, 17.5, 4.5, 2.0, fRed);
    // Outer animated flame tongue
    b.fillEllipse(13 + sway * 0.5, 13 - hBoost * 0.4, 4.6, 5.2 + hBoost * 0.5, fRed);
    b.fillEllipse(13 + sway, 10 - hBoost * 0.5, 2.6, 3.6, fOrg);
    b.fillEllipse(13 + sway * 0.4, 14, 3.4, 3.6, fOrg);
    b.fillEllipse(13, 15, 2.3, 2.5, fYel);
    b.fillRect(12, 14, 2, 2, fCore);
    // Tiny rising spark
    b.set(11 + litFrame * 2, 5 - (litFrame & 1), fYel);
    b.set(16 - litFrame, 7, fOrg);
  }

  b.addOutline(hexToPacked('#241814'));
  return b.toCanvas(ART_SCALE);
}

function buildCraftingTable(): HTMLCanvasElement {
  const b = new PixelBuffer(28, 26);
  const legD = hexToPacked('#54321e');
  const legM = hexToPacked('#7d4c2e');
  const sideD = hexToPacked('#734529');
  const sideM = hexToPacked('#9e643c');
  const topM = hexToPacked('#cc9152');
  const topL = hexToPacked('#e8b878');
  const line = hexToPacked('#7a4b2b');

  // Four isometric legs
  b.fillRect(4, 14, 3, 7, legM);
  b.fillRect(21, 14, 3, 7, legD);
  b.fillRect(12, 18, 4, 6, legM);
  b.fillRect(14, 18, 2, 6, legD);
  // Lower shelf
  b.fillRect(7, 17, 14, 2, legD);

  // Isometric tabletop diamond (centered x=14, y=11)
  for (let dy = -6; dy <= 6; dy++) {
    const hw = Math.round((1 - Math.abs(dy) / 6.5) * 11.5);
    for (let dx = -hw; dx <= hw; dx++) {
      const px = 14 + dx;
      const py = 10 + dy;
      const grid = (Math.abs(dx + dy * 2) % 6 === 0) || (Math.abs(dx - dy * 2) % 6 === 0);
      b.set(px, py, grid ? line : dx < 0 ? topL : topM);
    }
  }
  // Table apron front-left & front-right faces
  for (let i = 0; i < 11; i++) {
    const lx = 3 + i;
    const ly = 11 + Math.floor(i * 0.55);
    b.fillRect(lx, ly, 1, 4, sideM);
    const rx = 14 + i;
    const ry = 16 - Math.floor(i * 0.55);
    b.fillRect(rx, ry, 1, 4, sideD);
  }
  // Small metal hammer & saw resting on tabletop
  b.fillRect(10, 9, 4, 1, hexToPacked('#6e4427'));
  b.fillRect(13, 8, 2, 3, hexToPacked('#aeb6c9'));
  b.fillRect(16, 10, 3, 2, hexToPacked('#cfd6e6'));

  b.addOutline(hexToPacked('#24140c'));
  return b.toCanvas(ART_SCALE);
}

function buildStorageChest(open: boolean): HTMLCanvasElement {
  const b = new PixelBuffer(26, 24);
  const woodD = hexToPacked('#633d22');
  const woodM = hexToPacked('#945e34');
  const woodL = hexToPacked('#bd8148');
  const lidL = hexToPacked('#d69c5c');
  const band = hexToPacked('#464a59');
  const bandHi = hexToPacked('#73798c');
  const gold = hexToPacked('#f2c94c');
  const goldD = hexToPacked('#b58922');
  const inside = hexToPacked('#29190f');

  // Isometric box body
  b.fillRect(5, 11, 16, 9, woodM);
  b.fillRect(5, 11, 8, 9, woodL);
  b.fillRect(14, 11, 7, 9, woodD);
  // Iron vertical reinforcement bands
  b.fillRect(7, 11, 2, 9, band);
  b.fillRect(17, 11, 2, 9, band);
  b.fillRect(5, 19, 16, 1, band);

  if (open) {
    // Dark hollow interior + lifted hinged lid behind
    b.fillRect(6, 10, 14, 3, inside);
    b.fillRect(5, 4, 16, 6, woodD);
    b.fillRect(5, 4, 16, 2, lidL);
    b.fillRect(7, 4, 2, 6, bandHi);
    b.fillRect(17, 4, 2, 6, band);
    b.fillRect(12, 12, 2, 2, gold);
  } else {
    // Rounded closed lid
    b.fillRect(4, 7, 18, 5, woodL);
    b.fillRect(5, 6, 16, 2, lidL);
    b.fillRect(14, 7, 8, 5, woodM);
    b.fillRect(4, 11, 18, 1, band);
    b.fillRect(7, 6, 2, 6, bandHi);
    b.fillRect(17, 6, 2, 6, band);
    // Brass lock clasp
    b.fillRect(11, 10, 4, 4, gold);
    b.fillRect(11, 13, 4, 1, goldD);
    b.set(12, 11, hexToPacked('#fff2a6'));
  }

  b.addOutline(hexToPacked('#21130b'));
  return b.toCanvas(ART_SCALE);
}

function buildBed(): HTMLCanvasElement {
  const b = new PixelBuffer(34, 26);
  const woodD = hexToPacked('#52301b');
  const woodM = hexToPacked('#824f2f');
  const woodL = hexToPacked('#ad7046');
  const pillow = hexToPacked('#f5f0e4');
  const pillowS = hexToPacked('#cfc5b2');
  const blankD = hexToPacked('#6b1b27');
  const blankM = hexToPacked('#9e2b3b');
  const blankL = hexToPacked('#cc4557');
  const sheet = hexToPacked('#ebe3d2');

  // Isometric survival bed running from upper-left headboard to lower-right footboard
  // Headboard post
  b.fillRect(5, 5, 3, 12, woodL);
  b.fillRect(8, 3, 8, 7, woodM);
  b.fillRect(8, 3, 8, 2, woodL);
  b.fillRect(15, 2, 3, 9, woodD);

  // Mattress & blanket angled in 2:1 iso
  for (let s = 0; s < 16; s++) {
    const mx = 7 + s;
    const my = 11 + Math.floor(s * 0.45);
    // Wood side rail
    b.fillRect(mx, my + 5, 1, 3, woodM);
    b.fillRect(mx + 6, my + 2, 1, 3, woodD);
    // Top bedding width 8px along perpendicular
    for (let w = 0; w < 9; w++) {
      const px = mx + w;
      const py = my - Math.floor(w * 0.45);
      let col = blankM;
      if (s < 4) {
        col = w < 6 ? pillow : pillowS;
      } else if (s < 6) {
        col = sheet;
      } else if (w < 3) {
        col = blankL;
      } else if (w > 6) {
        col = blankD;
      }
      b.fillRect(px, py, 1, 4, col);
    }
  }

  // Footboard rail & posts
  b.fillRect(21, 16, 3, 7, woodM);
  b.fillRect(28, 12, 3, 8, woodD);
  b.drawTaperedBranch(22, 18, 29, 14, 1.3, 1.3, woodD, woodM, woodL);

  b.addOutline(hexToPacked('#24140d'));
  return b.toCanvas(ART_SCALE);
}

function buildFurnace(litFrame: number): HTMLCanvasElement {
  // litFrame: -1 = off, 0/1 = glowing active stone kiln (inspired by V1 refs #15/#16!)
  const b = new PixelBuffer(26, 32);
  const stD = hexToPacked('#52576b');
  const stM = hexToPacked('#7e849c');
  const stL = hexToPacked('#adb3c9');
  const stHi = hexToPacked('#cfd5e8');
  const dark = hexToPacked('#1d1717');

  // Chimney stack
  b.fillRect(9, 2, 8, 8, stM);
  b.fillRect(9, 2, 3, 8, stL);
  b.fillRect(14, 2, 3, 8, stD);
  b.fillRect(8, 2, 10, 2, stHi);
  b.fillRect(10, 2, 6, 1, dark);

  // Tapered kiln shoulder
  b.fillRect(6, 10, 14, 4, stM);
  b.fillRect(6, 10, 5, 4, stL);
  b.fillRect(15, 10, 5, 4, stD);

  // Heavy furnace body
  b.fillRect(4, 14, 18, 14, stM);
  b.fillRect(4, 14, 6, 14, stL);
  b.fillRect(16, 14, 6, 14, stD);
  // Subtle brick mortar lines
  b.fillRect(4, 18, 18, 1, stD);
  b.fillRect(4, 23, 18, 1, stD);
  b.fillRect(10, 14, 1, 4, stD);
  b.fillRect(16, 19, 1, 4, stD);

  // Arched firebox opening
  b.fillRect(8, 20, 10, 8, dark);
  b.fillRect(9, 19, 8, 1, dark);
  b.fillRect(7, 27, 12, 2, stD); // stone hearth lip

  if (litFrame >= 0) {
    const fR = hexToPacked('#e3511b');
    const fO = hexToPacked('#f59124');
    const fY = hexToPacked('#ffe066');
    const shift = litFrame === 1 ? 1 : 0;
    b.fillRect(9, 22, 8, 5, fR);
    b.fillRect(10, 23 - shift, 6, 4 + shift, fO);
    b.fillRect(11 + shift, 24, 3, 3, fY);
    // Subtle warm smoke wisp above chimney
    b.set(12 + shift, 1, packRgba(210, 218, 226, 190));
  }

  b.addOutline(hexToPacked('#1d202b'));
  return b.toCanvas(ART_SCALE);
}

function buildDroppedBundle(): HTMLCanvasElement {
  const b = new PixelBuffer(14, 14);
  b.fillEllipse(7, 8.5, 4.2, 3.6, hexToPacked('#b5854c'));
  b.fillEllipse(6, 7.6, 2.2, 1.8, hexToPacked('#dbb072'));
  b.fillRect(5, 4, 4, 2, hexToPacked('#8c6135'));
  b.fillRect(5, 5, 4, 1, hexToPacked('#e6be53'));
  b.addOutline(hexToPacked('#26170d'));
  return b.toCanvas(ART_SCALE);
}

// --- FOOTPRINTS, PARTICLES & RETICLE ---

function buildFootprint(r: number, g: number, b: number, a: number): HTMLCanvasElement {
  const buf = new PixelBuffer(8, 5);
  const c = packRgba(r, g, b, a);
  const c2 = packRgba(r, g, b, Math.round(a * 0.55));
  buf.fillRect(1, 1, 2, 2, c);
  buf.fillRect(5, 2, 2, 2, c);
  buf.set(3, 1, c2);
  buf.set(4, 2, c2);
  return buf.toCanvas(ART_SCALE);
}

function buildTargetReticle(): HTMLCanvasElement {
  const buf = new PixelBuffer(36, 20);
  const gold = hexToPacked('#ffe885');
  const dark = hexToPacked('#241a0d');
  // 4 isometric corner bracket ticks around a 32x16 diamond
  const pts: Array<[number, number]> = [
    // Top
    [17, 1], [18, 1], [15, 2], [16, 2], [19, 2], [20, 2],
    // Bottom
    [17, 18], [18, 18], [15, 17], [16, 17], [19, 17], [20, 17],
    // Left
    [1, 9], [1, 10], [2, 8], [3, 8], [2, 11], [3, 11],
    // Right
    [34, 9], [34, 10], [33, 8], [32, 8], [33, 11], [32, 11],
  ];
  for (const [x, y] of pts) {
    buf.set(x, y, gold);
  }
  buf.addOutline(dark);
  return buf.toCanvas(ART_SCALE);
}

function buildWaterRing(): HTMLCanvasElement {
  const buf = new PixelBuffer(18, 10);
  const foam = packRgba(232, 249, 255, 210);
  const cx = 9;
  const cy = 5;
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 18; x++) {
      const dx = (x + 0.5 - cx) / 7.5;
      const dy = (y + 0.5 - cy) / 3.8;
      const d = dx * dx + dy * dy;
      if (d >= 0.62 && d <= 1.0) buf.set(x, y, foam);
    }
  }
  return buf.toCanvas(ART_SCALE);
}

function buildPixelDot(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 4;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 4, 4);
  return c;
}

function buildWarmGlow(): HTMLCanvasElement {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 6, 128, 128, 128);
  g.addColorStop(0, 'rgba(255, 198, 108, 0.72)');
  g.addColorStop(0.35, 'rgba(255, 145, 58, 0.36)');
  g.addColorStop(0.7, 'rgba(235, 98, 32, 0.12)');
  g.addColorStop(1, 'rgba(235, 98, 32, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function buildCactus(variant: number): HTMLCanvasElement {
  const b = new PixelBuffer(22, 32);
  const out = hexToPacked('#1a3017');
  const dark = hexToPacked('#2d6b34');
  const mid = hexToPacked('#4aa346');
  const light = hexToPacked('#74cf59');
  const spine = hexToPacked('#ede5c2');

  const baseY = 29;
  const topY = variant === 2 ? 10 : 6;
  // Main ribbed saguaro column
  b.fillRect(9, topY, 4, baseY - topY, mid);
  b.fillRect(9, topY + 1, 1, baseY - topY - 1, light);
  b.fillRect(12, topY + 1, 1, baseY - topY - 1, dark);
  b.set(10, topY - 1, light);
  b.set(11, topY - 1, mid);

  if (variant === 0 || variant === 1) {
    // Left arm
    b.fillRect(5, 13, 4, 3, mid);
    b.fillRect(5, 9, 3, 6, mid);
    b.fillRect(5, 9, 1, 6, light);
    b.set(6, 8, light);
  }
  if (variant === 0 || variant === 2) {
    // Right arm
    b.fillRect(13, 16, 4, 3, dark);
    b.fillRect(14, 11, 3, 7, mid);
    b.fillRect(16, 11, 1, 7, dark);
    b.set(15, 10, light);
  }
  // Spines & optional desert bloom
  for (let y = topY + 2; y < baseY - 2; y += 4) {
    b.set(8, y, spine);
    b.set(13, y + 1, spine);
  }
  if (variant === 1) {
    b.setHex(10, topY - 2, '#f26d5b');
    b.setHex(11, topY - 2, '#ffd15c');
  }
  b.addOutline(out);
  return b.toCanvas(ART_SCALE);
}

function buildCattail(variant: number): HTMLCanvasElement {
  const b = new PixelBuffer(16, 22);
  const out = hexToPacked('#182917');
  const stemD = hexToPacked('#3b6e34');
  const stemL = hexToPacked('#6eb04d');
  const headD = hexToPacked('#4f2e1b');
  const headL = hexToPacked('#784a2d');

  const stalks = variant === 0 ? [5, 8, 11] : [6, 10];
  for (let i = 0; i < stalks.length; i++) {
    const x = stalks[i];
    const hTop = 5 + (i % 2) * 3;
    b.fillRect(x, hTop, 1, 19 - hTop, stemD);
    b.fillRect(x, hTop + 1, 2, 4, headD);
    b.set(x, hTop + 2, headL);
    b.drawTaperedBranch(x, 18, x + (i === 0 ? -3 : 3), 11, 0.9, 0.4, stemD, stemD, stemL);
  }
  b.addOutline(out);
  return b.toCanvas(ART_SCALE);
}

function buildIceSpire(variant: number): HTMLCanvasElement {
  const b = new PixelBuffer(22, 24);
  const out = hexToPacked('#2c4b66');
  const deep = hexToPacked('#66a5cf');
  const mid = hexToRgb('#9bd1ed');
  const midPacked = packRgba(mid[0], mid[1], mid[2]);
  const light = hexToPacked('#d2f0fc');
  const hi = hexToPacked('#ffffff');

  const drawShard = (cx: number, botY: number, topY: number, halfW: number) => {
    for (let y = topY; y <= botY; y++) {
      const t = (y - topY) / Math.max(1, botY - topY);
      const span = Math.max(0.7, t * halfW);
      for (let x = Math.floor(cx - span); x <= Math.ceil(cx + span); x++) {
        const nx = (x - cx) / Math.max(1, span);
        const col = nx < -0.3 ? (y < topY + 5 ? hi : light) : nx > 0.25 ? deep : midPacked;
        b.set(x, y, col);
      }
    }
  };
  drawShard(11, 21, variant === 0 ? 4 : 6, 4.4);
  drawShard(6, 21, 11, 2.6);
  drawShard(16, 21, 12, 2.6);
  b.addOutline(out);
  return b.toCanvas(ART_SCALE);
}

function buildStoneCairn(): HTMLCanvasElement {
  const b = new PixelBuffer(20, 24);
  const out = hexToPacked('#242530');
  const dark = hexToPacked('#5c5e70');
  const mid = hexToPacked('#8a8c9e');
  const light = hexToPacked('#b8bad0');
  const hi = hexToPacked('#e3e5f2');

  const tiers: Array<[number, number, number]> = [
    [19, 6.2, 2.6],
    [15, 4.8, 2.2],
    [11.5, 3.6, 1.9],
    [8.2, 2.5, 1.6],
    [5.4, 1.6, 1.3],
  ];
  for (const [y, rx, ry] of tiers) {
    b.fillEllipse(10, y, rx, ry, mid);
    b.fillEllipse(9, y - 0.5, rx * 0.55, ry * 0.5, light);
    b.fillEllipse(11.5, y + 0.6, rx * 0.45, ry * 0.4, dark);
  }
  b.set(9, 4, hi);
  b.addOutline(out);
  return b.toCanvas(ART_SCALE);
}

function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/**
 * Register all V2 & V3 resource nodes, apple trees, coal rocks, cacti, cattails, ice spires,
 * cairns, workstations, footprints, particles, and animations.
 */
export function registerV2WorldTextures(scene: Phaser.Scene): void {
  // Apple trees built directly from V1 normal_green silhouettes
  for (let s = 0; s < 4; s++) {
    buildAppleTreeFromBase(scene, s);
  }
  // Coal-veined rocks built directly from V1 normal rock silhouettes
  for (let v = 0; v < 3; v++) {
    buildCoalRockFromBase(scene, v);
  }

  // V3 Biome-specific props
  for (let v = 0; v < 3; v++) {
    reg(scene, `prop_cactus_${v}`, buildCactus(v));
  }
  for (let v = 0; v < 2; v++) {
    reg(scene, `prop_cattail_${v}`, buildCattail(v));
    reg(scene, `prop_ice_${v}`, buildIceSpire(v));
  }
  reg(scene, 'prop_cairn', buildStoneCairn());

  // Tropical Banana & Coconut Palm trees
  reg(scene, 'tree_banana_ready', buildBananaTree(true));
  reg(scene, 'tree_banana_empty', buildBananaTree(false));
  reg(scene, 'tree_coconut_ready', buildCoconutPalm(true));
  reg(scene, 'tree_coconut_empty', buildCoconutPalm(false));

  reg(scene, 'tree_stump', buildTreeStump());
  reg(scene, 'bush_berry_empty', buildEmptyBerryBush());
  reg(scene, 'plant_carrot_ready', buildCarrotPlant(true));
  reg(scene, 'plant_carrot_empty', buildCarrotPlant(false));
  reg(scene, 'plant_potato_ready', buildPotatoPlant(true));
  reg(scene, 'plant_potato_empty', buildPotatoPlant(false));
  reg(scene, 'plant_tomato_ready', buildTomatoPlant(true));
  reg(scene, 'plant_tomato_empty', buildTomatoPlant(false));
  reg(scene, 'plant_cabbage_ready', buildCabbagePlant(true));
  reg(scene, 'plant_cabbage_empty', buildCabbagePlant(false));
  reg(scene, 'plant_corn_ready', buildCornPlant(true));
  reg(scene, 'plant_corn_empty', buildCornPlant(false));
  reg(scene, 'plant_onion_ready', buildOnionPlant(true));
  reg(scene, 'plant_onion_empty', buildOnionPlant(false));
  reg(scene, 'plant_mushroom_ready', buildMushroomCluster());
  reg(scene, 'ground_branch', buildGroundBranch());
  reg(scene, 'ground_stone', buildGroundStone());
  reg(scene, 'ground_fiber', buildGroundFiber());
  reg(scene, 'ground_herb', buildGroundHerb());

  // Animated waterfall cascade frames
  for (let f = 0; f < 4; f++) {
    reg(scene, `waterfall_l_${f}`, buildWaterfallFrame('left', f));
    reg(scene, `waterfall_r_${f}`, buildWaterfallFrame('right', f));
  }

  // Workstations
  reg(scene, 'ws_campfire_off', buildCampfire(-1));
  reg(scene, 'ws_campfire_on_0', buildCampfire(0));
  reg(scene, 'ws_campfire_on_1', buildCampfire(1));
  reg(scene, 'ws_campfire_on_2', buildCampfire(2));
  reg(scene, 'ws_crafting_table', buildCraftingTable());
  reg(scene, 'ws_storage_chest_closed', buildStorageChest(false));
  reg(scene, 'ws_storage_chest_open', buildStorageChest(true));
  reg(scene, 'ws_bed', buildBed());
  reg(scene, 'ws_furnace_off', buildFurnace(-1));
  reg(scene, 'ws_furnace_on_0', buildFurnace(0));
  reg(scene, 'ws_furnace_on_1', buildFurnace(1));
  reg(scene, 'dropped_bundle', buildDroppedBundle());

  // Item-specific pixel-art ground drop textures
  for (const item of getAllItems()) {
    reg(scene, `drop_${item.id}`, buildItemIconCanvas(item.id));
  }

  // Footprints & pooled effects
  reg(scene, 'fp_grass', buildFootprint(32, 86, 38, 95));
  reg(scene, 'fp_sand', buildFootprint(138, 98, 44, 155));
  reg(scene, 'fp_snow', buildFootprint(102, 134, 174, 185));
  reg(scene, 'fp_stone', buildFootprint(76, 76, 82, 110));
  reg(scene, 'fp_mud', buildFootprint(58, 45, 32, 165));
  reg(scene, 'fp_ice', buildFootprint(168, 214, 238, 160));
  reg(scene, 'fp_ash', buildFootprint(42, 34, 34, 155));
  reg(scene, 'fx_ring', buildWaterRing());
  reg(scene, 'fx_dot', buildPixelDot());
  reg(scene, 'target_reticle', buildTargetReticle());

  if (!scene.textures.exists('warm_glow')) {
    scene.textures.addCanvas('warm_glow', buildWarmGlow());
  }

  // Workstation flame & waterfall animations
  if (!scene.anims.exists('campfire_burn')) {
    scene.anims.create({
      key: 'campfire_burn',
      frames: [
        { key: 'ws_campfire_on_0' },
        { key: 'ws_campfire_on_1' },
        { key: 'ws_campfire_on_2' },
      ],
      frameRate: 6.5,
      repeat: -1,
    });
  }
  if (!scene.anims.exists('furnace_burn')) {
    scene.anims.create({
      key: 'furnace_burn',
      frames: [{ key: 'ws_furnace_on_0' }, { key: 'ws_furnace_on_1' }],
      frameRate: 4.5,
      repeat: -1,
    });
  }
  if (!scene.anims.exists('waterfall_l_anim')) {
    scene.anims.create({
      key: 'waterfall_l_anim',
      frames: [
        { key: 'waterfall_l_0' },
        { key: 'waterfall_l_1' },
        { key: 'waterfall_l_2' },
        { key: 'waterfall_l_3' },
      ],
      frameRate: 9,
      repeat: -1,
    });
  }
  if (!scene.anims.exists('waterfall_r_anim')) {
    scene.anims.create({
      key: 'waterfall_r_anim',
      frames: [
        { key: 'waterfall_r_0' },
        { key: 'waterfall_r_1' },
        { key: 'waterfall_r_2' },
        { key: 'waterfall_r_3' },
      ],
      frameRate: 9,
      repeat: -1,
    });
  }
}
