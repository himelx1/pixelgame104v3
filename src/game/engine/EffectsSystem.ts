import Phaser from 'phaser';
import { BALANCE_CONFIG } from '../config/balanceConfig';
import { computeGroundDepth, tileToScreen } from '../math/Isometric';

export type SurfaceType =
  | 'grass'
  | 'sand'
  | 'snow'
  | 'stone'
  | 'mud'
  | 'ice'
  | 'ash'
  | 'shallow_water'
  | 'deep_water';

interface PooledFootprint {
  sprite: Phaser.GameObjects.Image;
  active: boolean;
  age: number;
  lifetime: number;
  baseAlpha: number;
  isRing: boolean;
  baseScale: number;
}

interface PooledParticle {
  sprite: Phaser.GameObjects.Image;
  active: boolean;
  age: number;
  lifetime: number;
  vx: number;
  vy: number;
  gravity: number;
  startScale: number;
}

/**
 * Lightweight object-pooled footprint & environmental particle system.
 * Uses fixed pool caps (96 footprints + 120 particles) to guarantee zero per-frame
 * allocations and steady mobile frame rates.
 */
export class EffectsSystem {
  private readonly footprints: PooledFootprint[] = [];
  private readonly particles: PooledParticle[] = [];
  private fpCursor = 0;
  private ptCursor = 0;

  constructor(scene: Phaser.Scene) {
    const maxFp = BALANCE_CONFIG.EFFECTS.MAX_FOOTPRINTS;
    const maxPt = BALANCE_CONFIG.EFFECTS.MAX_PARTICLES;

    for (let i = 0; i < maxFp; i++) {
      const sprite = scene.add
        .image(0, 0, 'fp_sand')
        .setOrigin(0.5, 0.5)
        .setVisible(false);
      this.footprints.push({
        sprite,
        active: false,
        age: 0,
        lifetime: 1,
        baseAlpha: 1,
        isRing: false,
        baseScale: 1,
      });
    }

    for (let i = 0; i < maxPt; i++) {
      const sprite = scene.add
        .image(0, 0, 'fx_dot')
        .setOrigin(0.5, 0.5)
        .setVisible(false);
      this.particles.push({
        sprite,
        active: false,
        age: 0,
        lifetime: 0.4,
        vx: 0,
        vy: 0,
        gravity: 160,
        startScale: 1,
      });
    }
  }

  public clearAll(): void {
    for (const f of this.footprints) {
      f.active = false;
      f.sprite.setVisible(false);
    }
    for (const p of this.particles) {
      p.active = false;
      p.sprite.setVisible(false);
    }
  }

