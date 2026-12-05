import { hexToPacked, packRgba } from './palettes';

/**
 * Ordered 4x4 Bayer threshold matrix [0..15] for crisp indie pixel-art dithering.
 */
export const BAYER_4X4 = new Uint8Array([
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
]);

export function bayerThreshold(x: number, y: number): number {
  return (BAYER_4X4[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
}

/**
 * Integer pixel rasterizer operating directly on an RGBA Uint32Array buffer
 * so every sprite has crisp, antialiased-free pixel edges and exact outlines.
 */
export class PixelBuffer {
  public readonly width: number;
  public readonly height: number;
  public readonly data: Uint32Array;
  private readonly bytes: Uint8ClampedArray;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    const raw = new ArrayBuffer(width * height * 4);
    this.bytes = new Uint8ClampedArray(raw);
    this.data = new Uint32Array(raw);
  }

  public clear(): void {
    this.data.fill(0);
  }

  public inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  public set(x: number, y: number, packedColor: number): void {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return;
    this.data[iy * this.width + ix] = packedColor;
  }

  public setHex(x: number, y: number, hex: string, alpha = 255): void {
    this.set(x, y, hexToPacked(hex, alpha));
  }

  public get(x: number, y: number): number {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return 0;
    return this.data[iy * this.width + ix];
  }

  public isOpaque(x: number, y: number): boolean {
    return (this.get(x, y) >>> 24) > 16;
  }

  public fillRect(x: number, y: number, w: number, h: number, packedColor: number): void {
    const x0 = Math.max(0, x | 0);
    const y0 = Math.max(0, y | 0);
    const x1 = Math.min(this.width, (x + w) | 0);
    const y1 = Math.min(this.height, (y + h) | 0);
    for (let py = y0; py < y1; py++) {
      const row = py * this.width;
      for (let px = x0; px < x1; px++) {
        this.data[row + px] = packedColor;
      }
    }
  }

  public fillEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    packedColor: number
  ): void {
    if (rx <= 0 || ry <= 0) return;
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + ry));
    const invRx2 = 1 / (rx * rx);
    const invRy2 = 1 / (ry * ry);

    for (let py = y0; py <= y1; py++) {
      const dy = py + 0.5 - cy;
      const dy2 = dy * dy * invRy2;
      const row = py * this.width;
      for (let px = x0; px <= x1; px++) {
        const dx = px + 0.5 - cx;
        if (dx * dx * invRx2 + dy2 <= 1) {
          this.data[row + px] = packedColor;
        }
      }
    }
  }

  /**
   * Draw a crisp Bresenham / tapered pixel branch segment with top-left shading.
   */
  public drawTaperedBranch(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    rStart: number,
    rEnd: number,
    darkCol: number,
    midCol: number,
    lightCol: number
  ): void {
    const dist = Math.max(1, Math.hypot(x1 - x0, y1 - y0));
    const steps = Math.ceil(dist * 2.2);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = x0 + (x1 - x0) * t;
      const py = y0 + (y1 - y0) * t;
      const r = rStart + (rEnd - rStart) * t;
      if (r <= 0.65) {
        this.set(Math.round(px), Math.round(py), s % 3 === 0 ? lightCol : midCol);
      } else {
        const ir = Math.ceil(r);
        for (let oy = -ir; oy <= ir; oy++) {
          for (let ox = -ir; ox <= ir; ox++) {
            if (ox * ox + oy * oy <= r * r + 0.15) {
              // Top-left sunlit bark ramp
              const lightDot = -ox * 0.7 - oy * 0.5;
              const col =
                lightDot > r * 0.28
                  ? lightCol
                  : lightDot < -r * 0.25
                    ? darkCol
                    : midCol;
              this.set(Math.round(px + ox), Math.round(py + oy), col);
            }
          }
        }
      }
    }
  }

  /**
   * Stamp another PixelBuffer onto this buffer (skipping fully transparent pixels).
   */
  public blitFrom(src: PixelBuffer, dx = 0, dy = 0): void {
    for (let sy = 0; sy < src.height; sy++) {
      const ty = sy + dy;
      if (ty < 0 || ty >= this.height) continue;
      for (let sx = 0; sx < src.width; sx++) {
        const tx = sx + dx;
        if (tx < 0 || tx >= this.width) continue;
        const c = src.data[sy * src.width + sx];
        if ((c >>> 24) > 0) {
          this.data[ty * this.width + tx] = c;
        }
      }
    }
  }

  /**
   * Add a crisp 4-connected pixel-art exterior outline around all opaque pixels.
   */
  public addOutline(outlinePacked: number): void {
    const w = this.width;
    const h = this.height;
    const copy = new Uint32Array(this.data);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        if ((copy[row + x] >>> 24) > 16) continue;
        const hits =
          (x > 0 && (copy[row + x - 1] >>> 24) > 16) ||
          (x < w - 1 && (copy[row + x + 1] >>> 24) > 16) ||
          (y > 0 && (copy[row - w + x] >>> 24) > 16) ||
          (y < h - 1 && (copy[row + w + x] >>> 24) > 16);
        if (hits) {
          this.data[row + x] = outlinePacked;
        }
      }
    }
  }

  /**
   * Render ASCII pixel-art matrix directly into the buffer for crisp hand-crafted sprites.
   */
  public drawAscii(
    rows: readonly string[],
    palette: Record<string, string>,
    offsetX = 0,
    offsetY = 0
  ): void {
    const packed: Record<string, number> = {};
    for (const key in palette) {
      packed[key] = hexToPacked(palette[key]);
    }
    for (let y = 0; y < rows.length; y++) {
      const line = rows[y];
      for (let x = 0; x < line.length; x++) {
        const ch = line[x];
        if (ch === '.' || ch === ' ') continue;
        const col = packed[ch];
        if (col !== undefined) {
          this.set(offsetX + x, offsetY + y, col);
        }
      }
    }
  }

  /**
   * Convert to an offscreen HTMLCanvasElement scaled by an integer nearest-neighbor factor.
   */
  public toCanvas(scale = 1): HTMLCanvasElement {
    const base = document.createElement('canvas');
    base.width = this.width;
    base.height = this.height;
    const bCtx = base.getContext('2d')!;
    const imgData = bCtx.createImageData(this.width, this.height);
    imgData.data.set(this.bytes);
    bCtx.putImageData(imgData, 0, 0);

    if (scale === 1) return base;

    const out = document.createElement('canvas');
    out.width = this.width * scale;
    out.height = this.height * scale;
    const oCtx = out.getContext('2d')!;
    oCtx.imageSmoothingEnabled = false;
    oCtx.drawImage(base, 0, 0, out.width, out.height);
    return out;
  }

  /**
   * Build a soft directional ground shadow ellipse with pixel-dithered outer rim.
   */
  public static createShadow(
    w: number,
    h: number,
    rx: number,
    ry: number,
    alphaCore = 88
  ): PixelBuffer {
    const buf = new PixelBuffer(w, h);
    const cx = w * 0.5;
    const cy = h * 0.5;
    const core = packRgba(16, 28, 30, alphaCore);
    const rim = packRgba(16, 28, 30, Math.round(alphaCore * 0.5));
    for (let y = 0; y < h; y++) {
      const dy = (y + 0.5 - cy) / ry;
      for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const d = dx * dx + dy * dy;
        if (d <= 0.72) {
          buf.set(x, y, core);
        } else if (d <= 1.0 && bayerThreshold(x, y) < (1 - d) / 0.28 + 0.15) {
          buf.set(x, y, rim);
        }
      }
    }
    return buf;
  }
}
