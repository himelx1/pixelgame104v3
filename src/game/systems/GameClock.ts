import { BALANCE_CONFIG } from '../config/balanceConfig';
import { clamp01, lerp } from '../math/Noise';

const {
  DAY_DURATION_REAL_SEC,
  MINUTES_PER_DAY,
  START_DAY,
  START_MINUTE,
  SLEEP_START_MINUTE,
  SLEEP_END_MINUTE,
  WAKE_MINUTE,
} = BALANCE_CONFIG.CLOCK;

// Exact rate: 1440 game minutes / 480 real seconds = 3.0 game min/real sec (1 game hour = 20 real sec)
export const GAME_MINUTES_PER_REAL_SEC = MINUTES_PER_DAY / DAY_DURATION_REAL_SEC;

export type DayPhase =
  | 'Early Morning'
  | 'Sunrise'
  | 'Morning'
  | 'Midday'
  | 'Afternoon'
  | 'Sunset'
  | 'Evening'
  | 'Night';

export interface LightingSample {
  /** Tint overlay color (RGB 0..255) blended over scene */
  r: number;
  g: number;
  b: number;
  /** Overlay opacity [0..0.68] — kept readable on mobile screens even at midnight */
  alpha: number;
  /** Normalized darkness [0..1] driving campfire warm glow strength */
  darkness: number;
  /** Temperature shift in comfort units (-14 at deep night .. +10 at midday) */
  tempOffset: number;
  phase: DayPhase;
  isNight: boolean;
}

interface LightKeyframe {
  minute: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  darkness: number;
  tempOffset: number;
}

const LIGHT_KEYFRAMES: readonly LightKeyframe[] = [
  { minute: 0, r: 10, g: 18, b: 44, alpha: 0.62, darkness: 1.0, tempOffset: -13 },
  { minute: 240, r: 12, g: 22, b: 48, alpha: 0.58, darkness: 0.94, tempOffset: -15 }, // 4:00 AM
  { minute: 330, r: 46, g: 38, b: 68, alpha: 0.36, darkness: 0.58, tempOffset: -9 }, // 5:30 AM early dawn
  { minute: 390, r: 242, g: 146, b: 82, alpha: 0.18, darkness: 0.25, tempOffset: -4 }, // 6:30 AM sunrise
  { minute: 480, r: 255, g: 230, b: 175, alpha: 0.05, darkness: 0.04, tempOffset: 2 }, // 8:00 AM morning
  { minute: 720, r: 255, g: 255, b: 255, alpha: 0.0, darkness: 0.0, tempOffset: 9 }, // 12:00 PM midday
  { minute: 960, r: 255, g: 224, b: 160, alpha: 0.06, darkness: 0.06, tempOffset: 7 }, // 4:00 PM afternoon
  { minute: 1095, r: 235, g: 112, b: 64, alpha: 0.24, darkness: 0.34, tempOffset: 0 }, // 6:15 PM sunset
  { minute: 1170, r: 42, g: 34, b: 74, alpha: 0.44, darkness: 0.72, tempOffset: -6 }, // 7:30 PM evening
  { minute: 1260, r: 12, g: 20, b: 48, alpha: 0.60, darkness: 0.96, tempOffset: -11 }, // 9:00 PM night
  { minute: 1440, r: 10, g: 18, b: 44, alpha: 0.62, darkness: 1.0, tempOffset: -13 }, // 12:00 AM wrap
];

export interface ClockSnapshot {
  day: number;
  minuteOfDay: number;
  totalGameMinutes: number;
  formattedTime: string; // e.g. "6:00 AM", "12:30 PM", "7:45 PM"
  period: 'AM' | 'PM';
  hour12: number;
  minute: number;
  phase: DayPhase;
  canSleep: boolean;
  isNight: boolean;
}

/**
 * Check exact sleeping schedule: 8:00 PM (1200) through 5:59 AM (359.999).
 * Strictly false at 7:59 PM (1199) and at/after 6:00 AM (360).
 */
