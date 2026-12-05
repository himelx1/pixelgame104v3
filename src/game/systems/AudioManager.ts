import { clamp01 } from '../math/Noise';

export interface AudioSettings {
  masterVolume: number; // 0..1
  sfxVolume: number; // 0..1
  ambientVolume: number; // 0..1
  muted: boolean;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  masterVolume: 0.72,
  sfxVolume: 0.8,
  ambientVolume: 0.55,
  muted: false,
};

export type SoundEffectId =
  | 'step_grass'
  | 'step_sand'
  | 'step_snow'
  | 'step_stone'
  | 'step_mud'
  | 'step_ice'
  | 'step_ash'
  | 'step_water'
  | 'jump'
  | 'land'
  | 'land_water'
  | 'swim'
  | 'water_enter'
  | 'water_exit'
  | 'axe_hit'
  | 'tree_fall'
  | 'pickaxe_hit'
  | 'rock_break'
  | 'gather_berry'
  | 'harvest_veg'
  | 'pickup'
  | 'eat'
  | 'drink'
  | 'craft'
  | 'chest_open'
  | 'chest_close'
  | 'place_object'
  | 'fire_ignite'
  | 'sleep_start'
  | 'wake_up'
  | 'blocked'
  | 'warning'
  | 'lava_burn';

export interface AmbientMixInput {
  forestWeight: number;
  desertWeight: number;
  snowWeight: number;
  volcanicWeight?: number;
  isNight: boolean;
  nearWaterFactor: number; // 0..1
  nearWaterfallFactor?: number; // 0..1
  nearCampfireFactor: number; // 0..1
  nearFurnaceFactor: number; // 0..1
}

/**
 * Centralized Web Audio API procedural sound & ambient manager.
 * Zero external audio file dependencies — unlocks strictly on first permitted user gesture,
 * limits overlapping voices, and smoothly cross-fades biome/time/water/fire ambience.
 */
class AudioManagerImpl {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private unlocked = false;

  // Ambient gain nodes
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private waterGain: GainNode | null = null;
  private fireGain: GainNode | null = null;
  private furnaceGain: GainNode | null = null;

  private activeVoices = 0;
  private readonly maxVoices = 12;
  private lastPlayedAt = new Map<string, number>();
  private ambientEventTimer = 0;
  private lastAmbientInput: AmbientMixInput = {
    forestWeight: 1,
    desertWeight: 0,
    snowWeight: 0,
    isNight: false,
    nearWaterFactor: 0,
    nearCampfireFactor: 0,
    nearFurnaceFactor: 0,
  };

  public settings: AudioSettings = { ...DEFAULT_AUDIO_SETTINGS };