  /**
   * Stamp a surface-matched footprint or expanding water ripple strictly on the isometric ground plane.
   */
  public spawnFootprint(
    tileX: number,
    tileY: number,
    elevTier: number,
    surface: SurfaceType,
    isRunning = false,
    stepParity = 0
  ): void {
    const sp = tileToScreen(tileX, tileY, elevTier);
    const sideOff = stepParity === 0 ? -3 : 3;
    const depth = -60000 + computeGroundDepth(tileX, tileY) * 0.01;

    if (surface === 'shallow_water' || surface === 'deep_water') {
      this.spawnWaterRing(tileX, tileY, elevTier - 0.25, surface === 'deep_water' ? 1.15 : 0.85);
      this.spawnBurst(
        sp.x,
        sp.y,
        computeGroundDepth(tileX, tileY, 0.4),
        isRunning ? 5 : 3,
        [0xd8f6fc, 0x77d8f0, 0xffffff],
        34,
        52
      );
      return;
    }

    const slot = this.footprints[this.fpCursor];
    this.fpCursor = (this.fpCursor + 1) % this.footprints.length;

    const lifeCfg = BALANCE_CONFIG.EFFECTS.FOOTPRINT_LIFETIME_SEC;
    if (surface === 'sand') {
      slot.sprite.setTexture('fp_sand');
      slot.lifetime = lifeCfg.sand;
      slot.baseAlpha = isRunning ? 0.92 : 0.78;
      slot.baseScale = isRunning ? 1.08 : 0.95;
      if (isRunning) {
        this.spawnBurst(sp.x, sp.y, computeGroundDepth(tileX, tileY, 0.1), 4, [0xf3dc99, 0xd7b261], 28, 36);
      } else if (Math.random() < 0.45) {
        this.spawnBurst(sp.x, sp.y, computeGroundDepth(tileX, tileY, 0.1), 2, [0xe8c97d, 0xbe9548], 16, 22);
      }
    } else if (surface === 'snow') {
      slot.sprite.setTexture('fp_snow');
      slot.lifetime = lifeCfg.snow;
      slot.baseAlpha = 0.92;
      slot.baseScale = isRunning ? 1.15 : 1.02;
      this.spawnBurst(
        sp.x,
        sp.y,
        computeGroundDepth(tileX, tileY, 0.1),
        isRunning ? 4 : 2,
        [0xffffff, 0xd2e4f3],
        isRunning ? 30 : 18,
        isRunning ? 40 : 24
      );
    } else if (surface === 'mud') {
      slot.sprite.setTexture('fp_mud');
      slot.lifetime = lifeCfg.mud;
      slot.baseAlpha = 0.88;
      slot.baseScale = isRunning ? 1.12 : 1.0;
      if (Math.random() < 0.55) {
        this.spawnBurst(sp.x, sp.y, computeGroundDepth(tileX, tileY, 0.1), 2, [0x6e593d, 0x4b3f2b], 20, 26);
      }
    } else if (surface === 'ice') {
      slot.sprite.setTexture('fp_ice');
      slot.lifetime = lifeCfg.ice;
      slot.baseAlpha = 0.75;
      slot.baseScale = 0.95;
      if (isRunning || Math.random() < 0.35) {
        this.spawnBurst(sp.x, sp.y, computeGroundDepth(tileX, tileY, 0.1), 2, [0xeaf7ff, 0xa8d4ef], 22, 24);
      }
    } else if (surface === 'ash') {
      slot.sprite.setTexture('fp_ash');
      slot.lifetime = lifeCfg.ash;
      slot.baseAlpha = 0.84;
      slot.baseScale = isRunning ? 1.1 : 0.98;
      if (isRunning || Math.random() < 0.45) {
        this.spawnBurst(sp.x, sp.y, computeGroundDepth(tileX, tileY, 0.1), 3, [0x594d4b, 0x352d2b, 0xd86228], 24, 30);
      }
    } else if (surface === 'stone') {
      slot.sprite.setTexture('fp_stone');
      slot.lifetime = lifeCfg.stone;
      slot.baseAlpha = isRunning ? 0.52 : 0.36;
      slot.baseScale = 0.9;
      if (isRunning) {
        this.spawnBurst(sp.x, sp.y, computeGroundDepth(tileX, tileY, 0.1), 2, [0xaba69e, 0x77736d], 20, 24);
      }
    } else {
      // Forest grass / meadow disturbance
      slot.sprite.setTexture('fp_grass');
      slot.lifetime = lifeCfg.grass;
      slot.baseAlpha = isRunning ? 0.62 : 0.44;
      slot.baseScale = 0.9;
      if (isRunning || Math.random() < 0.35) {
        this.spawnBurst(
          sp.x,
          sp.y,
          computeGroundDepth(tileX, tileY, 0.1),
          isRunning ? 3 : 1,
          [0x84dc62, 0x4eb04c, 0xa6ec7a],
          22,
          34
        );
      }
    }

    slot.active = true;
    slot.age = 0;
    slot.isRing = false;
    slot.sprite
      .setPosition(Math.round(sp.x + sideOff), Math.round(sp.y + 1))
      .setScale(slot.baseScale)
      .setAlpha(slot.baseAlpha)
      .setDepth(depth)
      .setFlipX(stepParity === 1)
      .setVisible(true);
  }

