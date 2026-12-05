/**
 * Central configuration for EIGHT V3 procedural world generation (1024 x 1024),
 * isometric projection, chunk streaming, and movement.
 */
export const WORLD_CONFIG = {
  // Logical world grid (1024 x 1024 = 1,048,576 tiles, 32 x 32 = 1,024 chunks)
  WORLD_SIZE: 1024,
  CHUNK_SIZE: 32,
  CHUNKS_PER_SIDE: 32, // 1024 / 32

  // True 2:1 isometric logical tile dimensions (in screen pixels at zoom 1)
  TILE_WIDTH: 64,
  TILE_HEIGHT: 32,
  TILE_HALF_W: 32,
  TILE_HALF_H: 16,

  // Pixel art grid: every art pixel is rendered 2x2 logical screen pixels
  // so tiles, cliffs, trees, bushes, rocks, and character share 1 uniform density.
  ART_SCALE: 2,
  ART_TILE_W: 32,
  ART_TILE_H: 16,
  ART_TILE_HALF_W: 16,
  ART_TILE_HALF_H: 8,

  // Discrete terrain elevation tiers (0..12)
  // Step height is 4 art-px = 8 screen-px (< TILE_HALF_H = 16) so cliffs look crisp
  // and terraced across lowlands, plateaus, hills, and towering alpine/volcanic peaks.
  MAX_ELEV_TIER: 12,
  ELEV_STEP_ART_PX: 4,
  ELEV_STEP_PX: 8,

  // Noise & multi-stage geographical foundation parameters (tuned for 1024 x 1024 scale)
  ELEVATION: {
    continentFreq: 0.0023,
    continentOctaves: 4,
    continentPersistence: 0.52,
    continentLacunarity: 2.05,
    warpFreq: 0.003,
    warpAmp: 78,
    hillFreq: 0.011,
    hillOctaves: 3,
    ridgeFreq: 0.0046,
    ridgeOctaves: 4,
    plateauFreq: 0.0062,
    detailFreq: 0.048,
    detailAmp: 0.04,
    lowlandThreshold: 0.30,
    hillThreshold: 0.58,
    mountainThreshold: 0.74,
    volcanicZoneFreq: 0.0028,
    volcanicCountMin: 2,
    volcanicCountMax: 4,
  },

  TEMPERATURE: {
    regionalFreq: 0.0021,
    regionalOctaves: 4,
    regionalPersistence: 0.5,
    regionalLacunarity: 2.0,
    warpFreq: 0.0028,
    warpAmp: 64,
    localFreq: 0.02,
    localAmp: 0.06,
    latitudeStrength: 0.36,
    elevationCoolingStart: 0.50,
    elevationCoolingRate: 1.02,
  },

  MOISTURE: {
    regionalFreq: 0.0023,
    regionalOctaves: 4,
    regionalPersistence: 0.52,
    regionalLacunarity: 2.0,
    warpFreq: 0.0031,
    warpAmp: 68,
    mediumFreq: 0.011,
    mediumAmp: 0.16,
    localFreq: 0.036,
    localAmp: 0.05,
    waterHumidityRadius: 11,
    waterHumidityBoost: 0.25,
    orographicGain: 0.14,
  },

  // Biome classifier transition & rarity tuning
  BIOME: {
    blendWidth: 0.14,
    blendSharpness: 2.2,
  },

  // Hydrology, waterfalls & volcanic lava parameters (scaled for 1024 x 1024)
  WATER: {
    lakeElevationThreshold: 0.185,
    depressionLakeMinDepth: 0.019,
    minLakeTiles: 44,
    riverAccumThreshold: 760,
    majorRiverAccumThreshold: 3600,
    wideRiverAccumThreshold: 12000,
    minSourceElevation: 0.56,
    maxExtraSources: 14,
    pondCountTarget: 150,
    pondMinMoisture: 0.54,
    pondMinElev: 0.22,
    pondMaxElev: 0.54,
    pondMaxSlope: 0.018,
    pondMinSpacing: 26,
    swampPoolCountTarget: 70,
    oasisCountTarget: 16,
  },

  // Paths, clearings, mountain passes & named landmarks
  PATHS: {
    landmarkCountTarget: 12,
    clearingCountTarget: 22,
    minLandmarkSpacing: 150,
  },

  // Exploration map & fog of war (2:1 downsampled 512 x 512 grid over 1024 x 1024 tiles)
  EXPLORATION: {
    GRID_SIZE: 512,
    TILE_RATIO: 2,
    BASE_REVEAL_RADIUS_TILES: 18,
    HIGHLAND_REVEAL_BONUS_PER_TIER: 1.25,
    LANDMARK_DISCOVER_RADIUS_TILES: 18,
  },

  // Vegetation placement & density parameters
  VEGETATION: {
    densityFreq: 0.016,
    densityOctaves: 3,
    microDensityFreq: 0.068,
    treeCellSize: 3,
    treeMinDistForest: 2.0,
    treeMinDistJungle: 1.72,
    treeMinDistOrchard: 2.15,
    treeMinDistDesert: 3.1,
    treeMinDistSnow: 2.4,
    treeMinDistSwamp: 2.65,
    autumnPatchFreq: 0.011,
  },

  // Chunk streaming & camera
  STREAMING: {
    loadBufferChunks: 1,
    unloadBufferChunks: 2,
    maxChunkBakesPerFrame: 2,
    maxCachedPropChunks: 160,
  },

  CAMERA: {
    defaultZoom: 1.0,
    minZoom: 0.45,
    maxZoom: 2.25,
    zoomStep: 0.25,
    followLerp: 0.14,
  },

  // Player movement
  PLAYER: {
    speedTilesPerSec: 4.8,
    collisionRadius: 0.28,
    worldEdgeMargin: 4,
    spawnEdgeMargin: 96,
  },
} as const;
