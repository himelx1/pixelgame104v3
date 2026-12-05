import Phaser from 'phaser';
import { WORLD_CONFIG } from '../config/worldConfig';
import { hexToPacked, packRgba } from './palettes';
import { PixelBuffer } from './PixelCanvas';

const ART_SCALE = WORLD_CONFIG.ART_SCALE; // 2x uniform pixel density
const FRAME_W = 40; // 80px @ 2x (4 extra art-px each side for crisp axe/pickaxe swings)
const FRAME_H = 48; // 96px @ 2x (preserves exact V1 character height & anchor)

export type PlayerDir = 'down' | 'up' | 'left' | 'right';
export type HeldToolVisual = 'none' | 'axe' | 'pickaxe';

export type PlayerAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'land'
  | 'swim'
  | 'enter_water'
  | 'exit_water'
  | 'chop'
  | 'mine'
  | 'gather'
  | 'eat'
  | 'drink'
  | 'craft'
  | 'interact'
  | 'sleep';

interface AnimDef {
  state: PlayerAnimState;
  frames: number;
  frameRate: number;
  repeat: number;
}

const ANIM_DEFS: readonly AnimDef[] = [
  { state: 'idle', frames: 2, frameRate: 2.2, repeat: -1 },
  { state: 'walk', frames: 4, frameRate: 8, repeat: -1 },
  { state: 'run', frames: 4, frameRate: 12.5, repeat: -1 },
  { state: 'jump', frames: 2, frameRate: 6, repeat: 0 },
  { state: 'land', frames: 1, frameRate: 8, repeat: 0 },
  { state: 'swim', frames: 4, frameRate: 6.5, repeat: -1 },
  { state: 'enter_water', frames: 2, frameRate: 9, repeat: 0 },
  { state: 'exit_water', frames: 2, frameRate: 9, repeat: 0 },
  { state: 'chop', frames: 4, frameRate: 7.4, repeat: 0 },
  { state: 'mine', frames: 4, frameRate: 6.8, repeat: 0 },
  { state: 'gather', frames: 3, frameRate: 6.5, repeat: 0 },
  { state: 'eat', frames: 3, frameRate: 5.0, repeat: 0 },
  { state: 'drink', frames: 3, frameRate: 5.0, repeat: 0 },
  { state: 'craft', frames: 3, frameRate: 6.2, repeat: 0 },
  { state: 'interact', frames: 2, frameRate: 7.0, repeat: 0 },
  { state: 'sleep', frames: 2, frameRate: 1.4, repeat: -1 },
];

const FRAMES_PER_DIR = ANIM_DEFS.reduce((acc, a) => acc + a.frames, 0); // 45
const SHEET_COLS = 15; // 15 cols x 12 rows = 180 frames -> 1200 x 1152 px @ 2x (safe on all mobile GPUs!)

// Exact V1 character color palette — preserves identity across every single animation!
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
  // Tool & prop accents
  handleD: hexToPacked('#5c3822'),
  handleM: hexToPacked('#8f5c38'),
  handleL: hexToPacked('#b87f52'),
  bladeD: hexToPacked('#666d7e'),
  bladeM: hexToPacked('#9da5b8'),
  bladeL: hexToPacked('#e2e7f2'),
  waterFoam: hexToPacked('#e6f9ff'),
  waterRing: hexToPacked('#77d8f0'),
  waterDeep: packRgba(52, 162, 208, 210),
  foodRed: hexToPacked('#e0483e'),
  foodLeaf: hexToPacked('#63c74f'),
  flaskLeather: hexToPacked('#8f6540'),
  flaskBlue: hexToPacked('#45bee8'),
};

