import React, { useEffect, useRef, useState } from 'react';
import { clamp } from '../game/math/Noise';
import { ExplorationMapSystem } from '../game/systems/ExplorationMapSystem';
import { FacingDirection } from '../game/engine/PlayerController';
import { BIOME_LABELS, BIOME_MAP_COLORS, BiomeId } from '../game/world/types';
import {
  PixelCloseIcon,
  PixelMapIcon,
  PixelMinusIcon,
  PixelPlusIcon,
} from './PixelIcons';

interface ExplorationMapModalProps {
  exploration: ExplorationMapSystem;
  playerTileX: number;
  playerTileY: number;
  playerFacing: FacingDirection;
  currentBiome: string;
  onClose: () => void;
}

const LEGEND_BIOMES: Array<{ label: string; color: string }> = [
  { label: BIOME_LABELS[BiomeId.Forest], color: BIOME_MAP_COLORS[BiomeId.Forest] },
  { label: BIOME_LABELS[BiomeId.Meadow], color: BIOME_MAP_COLORS[BiomeId.Meadow] },
  { label: BIOME_LABELS[BiomeId.FruitGrove], color: BIOME_MAP_COLORS[BiomeId.FruitGrove] },
  { label: BIOME_LABELS[BiomeId.Jungle], color: BIOME_MAP_COLORS[BiomeId.Jungle] },
  { label: BIOME_LABELS[BiomeId.Swamp], color: BIOME_MAP_COLORS[BiomeId.Swamp] },
  { label: BIOME_LABELS[BiomeId.Desert], color: BIOME_MAP_COLORS[BiomeId.Desert] },
  { label: BIOME_LABELS[BiomeId.RockyHighlands], color: BIOME_MAP_COLORS[BiomeId.RockyHighlands] },
  { label: BIOME_LABELS[BiomeId.SnowyMountains], color: BIOME_MAP_COLORS[BiomeId.SnowyMountains] },
  { label: BIOME_LABELS[BiomeId.Volcanic], color: BIOME_MAP_COLORS[BiomeId.Volcanic] },
  { label: 'Water', color: '#3b8ac9' },
  { label: 'Ice', color: '#bae4f7' },
  { label: 'Lava', color: '#f46824' },
];

const FACING_ARROWS: Record<FacingDirection, string> = {
  up: '▲',
  right: '▶',
  down: '▼',
  left: '◀',
};

