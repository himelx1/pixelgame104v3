import { WORLD_CONFIG } from '../config/worldConfig';

const { TILE_HALF_W, TILE_HALF_H, ELEV_STEP_PX, CHUNK_SIZE, CHUNKS_PER_SIDE } = WORLD_CONFIG;

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface TilePoint {
  tileX: number;
  tileY: number;
}

/**
 * True 2:1 isometric projection:
 *   screenX = (tileX - tileY) * 32
 *   screenY = (tileX + tileY) * 16
 * Elevation adjustment is applied separately to Y.
 */
export function tileToScreen(tileX: number, tileY: number, elevTier = 0): ScreenPoint {
  return {
    x: (tileX - tileY) * TILE_HALF_W,
    y: (tileX + tileY) * TILE_HALF_H - elevTier * ELEV_STEP_PX,
  };
}

/**
 * Inverse 2:1 isometric conversion (flat ground plane without elevation offset).
 */
export function screenToTile(screenX: number, screenY: number): TilePoint {
  const a = screenX / TILE_HALF_W;
  const b = screenY / TILE_HALF_H;
  return {
    tileX: (a + b) * 0.5,
    tileY: (b - a) * 0.5,
  };
}

/**
 * Map normalized screen-space directional input (e.g. joystick right = +1, down = +1)
 * to normalized isometric tile-space velocity so screen movement feels natural
 * and diagonal movement is never faster than cardinal movement.
 */
export function screenInputToIsoTileDir(inputX: number, inputY: number): { dx: number; dy: number } {
  const mag = Math.hypot(inputX, inputY);
  if (mag < 1e-4) return { dx: 0, dy: 0 };

  // Normalize if outside unit circle (preserves analog speed on virtual joystick inside circle)
  const scale = mag > 1 ? 1 / mag : 1;
  const sx = inputX * scale;
  const sy = inputY * scale;

  // In 2:1 isometric projection, moving purely right (+sx) increases tileX and decreases tileY;
  // moving purely down (+sy) increases both tileX and tileY.
  const rawDx = sx + sy;
  const rawDy = sy - sx;
  const rawMag = Math.hypot(rawDx, rawDy);
  if (rawMag < 1e-4) return { dx: 0, dy: 0 };

  const strength = Math.min(1, mag);
  return {
    dx: (rawDx / rawMag) * strength,
    dy: (rawDy / rawMag) * strength,
  };
}

/**
 * Ground-anchor-based depth sorting key.
 * Objects with larger (tileX + tileY) sit closer to the camera in front of behind objects.
 * Slight tie-breaking on tileX keeps co-linear objects deterministic without flickering.
 */
export function computeGroundDepth(tileX: number, tileY: number, layerBias = 0): number {
  return (tileX + tileY) * 16 + tileX * 0.001 + layerBias;
}

/**
 * Chunk ground depth key ensuring strictly correct painter's order across chunk seams.
 * Kept far below prop/player depths (> 0).
 */
export function computeChunkGroundDepth(chunkX: number, chunkY: number): number {
  return -200000 + (chunkX + chunkY) * 64 + chunkX * 0.1;
}

/**
 * Compute world-space chunk coordinate bounding box intersecting a camera view rectangle.
 */
export function getVisibleChunkRange(
  viewLeft: number,
  viewTop: number,
  viewRight: number,
  viewBottom: number,
  bufferChunks: number
): { minCx: number; maxCx: number; minCy: number; maxCy: number } {
  // Expand vertically to account for elevation offsets (up to 12 tiers = 96px) & tall trees
  const padX = 128;
  const padTop = 152;
  const padBottom = 244;

  const corners = [
    screenToTile(viewLeft - padX, viewTop - padTop),
    screenToTile(viewRight + padX, viewTop - padTop),
    screenToTile(viewLeft - padX, viewBottom + padBottom),
    screenToTile(viewRight + padX, viewBottom + padBottom),
  ];

  let minTx = Infinity;
  let maxTx = -Infinity;
  let minTy = Infinity;
  let maxTy = -Infinity;

  for (const c of corners) {
    if (c.tileX < minTx) minTx = c.tileX;
    if (c.tileX > maxTx) maxTx = c.tileX;
    if (c.tileY < minTy) minTy = c.tileY;
    if (c.tileY > maxTy) maxTy = c.tileY;
  }

  return {
    minCx: Math.max(0, Math.floor(minTx / CHUNK_SIZE) - bufferChunks),
    maxCx: Math.min(CHUNKS_PER_SIDE - 1, Math.floor(maxTx / CHUNK_SIZE) + bufferChunks),
    minCy: Math.max(0, Math.floor(minTy / CHUNK_SIZE) - bufferChunks),
    maxCy: Math.min(CHUNKS_PER_SIDE - 1, Math.floor(maxTy / CHUNK_SIZE) + bufferChunks),
  };
}
