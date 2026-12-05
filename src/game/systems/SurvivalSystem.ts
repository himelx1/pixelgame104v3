import { BALANCE_CONFIG } from '../config/balanceConfig';
import { ItemConsumeEffect } from '../data/ItemRegistry';
import { clamp } from '../math/Noise';

const S = BALANCE_CONFIG.SURVIVAL;

export interface SurvivalState {
  health: number; // 0..100
  hunger: number; // 0..100
  thirst: number; // 0..100
  temperature: number; // 0..100 (50 = ideal neutral comfort; <18 freezing; >82 overheating)
  stamina: number; // 0..100
  isDead: boolean;
  deathCause: string;
}

export interface SurvivalWarnings {
  lowHealth: boolean;
  lowHunger: boolean;
  lowThirst: boolean;
  cold: boolean;
  extremeCold: boolean;
  hot: boolean;
  extremeHot: boolean;
  strenuousBlocked: boolean; // stamina <= 50%
  runBlocked: boolean; // stamina < 20%
  exhausted: boolean; // stamina <= 0
}

export interface SurvivalContext {
  dtSec: number;
  biomeTempBase: number;
  desertExposure: number;
  clockTempOffset: number;
  inShallowWater: boolean;
  isSwimming: boolean;
  isRunning: boolean;
  isMoving: boolean;
  isBusyAction: boolean;
  nearbyHeatBonus: number;
  onLava?: boolean;
}

export interface SurvivalSnapshot extends SurvivalState {
  warnings: SurvivalWarnings;
  tempLabel: string;
}

/**
 * Centralized elapsed-time survival simulation driving Health, Hunger, Thirst,
 * Temperature, and Stamina with strict bounds [0..100] and exact action thresholds.
 */
export class SurvivalSystem {
  public state: SurvivalState;
  private starveTimer = 0;
  private dehydrateTimer = 0;

  constructor(initial?: Partial<SurvivalState>) {
    this.state = {
      health: clamp(initial?.health ?? 100, 0, S.MAX_VALUE),
      hunger: clamp(initial?.hunger ?? 100, 0, S.MAX_VALUE),
      thirst: clamp(initial?.thirst ?? 100, 0, S.MAX_VALUE),
      temperature: clamp(initial?.temperature ?? S.IDEAL_TEMP, 0, S.MAX_VALUE),
      stamina: clamp(initial?.stamina ?? 100, 0, S.MAX_VALUE),
      isDead: Boolean(initial?.isDead ?? false),
      deathCause: initial?.deathCause ?? '',
    };
  }

  public reset(): void {
    this.state = {
      health: 100,
      hunger: 100,
      thirst: 100,
      temperature: S.IDEAL_TEMP,
      stamina: 100,
      isDead: false,
      deathCause: '',
    };
    this.starveTimer = 0;
    this.dehydrateTimer = 0;
  }

  public loadFrom(saved: Partial<SurvivalState>): void {
    this.state.health = clamp(Number(saved.health ?? 100) || 0, 0, S.MAX_VALUE);
    this.state.hunger = clamp(Number(saved.hunger ?? 100) || 0, 0, S.MAX_VALUE);
    this.state.thirst = clamp(Number(saved.thirst ?? 100) || 0, 0, S.MAX_VALUE);
    this.state.temperature = clamp(
      Number(saved.temperature ?? S.IDEAL_TEMP) || S.IDEAL_TEMP,
      0,
      S.MAX_VALUE
    );
    this.state.stamina = clamp(Number(saved.stamina ?? 100) || 0, 0, S.MAX_VALUE);
    this.state.isDead = this.state.health <= 0;
    this.state.deathCause = this.state.isDead ? saved.deathCause || 'Survival hazard' : '';
    this.starveTimer = 0;
    this.dehydrateTimer = 0;
  }

  public respawn(): void {
    this.state.health = S.RESPAWN.health;
    this.state.hunger = S.RESPAWN.hunger;
    this.state.thirst = S.RESPAWN.thirst;
    this.state.temperature = S.RESPAWN.temperature;
    this.state.stamina = S.RESPAWN.stamina;
    this.state.isDead = false;
    this.state.deathCause = '';
    this.starveTimer = 0;
    this.dehydrateTimer = 0;
  }