export const ExplorationMapModal: React.FC<ExplorationMapModalProps> = ({
  exploration,
  playerTileX,
  playerTileY,
  playerFacing,
  currentBiome,
  onClose,
}) => {
  const gs = exploration.gridSize; // 512
  const worldSize = exploration.world.size; // 1024
  const ratio = exploration.ratio; // 2

  const playerCellX = clamp(playerTileX / ratio, 0, gs);
  const playerCellY = clamp(playerTileY / ratio, 0, gs);

  const [zoom, setZoom] = useState<number>(1.5);
  const [center, setCenter] = useState<{ x: number; y: number }>({
    x: playerCellX,
    y: playerCellY,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    startCenterX: number;
    startCenterY: number;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startCenterX: playerCellX,
    startCenterY: playerCellY,
  });

  const viewSpan = gs / zoom;
  const clampedCenterX =
    zoom <= 1 ? gs * 0.5 : clamp(center.x, viewSpan * 0.5, gs - viewSpan * 0.5);
  const clampedCenterY =
    zoom <= 1 ? gs * 0.5 : clamp(center.y, viewSpan * 0.5, gs - viewSpan * 0.5);
  const cellX0 = clampedCenterX - viewSpan * 0.5;
  const cellY0 = clampedCenterY - viewSpan * 0.5;

  const revision = exploration.getRevision();

  // Render crisp 256x256 viewport window over the 512x512 fog-of-war exploration map
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const img = ctx.createImageData(w, h);
    exploration.writeRegionImageData(img.data, w, h, cellX0, cellY0, viewSpan, viewSpan);
    ctx.putImageData(img, 0, 0);
  }, [exploration, revision, cellX0, cellY0, viewSpan]);

  const adjustZoom = (delta: number) => {
    setZoom((z) => clamp(Math.round((z + delta) * 2) / 2, 1, 4));
  };

  const handleRecenter = () => {
    setCenter({ x: playerCellX, y: playerCellY });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = viewportRef.current;
    if (!el) return;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startCenterX: clampedCenterX,
      startCenterY: clampedCenterY,
    };
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic event limitations
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    const el = viewportRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dxCells = ((e.clientX - d.startX) / rect.width) * viewSpan;
    const dyCells = ((e.clientY - d.startY) / rect.height) * viewSpan;

    setCenter({
      x: clamp(d.startCenterX - dxCells, viewSpan * 0.5, gs - viewSpan * 0.5),
      y: clamp(d.startCenterY - dyCells, viewSpan * 0.5, gs - viewSpan * 0.5),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.pointerId !== e.pointerId) return;
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    try {
      viewportRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaY) < 1) return;
    adjustZoom(e.deltaY < 0 ? 0.5 : -0.5);
  };

  const exploredPct = exploration.getExploredPercentage();
  const discoveredList = exploration.world.landmarks.filter((lm) =>
    exploration.discoveredLandmarkIds.has(lm.id)
  );

  const playerPctX = ((playerCellX - cellX0) / viewSpan) * 100;
  const playerPctY = ((playerCellY - cellY0) / viewSpan) * 100;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#0b110f]/82 p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="World Exploration Map"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="pixel-panel w-full max-w-[640px] max-h-[94dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-3.5 py-2.5 border-b-2 border-[#120f0d] bg-[#2a221c] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PixelMapIcon className="w-4 h-4 text-[#84dc62] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-[12px] sm:text-[13px] tracking-wider text-[#f4efe1] truncate">
                Exploration Map
              </h2>
              <p className="font-data text-[10px] text-[#b8aa95] truncate">
                {worldSize}×{worldSize} · Seed {exploration.world.seed} · {exploredPct.toFixed(1)}% Explored
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close map"
            className="pixel-btn min-w-[44px] min-h-[40px] px-2.5 flex items-center justify-center gap-1 text-[10px]"
          >
            <PixelCloseIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>

        {/* Interactive Fog-of-War Map Canvas */}
        <div className="p-3 sm:p-4 flex flex-col gap-2.5 overflow-y-auto pixel-scroll">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="font-data text-[10px] text-[#dfd5c1]">
              Pos ({Math.round(playerTileX)}, {Math.round(playerTileY)}) ·{' '}
              <span className="text-[#84dc62]">{currentBiome}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleRecenter}
                className="pixel-btn min-h-[36px] px-2.5 text-[10px] text-[#e6be53]"
              >
                Center
              </button>
              <button
                type="button"
                onClick={() => adjustZoom(-0.5)}
                disabled={zoom <= 1}
                aria-label="Map zoom out"
                className="pixel-btn min-w-[36px] min-h-[36px] flex items-center justify-center disabled:opacity-45"
              >
                <PixelMinusIcon className="w-4 h-4" />
              </button>
              <span className="font-data text-[10px] font-semibold text-[#e6dcc8] min-w-[32px] text-center">
                {zoom.toFixed(1)}x
              </span>
              <button
                type="button"
                onClick={() => adjustZoom(0.5)}
                disabled={zoom >= 4}
                aria-label="Map zoom in"
                className="pixel-btn min-w-[36px] min-h-[36px] flex items-center justify-center disabled:opacity-45"
              >
                <PixelPlusIcon className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={viewportRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            className="relative w-full aspect-square max-h-[54dvh] mx-auto border-2 border-[#0d0a08] bg-[#121614] overflow-hidden touch-none cursor-grab active:cursor-grabbing select-none"
          >
            <canvas
              ref={canvasRef}
              width={256}
              height={256}
              className="w-full h-full pixelated block pointer-events-none"
            />

            {/* Discovered Landmarks */}
            {discoveredList.map((lm) => {
              const lmPctX = ((lm.tileX / ratio - cellX0) / viewSpan) * 100;
              const lmPctY = ((lm.tileY / ratio - cellY0) / viewSpan) * 100;
              if (lmPctX < -4 || lmPctX > 104 || lmPctY < -4 || lmPctY > 104) {
                return null;
              }
              return (
                <div
                  key={lm.id}
                  style={{ left: `${lmPctX}%`, top: `${lmPctY}%` }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
                >
                  <span className="w-2.5 h-2.5 bg-[#e6be53] border border-[#120e0b] shadow" />
                  <span className="mt-0.5 px-1 py-0.5 bg-[#120e0b]/90 border border-[#4b3f35] font-data text-[9px] leading-none text-[#f5dfb2] whitespace-nowrap">
                    {lm.name}
                  </span>
                </div>
              );
            })}

            {/* Player Indicator */}
            {playerPctX >= -3 &&
              playerPctX <= 103 &&
              playerPctY >= -3 &&
              playerPctY <= 103 && (
                <div
                  style={{ left: `${playerPctX}%`, top: `${playerPctY}%` }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
                  aria-label="Player position"
                >
                  <span className="w-3.5 h-3.5 bg-[#e04850] border-2 border-[#fff8ee] flex items-center justify-center text-[7px] leading-none text-[#fff8ee]">
                    {FACING_ARROWS[playerFacing]}
                  </span>
                </div>
              )}
          </div>

          {/* Landmarks Summary */}
          <div className="flex items-center justify-between font-data text-[10px] text-[#b8aa95]">
            <span>Drag map to pan · Scroll or +/- to zoom</span>
            <span>
              Landmarks: {discoveredList.length} / {exploration.world.landmarks.length}
            </span>
          </div>

          {/* Compact 9-Biome Legend */}
          <div className="bg-[#1b1612] border-2 border-[#120f0d] p-2.5">
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-x-2.5 gap-y-1.5 font-data text-[10px] text-[#ded3be]">
              {LEGEND_BIOMES.map((item) => (
                <div key={item.label} className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 border border-[#0b0907] shrink-0"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
