/**
 * Central balancing & gameplay configuration for EIGHT V3.
 * Preserves V2.1 survival & workstation pacing while adding 9-biome climate,
 * slope/trail speed, volcanic heat/lava hazard, and V3 save versioning.
 */
export const BALANCE_CONFIG = {
  SAVE_VERSION: 3,
  WORLD_GEN_VERSION: 3,
  AUTO_SAVE_INTERVAL_SEC: 20,

  // Exact day/night cycle: 8 real-world minutes = 24 game hours (1 game hour = 20 real sec)
  CLOCK: {
    DAY_DURATION_REAL_SEC: 480,
    MINUTES_PER_DAY: 1440,
    START_DAY: 1,
    START_MINUTE: 7 * 60, // 7:00 AM
    SLEEP_START_MINUTE: 20 * 60, // 8:00 PM (inclusive)
    SLEEP_END_MINUTE: 6 * 60, // 6:00 AM (exclusive)
    WAKE_MINUTE: 6 * 60, // 6:00 AM
    SLEEP_DURATION_SEC: 2.6,
    SLEEP_WAKE_HOLD_SEC: 0.45,
  },

  // Survival bars (0..100; temperature 50 = ideal neutral comfort)
  SURVIVAL: {
    MAX_VALUE: 100,
    IDEAL_TEMP: 50,
    COLD_WARNING: 30,
    COLD_EXTREME: 18,
    HOT_WARNING: 70,
    HOT_EXTREME: 82,
    LOW_WARNING: 25,
    CRITICAL_WARNING: 12,

    // Depletion per real-world second (comfortable survival pacing)
    HUNGER_DRAIN_PER_SEC: 0.14,
    THIRST_DRAIN_PER_SEC: 0.19,
    HEAT_THIRST_MULTIPLIER: 1.85,
    EXERTION_HUNGER_MULT: 1.45,
    EXERTION_THIRST_MULT: 1.55,

    // Sustained zero-bar damage delay & HP loss per second
    STARVE_GRACE_SEC: 4,
    DEHYDRATE_GRACE_SEC: 4,
    STARVE_HP_DRAIN_PER_SEC: 1.6,
    DEHYDRATE_HP_DRAIN_PER_SEC: 2.1,
    COLD_HP_DRAIN_PER_SEC: 1.8,
    HEAT_HP_DRAIN_PER_SEC: 1.6,
    DROWNING_HP_DRAIN_PER_SEC: 2.8,
    LAVA_HP_DRAIN_PER_SEC: 22.0,
    LAVA_HEAT_BONUS: 42,

    // Gentle passive health regen when well-fed, hydrated, and comfortable
    REGEN_MIN_HUNGER: 70,
    REGEN_MIN_THIRST: 70,
    REGEN_HP_PER_SEC: 0.35,

    // Temperature steering speed (units per second toward ambient target)
    TEMP_CHANGE_RATE: 1.8,
    CAMPFIRE_WARM_RADIUS: 5.5,
    CAMPFIRE_WARM_BONUS: 26,
    FURNACE_WARM_RADIUS: 4.0,
    FURNACE_WARM_BONUS: 16,
    WATER_COOL_OFFSET: -12,
    SWIM_COOL_OFFSET: -18,
    ALTITUDE_COOL_PER_TIER: -0.9,

    // Ambient baseline biome temperatures across all 9 V3 biomes (0..100 comfort scale)
    BIOME_BASE_TEMP: {
      forest: 51,
      desert: 76,
      snow: 21,
      meadow: 54,
      fruit_grove: 55,
      jungle: 68,
      swamp: 47,
      rocky_highlands: 41,
      volcanic: 81,
    },

    // Stamina exact action thresholds
    STAMINA_STRENUOUS_MIN: 50,
    STAMINA_RUN_MIN: 20,
    STAMINA_RUN_DRAIN_PER_SEC: 10.5,
    STAMINA_DESERT_RUN_MULT: 1.25,
    STAMINA_SWIM_DRAIN_PER_SEC: 6.2,
    STAMINA_JUMP_COST: 7,
    STAMINA_CHOP_COST: 9,
    STAMINA_MINE_COST: 10,
    STAMINA_GATHER_COST: 2.5,

    // Stamina recovery per real second
    STAMINA_IDLE_REGEN_PER_SEC: 12.5,
    STAMINA_WALK_REGEN_PER_SEC: 5.2,
    STAMINA_LOW_FOOD_REGEN_MULT: 0.48,
    STAMINA_LOW_WATER_REGEN_MULT: 0.45,

    // Sleep recovery
    SLEEP_RECOVERY: {
      staminaGain: 50,
      healthGain: 18,
      hungerCost: 10,
      thirstCost: 12,
      tempNudge: 0.65,
    },

    // Respawn values after defeat
    RESPAWN: {
      health: 65,
      hunger: 55,
      thirst: 55,
      temperature: 50,
      stamina: 80,
    },
  },

  // Movement speeds & biome modifiers across all 9 V3 biomes
  MOVEMENT: {
    BASE_WALK_SPEED: 4.5,
    RUN_SPEED_MULT: 1.56,
    LOW_STAMINA_WALK_MULT: 0.72,
    SEVERE_THIRST_SPEED_MULT: 0.8,
    EXTREME_COLD_SPEED_MULT: 0.82,
    EMERGENCY_SWIM_MULT: 0.68,

    BIOME_MOD: {
      forest: 1.0,
      desert: 0.88,
      snow: 0.79,
      meadow: 1.04,
      fruit_grove: 1.0,
      jungle: 0.92,
      swamp: 0.82,
      rocky_highlands: 0.94,
      volcanic: 0.9,
    },
    PATH_SPEED_MULT: 1.12,
    UPHILL_SLOPE_MULT: 0.84,
    FROZEN_ICE_MULT: 0.96,
    SHALLOW_WATER_MULT: 0.72,
    DEEP_WATER_SWIM_MULT: 0.6,

    JUMP_DURATION_SEC: 0.44,
    JUMP_PEAK_PX: 26,
    LAND_DURATION_SEC: 0.12,
    WATER_TRANSITION_SEC: 0.2,
  },

  // Inventory & Storage
  INVENTORY: {
    PLAYER_SLOTS: 24,
    MAX_STACK_SIZE: 64,
    CHEST_SLOTS: 16,
  },

  // Resource nodes, interaction range & durability
  INTERACTION: {
    RANGE_TILES: 2.15,
    WATER_RANGE_TILES: 1.85,
    WORKSTATION_RANGE_TILES: 2.35,
    PLACEMENT_MAX_RANGE: 4.2,

    CHOP_SWING_SEC: 0.56,
    MINE_SWING_SEC: 0.62,
    GATHER_SEC: 0.46,
    PICKUP_SEC: 0.28,
    EAT_SEC: 0.68,
    DRINK_SEC: 0.62,
    CRAFT_ANIM_SEC: 0.52,
    INTERACT_ANIM_SEC: 0.26,

    TREE_HP: 4,
    ROCK_HP: 4,
    COAL_ROCK_HP: 5,

    FRUIT_REGEN_GAME_MIN: 960,
    BERRY_REGEN_GAME_MIN: 720,
    VEG_REGEN_GAME_MIN: 1080,
    GROUND_REGEN_GAME_MIN: 1440,

    DROP_PICKUP_DELAY_SEC: 0.55,
    DROP_PICKUP_RADIUS_TILES: 1.25,

    DIRECT_DRINK_THIRST: 26,
  },

  // Campfire & Furnace fuel burn times (real-world seconds)
  WORKSTATIONS: {
    CAMPFIRE_COOK_CHECK_INTERVAL: 0.1,
    FUEL_BURN_SEC: {
      branch: 18,
      plank: 28,
      wood: 45,
      charcoal: 90,
      coal: 120,
    } as Record<string, number>,
  },

  // Visual environmental effects pooling
  EFFECTS: {
    MAX_FOOTPRINTS: 96,
    MAX_PARTICLES: 120,
    FOOTPRINT_STEP_DIST: 0.58,
    FOOTPRINT_LIFETIME_SEC: {
      grass: 2.4,
      sand: 7.5,
      snow: 11.0,
      stone: 2.2,
      mud: 8.5,
      ice: 5.5,
      ash: 6.5,
    },
  },
} as const;