function drawTool(
  fb: PixelBuffer,
  kind: 'axe' | 'pickaxe' | 'hammer',
  hx: number,
  hy: number,
  angleRad: number
): void {
  const len = kind === 'hammer' ? 6.5 : 10.5;
  const tx = hx + Math.cos(angleRad) * len;
  const ty = hy + Math.sin(angleRad) * len;
  fb.drawTaperedBranch(hx, hy, tx, ty, 0.8, 0.7, P.handleD, P.handleM, P.handleL);

  const perpX = -Math.sin(angleRad);
  const perpY = Math.cos(angleRad);

  if (kind === 'axe') {
    // Crisp gleaming axe blade anchored at tip
    for (let s = -2.2; s <= 2.6; s += 0.9) {
      const bx = tx + perpX * s;
      const by = ty + perpY * s;
      fb.set(Math.round(bx), Math.round(by), s > 1 ? P.bladeL : P.bladeM);
      fb.set(
        Math.round(bx - Math.cos(angleRad) * 1.4),
        Math.round(by - Math.sin(angleRad) * 1.4),
        s > 1 ? P.bladeM : P.bladeD
      );
      fb.set(
        Math.round(bx + Math.cos(angleRad) * 0.9),
        Math.round(by + Math.sin(angleRad) * 0.9),
        P.bladeL
      );
    }
  } else if (kind === 'pickaxe') {
    // Curved double-tipped stone pickaxe head
    for (let s = -4.0; s <= 4.0; s += 0.8) {
      const curve = -(s * s) * 0.12;
      const bx = tx + perpX * s + Math.cos(angleRad) * curve;
      const by = ty + perpY * s + Math.sin(angleRad) * curve;
      fb.set(
        Math.round(bx),
        Math.round(by),
        Math.abs(s) > 2.6 ? P.bladeL : Math.abs(s) < 1.2 ? P.bladeD : P.bladeM
      );
      fb.set(Math.round(bx), Math.round(by + 1), P.bladeD);
    }
  } else {
    // Compact wooden/stone craft mallet
    fb.fillRect(Math.round(tx - 1.5), Math.round(ty - 1.5), 4, 3, P.bladeM);
    fb.set(Math.round(tx - 1), Math.round(ty - 1), P.bladeL);
  }
}