  /**
   * Exact V2 rule: Above 50% permits strenuous actions (chopping, mining, entering deep water).
   * At or below 50% blocks starting strenuous actions.
   */
  public canPerformStrenuous(): boolean {
    return !this.state.isDead && this.state.stamina > S.STAMINA_STRENUOUS_MIN;
  }

  /**
   * Exact V2 rule: Below 20% disables running.
   */
  public canRun(): boolean {
    return !this.state.isDead && this.state.stamina >= S.STAMINA_RUN_MIN;
  }

  public canJump(): boolean {
    return !this.state.isDead && this.state.stamina >= S.STAMINA_JUMP_COST;
  }

  public canLightGather(): boolean {
    return !this.state.isDead && this.state.stamina > 0;
  }

  public isHungerFull(): boolean {
    return this.state.hunger >= S.MAX_VALUE - 0.05;
  }

  public consumeStamina(amount: number): boolean {
    if (this.state.isDead) return false;
    if (this.state.stamina < amount && amount > 0 && this.state.stamina <= 0) {
      return false;
    }
    this.state.stamina = clamp(this.state.stamina - amount, 0, S.MAX_VALUE);
    return true;
  }

  public applyConsumeEffect(effect: ItemConsumeEffect): void {
    if (this.state.isDead) return;
    if (effect.hunger) {
      this.state.hunger = clamp(this.state.hunger + effect.hunger, 0, S.MAX_VALUE);
      if (this.state.hunger > 0) this.starveTimer = 0;
    }
    if (effect.thirst) {
      this.state.thirst = clamp(this.state.thirst + effect.thirst, 0, S.MAX_VALUE);
      if (this.state.thirst > 0) this.dehydrateTimer = 0;
    }
    if (effect.stamina) {
      this.state.stamina = clamp(this.state.stamina + effect.stamina, 0, S.MAX_VALUE);
    }
    if (effect.health) {
      this.state.health = clamp(this.state.health + effect.health, 0, S.MAX_VALUE);
    }
    if (effect.temperature) {
      this.state.temperature = clamp(
        this.state.temperature + effect.temperature,
        0,
        S.MAX_VALUE
      );
    }
  }

  public applyDirectDrink(thirstGain: number): void {
    if (this.state.isDead) return;
    this.state.thirst = clamp(this.state.thirst + thirstGain, 0, S.MAX_VALUE);
    this.state.temperature = clamp(this.state.temperature - 2, 0, S.MAX_VALUE);
    if (this.state.thirst > 0) this.dehydrateTimer = 0;
  }

  /**
   * Sleep recovery: restores stamina and modest health, gently moves temperature toward
   * comfort, and deducts light overnight hunger/thirst (never magically maxes all bars).
   */
  public applySleepRecovery(): void {
    if (this.state.isDead) return;
    const r = S.SLEEP_RECOVERY;
    this.state.stamina = clamp(this.state.stamina + r.staminaGain, 0, S.MAX_VALUE);
    if (this.state.hunger > 15 && this.state.thirst > 15) {
      this.state.health = clamp(this.state.health + r.healthGain, 0, S.MAX_VALUE);
    }
    this.state.hunger = clamp(this.state.hunger - r.hungerCost, 5, S.MAX_VALUE);
    this.state.thirst = clamp(this.state.thirst - r.thirstCost, 5, S.MAX_VALUE);
    this.state.temperature = clamp(
      this.state.temperature + (S.IDEAL_TEMP - this.state.temperature) * r.tempNudge,
      0,
      S.MAX_VALUE
    );
  }