export function isSleepAllowedAtMinute(minuteOfDay: number): boolean {
  const m = ((minuteOfDay % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const wholeMin = Math.floor(m);
  return wholeMin >= SLEEP_START_MINUTE || wholeMin < SLEEP_END_MINUTE;
}

/**
 * Format minute of day [0..1440) into conventional 12-hour AM/PM clock string.
 */
export function formatGameTime12h(minuteOfDay: number): {
  formatted: string;
  hour12: number;
  minute: number;
  period: 'AM' | 'PM';
} {
  const wrapped = ((minuteOfDay % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const totalWholeMin = Math.floor(wrapped);
  const hour24 = Math.floor(totalWholeMin / 60) % 24;
  const minute = totalWholeMin % 60;
  const period: 'AM' | 'PM' = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const minStr = minute < 10 ? `0${minute}` : `${minute}`;
  return {
    formatted: `${hour12}:${minStr} ${period}`,
    hour12,
    minute,
    period,
  };
}

export function getDayPhase(minuteOfDay: number): DayPhase {
  const h = (((minuteOfDay % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY) / 60;
  if (h >= 4.5 && h < 5.75) return 'Early Morning';
  if (h >= 5.75 && h < 7.25) return 'Sunrise';
  if (h >= 7.25 && h < 11.25) return 'Morning';
  if (h >= 11.25 && h < 14.5) return 'Midday';
  if (h >= 14.5 && h < 17.5) return 'Afternoon';
  if (h >= 17.5 && h < 19.25) return 'Sunset';
  if (h >= 19.25 && h < 20.75) return 'Evening';
  return 'Night';
}

/**
 * FPS-independent elapsed-time game clock.
 * 1 full 24-hour game day = exactly 480 real-world seconds (8 minutes).
 */
export class GameClock {
  public day: number;
  public minuteOfDay: number;

  constructor(day: number = START_DAY, minuteOfDay: number = START_MINUTE) {
    this.day = Math.max(1, Math.floor(day));
    this.minuteOfDay = ((minuteOfDay % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  }

  public reset(day: number = START_DAY, minuteOfDay: number = START_MINUTE): void {
    this.day = Math.max(1, Math.floor(day));
    this.minuteOfDay = ((minuteOfDay % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  }

  /**
   * Advance clock by real elapsed seconds (paused when game is paused).
   */
  public advance(realDeltaSec: number): void {
    if (realDeltaSec <= 0 || !Number.isFinite(realDeltaSec)) return;
    this.minuteOfDay += realDeltaSec * GAME_MINUTES_PER_REAL_SEC;
    while (this.minuteOfDay >= MINUTES_PER_DAY) {
      this.minuteOfDay -= MINUTES_PER_DAY;
      this.day += 1;
    }
  }

  public get totalGameMinutes(): number {
    return (this.day - 1) * MINUTES_PER_DAY + this.minuteOfDay;
  }

  public canSleep(): boolean {
    return isSleepAllowedAtMinute(this.minuteOfDay);
  }

  /**
   * Compute exact totalGameMinutes corresponding to upcoming 6:00 AM wake-up.
   * Crossing midnight (8:00 PM..11:59 PM) advances to next day's 6:00 AM;
   * already past midnight (12:00 AM..5:59 AM) wakes at same day's 6:00 AM.
   */
  public getWakeTargetTotalGameMinutes(): number {
    if (this.minuteOfDay >= SLEEP_START_MINUTE) {
      return this.day * MINUTES_PER_DAY + WAKE_MINUTE;
    }
    return (this.day - 1) * MINUTES_PER_DAY + WAKE_MINUTE;
  }

  /**
   * Advance toward targetTotalGameMinutes by at most deltaGameMinutes without ever overshooting.
   * Returns true once target is reached.
   */
  public stepTowardTotalMinutes(
    targetTotalGameMinutes: number,
    deltaGameMinutes: number
  ): boolean {
    const step = Math.max(0, Number.isFinite(deltaGameMinutes) ? deltaGameMinutes : 0);
    const nextTotal = Math.min(
      targetTotalGameMinutes,
      this.totalGameMinutes + step
    );
    const clampedTotal = Math.max(0, nextTotal);
    const nextDay = Math.floor(clampedTotal / MINUTES_PER_DAY) + 1;
    const nextMinute = clampedTotal - (nextDay - 1) * MINUTES_PER_DAY;
    this.day = nextDay;
    this.minuteOfDay = nextMinute;

    if (clampedTotal >= targetTotalGameMinutes - 1e-4) {
      const exactDay = Math.floor(targetTotalGameMinutes / MINUTES_PER_DAY) + 1;
      this.day = exactDay;
      this.minuteOfDay = targetTotalGameMinutes - (exactDay - 1) * MINUTES_PER_DAY;
      return true;
    }
    return false;
  }

  /**
   * Instant jump helper to 6:00 AM upon sleeping.
   * Increments day only when going to sleep before midnight (8:00 PM .. 11:59 PM).
   */
  public advanceToMorning(): number {
    const before = this.totalGameMinutes;
    const target = this.getWakeTargetTotalGameMinutes();
    this.stepTowardTotalMinutes(target, target - before);
    return Math.max(0, this.totalGameMinutes - before);
  }

  /**
   * Smoothly interpolate ambient overlay color, darkness, and temperature shift.
   */
  public sampleLighting(
    biomeDesertWeight = 0,
    biomeSnowWeight = 0,
    biomeVolcanicWeight = 0
  ): LightingSample {
    const m = this.minuteOfDay;
    let prev = LIGHT_KEYFRAMES[0];
    let next = LIGHT_KEYFRAMES[LIGHT_KEYFRAMES.length - 1];

    for (let i = 0; i < LIGHT_KEYFRAMES.length - 1; i++) {
      if (m >= LIGHT_KEYFRAMES[i].minute && m <= LIGHT_KEYFRAMES[i + 1].minute) {
        prev = LIGHT_KEYFRAMES[i];
        next = LIGHT_KEYFRAMES[i + 1];
        break;
      }
    }

    const span = Math.max(1e-4, next.minute - prev.minute);
    const rawT = clamp01((m - prev.minute) / span);
    // Smoothstep easing prevents harsh slope transitions at dawn/dusk
    const t = rawT * rawT * (3 - 2 * rawT);

    let r = lerp(prev.r, next.r, t);
    let g = lerp(prev.g, next.g, t);
    let b = lerp(prev.b, next.b, t);
    let alpha = lerp(prev.alpha, next.alpha, t);
    const darkness = lerp(prev.darkness, next.darkness, t);
    let tempOffset = lerp(prev.tempOffset, next.tempOffset, t);

    // Subtle biome lighting personality following the exact same global clock
    if (biomeDesertWeight > 0.05) {
      // Slightly warmer golden sunlit haze in daytime desert, crisper desert night swing
      r = lerp(r, Math.min(255, r + 14), biomeDesertWeight * (1 - darkness));
      tempOffset += biomeDesertWeight * (darkness > 0.5 ? -8 : 7);
    }
    if (biomeSnowWeight > 0.05) {
      // Soft moonlight snow reflection makes snow nights slightly brighter & cooler blue
      b = lerp(b, Math.min(255, b + 20), biomeSnowWeight * 0.5);
      alpha = lerp(alpha, alpha * 0.86, biomeSnowWeight * darkness);
      tempOffset -= biomeSnowWeight * 4;
    }
    if (biomeVolcanicWeight > 0.05) {
      // Subtle volcanic ember horizon tint at night
      r = lerp(r, Math.min(255, r + 24), biomeVolcanicWeight * darkness * 0.55);
      g = lerp(g, Math.min(255, g + 6), biomeVolcanicWeight * darkness * 0.3);
      tempOffset += biomeVolcanicWeight * 4;
    }

    const phase = getDayPhase(m);
    return {
      r: Math.round(r),
      g: Math.round(g),
      b: Math.round(b),
      alpha,
      darkness,
      tempOffset,
      phase,
      isNight: darkness >= 0.52,
    };
  }

  public getSnapshot(): ClockSnapshot {
    const f = formatGameTime12h(this.minuteOfDay);
    const phase = getDayPhase(this.minuteOfDay);
    const isNight = this.minuteOfDay >= 19.5 * 60 || this.minuteOfDay < 5.75 * 60;
    return {
      day: this.day,
      minuteOfDay: this.minuteOfDay,
      totalGameMinutes: this.totalGameMinutes,
      formattedTime: f.formatted,
      period: f.period,
      hour12: f.hour12,
      minute: f.minute,
      phase,
      canSleep: this.canSleep(),
      isNight,
    };
  }
}