function drawCharacterFrame(
  dir: PlayerDir,
  state: PlayerAnimState,
  fi: number,
  heldTool: HeldToolVisual = 'none'
): PixelBuffer {
  const fb = new PixelBuffer(FRAME_W, FRAME_H);
  const cx = 20;
  const feetY = 43;

  // Special horizontal cozy sleep pose on bed
  if (state === 'sleep') {
    const breath = fi === 1 ? -1 : 0;
    // Curled body facing viewer right/left depending on dir
    fb.fillRect(cx - 8, feetY - 12 + breath, 15, 7, P.cloakM);
    fb.fillRect(cx - 7, feetY - 12 + breath, 12, 2, P.cloakL);
    fb.fillRect(cx - 8, feetY - 7 + breath, 15, 2, P.cloakD);
    // Boots tucked at end
    fb.fillRect(cx + 6, feetY - 10, 3, 4, P.boot);
    // Resting head with closed eyes
    const hx = cx - 9;
    const hy = feetY - 10;
    fb.fillEllipse(hx, hy, 5.4, 5.0, P.skin);
    fb.fillEllipse(hx - 1.5, hy - 2.2, 5.2, 3.6, P.hairM);
    fb.fillEllipse(hx - 2.2, hy - 3.4, 3.0, 1.8, P.hairL);
    // Closed peaceful eye line + blush
    fb.fillRect(hx + 1, hy + 1, 2, 1, P.eye);
    fb.set(hx + 2, hy + 2, P.blush);
    fb.addOutline(P.out);
    return fb;
  }

  // Compute posture offsets from animation state & frame index
  let bobY = 0;
  let leanX = 0;
  let stride = 0;
  let crouch = 0;
  let capeBillow = 0;
  const isSwimming = state === 'swim';
  const isWaterTrans = state === 'enter_water' || state === 'exit_water';
  const flip = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;

  if (state === 'idle') {
    bobY = fi === 1 ? 1 : 0;
  } else if (state === 'walk') {
    bobY = fi === 1 || fi === 3 ? -1 : 0;
    stride = fi === 0 ? -1 : fi === 2 ? 1 : 0;
  } else if (state === 'run') {
    bobY = fi === 1 || fi === 3 ? -2 : 1;
    stride = fi === 0 ? -2 : fi === 2 ? 2 : 0;
    leanX = flip * 1;
    capeBillow = 2 + (fi & 1);
  } else if (state === 'jump') {
    bobY = fi === 0 ? 1 : -2;
    crouch = fi === 0 ? 2 : 0;
    capeBillow = fi === 1 ? 3 : 1;
    stride = fi === 1 ? 1 : 0;
  } else if (state === 'land') {
    bobY = 2;
    crouch = 2;
    capeBillow = 1;
  } else if (state === 'swim') {
    bobY = fi === 1 || fi === 3 ? -1 : 0;
    stride = fi === 0 ? -1 : fi === 2 ? 1 : 0;
  } else if (state === 'enter_water') {
    bobY = fi === 0 ? 1 : 4;
  } else if (state === 'exit_water') {
    bobY = fi === 0 ? 3 : -1;
  } else if (state === 'gather') {
    crouch = fi === 1 ? 4 : 2;
    bobY = crouch;
    leanX = flip * (fi === 1 ? 2 : 1);
  } else if (state === 'chop' || state === 'mine') {
    bobY = fi === 1 ? -1 : fi === 2 ? 1 : 0;
    leanX = flip * (fi === 0 || fi === 1 ? -1 : fi === 2 ? 2 : 1);
    capeBillow = fi === 2 ? 2 : 0;
  } else if (state === 'eat' || state === 'drink') {
    bobY = fi === 1 ? -1 : 0;
  } else if (state === 'craft') {
    bobY = fi === 1 ? 1 : 0;
    leanX = flip;
  } else if (state === 'interact') {
    leanX = flip * (fi === 1 ? 1 : 0);
  }

  const bodyX = cx + leanX;
  const bodyTop = (isSwimming ? feetY - 12 : feetY - 17) + bobY;

  // --- 1. Tool drawn BEHIND character when facing UP, or swinging UP ---
  const isCarryState =
    state === 'idle' ||
    state === 'walk' ||
    state === 'run' ||
    state === 'jump' ||
    state === 'land' ||
    state === 'gather' ||
    state === 'interact';

  const drawActiveOrHeldTool = (behind: boolean) => {
    const isUp = dir === 'up';
    if (behind !== isUp) return;

    if (state === 'chop' || state === 'mine') {
      const kind = state === 'chop' ? 'axe' : 'pickaxe';
      // 4 crisp keyframes: windup -> overhead -> strike -> follow-through
      let ang = -Math.PI * 0.5;
      let hx = bodyX;
      let hy = bodyTop + 4;

      if (dir === 'right') {
        const angles = [-2.2, -1.45, 0.28, 0.65];
        ang = angles[fi];
        hx = bodyX + (fi === 2 ? 4 : 2);
        hy = bodyTop + (fi === 1 ? 1 : 4);
      } else if (dir === 'left') {
        const angles = [-0.94, -1.69, Math.PI - 0.28, Math.PI - 0.65];
        ang = angles[fi];
        hx = bodyX - (fi === 2 ? 4 : 2);
        hy = bodyTop + (fi === 1 ? 1 : 4);
      } else if (dir === 'down') {
        const angles = [-2.1, -1.25, 0.95, 1.35];
        ang = angles[fi];
        hx = bodyX + 4;
        hy = bodyTop + (fi === 1 ? 2 : 6);
      } else {
        // up
        const angles = [-0.6, -1.55, -2.25, -2.5];
        ang = angles[fi];
        hx = bodyX + 4;
        hy = bodyTop + 2;
      }
      drawTool(fb, kind, hx, hy, ang);
    } else if (state === 'craft' && !isUp) {
      const ang = dir === 'left' ? (fi === 1 ? 2.4 : -2.2) : (fi === 1 ? 0.6 : -0.9);
      drawTool(fb, 'hammer', bodyX + (dir === 'left' ? -4 : 4), bodyTop + 5, ang);
    } else if (isCarryState && heldTool !== 'none') {
      // Visible carried axe/pickaxe aligned cleanly to character hand across all 4 directions
      const armR = stride > 0 ? 1 : stride < 0 ? -1 : 0;
      let hx = bodyX;
      let hy = bodyTop + 6;
      let ang = -Math.PI * 0.4;

      if (dir === 'down') {
        hx = bodyX + 5;
        hy = state === 'gather' ? bodyTop + 10 : state === 'interact' ? bodyTop + 6 - fi : bodyTop + 8 + armR;
        ang = state === 'run' ? -0.35 + armR * 0.14 : -0.62 + armR * 0.12;
      } else if (dir === 'up') {
        hx = bodyX + 6;
        hy = bodyTop + 7 + Math.sign(stride);
        ang = -1.22 + Math.sign(stride) * 0.12;
      } else if (dir === 'right') {
        const ax = Math.sign(stride) * (state === 'run' ? 2 : 1);
        hx = bodyX + (state === 'gather' ? 4 : state === 'interact' ? 4 + fi : ax);
        hy = state === 'gather' ? bodyTop + 10 : state === 'interact' ? bodyTop + 4 : bodyTop + 8;
        ang = state === 'run' ? -0.3 + Math.sign(stride) * 0.15 : -0.68 + Math.sign(stride) * 0.12;
      } else {
        // left
        const ax = -Math.sign(stride) * (state === 'run' ? 2 : 1);
        hx = bodyX + (state === 'gather' ? -4 : state === 'interact' ? -4 - fi : ax);
        hy = state === 'gather' ? bodyTop + 10 : state === 'interact' ? bodyTop + 4 : bodyTop + 8;
        ang = state === 'run' ? -Math.PI + 0.3 - Math.sign(stride) * 0.15 : -Math.PI + 0.68 - Math.sign(stride) * 0.12;
      }
      drawTool(fb, heldTool, hx, hy, ang);
    }
  };

  drawActiveOrHeldTool(true);

  // --- 2. Legs & Boots (hidden/submerged while swimming!) ---
  if (!isSwimming) {
    const legH = Math.max(4, 6 - Math.floor(crouch * 0.5));
    const liftJump = state === 'jump' && fi === 1 ? -2 : 0;

    if (dir === 'down' || dir === 'up') {
      const lOff = stride < 0 ? -2 - (Math.abs(stride) > 1 ? 1 : 0) : stride > 0 ? 1 : 0;
      const rOff = stride > 0 ? -2 - (Math.abs(stride) > 1 ? 1 : 0) : stride < 0 ? 1 : 0;
      fb.fillRect(cx - 4, feetY - legH - 2 + lOff + liftJump, 3, legH, P.pants);
      fb.fillRect(cx - 4, feetY - 3 + lOff + liftJump, 3, 3, P.boot);
      fb.set(cx - 3, feetY - 3 + lOff + liftJump, P.bootHi);

      fb.fillRect(cx + 1, feetY - legH - 2 + rOff + liftJump, 3, legH, P.pantsShade);
      fb.fillRect(cx + 1, feetY - 3 + rOff + liftJump, 3, 3, P.boot);
      fb.set(cx + 2, feetY - 3 + rOff + liftJump, P.bootHi);
    } else {
      const stepPx = state === 'run' ? stride * 2.2 : stride * 2;
      const backX = Math.round(cx - stepPx * flip - 1);
      const frontX = Math.round(cx + stepPx * flip - 1);
      const runLift = state === 'run' && stride !== 0 ? -1 : 0;
      fb.fillRect(backX, feetY - legH - 2 + liftJump, 3, legH, P.pantsShade);
      fb.fillRect(backX, feetY - 3 + liftJump + runLift, 3, 3, P.boot);
      fb.fillRect(frontX, feetY - legH - 2 + liftJump, 3, legH, P.pants);
      fb.fillRect(frontX, feetY - 3 + liftJump, 3, 3, P.boot);
      fb.set(frontX + (flip > 0 ? 1 : 0), feetY - 3 + liftJump, P.bootHi);
    }
  }

  // --- 3. Cloak, Tunic & Arms ---
  const torsoH = isSwimming ? 5 : 9;
  if (dir === 'down') {
    const sway = stride > 0 ? 1 : stride < 0 ? -1 : 0;
    if (!isSwimming) {
      fb.fillRect(bodyX - 6, bodyTop + 3, 12, 8, P.cloakD);
      fb.fillRect(
        bodyX - 7 - (capeBillow > 0 ? 1 : 0) + sway,
        bodyTop + 7,
        14 + (capeBillow > 0 ? 2 : 0),
        4,
        P.cloakD
      );
    }
    fb.fillRect(bodyX - 4, bodyTop + 1, 8, torsoH, P.tunic);
    fb.fillRect(bodyX + 2, bodyTop + 1, 2, torsoH, P.tunicShade);
    if (!isSwimming) {
      fb.fillRect(bodyX - 4, bodyTop + 7, 8, 2, P.belt);
      fb.fillRect(bodyX - 1, bodyTop + 7, 2, 2, P.buckle);
    }
    fb.fillRect(bodyX - 6, bodyTop, 12, 4, P.cloakM);
    fb.fillRect(bodyX - 5, bodyTop, 5, 2, P.cloakL);
    fb.fillRect(bodyX - 2, bodyTop + 2, 4, 2, P.tunic);

    // Arms driven by action
    if (isSwimming) {
      const paddle = fi === 0 || fi === 1 ? -1 : 1;
      fb.fillRect(bodyX - 8, bodyTop + 2 + paddle, 3, 2, P.skin);
      fb.fillRect(bodyX + 5, bodyTop + 2 - paddle, 3, 2, P.skinShade);
    } else if (state === 'gather') {
      fb.fillRect(bodyX - 5, bodyTop + 4, 2, 6, P.tunic);
      fb.fillRect(bodyX - 4, bodyTop + 9, 2, 2, P.skin);
      fb.fillRect(bodyX + 3, bodyTop + 4, 2, 6, P.tunicShade);
      fb.fillRect(bodyX + 2, bodyTop + 9, 2, 2, P.skinShade);
    } else if (state === 'eat' || state === 'drink') {
      fb.fillRect(bodyX - 6, bodyTop + 3, 2, 5, P.tunic);
      fb.fillRect(bodyX - 6, bodyTop + 7, 2, 2, P.skin);
      const lift = fi === 1 ? -4 : -2;
      fb.fillRect(bodyX + 3, bodyTop + lift, 2, 4, P.tunic);
      fb.fillRect(bodyX + 1, bodyTop + lift - 1, 2, 2, P.skin);
      if (state === 'eat') {
        fb.fillRect(bodyX - 1, bodyTop + lift - 2, 2, 2, P.foodRed);
        fb.set(bodyX, bodyTop + lift - 3, P.foodLeaf);
      } else {
        fb.fillRect(bodyX - 1, bodyTop + lift - 3, 3, 3, P.flaskLeather);
        fb.set(bodyX, bodyTop + lift - 2, P.flaskBlue);
      }
    } else if (state === 'interact') {
      fb.fillRect(bodyX - 6, bodyTop + 3, 2, 5, P.tunic);
      fb.fillRect(bodyX + 4, bodyTop + 2 - fi, 2, 5, P.tunicShade);
      fb.fillRect(bodyX + 4, bodyTop + 6 - fi, 2, 2, P.skin);
    } else {
      const armL = stride > 0 ? -1 : stride < 0 ? 1 : 0;
      const armR = -armL;
      fb.fillRect(bodyX - 6, bodyTop + 3 + armL, 2, 5, P.tunic);
      fb.fillRect(bodyX - 6, bodyTop + 7 + armL, 2, 2, P.skin);
      fb.fillRect(bodyX + 4, bodyTop + 3 + armR, 2, 5, P.tunicShade);
      fb.fillRect(bodyX + 4, bodyTop + 7 + armR, 2, 2, P.skinShade);
    }
  } else if (dir === 'up') {
    fb.fillRect(bodyX - 6, bodyTop, 12, isSwimming ? 5 : 5, P.cloakM);
    fb.fillRect(bodyX - 5, bodyTop, 6, 2, P.cloakL);
    if (!isSwimming) {
      const flare = capeBillow > 0 ? 1 : 0;
      fb.fillRect(bodyX - 7 - flare, bodyTop + 4, 14 + flare * 2, 7, P.cloakM);
      fb.fillRect(bodyX - 6 - flare, bodyTop + 10, 12 + flare * 2, 2, P.cloakD);
      fb.fillRect(bodyX - 4, bodyTop + 5, 1, 6, P.cloakD);
      fb.fillRect(bodyX + 3, bodyTop + 5, 1, 6, P.cloakD);
      fb.fillRect(bodyX - 2, bodyTop + 4, 3, 6, P.cloakL);
    }
    if (isSwimming) {
      const paddle = fi === 0 || fi === 1 ? -1 : 1;
      fb.fillRect(bodyX - 8, bodyTop + 2 + paddle, 3, 2, P.skinShade);
      fb.fillRect(bodyX + 5, bodyTop + 2 - paddle, 3, 2, P.skinShade);
    } else {
      fb.fillRect(bodyX - 7, bodyTop + 6 - Math.sign(stride), 1, 2, P.skinShade);
      fb.fillRect(bodyX + 6, bodyTop + 6 + Math.sign(stride), 1, 2, P.skinShade);
    }
  } else {
    // Side profile (left / right)
    const trail = -flip;
    if (!isSwimming) {
      fb.fillRect(bodyX + (trail > 0 ? 1 : -7), bodyTop + 1, 6, 10, P.cloakM);
      const extra = capeBillow * trail;
      fb.fillRect(
        bodyX + (trail > 0 ? 4 : -9) + (stride !== 0 ? Math.sign(trail) : 0) + (trail < 0 ? extra : 0),
        bodyTop + 6,
        5 + Math.abs(extra),
        6 - (capeBillow > 1 ? 1 : 0),
        P.cloakD
      );
      fb.fillRect(bodyX + (trail > 0 ? 1 : -5), bodyTop + 2, 3, 6, P.cloakL);
    }
    fb.fillRect(bodyX - 3, bodyTop + 1, 6, torsoH, P.tunic);
    if (!isSwimming) fb.fillRect(bodyX - 3, bodyTop + 7, 6, 2, P.belt);
    fb.fillRect(bodyX - 4, bodyTop, 8, 3, P.cloakM);
    fb.fillRect(bodyX - 3, bodyTop, 4, 2, P.cloakL);

    if (isSwimming) {
      const reach = fi === 0 ? 2 : fi === 2 ? -2 : 0;
      fb.fillRect(bodyX + flip * (3 + reach) - 1, bodyTop + 3, 3, 2, P.skin);
    } else if (state === 'gather') {
      fb.fillRect(bodyX + flip * 3 - 1, bodyTop + 4, 2, 6, P.tunic);
      fb.fillRect(bodyX + flip * 4 - 1, bodyTop + 9, 2, 2, P.skin);
    } else if (state === 'eat' || state === 'drink') {
      const lift = fi === 1 ? -4 : -2;
      fb.fillRect(bodyX + flip * 3 - 1, bodyTop + lift, 2, 4, P.tunic);
      fb.fillRect(bodyX + flip * 4 - 1, bodyTop + lift - 1, 2, 2, P.skin);
      const px = bodyX + flip * 5 - 1;
      if (state === 'eat') {
        fb.fillRect(px, bodyTop + lift - 2, 2, 2, P.foodRed);
      } else {
        fb.fillRect(px, bodyTop + lift - 3, 2, 3, P.flaskLeather);
        fb.set(px, bodyTop + lift - 2, P.flaskBlue);
      }
    } else if (state === 'interact') {
      fb.fillRect(bodyX + flip * (2 + fi) - 1, bodyTop + 3, 3, 2, P.tunic);
      fb.fillRect(bodyX + flip * (4 + fi) - 1, bodyTop + 3, 2, 2, P.skin);
    } else {
      const ax = bodyX + Math.sign(stride) * flip * (state === 'run' ? 2 : 1) - 1;
      fb.fillRect(ax, bodyTop + 3, 2, 5, P.tunicShade);
      fb.fillRect(ax, bodyTop + 7, 2, 2, P.skin);
    }
  }

  // --- 4. Head & Exact V1 Tousled Chestnut Hair ---
  const headCy = bodyTop - 6;
  fb.fillEllipse(bodyX, headCy, 6.2, 5.8, P.skin);
  fb.fillRect(bodyX + 4, headCy - 1, 2, 4, P.skinShade);
  fb.fillRect(bodyX - 4, headCy + 4, 8, 1, P.skinShade);

  if (dir === 'down') {
    fb.fillEllipse(bodyX, headCy - 3.2, 6.8, 4.4, P.hairM);
    fb.fillEllipse(bodyX - 1.5, headCy - 4.6, 4.0, 2.2, P.hairL);
    fb.fillRect(bodyX - 6, headCy - 2, 2, 5, P.hairD);
    fb.fillRect(bodyX + 4, headCy - 2, 2, 5, P.hairD);
    fb.fillRect(bodyX - 4, headCy - 2, 3, 2, P.hairM);
    fb.fillRect(bodyX + 1, headCy - 2, 3, 1, P.hairD);
    // Happy blink while chewing/drinking mid-frame
    const eyeH = (state === 'eat' || state === 'drink') && fi === 1 ? 1 : 2;
    fb.fillRect(bodyX - 3, headCy + 1, 1, eyeH, P.eye);
    fb.fillRect(bodyX + 2, headCy + 1, 1, eyeH, P.eye);
    fb.set(bodyX - 4, headCy + 3, P.blush);
    fb.set(bodyX + 3, headCy + 3, P.blush);
  } else if (dir === 'up') {
    fb.fillEllipse(bodyX, headCy - 0.5, 6.8, 6.1, P.hairM);
    fb.fillEllipse(bodyX - 1.6, headCy - 3.5, 4.2, 2.6, P.hairL);
    fb.fillRect(bodyX - 5, headCy + 2, 10, 3, P.hairD);
  } else {
    fb.fillEllipse(bodyX - flip * 1.0, headCy - 2.6, 6.6, 4.8, P.hairM);
    fb.fillEllipse(bodyX - flip * 1.5, headCy - 4.4, 3.8, 2.2, P.hairL);
    fb.fillRect(bodyX + (flip > 0 ? -6 : 2), headCy - 2, 4, 6, P.hairD);
    const eyeH = (state === 'eat' || state === 'drink') && fi === 1 ? 1 : 2;
    fb.fillRect(bodyX + flip * 3, headCy + 1, 1, eyeH, P.eye);
    fb.set(bodyX + flip * 2, headCy + 3, P.blush);
  }

  // --- 5. Foreground Tool Overlay ---
  drawActiveOrHeldTool(false);

  // Crisp espresso exterior outline matching V1
  fb.addOutline(P.out);

  // --- 6. Animated Pixel Water Ripples for Swimming & Water Entry/Exit ---
  if (isSwimming) {
    const wy = bodyTop + 6;
    const waveShift = fi & 1;
    // Soft translucent water band clipping below chest
    fb.fillEllipse(cx, wy + 1, 9.5 + waveShift, 2.6, P.waterDeep);
    // Crisp white foam crests dancing around shoulders
    for (let x = cx - 9; x <= cx + 9; x += 2) {
      const rOff = ((x + fi) & 2) === 0 ? 0 : 1;
      fb.set(x, wy + rOff, Math.abs(x - cx) < 6 ? P.waterFoam : P.waterRing);
    }
    fb.set(cx - 10 - waveShift, wy + 1, P.waterFoam);
    fb.set(cx + 10 + waveShift, wy + 1, P.waterFoam);
  } else if (isWaterTrans) {
    const wy = feetY - 2;
    const spread = fi === 0 ? 6 : 10;
    fb.fillEllipse(cx, wy, spread, 2.5, P.waterRing);
    fb.set(cx - spread, wy - 2, P.waterFoam);
    fb.set(cx + spread, wy - 2, P.waterFoam);
    fb.set(cx - spread + 2, wy - 4, P.waterFoam);
    fb.set(cx + spread - 2, wy - 4, P.waterFoam);
    fb.set(cx, wy - 1, P.waterFoam);
  }

  return fb;
}