  /**
   * Call from a user pointerdown / keydown handler to respect browser autoplay policies.
   */
  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.setupGraph();
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
  }

  public updateSettings(next: Partial<AudioSettings>): AudioSettings {
    if (next.masterVolume !== undefined) {
      this.settings.masterVolume = clamp01(Number(next.masterVolume) || 0);
    }
    if (next.sfxVolume !== undefined) {
      this.settings.sfxVolume = clamp01(Number(next.sfxVolume) || 0);
    }
    if (next.ambientVolume !== undefined) {
      this.settings.ambientVolume = clamp01(Number(next.ambientVolume) || 0);
    }
    if (next.muted !== undefined) {
      this.settings.muted = Boolean(next.muted);
    }
    this.applyGainSettings();
    return { ...this.settings };
  }

  private applyGainSettings(): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    const master = this.settings.muted ? 0 : this.settings.masterVolume;
    this.masterGain.gain.setTargetAtTime(master, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(this.settings.sfxVolume, now, 0.04);
    this.ambientGain.gain.setTargetAtTime(this.settings.ambientVolume * 0.45, now, 0.08);
  }

  private setupGraph(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;

    this.masterGain = ctx.createGain();
    this.sfxGain = ctx.createGain();
    this.ambientGain = ctx.createGain();

    this.sfxGain.connect(this.masterGain);
    this.ambientGain.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // Reusable 2-second white noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 0x12345678;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 4294967296) * 2 - 1;
    }
    this.noiseBuffer = buf;

    // Continuous filtered wind/biome bed
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 340;
    this.windFilter.Q.value = 1.2;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.ambientGain);
    windSrc.start();

    // River / lake bubbling water bed
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = buf;
    waterSrc.loop = true;
    const waterFilter = ctx.createBiquadFilter();
    waterFilter.type = 'bandpass';
    waterFilter.frequency.value = 920;
    waterFilter.Q.value = 0.85;
    this.waterGain = ctx.createGain();
    this.waterGain.gain.value = 0;
    waterSrc.connect(waterFilter);
    waterFilter.connect(this.waterGain);
    this.waterGain.connect(this.ambientGain);
    waterSrc.start();

    // Warm campfire low rumble + crackle bed
    const fireSrc = ctx.createBufferSource();
    fireSrc.buffer = buf;
    fireSrc.loop = true;
    const fireFilter = ctx.createBiquadFilter();
    fireFilter.type = 'lowpass';
    fireFilter.frequency.value = 280;
    this.fireGain = ctx.createGain();
    this.fireGain.gain.value = 0;
    fireSrc.connect(fireFilter);
    fireFilter.connect(this.fireGain);
    this.fireGain.connect(this.ambientGain);
    fireSrc.start();

    // Furnace soft kiln hum
    const furnOsc = ctx.createOscillator();
    furnOsc.type = 'triangle';
    furnOsc.frequency.value = 68;
    const furnFilter = ctx.createBiquadFilter();
    furnFilter.type = 'lowpass';
    furnFilter.frequency.value = 140;
    this.furnaceGain = ctx.createGain();
    this.furnaceGain.gain.value = 0;
    furnOsc.connect(furnFilter);
    furnFilter.connect(this.furnaceGain);
    this.furnaceGain.connect(this.ambientGain);
    furnOsc.start();

    this.applyGainSettings();
  }

  /**
   * Smoothly cross-fade biome, time-of-day, water, campfire, and furnace ambient layers.
   */
  public updateAmbience(mix: AmbientMixInput, dtSec: number, paused = false): void {
    this.lastAmbientInput = mix;
    if (!this.ctx || !this.unlocked || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (paused || this.settings.muted) {
      this.windGain?.gain.setTargetAtTime(0, now, 0.15);
      this.waterGain?.gain.setTargetAtTime(0, now, 0.15);
      this.fireGain?.gain.setTargetAtTime(0, now, 0.15);
      this.furnaceGain?.gain.setTargetAtTime(0, now, 0.15);
      return;
    }

    // Wind color shifts smoothly by biome: soft meadow/forest breeze, dry desert rush, icy snow howl, warm volcanic draft
    const volcW = mix.volcanicWeight ?? 0;
    const targetFreq =
      mix.forestWeight * (mix.isNight ? 240 : 320) +
      mix.desertWeight * 510 +
      mix.snowWeight * 680 +
      volcW * 185;
    const targetWindVol =
      mix.forestWeight * (mix.isNight ? 0.05 : 0.07) +
      mix.desertWeight * 0.14 +
      mix.snowWeight * 0.18 +
      volcW * 0.14;

    const waterRush = Math.max(mix.nearWaterFactor * 0.14, (mix.nearWaterfallFactor ?? 0) * 0.26);
    this.windFilter?.frequency.setTargetAtTime(targetFreq, now, 0.4);
    this.windGain?.gain.setTargetAtTime(targetWindVol, now, 0.35);
    this.waterGain?.gain.setTargetAtTime(waterRush, now, 0.25);
    this.fireGain?.gain.setTargetAtTime(mix.nearCampfireFactor * 0.22, now, 0.2);
    this.furnaceGain?.gain.setTargetAtTime(mix.nearFurnaceFactor * 0.14, now, 0.25);

    // Subtle procedural ambient accents (daytime woodland tones, night crickets, campfire crackle pops)
    this.ambientEventTimer -= dtSec;
    if (this.ambientEventTimer <= 0) {
      this.ambientEventTimer = 0.35 + Math.random() * 0.65;
      if (mix.nearCampfireFactor > 0.12 && Math.random() < 0.72) {
        this.playCracklePop(mix.nearCampfireFactor * 0.22);
      } else if (mix.forestWeight > 0.45 && mix.isNight && Math.random() < 0.32) {
        this.playNightCricket(mix.forestWeight * 0.055);
      } else if (mix.forestWeight > 0.5 && !mix.isNight && Math.random() < 0.14) {
        this.playDistantBirdNote(mix.forestWeight * 0.045);
      }
    }
  }

  public play(id: SoundEffectId, intensity = 1): void {
    if (!this.ctx || !this.sfxGain || !this.unlocked || this.settings.muted) return;
    if (this.ctx.state !== 'running') return;
    if (this.activeVoices >= this.maxVoices) return;

    const nowMs = performance.now();
    const minGap = id.startsWith('step_') ? 120 : 55;
    const prev = this.lastPlayedAt.get(id) ?? 0;
    if (nowMs - prev < minGap) return;
    this.lastPlayedAt.set(id, nowMs);

    const vol = clamp01(intensity);
    switch (id) {
      case 'step_grass':
        this.burstNoise(0.055, 680 + Math.random() * 200, 1.4, 0.11 * vol, 'bandpass');
        break;
      case 'step_sand':
        this.burstNoise(0.08, 1250 + Math.random() * 260, 0.9, 0.12 * vol, 'bandpass');
        break;
      case 'step_snow':
        this.burstNoise(0.095, 1950 + Math.random() * 320, 1.8, 0.14 * vol, 'bandpass');
        this.tone('triangle', 170, 95, 0.05, 0.04 * vol);
        break;
      case 'step_stone':
        this.burstNoise(0.04, 1450 + Math.random() * 240, 1.9, 0.1 * vol, 'bandpass');
        this.tone('triangle', 220, 120, 0.035, 0.05 * vol);
        break;
      case 'step_mud':
        this.burstNoise(0.09, 520 + Math.random() * 140, 1.3, 0.13 * vol, 'bandpass');
        this.tone('sine', 160, 95, 0.06, 0.05 * vol);
        break;
      case 'step_ice':
        this.burstNoise(0.05, 2400 + Math.random() * 400, 2.2, 0.09 * vol, 'bandpass');
        this.tone('sine', 820, 560, 0.04, 0.03 * vol);
        break;
      case 'step_ash':
        this.burstNoise(0.08, 980 + Math.random() * 220, 1.1, 0.11 * vol, 'bandpass');
        break;
      case 'step_water':
        this.burstNoise(0.11, 1100 + Math.random() * 350, 1.1, 0.15 * vol, 'bandpass');
        this.tone('sine', 420, 620, 0.07, 0.04 * vol);
        break;
      case 'lava_burn':
        this.burstNoise(0.22, 1600, 1.1, 0.24 * vol, 'bandpass');
        this.tone('sawtooth', 160, 75, 0.16, 0.14 * vol);
        break;
      case 'jump':
        this.tone('triangle', 200, 390, 0.12, 0.14 * vol);
        this.burstNoise(0.05, 500, 1.0, 0.06 * vol, 'lowpass');
        break;
      case 'land':
        this.tone('sine', 135, 58, 0.09, 0.14 * vol);
        this.burstNoise(0.07, 520, 1.0, 0.12 * vol, 'lowpass');
        break;
      case 'land_water':
      case 'water_enter':
        this.burstNoise(0.24, 980, 0.7, 0.24 * vol, 'bandpass');
        this.tone('sine', 340, 140, 0.18, 0.11 * vol);
        break;
      case 'water_exit':
        this.burstNoise(0.16, 1300, 0.9, 0.18 * vol, 'bandpass');
        this.tone('sine', 240, 410, 0.11, 0.08 * vol);
        break;
      case 'swim':
        this.burstNoise(0.19, 760 + Math.random() * 180, 0.85, 0.14 * vol, 'bandpass');
        break;
      case 'axe_hit':
        this.tone('square', 170, 72, 0.09, 0.18 * vol);
        this.burstNoise(0.08, 920, 1.6, 0.2 * vol, 'bandpass');
        break;
      case 'tree_fall':
        this.tone('sawtooth', 120, 42, 0.42, 0.18 * vol);
        this.burstNoise(0.48, 420, 0.7, 0.28 * vol, 'lowpass');
        break;
      case 'pickaxe_hit':
        this.tone('triangle', 980 + Math.random() * 140, 420, 0.09, 0.17 * vol);
        this.burstNoise(0.06, 2400, 2.2, 0.16 * vol, 'highpass');
        break;
      case 'rock_break':
        this.burstNoise(0.28, 620, 0.7, 0.28 * vol, 'lowpass');
        this.tone('triangle', 260, 75, 0.22, 0.18 * vol);
        break;
      case 'gather_berry':
      case 'harvest_veg':
        this.burstNoise(0.09, 1450, 1.5, 0.14 * vol, 'bandpass');
        this.tone('sine', 420, 580, 0.08, 0.1 * vol);
        break;
      case 'pickup':
        this.tone('triangle', 520, 780, 0.09, 0.13 * vol);
        break;
      case 'eat':
        this.burstNoise(0.07, 980, 1.6, 0.14 * vol, 'bandpass');
        setTimeout(() => this.burstNoise(0.07, 1120, 1.5, 0.12 * vol, 'bandpass'), 150);
        setTimeout(() => this.burstNoise(0.08, 860, 1.6, 0.1 * vol, 'bandpass'), 300);
        break;
      case 'drink':
        this.tone('sine', 300, 480, 0.11, 0.11 * vol);
        setTimeout(() => this.tone('sine', 340, 520, 0.11, 0.1 * vol), 170);
        break;
      case 'craft':
        this.tone('triangle', 330, 495, 0.1, 0.15 * vol);
        setTimeout(() => this.tone('triangle', 495, 660, 0.14, 0.16 * vol), 90);
        break;
      case 'chest_open':
        this.tone('sawtooth', 160, 250, 0.12, 0.09 * vol);
        this.burstNoise(0.06, 540, 1.4, 0.08 * vol, 'bandpass');
        break;
      case 'chest_close':
        this.tone('triangle', 210, 110, 0.1, 0.14 * vol);
        break;
      case 'place_object':
        this.tone('sine', 165, 92, 0.12, 0.19 * vol);
        this.burstNoise(0.08, 620, 1.2, 0.14 * vol, 'lowpass');
        break;
      case 'fire_ignite':
        this.burstNoise(0.28, 860, 0.7, 0.22 * vol, 'bandpass');
        this.tone('triangle', 220, 420, 0.16, 0.09 * vol);
        break;
      case 'sleep_start':
        this.tone('sine', 392, 294, 0.38, 0.11 * vol);
        break;
      case 'wake_up':
        this.tone('sine', 392, 523, 0.22, 0.11 * vol);
        setTimeout(() => this.tone('sine', 523, 659, 0.28, 0.12 * vol), 160);
        break;
      case 'blocked':
        this.tone('square', 175, 130, 0.11, 0.09 * vol);
        break;
      case 'warning':
        this.tone('sine', 440, 340, 0.18, 0.08 * vol);
        break;
    }
  }

  private playCracklePop(vol: number): void {
    if (!this.ctx || !this.ambientGain || this.activeVoices >= this.maxVoices) return;
    this.burstNoise(0.025, 2200 + Math.random() * 1600, 3.0, vol, 'bandpass', this.ambientGain);
  }

  private playNightCricket(vol: number): void {
    if (!this.ctx || !this.ambientGain || this.activeVoices >= this.maxVoices) return;
    const f = 3600 + Math.random() * 350;
    this.tone('sine', f, f * 1.01, 0.045, vol, this.ambientGain);
    setTimeout(() => this.tone('sine', f, f * 1.01, 0.045, vol * 0.85, this.ambientGain ?? undefined), 75);
  }

  private playDistantBirdNote(vol: number): void {
    if (!this.ctx || !this.ambientGain || this.activeVoices >= this.maxVoices) return;
    const base = 1650 + Math.random() * 550;
    this.tone('sine', base, base * 1.24, 0.11, vol, this.ambientGain);
    setTimeout(
      () => this.tone('sine', base * 1.18, base * 0.96, 0.13, vol * 0.8, this.ambientGain ?? undefined),
      140
    );
  }

  private tone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    volume: number,
    dest?: AudioNode
  ): void {
    if (!this.ctx || !this.sfxGain) return;
    const target = dest ?? this.sfxGain;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + durationSec);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, volume), now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(g);
    g.connect(target);
    this.activeVoices++;
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      osc.disconnect();
      g.disconnect();
    };
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  private burstNoise(
    durationSec: number,
    filterFreq: number,
    q: number,
    volume: number,
    filterType: BiquadFilterType,
    dest?: AudioNode
  ): void {
    if (!this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    const target = dest ?? this.sfxGain;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.setValueAtTime(q, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, volume), now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(filter);
    filter.connect(g);
    g.connect(target);
    this.activeVoices++;
    src.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      src.disconnect();
      filter.disconnect();
      g.disconnect();
    };
    const offset = Math.random() * 1.4;
    src.start(now, offset, durationSec + 0.02);
  }

  public getLastMix(): AmbientMixInput {
    return this.lastAmbientInput;
  }
}

export const audioManager = new AudioManagerImpl();