  public spawnWaterRing(
    tileX: number,
    tileY: number,
    elevTier: number,
    scale = 1.0
  ): void {
    const sp = tileToScreen(tileX, tileY, elevTier);
    const slot = this.footprints[this.fpCursor];
    this.fpCursor = (this.fpCursor + 1) % this.footprints.length;
    slot.active = true;
    slot.age = 0;
    slot.lifetime = 0.65;
    slot.baseAlpha = 0.85;
    slot.isRing = true;
    slot.baseScale = scale;
    slot.sprite
      .setTexture('fx_ring')
      .setPosition(Math.round(sp.x), Math.round(sp.y + 2))
      .setScale(scale * 0.55)
      .setAlpha(slot.baseAlpha)
      .setDepth(-58000 + computeGroundDepth(tileX, tileY) * 0.01)
      .setVisible(true);
  }

  public spawnJumpOrLand(
    tileX: number,
    tileY: number,
    elevTier: number,
    surface: SurfaceType,
    isLanding: boolean
  ): void {
    const sp = tileToScreen(tileX, tileY, elevTier);
    const depth = computeGroundDepth(tileX, tileY, 0.45);
    const count = isLanding ? 8 : 4;
    if (surface === 'shallow_water' || surface === 'deep_water') {
      this.spawnWaterRing(tileX, tileY, elevTier - 0.25, isLanding ? 1.5 : 1.0);
      this.spawnBurst(sp.x, sp.y, depth, count + 2, [0xffffff, 0xd8f6fc, 0x5ccbe6], 52, 85);
    } else if (surface === 'sand') {
      this.spawnBurst(sp.x, sp.y, depth, count, [0xf5e0a2, 0xd7b261, 0xbe9548], 44, 58);
    } else if (surface === 'snow') {
      this.spawnBurst(sp.x, sp.y, depth, count, [0xffffff, 0xe5f0f9, 0xb2cce4], 46, 62);
    } else if (surface === 'ice') {
      this.spawnBurst(sp.x, sp.y, depth, count, [0xffffff, 0xc7e6f7, 0x8cc2e0], 42, 52);
    } else if (surface === 'mud') {
      this.spawnBurst(sp.x, sp.y, depth, count, [0x6e593d, 0x4b3f2b, 0x876e4a], 42, 54);
    } else if (surface === 'ash') {
      this.spawnBurst(sp.x, sp.y, depth, count, [0x594d4b, 0x352d2b, 0xf27024], 44, 58);
    } else if (surface === 'stone') {
      this.spawnBurst(sp.x, sp.y, depth, count, [0xb5afa6, 0x857f78, 0x625e59], 40, 50);
    } else {
      this.spawnBurst(sp.x, sp.y, depth, count, [0x84dc62, 0x54b445, 0x9e724d], 42, 54);
    }
  }

  public spawnLavaEmberBurst(tileX: number, tileY: number, elevTier: number): void {
    const sp = tileToScreen(tileX, tileY, elevTier);
    this.spawnBurst(
      sp.x,
      sp.y - 6,
      computeGroundDepth(tileX, tileY, 0.7),
      6,
      [0xfff08a, 0xff8c2b, 0xe33a1e],
      48,
      92
    );
  }

  public spawnWaterSplash(tileX: number, tileY: number, elevTier: number): void {
    const sp = tileToScreen(tileX, tileY, elevTier - 0.25);
    this.spawnWaterRing(tileX, tileY, elevTier - 0.25, 1.45);
    this.spawnBurst(
      sp.x,
      sp.y - 4,
      computeGroundDepth(tileX, tileY, 0.5),
      10,
      [0xffffff, 0xd8f6fc, 0x5ccbe6],
      58,
      96
    );
  }

  public spawnWaterfallMist(tileX: number, tileY: number, elevTier: number): void {
    const sp = tileToScreen(tileX, tileY, elevTier - 0.2);
    if (Math.random() < 0.45) {
      this.spawnWaterRing(tileX, tileY, elevTier - 0.22, 0.9);
    }
    this.spawnBurst(
      sp.x,
      sp.y - 2,
      computeGroundDepth(tileX, tileY, 0.65),
      3,
      [0xffffff, 0xe8fbff, 0xa8ecfa],
      28,
      44
    );
  }

