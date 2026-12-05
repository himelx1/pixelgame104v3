/**
 * Deterministic seed manager built on FNV-1a string hashing and Mulberry32 PRNG.
 * Supplies independent, reproducible random streams for terrain, water, vegetation,
 * biome accents, and spawn selection.
 */

export type RngFn = () => number;

const SEED_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Hash an arbitrary string into a deterministic unsigned 32-bit integer (FNV-1a + avalanche).
 */
export function hashStringToUint32(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // Murmur3 finalizer avalanche
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Deterministic 2D integer coordinate hash returning unsigned 32-bit integer.
 * Order-independent across chunks and frames.
 */
export function hashCoordsUint32(seed: number, x: number, y: number, salt = 0): number {
  let h = (seed ^ Math.imul(salt | 0, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (x | 0), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (y | 0), 0xc2b2ae35) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return h >>> 0;
}

/**
 * Deterministic 2D coordinate hash normalized to [0, 1).
 */
export function hashCoordsFloat(seed: number, x: number, y: number, salt = 0): number {
  return hashCoordsUint32(seed, x, y, salt) / 4294967296;
}

/**
 * Mulberry32 fast high-quality 32-bit deterministic PRNG returning values in [0, 1).
 */
export function createMulberry32(seed: number): RngFn {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Normalize user-provided seed text so trimming and casing behave predictably.
 */
export function normalizeSeedString(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  return cleaned.length > 0 ? cleaned : generateRandomSeedString();
}

export function validateCustomSeed(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Enter a seed (letters, numbers, - or _).' };
  }
  const cleaned = trimmed.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  if (cleaned.length === 0) {
    return { valid: false, normalized: '', error: 'Use letters, numbers, hyphens, or underscores.' };
  }
  return { valid: true, normalized: cleaned };
}

/**
 * Generate a readable 8-character random seed (uses crypto.getRandomValues when available).
 * Note: Only called outside deterministic world-generation loops to pick a brand-new world seed.
 */
export function generateRandomSeedString(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    // Deterministic fallback derived from current timestamp if crypto is unavailable
    const rng = createMulberry32(Date.now() >>> 0);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(rng() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += SEED_ALPHABET[bytes[i] % SEED_ALPHABET.length];
    if (i === 3) out += '-';
  }
  return out;
}

export class SeedManager {
  public readonly seedString: string;
  public readonly rootSeed: number;

  constructor(seed?: string) {
    this.seedString = seed ? normalizeSeedString(seed) : generateRandomSeedString();
    this.rootSeed = hashStringToUint32(`EIGHT_V1::${this.seedString}`);
  }

  /**
   * Derive a deterministic unsigned 32-bit sub-seed for a named subsystem stream
   * (e.g. "elevation", "temperature", "moisture", "water", "vegetation", "trees", "spawn").
   */
  public getStreamSeed(streamName: string): number {
    return hashStringToUint32(`${this.rootSeed}::${streamName}`);
  }

  /**
   * Create an independent Mulberry32 PRNG for a named subsystem stream.
   */
  public createStream(streamName: string): RngFn {
    return createMulberry32(this.getStreamSeed(streamName));
  }

  /**
   * Deterministic coordinate float in [0, 1) scoped to a named subsystem stream.
   */
  public coordFloat(streamName: string, x: number, y: number, salt = 0): number {
    return hashCoordsFloat(this.getStreamSeed(streamName), x, y, salt);
  }

  /**
   * Deterministic random float in [min, max) from an rng stream.
   */
  public static range(rng: RngFn, min: number, max: number): number {
    return min + rng() * (max - min);
  }

  /**
   * Deterministic random integer in [min, max] inclusive from an rng stream.
   */
  public static int(rng: RngFn, min: number, max: number): number {
    return min + Math.floor(rng() * (max - min + 1));
  }
}
