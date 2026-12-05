import Phaser from 'phaser';
import { LightingSample } from '../systems/GameClock';

export interface LightSourceScreen {
  screenX: number;
  screenY: number;
  radiusPx: number;
  strength: number; // 0..1
  warm: boolean;
}

const LIGHT_TEX_KEY = 'eight_daynight_lightmap';
const LIGHTMAP_SCALE = 0.25; // Low-res smooth screen-space lightmap (~1/16th pixel cost, blazing on mobile!)

/**
 * Efficient renderer-agnostic day/night lighting system (works identically in WebGL & Canvas).
 * Paints a quarter-resolution screen-space ambient overlay and punches soft radial cutouts
 * around active campfires, furnaces, and a gentle readability halo around the player at night.
 */
export class DayNightRenderer {
  private readonly scene: Phaser.Scene;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: Phaser.Textures.CanvasTexture;
  private overlay: Phaser.GameObjects.Image;
  private viewW = 1;
  private viewH = 1;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.viewW = Math.max(64, scene.scale.width || 640);
    this.viewH = Math.max(64, scene.scale.height || 360);

    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.max(64, Math.ceil(this.viewW * LIGHTMAP_SCALE));
    this.canvas.height = Math.max(64, Math.ceil(this.viewH * LIGHTMAP_SCALE));
    this.ctx = this.canvas.getContext('2d')!;

    if (scene.textures.exists(LIGHT_TEX_KEY)) {
      scene.textures.remove(LIGHT_TEX_KEY);
    }
    this.texture = scene.textures.addCanvas(LIGHT_TEX_KEY, this.canvas)!;
    // Soft linear filtering specifically on the atmospheric lightmap keeps glows velvety
    // while all pixel-art terrain, trees, and sprites stay crisp NEAREST!
    this.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);

    this.overlay = scene.add
      .image(0, 0, LIGHT_TEX_KEY)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(900000)
      .setDisplaySize(this.viewW, this.viewH);
  }

  public resize(width: number, height: number): void {
    this.viewW = Math.max(64, width);
    this.viewH = Math.max(64, height);
    const lw = Math.max(64, Math.ceil(this.viewW * LIGHTMAP_SCALE));
    const lh = Math.max(64, Math.ceil(this.viewH * LIGHTMAP_SCALE));
    if (this.canvas.width !== lw || this.canvas.height !== lh) {
      this.canvas.width = lw;
      this.canvas.height = lh;
      this.texture.setSize(lw, lh);
    }
    this.overlay.setDisplaySize(this.viewW, this.viewH);
  }

  /**
   * Update the day/night overlay with smooth ambient color + localized radial light cutouts.
   */
  public render(
    sample: LightingSample,
    lights: readonly LightSourceScreen[],
    camera: Phaser.Cameras.Scene2D.Camera
  ): void {
    // Keep camera zoom inverse-neutral on fixed screen overlay
    const z = camera.zoom || 1;
    const invZ = 1 / z;
    const halfW = this.viewW * 0.5;
    const halfH = this.viewH * 0.5;
    this.overlay
      .setOrigin(0.5, 0.5)
      .setPosition(halfW, halfH)
      .setDisplaySize(this.viewW * invZ + 4, this.viewH * invZ + 4);

    if (sample.alpha < 0.006 && lights.length === 0) {
      this.overlay.setVisible(false);
      return;
    }
    this.overlay.setVisible(true);

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    // 1. Fill global smooth ambient tint
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = `rgba(${sample.r}, ${sample.g}, ${sample.b}, ${sample.alpha.toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);

    // 2. Punch smooth light halos out of darkness around campfires, furnaces & player
    if (sample.darkness > 0.08 && lights.length > 0) {
      ctx.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < lights.length; i++) {
        const l = lights[i];
        const lx = l.screenX * LIGHTMAP_SCALE;
        const ly = l.screenY * LIGHTMAP_SCALE;
        const lr = Math.max(4, l.radiusPx * LIGHTMAP_SCALE);
        if (lx + lr < 0 || ly + lr < 0 || lx - lr > w || ly - lr > h) continue;

        const g = ctx.createRadialGradient(lx, ly, lr * 0.06, lx, ly, lr);
        const punch = Math.min(0.94, l.strength * (0.35 + sample.darkness * 0.65));
        g.addColorStop(0, `rgba(0, 0, 0, ${punch.toFixed(3)})`);
        g.addColorStop(0.5, `rgba(0, 0, 0, ${(punch * 0.48).toFixed(3)})`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    this.texture.refresh();
  }

  public destroy(): void {
    this.overlay.destroy();
    if (this.scene.textures.exists(LIGHT_TEX_KEY)) {
      this.scene.textures.remove(LIGHT_TEX_KEY);
    }
  }
}