  public spawnWoodChips(tileX: number, tileY: number, elevTier: number, heavy = false): void {
    const sp = tileToScreen(tileX, tileY, elevTier);
    const depth = computeGroundDepth(tileX, tileY, 0.6);
    this.spawnBurst(
      sp.x,
      sp.y - 22,
      depth,
      heavy ? 18 : 7,
      heavy
        ? [0x7d4c30, 0xcf9863, 0x4eb04c, 0x7cd858]
        : [0x7d4c30, 0xa66d46, 0xcf9863],
      heavy ? 88 : 54,
      heavy ? 120 : 80
    );
  }

  public spawnRockSparks(tileX: number, tileY: number, elevTier: number, heavy = false): void {
    const sp = tileToScreen(tileX, tileY, elevTier);
    const depth = computeGroundDepth(tileX, tileY, 0.6);
    this.spawnBurst(
      sp.x,
      sp.y - 12,
      depth,
      heavy ? 14 : 6,
      heavy
        ? [0x9493ab, 0xbab9c9, 0x6d6b85, 0x3b3e4a]
        : [0xdedee6, 0xffe885, 0x9493ab],
      heavy ? 82 : 52,
      heavy ? 110 : 78
    );
  }

  public spawnHarvestPuff(tileX: number, tileY: number, elevTier: number, colorHex: number): void {
    const sp = tileToScreen(tileX, tileY, elevTier);
    const depth = computeGroundDepth(tileX, tileY, 0.6);
    this.spawnBurst(sp.x, sp.y - 14, depth, 7, [colorHex, 0x84dc62, 0xfff3c4], 42, 68);
  }

  private spawnBurst(
    x: number,
    y: number,
    depth: number,
    count: number,
    colors: readonly number[],
    spreadX: number,
    upSpeed: number
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.ptCursor];
      this.ptCursor = (this.ptCursor + 1) % this.particles.length;

      const color = colors[i % colors.length];
      p.active = true;
      p.age = 0;
      p.lifetime = 0.28 + Math.random() * 0.26;
      p.vx = (Math.random() - 0.5) * 2 * spreadX;
      p.vy = -(upSpeed * (0.45 + Math.random() * 0.65));
      p.gravity = 220;
      p.startScale = 0.8 + Math.random() * 0.85;

      p.sprite
        .setPosition(Math.round(x + (Math.random() - 0.5) * 8), Math.round(y))
        .setTint(color)
        .setScale(p.startScale)
        .setAlpha(1)
        .setDepth(depth)
        .setVisible(true);
    }
  }

  public update(dtSec: number): void {
    if (dtSec <= 0) return;

    for (let i = 0; i < this.footprints.length; i++) {
      const f = this.footprints[i];
      if (!f.active) continue;
      f.age += dtSec;
      if (f.age >= f.lifetime) {
        f.active = false;
        f.sprite.setVisible(false);
        continue;
      }
      const t = f.age / f.lifetime;
      if (f.isRing) {
        f.sprite.setScale(f.baseScale * (0.55 + t * 1.15));
        f.sprite.setAlpha(f.baseAlpha * (1 - t));
      } else {
        // Hold crisp impression for first 45% of life, then gently fade away
        const fade = t < 0.45 ? 1 : 1 - (t - 0.45) / 0.55;
        f.sprite.setAlpha(f.baseAlpha * fade);
      }
    }

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dtSec;
      if (p.age >= p.lifetime) {
        p.active = false;
        p.sprite.setVisible(false);
        continue;
      }
      p.vy += p.gravity * dtSec;
      p.sprite.x += p.vx * dtSec;
      p.sprite.y += p.vy * dtSec;
      const rem = 1 - p.age / p.lifetime;
      p.sprite.setAlpha(rem);
      p.sprite.setScale(p.startScale * (0.45 + rem * 0.55));
    }
  }

  public destroy(): void {
    for (const f of this.footprints) f.sprite.destroy();
    for (const p of this.particles) p.sprite.destroy();
    this.footprints.length = 0;
    this.particles.length = 0;
  }
}
