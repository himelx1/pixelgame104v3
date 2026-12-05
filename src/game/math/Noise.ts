import { createMulberry32 } from './SeedManager';

/**
 * Reusable seeded 2D Simplex Noise with multi-octave FBM, ridged multifractal,
 * domain warping, and normalization utilities.
 */

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

const GRAD2: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.9239, 0.3827],
  [-0.9239, 0.3827],
  [0.3827, 0.9239],
  [-0.3827, -0.9239],
];

export interface FbmOptions {
  frequency: number;
  octaves: number;
  persistence?: number;
  lacunarity?: number;
  amplitude?: number;
}

export class SeededNoise2D {
  private readonly perm: Uint8Array;
  private readonly permMod12: Uint8Array;
  private readonly offsetX: number;
  private readonly offsetY: number;

  constructor(seed: number) {
    const rng = createMulberry32(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;

    // Fisher-Yates shuffle using seeded PRNG
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }

    this.perm = new Uint8Array(512);
    this.permMod12 = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
      this.permMod12[i] = this.perm[i] % 12;
    }

    // Decorrelate coordinate origins across independent noise instances
    this.offsetX = (rng() - 0.5) * 4096;
    this.offsetY = (rng() - 0.5) * 4096;
  }

  /**
   * 2D Simplex noise returning approximately [-1, 1].
   */
  public noise2D(xin: number, yin: number): number {
    const x = xin + this.offsetX;
    const y = yin + this.offsetY;

    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const X0 = i - t;
    const Y0 = j - t;
    const x0 = x - X0;
    const y0 = y - Y0;

    let i1: number;
    let j1: number;
    if (x0 > y0) {
      i1 = 1;
      j1 = 0;
    } else {
      i1 = 0;
      j1 = 1;
    }

    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;

    const ii = i & 255;
    const jj = j & 255;
    const perm = this.perm;
    const permMod12 = this.permMod12;

    let n0 = 0;
    let n1 = 0;
    let n2 = 0;

    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) {
      t0 *= t0;
      const g = GRAD2[permMod12[ii + perm[jj]]];
      n0 = t0 * t0 * (g[0] * x0 + g[1] * y0);
    }

    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) {
      t1 *= t1;
      const g = GRAD2[permMod12[ii + i1 + perm[jj + j1]]];
      n1 = t1 * t1 * (g[0] * x1 + g[1] * y1);
    }

    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) {
      t2 *= t2;
      const g = GRAD2[permMod12[ii + 1 + perm[jj + 1]]];
      n2 = t2 * t2 * (g[0] * x2 + g[1] * y2);
    }

    return 70 * (n0 + n1 + n2);
  }

  /**
   * Multi-octave fractal Brownian motion normalized to [0, 1].
   */
  public fbm(x: number, y: number, opts: FbmOptions): number {
    const persistence = opts.persistence ?? 0.5;
    const lacunarity = opts.lacunarity ?? 2.0;
    let freq = opts.frequency;
    let amp = opts.amplitude ?? 1.0;
    let total = 0;
    let norm = 0;

    for (let o = 0; o < opts.octaves; o++) {
      total += this.noise2D(x * freq, y * freq) * amp;
      norm += amp;
      amp *= persistence;
      freq *= lacunarity;
    }

    if (norm === 0) return 0.5;
    return clamp01((total / norm) * 0.5 + 0.5);
  }

  /**
   * Ridged multifractal noise normalized to [0, 1] for believable mountain spines.
   */
  public ridged(x: number, y: number, opts: FbmOptions): number {
    const persistence = opts.persistence ?? 0.5;
    const lacunarity = opts.lacunarity ?? 2.05;
    let freq = opts.frequency;
    let amp = opts.amplitude ?? 1.0;
    let total = 0;
    let norm = 0;
    let weight = 1;

    for (let o = 0; o < opts.octaves; o++) {
      let signal = 1 - Math.abs(this.noise2D(x * freq, y * freq));
      signal *= signal * weight;
      weight = clamp01(signal * 1.6);
      total += signal * amp;
      norm += amp;
      amp *= persistence;
      freq *= lacunarity;
    }

    return norm === 0 ? 0 : clamp01(total / norm);
  }

  /**
   * Apply domain warping to input coordinates using paired warp noise layers.
   */
  public warp(
    x: number,
    y: number,
    warpNoiseY: SeededNoise2D,
    frequency: number,
    amplitude: number
  ): [number, number] {
    const wx = this.noise2D(x * frequency, y * frequency) * amplitude;
    const wy = warpNoiseY.noise2D(x * frequency + 13.7, y * frequency - 29.3) * amplitude;
    return [x + wx, y + wy];
  }
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Normalize a Float32Array in place to [0, 1] using robust percentile clamping
 * so outliers never squash the visual range of terrain/climate fields.
 */
export function normalizeFieldPercentile(
  field: Float32Array,
  lowPct = 0.01,
  highPct = 0.99
): void {
  const n = field.length;
  // Fast sampled histogram (sample every 8th cell = 32k samples for 512x512)
  const stride = Math.max(1, Math.floor(n / 32768));
  const sampleCount = Math.ceil(n / stride);
  const samples = new Float32Array(sampleCount);
  let k = 0;
  for (let i = 0; i < n; i += stride) {
    samples[k++] = field[i];
  }
  samples.sort();
  const minVal = samples[Math.floor(clamp01(lowPct) * (k - 1))];
  const maxVal = samples[Math.floor(clamp01(highPct) * (k - 1))];
  const span = Math.max(1e-6, maxVal - minVal);
  const inv = 1 / span;

  for (let i = 0; i < n; i++) {
    const v = (field[i] - minVal) * inv;
    field[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
}
