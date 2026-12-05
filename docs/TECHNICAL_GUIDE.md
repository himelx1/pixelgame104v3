# EIGHT V1 — Technical Guide

## Project Structure

- `src/game/config/worldConfig.ts` — Central tunable constants for world size, projection, noise frequencies, biome thresholds, hydrology, vegetation spacing, chunk streaming, camera, and player movement.
- `src/game/math/SeedManager.ts` — Deterministic seed normalization, FNV-1a + Murmur3 string hashing, Mulberry32 PRNG streams, and order-independent 2D coordinate hashes.
- `src/game/math/Noise.ts` — Seeded 2D Simplex noise, multi-octave FBM, ridged multifractal noise, domain warping, and percentile field normalization.
- `src/game/math/Isometric.ts` — True 2:1 isometric coordinate projection (`screenX = (tileX - tileY) * 32`, `screenY = (tileX + tileY) * 16 - elevTier * 8`), normalized screen-to-iso input conversion, ground-anchor depth sorting, and visible chunk bounds.
- `src/game/world/BiomeClassifier.ts` — Smooth suitability curves assigning dominant biome IDs and quantized blend weights (`0..255`).
- `src/game/world/WaterGenerator.ts` — Barnes Priority-Flood depression filling (with epsilon gradient), D8 steepest-descent flow directions, Kahn topological flow accumulation, downhill-validated widening rivers, basin lakes, flatland ponds, multi-ring depth tiers, and riparian humidity boost.
- `src/game/world/VegetationGenerator.ts` — Order-independent per-chunk placement using a jittered spatial hash grid with symmetric 1-ring priority conflict resolution.
- `src/game/world/WorldGenerator.ts` — Asynchronous incremental pipeline building the ~5.5 MB flat `TypedArray` global maps without freezing mobile browsers, plus validated Forest spawn selection.
- `src/game/assets/` — `palettes.ts`, `PixelCanvas.ts` (integer RGBA rasterizer with outlines & Bayer 4×4 dithering), and `TextureAtlasBuilder.ts` (32 layered tree textures, bushes, faceted rocks, logs, ground shadows, and 4-direction `64 × 96` player spritesheet).
- `src/game/engine/` — `ChunkRenderer.ts` (bakes each `32 × 32` chunk ground/cliff/water/shore layer to one `1024 × 602` nearest-neighbor canvas scaled `2×`, streams/unloads props and GPU textures), `PlayerController.ts` (decoupled collision & sliding), `EightScene.ts`, and `createGame.ts`.
- `src/game/storage/WorldPersistence.ts` — IndexedDB persistence (`eight-world-db`) saving only seed + player coordinates, reserving optional `extensions` fields for future survival systems.

## Procedural Generation Pipeline

1. **Elevation (`Float32Array`)**: Combines domain-warped continental FBM (`0.58`), medium hills (`0.22`), elevation-masked ridged mountain chains (`0.34`), and fine detail (`0.045`), gently tapering outer borders for river drainage. Normalized via robust percentile clamping (`1.5%..98.8%`) and discretized into terraced tiers `0..8`.
2. **Temperature & Moisture (`Float32Array`)**: Computed from independent domain-warped FBM layers. Temperature blends a seed-rotated broad climate axis and applies elevation cooling above `0.52`.
3. **Hydrology**:
   - Priority-Flood fills artificial local elevation pits with a tiny epsilon slope (`1.5e-5`) while exposing true basin depths (`filled - raw`).
   - Connected basins (lowlands below `lakeElevationThreshold` or moist depressions `> depressionLakeMinDepth`) become flat-surfaced lakes when `>= 28` tiles.
   - D8 flow directions feed an `O(N)` topological flow accumulation queue. Channels meeting `riverAccumThreshold` (`460`) trace strictly downhill, widen logarithmically by accumulated flow (`radius 0.85..2.85`), bridge diagonal steps, and connect into lakes or map outlets.
   - Local organic ponds form on gentle moist flats (`slope <= 0.018`).
   - Multi-ring BFS from shorelines computes depth tiers (`1=Shallow`, `2=Medium`, `3=Deep`).
   - Riparian BFS boosts local moisture within `9` tiles of water for natural green bank transitions.
4. **Biome Classification & Blending**: Re-evaluates continuous `normalWeight`, `desertWeight`, and `snowWeight` after riparian humidification and stores quantized weights in `Uint8Array` maps. During chunk baking, neighboring weights interpolate across each tile diamond and mix with 4×4 Bayer ordered dithering.
5. **Vegetation Density & Spawn**: Builds macro/micro density and autumn-grove noise fields. Spawn selection scans interior Forest tiles for a dry, flat `5 × 5` pad, moderate nearby vegetation (`~0.55`), and bonus proximity to a river or lake (`7..20` tiles).

## Key Configuration Settings (`src/game/config/worldConfig.ts`)

| Group | Key | Default | Effect |
| --- | --- | --- | --- |
| World | `WORLD_SIZE` / `CHUNK_SIZE` | `512` / `32` | Total grid size (`256` chunks) |
| Projection | `TILE_WIDTH` / `TILE_HEIGHT` | `64` / `32` | True 2:1 isometric tile size |
| Terraces | `MAX_ELEV_TIER` / `ELEV_STEP_PX` | `8` / `8` | Step height `< 16px` prevents rear tile occlusion |
| Biome | `snowTempCenter` / `desertMoistureCenter` | `0.27` / `0.44` | Core snow/desert climate thresholds |
| Biome | `blendSharpness` | `2.35` | Higher = crisper borders, lower = wider blends |
| Water | `lakeElevationThreshold` | `0.195` | Lowland basin flooding level |
| Water | `riverAccumThreshold` | `540` | Minimum drainage area to start a river |
| Vegetation | `treeCellSize` | `3` | Jittered grid spacing cell (tiles) |
| Streaming | `loadBufferChunks` / `unloadBufferChunks` | `1` / `2` | Visible chunk prefetch and unload margin |
| Streaming | `maxChunkBakesPerFrame` | `2` | Caps per-frame bake cost for smooth mobile FPS |
| Player | `speedTilesPerSec` | `4.8` | Normalized base walk speed (`0.78×` in shallow water) |