  /**
   * Movement speed multiplier imposed by severe dehydration, extreme cold, or low stamina.
   */
  public getMovementPenaltyMultiplier(): number {
    let mult = 1.0;
    if (this.state.stamina <= 0) {
      mult *= BALANCE_CONFIG.MOVEMENT.LOW_STAMINA_WALK_MULT;
    }
    if (this.state.thirst <= S.CRITICAL_WARNING) {
      mult *= BALANCE_CONFIG.MOVEMENT.SEVERE_THIRST_SPEED_MULT;
    }
    if (this.state.temperature <= S.COLD_EXTREME) {
      mult *= BALANCE_CONFIG.MOVEMENT.EXTREME_COLD_SPEED_MULT;
    }
    return mult;
  }

  /**
   * Advance all 5 survival meters using elapsed real-world seconds.
   * Returns newly triggered health damage flag for subtle feedback.
   */
  public update(ctx: SurvivalContext): { tookHazardDamage: boolean } {
    if (this.state.isDead) return { tookHazardDamage: false };
    const dt = Math.min(0.25, Math.max(0, ctx.dtSec));
    if (dt <= 0) return { tookHazardDamage: false };

    const st = this.state;

    // 1. Gradual environmental body temperature steering (9-biome blended climate + altitude + geothermal)
    const biomeTemp = ctx.biomeTempBase;

    let waterCool = 0;
    if (ctx.isSwimming) waterCool = S.SWIM_COOL_OFFSET;
    else if (ctx.inShallowWater) waterCool = S.WATER_COOL_OFFSET;

    const lavaHeat = ctx.onLava ? S.LAVA_HEAT_BONUS : 0;
    const targetTemp = clamp(
      biomeTemp + ctx.clockTempOffset + waterCool + ctx.nearbyHeatBonus + lavaHeat,
      4,
      98
    );
    const tempDelta = targetTemp - st.temperature;
    const maxStep = S.TEMP_CHANGE_RATE * dt;
    if (Math.abs(tempDelta) <= maxStep) {
      st.temperature = targetTemp;
    } else {
      st.temperature = clamp(
        st.temperature + Math.sign(tempDelta) * maxStep,
        0,
        S.MAX_VALUE
      );
    }

    // 2. Hunger & Thirst depletion
    const exerting = ctx.isRunning || ctx.isSwimming || ctx.isBusyAction;
    const hungerRate = S.HUNGER_DRAIN_PER_SEC * (exerting ? S.EXERTION_HUNGER_MULT : 1.0);
    const heatMult = st.temperature >= S.HOT_WARNING ? S.HEAT_THIRST_MULTIPLIER : 1.0;
    const thirstRate =
      S.THIRST_DRAIN_PER_SEC *
      (exerting ? S.EXERTION_THIRST_MULT : 1.0) *
      heatMult;

    st.hunger = clamp(st.hunger - hungerRate * dt, 0, S.MAX_VALUE);
    st.thirst = clamp(st.thirst - thirstRate * dt, 0, S.MAX_VALUE);

    // 3. Stamina drain & recovery
    if (ctx.isSwimming) {
      st.stamina = clamp(st.stamina - S.STAMINA_SWIM_DRAIN_PER_SEC * dt, 0, S.MAX_VALUE);
    } else if (ctx.isRunning && ctx.isMoving) {
      const desertMult = 1 + ctx.desertExposure * (S.STAMINA_DESERT_RUN_MULT - 1);
      st.stamina = clamp(
        st.stamina - S.STAMINA_RUN_DRAIN_PER_SEC * desertMult * dt,
        0,
        S.MAX_VALUE
      );
    } else if (!ctx.isBusyAction) {
      let regen = ctx.isMoving
        ? S.STAMINA_WALK_REGEN_PER_SEC
        : S.STAMINA_IDLE_REGEN_PER_SEC;
      if (st.hunger <= S.LOW_WARNING) regen *= S.STAMINA_LOW_FOOD_REGEN_MULT;
      if (st.thirst <= S.LOW_WARNING) regen *= S.STAMINA_LOW_WATER_REGEN_MULT;
      st.stamina = clamp(st.stamina + regen * dt, 0, S.MAX_VALUE);
    }

    // 4. Health hazards (never drains during normal safe walking!)
    let hpDrain = 0;
    let cause = '';

    if (ctx.onLava) {
      hpDrain += S.LAVA_HP_DRAIN_PER_SEC;
      cause = 'Molten lava';
    }

    if (st.hunger <= 0) {
      this.starveTimer += dt;
      if (this.starveTimer >= S.STARVE_GRACE_SEC) {
        hpDrain += S.STARVE_HP_DRAIN_PER_SEC;
        cause = cause || 'Starvation';
      }
    } else {
      this.starveTimer = 0;
    }

    if (st.thirst <= 0) {
      this.dehydrateTimer += dt;
      if (this.dehydrateTimer >= S.DEHYDRATE_GRACE_SEC) {
        hpDrain += S.DEHYDRATE_HP_DRAIN_PER_SEC;
        cause = cause ? (cause === 'Starvation' ? 'Starvation & dehydration' : cause) : 'Severe dehydration';
      }
    } else {
      this.dehydrateTimer = 0;
    }

    if (st.temperature <= S.COLD_EXTREME) {
      hpDrain += S.COLD_HP_DRAIN_PER_SEC;
      cause = cause || 'Extreme cold';
    } else if (st.temperature >= S.HOT_EXTREME) {
      hpDrain += S.HEAT_HP_DRAIN_PER_SEC;
      cause = cause || 'Extreme heat';
    }

    if (ctx.isSwimming && st.stamina <= 0) {
      hpDrain += S.DROWNING_HP_DRAIN_PER_SEC;
      cause = 'Exhaustion while swimming';
    }

    if (hpDrain > 0) {
      st.health = clamp(st.health - hpDrain * dt, 0, S.MAX_VALUE);
      if (st.health <= 0) {
        st.isDead = true;
        st.deathCause = cause || 'Environmental hazard';
      }
      return { tookHazardDamage: true };
    }

    // Gentle recovery when fed, hydrated, and thermally comfortable
    if (
      st.health < S.MAX_VALUE &&
      st.hunger >= S.REGEN_MIN_HUNGER &&
      st.thirst >= S.REGEN_MIN_THIRST &&
      st.temperature > S.COLD_WARNING &&
      st.temperature < S.HOT_WARNING
    ) {
      st.health = clamp(st.health + S.REGEN_HP_PER_SEC * dt, 0, S.MAX_VALUE);
    }

    return { tookHazardDamage: false };
  }