/**
 * Build and register the expanded 4-direction, 16-state player spritesheets for empty hands,
 * wood axe, and stone pickaxe while preserving 100% of the V1 crimson-cloaked explorer design.
 */
export function registerExpandedPlayerAnimations(scene: Phaser.Scene): void {
  const dirs: PlayerDir[] = ['down', 'up', 'left', 'right'];
  const totalFrames = dirs.length * FRAMES_PER_DIR; // 180
  const sheetRows = Math.ceil(totalFrames / SHEET_COLS); // 12

  const toolVariants: Array<{ tool: HeldToolVisual; sheetKey: string; registerLegacy: boolean }> = [
    { tool: 'none', sheetKey: 'player_sheet', registerLegacy: true },
    { tool: 'axe', sheetKey: 'player_sheet_axe', registerLegacy: false },
    { tool: 'pickaxe', sheetKey: 'player_sheet_pickaxe', registerLegacy: false },
  ];

  for (const tv of toolVariants) {
    const sheet = new PixelBuffer(SHEET_COLS * FRAME_W, sheetRows * FRAME_H);
    let frameIndex = 0;
    const animRanges: Array<{
      animState: PlayerAnimState;
      dir: PlayerDir;
      start: number;
      end: number;
      frameRate: number;
      repeat: number;
    }> = [];

    for (const dir of dirs) {
      for (const def of ANIM_DEFS) {
        const start = frameIndex;
        for (let fi = 0; fi < def.frames; fi++) {
          const fb = drawCharacterFrame(dir, def.state, fi, tv.tool);
          const col = frameIndex % SHEET_COLS;
          const row = Math.floor(frameIndex / SHEET_COLS);
          sheet.blitFrom(fb, col * FRAME_W, row * FRAME_H);
          frameIndex++;
        }
        animRanges.push({
          animState: def.state,
          dir,
          start,
          end: frameIndex - 1,
          frameRate: def.frameRate,
          repeat: def.repeat,
        });
      }
    }

    const canvas = sheet.toCanvas(ART_SCALE);
    if (scene.textures.exists(tv.sheetKey)) {
      scene.textures.remove(tv.sheetKey);
    }
    const tex = scene.textures.addCanvas(tv.sheetKey, canvas);
    if (tex) {
      tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
      const fw = FRAME_W * ART_SCALE;
      const fh = FRAME_H * ART_SCALE;
      for (let i = 0; i < totalFrames; i++) {
        const col = i % SHEET_COLS;
        const row = Math.floor(i / SHEET_COLS);
        tex.add(i, 0, col * fw, row * fh, fw, fh);
      }
    }

    for (const r of animRanges) {
      const frames: Phaser.Types.Animations.AnimationFrame[] = [];
      for (let f = r.start; f <= r.end; f++) {
        frames.push({ key: tv.sheetKey, frame: f });
      }
      const primaryKey = `player_${tv.tool}_${r.animState}_${r.dir}`;
      if (scene.anims.exists(primaryKey)) scene.anims.remove(primaryKey);
      scene.anims.create({
        key: primaryKey,
        frames,
        frameRate: r.frameRate,
        repeat: r.repeat,
      });

      if (tv.registerLegacy) {
        const legacyKey = `player_${r.animState}_${r.dir}`;
        if (scene.anims.exists(legacyKey)) scene.anims.remove(legacyKey);
        scene.anims.create({
          key: legacyKey,
          frames,
          frameRate: r.frameRate,
          repeat: r.repeat,
        });
      }
    }
  }
}