  public getWarnings(): SurvivalWarnings {
    const st = this.state;
    return {
      lowHealth: st.health <= S.LOW_WARNING,
      lowHunger: st.hunger <= S.LOW_WARNING,
      lowThirst: st.thirst <= S.LOW_WARNING,
      cold: st.temperature <= S.COLD_WARNING,
      extremeCold: st.temperature <= S.COLD_EXTREME,
      hot: st.temperature >= S.HOT_WARNING,
      extremeHot: st.temperature >= S.HOT_EXTREME,
      strenuousBlocked: st.stamina <= S.STAMINA_STRENUOUS_MIN,
      runBlocked: st.stamina < S.STAMINA_RUN_MIN,
      exhausted: st.stamina <= 0,
    };
  }

  public getTempLabel(): string {
    const t = this.state.temperature;
    if (t <= S.COLD_EXTREME) return 'Freezing';
    if (t <= S.COLD_WARNING) return 'Chilly';
    if (t >= S.HOT_EXTREME) return 'Scorching';
    if (t >= S.HOT_WARNING) return 'Hot';
    return 'Mild';
  }

  public getSnapshot(): SurvivalSnapshot {
    return {
      health: Math.round(this.state.health * 10) / 10,
      hunger: Math.round(this.state.hunger * 10) / 10,
      thirst: Math.round(this.state.thirst * 10) / 10,
      temperature: Math.round(this.state.temperature * 10) / 10,
      stamina: Math.round(this.state.stamina * 10) / 10,
      isDead: this.state.isDead,
      deathCause: this.state.deathCause,
      warnings: this.getWarnings(),
      tempLabel: this.getTempLabel(),
    };
  }
}
