import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getItemIconUrl } from '../game/assets/ItemIconBuilder';
import { getItemDef } from '../game/data/ItemRegistry';
import { HudStateSnapshot, SleepOverlayState } from '../game/engine/EightScene';
import { SharedInputState } from '../game/engine/InputState';
import { clamp } from '../game/math/Noise';
import { WORLD_CONFIG } from '../game/config/worldConfig';
import { ExplorationMapSystem } from '../game/systems/ExplorationMapSystem';
import {
  BIOME_MAP_COLORS,
  BiomeId,
  DebugSnapshot,
  TileFlag,
  WaterDepth,
  WaterType,
  WorldData,
} from '../game/world/types';
import {
  PixelBagIcon,
  PixelBoltIcon,
  PixelCraftIcon,
  PixelDebugIcon,
  PixelDropIcon,
  PixelFoodIcon,
  PixelHandIcon,
  PixelHeartIcon,
  PixelJumpIcon,
  PixelMapIcon,
  PixelMinusIcon,
  PixelMoonIcon,
  PixelPauseIcon,
  PixelPlusIcon,
  PixelRunIcon,
  PixelSaveIcon,
  PixelSunIcon,
  PixelTempIcon,
} from './PixelIcons';
import { VirtualJoystick } from './VirtualJoystick';

export interface HudNotice {
  id: number;
  kind: 'resource' | 'message';
  itemId?: string;
  name?: string;
  quantity?: number;
  message?: string;
  tone: 'info' | 'gain' | 'warn';
  visibleUntil: number;
  removeAt: number;
  fading?: boolean;
}

interface FoodOption {
  itemId: string;
  name: string;
  qty: number;
}

interface GameHUDProps {
  hud: HudStateSnapshot | null;
  inputState: SharedInputState;
  debug: DebugSnapshot | null;
  worldRef: React.RefObject<WorldData | null>;
  explorationRef: React.RefObject<ExplorationMapSystem | null>;
  zoom: number;
  isGenerating: boolean;
  genStage: string;
  genProgress: number;
  notices: HudNotice[];
  sleepOverlay: SleepOverlayState;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onOpenInventory: () => void;
  onOpenCraft: () => void;
  onOpenMap: () => void;
  onOpenPause: () => void;
  onManualSave: () => void;
  onDebugToggle: (open: boolean) => void;
  onInteract: () => void;
  onFillWaterskin: () => void;
  onQuickEat: () => void;
  onSelectQuickFood: (itemId: string | null) => void;
  onConfirmPlacement: () => void;
  onCancelPlacement: () => void;
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const DEBUG_BIOME_RGB: Array<[number, number, number]> = [
  hexRgb(BIOME_MAP_COLORS[BiomeId.Forest]),
  hexRgb(BIOME_MAP_COLORS[BiomeId.Desert]),
  hexRgb(BIOME_MAP_COLORS[BiomeId.SnowyMountains]),
  hexRgb(BIOME_MAP_COLORS[BiomeId.Meadow]),
  hexRgb(BIOME_MAP_COLORS[BiomeId.FruitGrove]),
  hexRgb(BIOME_MAP_COLORS[BiomeId.Jungle]),
  hexRgb(BIOME_MAP_COLORS[BiomeId.Swamp]),
  hexRgb(BIOME_MAP_COLORS[BiomeId.RockyHighlands]),
  hexRgb(BIOME_MAP_COLORS[BiomeId.Volcanic]),
];

/**
 * Live corner Minimap tracking Fog of War around the player. Tapping opens the Full Map.
 */
const CornerMinimap: React.FC<{
  exploration: ExplorationMapSystem | null;
  playerX: number;
  playerY: number;
  biome: string;
  exploredPct: number;
  onOpenMap: () => void;
}> = ({ exploration, playerX, playerY, biome, exploredPct, onOpenMap }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const radiusCells = 34; // 68 cells x 2 = 136x136 tiles view around player
  const revision = exploration?.getRevision() ?? 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !exploration) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const img = ctx.createImageData(w, h);
    const cellX = playerX / exploration.ratio;
    const cellY = playerY / exploration.ratio;
    const span = radiusCells * 2;
    exploration.writeRegionImageData(
      img.data,
      w,
      h,
      cellX - radiusCells,
      cellY - radiusCells,
      span,
      span
    );
    ctx.putImageData(img, 0, 0);
  }, [exploration, revision, playerX, playerY]);

  if (!exploration) return null;

  const cellX = playerX / exploration.ratio;
  const cellY = playerY / exploration.ratio;
  const span = radiusCells * 2;
  const x0 = cellX - radiusCells;
  const y0 = cellY - radiusCells;

  return (
    <button
      type="button"
      onClick={onOpenMap}
      aria-label="Open exploration map"
      title={`Exploration Map (M) · ${biome} · ${exploredPct.toFixed(1)}%`}
      className="pixel-panel p-1 flex flex-col items-stretch gap-1 hover:border-[#84dc62] transition-colors cursor-pointer"
    >
      <div className="relative w-[84px] h-[84px] sm:w-[104px] sm:h-[104px] bg-[#121614] border border-[#0b0907] overflow-hidden">
        <canvas
          ref={canvasRef}
          width={68}
          height={68}
          className="w-full h-full pixelated block"
        />
        {exploration.world.landmarks.map((lm) => {
          if (!exploration.discoveredLandmarkIds.has(lm.id)) return null;
          const px = ((lm.tileX / exploration.ratio - x0) / span) * 100;
          const py = ((lm.tileY / exploration.ratio - y0) / span) * 100;
          if (px < 0 || px > 100 || py < 0 || py > 100) return null;
          return (
            <span
              key={lm.id}
              style={{ left: `${px}%`, top: `${py}%` }}
              className="absolute w-1.5 h-1.5 -ml-[3px] -mt-[3px] bg-[#e6be53] border border-[#120e0b] pointer-events-none"
            />
          );
        })}
        <span
          className="absolute left-1/2 top-1/2 w-2 h-2 -ml-1 -mt-1 bg-[#e04850] border border-[#fff8ee] pointer-events-none"
          aria-hidden="true"
        />
      </div>
      <div className="flex items-center justify-between gap-1 px-0.5 font-data text-[9px] leading-none text-[#e6dcc8]">
        <span className="truncate max-w-[54px] sm:max-w-[68px]">{biome}</span>
        <span className="text-[#84dc62] shrink-0">{exploredPct.toFixed(0)}%</span>
      </div>
    </button>
  );
};

/**
 * Compact pixel-art 1024x1024 world overview rendered ONLY when the Debug panel is toggled open.
 */
const DebugBiomePreview: React.FC<{
  world: WorldData | null;
  playerX: number;
  playerY: number;
}> = ({ world, playerX, playerY }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !world) return;
    const dim = 128;
    const step = world.size / dim;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(dim, dim);
    const out = img.data;

    for (let py = 0; py < dim; py++) {
      const gy = Math.floor(py * step);
      const row = gy * world.size;
      for (let px = 0; px < dim; px++) {
        const gx = Math.floor(px * step);
        const idx = row + gx;
        const p = (py * dim + px) * 4;

        const flags = world.tileFlags[idx];
        if ((flags & TileFlag.Lava) !== 0) {
          out[p] = 244;
          out[p + 1] = 104;
          out[p + 2] = 36;
          out[p + 3] = 255;
          continue;
        }

        const wt = world.waterType[idx] as WaterType;
        if (wt !== WaterType.None) {
          if ((flags & TileFlag.FrozenWater) !== 0) {
            out[p] = 186;
            out[p + 1] = 228;
            out[p + 2] = 247;
          } else {
            const wd = world.waterDepth[idx] as WaterDepth;
            out[p] = wd === 3 ? 31 : 66;
            out[p + 1] = wd === 3 ? 111 : 176;
            out[p + 2] = wd === 3 ? 168 : 220;
          }
          out[p + 3] = 255;
          continue;
        }

        const rgb1 = DEBUG_BIOME_RGB[world.biome[idx]] ?? DEBUG_BIOME_RGB[0];
        const rgb2 = DEBUG_BIOME_RGB[world.secondaryBiome[idx]] ?? DEBUG_BIOME_RGB[0];
        const w2 = world.secondaryBlend[idx] / 255;
        const shade = 0.8 + (world.elevTier[idx] / WORLD_CONFIG.MAX_ELEV_TIER) * 0.28;

        out[p] = Math.min(255, Math.round((rgb1[0] * (1 - w2) + rgb2[0] * w2) * shade));
        out[p + 1] = Math.min(255, Math.round((rgb1[1] * (1 - w2) + rgb2[1] * w2) * shade));
        out[p + 2] = Math.min(255, Math.round((rgb1[2] * (1 - w2) + rgb2[2] * w2) * shade));
        out[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [world]);

  if (!world) return null;

  return (
    <div className="mt-2 pt-2 border-t border-[#4b3f35]">
      <div className="relative w-full aspect-square max-w-[144px] mx-auto border-2 border-[#120f0d] bg-[#14110f]">
        <canvas
          ref={canvasRef}
          width={128}
          height={128}
          className="w-full h-full pixelated block"
        />
        <span
          className="absolute w-2 h-2 -ml-1 -mt-1 bg-[#e04850] border border-[#fff8ee] pointer-events-none"
          style={{
            left: `${(playerX / world.size) * 100}%`,
            top: `${(playerY / world.size) * 100}%`,
          }}
          aria-hidden="true"
        />
      </div>
      <div className="mt-1.5 grid grid-cols-3 gap-x-1 gap-y-0.5 text-[9px] font-data text-[#b8aa95] text-center">
        <span>For {world.stats.forestPct}%</span>
        <span>Mdw {world.stats.meadowPct}%</span>
        <span>Grv {world.stats.fruitGrovePct}%</span>
        <span>Jng {world.stats.junglePct}%</span>
        <span>Swp {world.stats.swampPct}%</span>
        <span>Dst {world.stats.desertPct}%</span>
        <span>Rck {world.stats.rockyPct}%</span>
        <span>Snw {world.stats.snowPct}%</span>
        <span>Vlc {world.stats.volcanicPct}%</span>
      </div>
    </div>
  );
};

const StatBarRow: React.FC<{
  icon: React.ReactNode;
  value: number;
  fillColor: string;
  warn?: boolean;
  label: string;
  notches?: number[];
}> = ({ icon, value, fillColor, warn, label, notches }) => {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="flex items-center gap-1.5" aria-label={`${label} ${Math.round(pct)}%`}>
      <span className={`shrink-0 ${warn ? 'animate-pulse text-[#ff7373]' : ''}`}>{icon}</span>
      <div className="relative flex-1 h-2.5 bg-[#120e0b] border border-[#070504] overflow-hidden">
        <div
          className="h-full transition-[width] duration-150"
          style={{ width: `${pct}%`, backgroundColor: warn ? '#e04850' : fillColor }}
        />
        {notches?.map((n) => (
          <span
            key={n}
            className="absolute top-0 bottom-0 w-px bg-[#0a0806]/85 pointer-events-none"
            style={{ left: `${n}%` }}
            aria-hidden="true"
          />
        ))}
      </div>
      <span className="font-data text-[9px] font-semibold text-[#e6dcc8] w-[22px] text-right">
        {Math.round(pct)}
      </span>
    </div>
  );
};

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  inputState,
  debug,
  worldRef,
  explorationRef,
  zoom,
  isGenerating,
  genStage,
  genProgress,
  notices,
  sleepOverlay,
  onZoomIn,
  onZoomOut,
  onOpenInventory,
  onOpenCraft,
  onOpenMap,
  onOpenPause,
  onManualSave,
  onDebugToggle,
  onInteract,
  onFillWaterskin,
  onQuickEat,
  onSelectQuickFood,
  onConfirmPlacement,
  onCancelPlacement,
}) => {
  const [debugOpen, setDebugOpen] = useState(false);
  const [runLatched, setRunLatched] = useState(false);

  // Quick-food hold foreground radial selector state
  const quickFoodBtnRef = useRef<HTMLButtonElement | null>(null);
  const quickPointerIdRef = useRef<number | null>(null);
  const quickHoldTimerRef = useRef<number | null>(null);
  const quickCenterRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const radialOpenRef = useRef(false);
  const hoveredFoodRef = useRef<string | null>(null);
  const [radialOpen, setRadialOpen] = useState(false);
  const [radialAnchor, setRadialAnchor] = useState<{
    x: number;
    y: number;
    vw: number;
    vh: number;
  }>({ x: 200, y: 500, vw: 800, vh: 600 });
  const [hoveredFoodId, setHoveredFoodId] = useState<string | null>(null);

  const clearHoldTimer = () => {
    if (quickHoldTimerRef.current !== null) {
      window.clearTimeout(quickHoldTimerRef.current);
      quickHoldTimerRef.current = null;
    }
  };

  const closeRadial = () => {
    clearHoldTimer();
    quickPointerIdRef.current = null;
    radialOpenRef.current = false;
    hoveredFoodRef.current = null;
    setRadialOpen(false);
    setHoveredFoodId(null);
  };

  useEffect(() => {
    return () => {
      clearHoldTimer();
    };
  }, []);

  // Sync visual latch if scene cleared runToggle due to low stamina (<20%)
  useEffect(() => {
    if (runLatched && !inputState.runToggle) {
      setRunLatched(false);
    }
  }, [hud?.survival.stamina, inputState.runToggle, runLatched]);

  const toggleDebug = () => {
    const next = !debugOpen;
    setDebugOpen(next);
    onDebugToggle(next);
  };

  const toggleRun = () => {
    if (hud?.isSleeping) return;
    const next = !inputState.runToggle;
    inputState.runToggle = next;
    setRunLatched(next);
  };

  const surv = hud?.survival;
  const clk = hud?.clock;
  const isSleeping = hud?.isSleeping ?? false;
  const mainHand = hud?.inventory.equipment.mainHand;
  const mainDef = mainHand ? getItemDef(mainHand.itemId) : undefined;
  const target = hud?.target;
  const placing = hud?.placement.active ?? false;
  const placeDef =
    placing && hud?.placement.kind ? getItemDef(hud.placement.kind) : undefined;

  // Collect up to 8 unique edible food types in inventory for Quick-Food radial menu
  const foodOptions: FoodOption[] = [];
  if (hud) {
    const counts = new Map<string, number>();
    const order: string[] = [];
    for (const slot of hud.inventory.slots) {
      if (!slot) continue;
      const def = getItemDef(slot.itemId);
      if (!def || def.category !== 'food' || !def.consume) continue;
      if (!counts.has(slot.itemId)) order.push(slot.itemId);
      counts.set(slot.itemId, (counts.get(slot.itemId) ?? 0) + slot.quantity);
    }
    for (const itemId of order.slice(0, 8)) {
      const def = getItemDef(itemId);
      if (!def) continue;
      foodOptions.push({
        itemId,
        name: def.name,
        qty: counts.get(itemId) ?? 0,
      });
    }
  }

  // Upward-fanned arc coordinates clamped safely inside portrait & landscape viewports
  const radialNodes = foodOptions.map((opt, idx) => {
    const total = foodOptions.length;
    let angleDeg: number;
    let radius: number;
    if (total === 1) {
      angleDeg = -72;
      radius = 78;
    } else if (total <= 5) {
      const startDeg = -126;
      const endDeg = -14;
      angleDeg = startDeg + ((endDeg - startDeg) * idx) / (total - 1);
      radius = total >= 4 ? 92 : 80;
    } else if (idx < 3) {
      const innerAngles = [-122, -68, -14];
      angleDeg = innerAngles[idx];
      radius = 68;
    } else {
      const outerCount = total - 3;
      const outerIdx = idx - 3;
      const startDeg = -132;
      const endDeg = -12;
      angleDeg =
        outerCount === 1
          ? -72
          : startDeg + ((endDeg - startDeg) * outerIdx) / (outerCount - 1);
      radius = 116;
    }
    const rad = (angleDeg * Math.PI) / 180;
    const rawX = radialAnchor.x + Math.cos(rad) * radius;
    const rawY = radialAnchor.y + Math.sin(rad) * radius;
    const screenX = Math.round(clamp(rawX, 30, Math.max(30, radialAnchor.vw - 30)));
    const screenY = Math.round(clamp(rawY, 54, Math.max(54, radialAnchor.vh - 30)));
    return {
      ...opt,
      screenX,
      screenY,
      dx: screenX - radialAnchor.x,
      dy: screenY - radialAnchor.y,
    };
  });

  const selectedQuickId = hud?.selectedQuickFoodId ?? null;
  const selectedQuickDef = selectedQuickId ? getItemDef(selectedQuickId) : undefined;
  const selectedQuickQty = selectedQuickId
    ? (foodOptions.find((f) => f.itemId === selectedQuickId)?.qty ?? 0)
    : 0;
  const hoveredFoodOption = hoveredFoodId
    ? foodOptions.find((f) => f.itemId === hoveredFoodId) ?? null
    : null;

  const handleQuickFoodPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isGenerating || isSleeping || placing) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (quickPointerIdRef.current !== null) return;
    e.preventDefault();
    e.stopPropagation();

    const btn = quickFoodBtnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    quickCenterRef.current = { x: cx, y: cy };
    setRadialAnchor({
      x: cx,
      y: cy,
      vw: window.innerWidth || 800,
      vh: window.innerHeight || 600,
    });
    quickPointerIdRef.current = e.pointerId;
    radialOpenRef.current = false;
    hoveredFoodRef.current = null;
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture error on synthetic events
    }

    clearHoldTimer();
    quickHoldTimerRef.current = window.setTimeout(() => {
      if (quickPointerIdRef.current === null) return;
      radialOpenRef.current = true;
      setRadialOpen(true);
    }, 240);
  };

  const handleQuickFoodPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (quickPointerIdRef.current !== e.pointerId) return;
    if (!radialOpenRef.current) return;

    const dx = e.clientX - quickCenterRef.current.x;
    const dy = e.clientY - quickCenterRef.current.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= 28 || dist >= 168 || radialNodes.length === 0) {
      if (hoveredFoodRef.current !== null) {
        hoveredFoodRef.current = null;
        setHoveredFoodId(null);
      }
      return;
    }

    let bestId: string | null = null;
    let bestDist = Infinity;
    for (const node of radialNodes) {
      const d = Math.hypot(e.clientX - node.screenX, e.clientY - node.screenY);
      if (d < bestDist && d <= 46) {
        bestDist = d;
        bestId = node.itemId;
      }
    }
    if (hoveredFoodRef.current !== bestId) {
      hoveredFoodRef.current = bestId;
      setHoveredFoodId(bestId);
    }
  };

  const handleQuickFoodPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (quickPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      quickFoodBtnRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    const wasRadial = radialOpenRef.current;
    const chosenId = hoveredFoodRef.current;
    closeRadial();

    if (wasRadial) {
      if (chosenId) {
        onSelectQuickFood(chosenId);
      }
    } else if (!isGenerating && !isSleeping && !placing) {
      onQuickEat();
    }
  };

  const handleQuickFoodPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (quickPointerIdRef.current !== e.pointerId) return;
    try {
      quickFoodBtnRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    closeRadial();
  };

  const captionTop = clamp(
    Math.min(radialAnchor.y - 156, ...(radialNodes.length ? radialNodes.map((n) => n.screenY - 40) : [radialAnchor.y - 90])),
    12,
    Math.max(12, radialAnchor.vh - 48)
  );
  const captionLeft = clamp(radialAnchor.x, 120, Math.max(120, radialAnchor.vw - 120));

  const foregroundRadialOverlay =
    radialOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[45] pointer-events-auto bg-[#091326]/76 backdrop-blur-[1px] touch-none"
            role="dialog"
            aria-modal="true"
            aria-label="Quick food selector"
            onPointerDown={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) {
                closeRadial();
              }
            }}
          >
            {/* Status caption floating clearly above the selector arc */}
            <div
              style={{
                left: `${captionLeft}px`,
                top: `${captionTop}px`,
                transform: 'translateX(-50%)',
              }}
              className="pointer-events-none fixed pixel-panel px-2.5 py-1 whitespace-nowrap font-data text-[10px] font-semibold border-[#3c5680] bg-[#121d33]/95"
            >
              {radialNodes.length === 0 ? (
                <span className="text-[#ffbe78]">No food in bag</span>
              ) : hoveredFoodOption ? (
                <span className="text-[#9ff088]">
                  {hoveredFoodOption.name} · x{hoveredFoodOption.qty}
                </span>
              ) : (
                <span className="text-[#d6e4ff]">Drag to food · Center to cancel</span>
              )}
            </div>

            {/* Origin anchor / cancel ring rendered ABOVE the backdrop and opening button */}
            <div
              style={{
                left: `${radialAnchor.x}px`,
                top: `${radialAnchor.y}px`,
                transform: 'translate(-50%, -50%)',
              }}
              className={`pointer-events-none fixed w-[52px] h-[52px] flex items-center justify-center border-2 transition-colors ${
                hoveredFoodId === null
                  ? 'border-[#e6be53] bg-[#1b2944]/95'
                  : 'border-[#4a628a]/85 bg-[#111b2e]/85'
              }`}
            >
              {selectedQuickDef ? (
                <img
                  src={getItemIconUrl(selectedQuickDef.id)}
                  alt={selectedQuickDef.name}
                  className="w-7 h-7 pixelated opacity-80"
                />
              ) : (
                <PixelFoodIcon className="w-5 h-5 text-[#9fb5db]" />
              )}
            </div>

            {/* Up to 8 available food nodes */}
            {radialNodes.map((node) => {
              const isHovered = hoveredFoodId === node.itemId;
              const isBound = selectedQuickId === node.itemId;
              return (
                <div
                  key={node.itemId}
                  style={{
                    left: `${node.screenX}px`,
                    top: `${node.screenY}px`,
                    transform: isHovered
                      ? 'translate(-50%, -50%) scale(1.12)'
                      : 'translate(-50%, -50%)',
                  }}
                  className={`pointer-events-none fixed w-11 h-11 flex items-center justify-center border-2 transition-transform duration-75 shadow-[0_3px_0_rgba(4,8,18,0.8)] ${
                    isHovered
                      ? 'bg-[#2c4d2d] border-[#84dc62] z-10'
                      : isBound
                        ? 'bg-[#2b291e] border-[#e6be53]'
                        : 'bg-[#162238] border-[#4e6896]'
                  }`}
                >
                  <img
                    src={getItemIconUrl(node.itemId)}
                    alt={node.name}
                    className="w-7 h-7 pixelated"
                  />
                  <span className="font-data absolute right-0.5 bottom-0 text-[9px] font-bold leading-none px-0.5 bg-[#09111f]/95 text-[#f4efe1]">
                    {node.qty}
                  </span>
                </div>
              );
            })}
          </div>,
          document.body
        )
      : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      {!isGenerating && (
        <>
          {/* TOP-LEFT: Clean Brand Badge + Game Clock + 5 Survival Bars + One Centralized Notification Area */}
          <div className="pointer-events-auto fixed safe-top safe-left flex flex-col items-start gap-1.5 max-w-[calc(100vw-160px)] sm:max-w-none">
        <div className="flex items-center gap-1 flex-wrap">
          <div className="pixel-panel min-h-[38px] sm:min-h-[40px] px-2.5 flex items-center whitespace-nowrap shrink-0">
            <span className="text-[11px] sm:text-[12px] font-bold tracking-wider text-[#84dc62]">
              EIGHT
            </span>
          </div>

          {clk && (
            <div
              className="pixel-panel min-h-[38px] sm:min-h-[40px] px-2 sm:px-2.5 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title={`${clk.phase}${clk.canSleep ? ' · Sleep available' : ''}`}
            >
              {clk.isNight ? (
                <PixelMoonIcon className="w-3.5 h-3.5 text-[#b9cfff] shrink-0" />
              ) : (
                <PixelSunIcon className="w-3.5 h-3.5 text-[#f5cf6b] shrink-0" />
              )}
              <span className="font-data text-[10px] sm:text-[11px] font-semibold text-[#f4efe1]">
                D{clk.day} · {clk.formattedTime}
              </span>
            </div>
          )}
        </div>

        {/* Compact 5 Survival Bars */}
        {surv && !isGenerating && (
          <div className="pixel-panel w-[156px] sm:w-[178px] px-2 py-1.5 space-y-1">
            <StatBarRow
              label="Health"
              icon={<PixelHeartIcon className="w-3 h-3 text-[#e05259]" />}
              value={surv.health}
              fillColor="#d94850"
              warn={surv.warnings.lowHealth}
            />
            <StatBarRow
              label="Hunger"
              icon={<PixelFoodIcon className="w-3 h-3 text-[#ed963e]" />}
              value={surv.hunger}
              fillColor="#e08c38"
              warn={surv.warnings.lowHunger}
            />
            <StatBarRow
              label="Thirst"
              icon={<PixelDropIcon className="w-3 h-3 text-[#54c4eb]" />}
              value={surv.thirst}
              fillColor="#4ab8e0"
              warn={surv.warnings.lowThirst}
            />
            {/* Temperature comfort scale (0=cold, 50=mild comfort, 100=hot) */}
            <div
              className="flex items-center gap-1.5"
              title={`Body temperature: ${surv.tempLabel} (${Math.round(surv.temperature)})`}
            >
              <PixelTempIcon
                className={`w-3 h-3 shrink-0 ${
                  surv.warnings.extremeCold || surv.warnings.extremeHot
                    ? 'animate-pulse text-[#ff8585]'
                    : surv.warnings.cold
                      ? 'text-[#7ec2ff]'
                      : surv.warnings.hot
                        ? 'text-[#ff9c54]'
                        : 'text-[#84dc62]'
                }`}
              />
              <div
                className="relative flex-1 h-2.5 border border-[#070504]"
                style={{
                  background:
                    'linear-gradient(90deg, #3c7fd6 0%, #68b8e6 25%, #66c456 50%, #eb9d3d 75%, #d9483b 100%)',
                }}
              >
                <span
                  className="absolute -top-0.5 -bottom-0.5 w-1 -ml-0.5 bg-[#fffdf7] border border-[#120f0d]"
                  style={{ left: `${Math.max(2, Math.min(98, surv.temperature))}%` }}
                />
              </div>
              <span className="font-data text-[8px] font-semibold text-[#e6dcc8] w-[22px] text-right truncate">
                {surv.warnings.extremeCold
                  ? 'FRZ'
                  : surv.warnings.cold
                    ? 'CLD'
                    : surv.warnings.extremeHot
                      ? 'SCR'
                      : surv.warnings.hot
                        ? 'HOT'
                        : 'OK'}
              </span>
            </div>
            {/* Stamina bar with exact 20% (run) and 50% (strenuous) threshold notches */}
            <StatBarRow
              label="Stamina"
              icon={<PixelBoltIcon className="w-3 h-3 text-[#f0ca54]" />}
              value={surv.stamina}
              fillColor={
                surv.warnings.runBlocked
                  ? '#d97343'
                  : surv.warnings.strenuousBlocked
                    ? '#cfa83c'
                    : '#e6be53'
              }
              warn={surv.warnings.exhausted}
              notches={[20, 50]}
            />
          </div>
        )}

        {/* ONE CENTRALIZED NOTIFICATION AREA directly below the 5 survival bars */}
        {!isGenerating && notices.length > 0 && (
          <div
            aria-live="polite"
            className="pointer-events-none flex flex-col items-start gap-1 mt-1 max-w-[min(248px,calc(100vw-24px))] sm:max-w-[296px]"
          >
            {notices.map((entry) => {
              const toneClass =
                entry.tone === 'gain'
                  ? 'text-[#9ff088] border-[#2c5c22]'
                  : entry.tone === 'warn'
                    ? 'text-[#ffbe78] border-[#6b3c14]'
                    : 'text-[#f4efe1]';
              return (
                <div
                  key={entry.id}
                  className={`pixel-panel px-2 py-1 flex items-center gap-1.5 transition-opacity duration-300 ${toneClass} ${
                    entry.fading ? 'opacity-0' : 'opacity-100'
                  }`}
                >
                  {entry.kind === 'resource' && entry.itemId && (
                    <img
                      src={getItemIconUrl(entry.itemId)}
                      alt=""
                      className="w-4 h-4 pixelated shrink-0"
                    />
                  )}
                  <span className="font-data text-[10px] font-semibold leading-snug break-words">
                    {entry.kind === 'resource'
                      ? `+${entry.quantity} ${entry.name}`
                      : entry.message}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* TOP-RIGHT: Compact Pixel Action Bar (Bag, Craft, Map, Save, Pause, Debug) + Minimap */}
      <div className="pointer-events-auto fixed safe-top safe-right flex flex-col items-end gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenInventory}
            disabled={isGenerating || isSleeping}
            aria-label="Open inventory"
            title="Inventory (I)"
            className="pixel-btn min-w-[40px] min-h-[40px] sm:min-w-[42px] sm:min-h-[42px] px-2 flex items-center justify-center gap-1 disabled:opacity-50"
          >
            <PixelBagIcon className="w-4 h-4 text-[#e6be53]" />
            <span className="hidden lg:inline text-[10px]">Bag</span>
          </button>
          <button
            type="button"
            onClick={onOpenCraft}
            disabled={isGenerating || isSleeping}
            aria-label="Open crafting"
            title="Hand Crafting (C)"
            className="pixel-btn min-w-[40px] min-h-[40px] sm:min-w-[42px] sm:min-h-[42px] px-2 flex items-center justify-center gap-1 disabled:opacity-50"
          >
            <PixelCraftIcon className="w-4 h-4 text-[#84dc62]" />
            <span className="hidden lg:inline text-[10px]">Craft</span>
          </button>
          <button
            type="button"
            onClick={onOpenMap}
            disabled={isGenerating || isSleeping}
            aria-label="Open exploration map"
            title="Exploration Map (M)"
            className="pixel-btn min-w-[40px] min-h-[40px] sm:min-w-[42px] sm:min-h-[42px] px-2 flex items-center justify-center gap-1 disabled:opacity-50"
          >
            <PixelMapIcon className="w-4 h-4 text-[#6bd0e8]" />
            <span className="hidden lg:inline text-[10px]">Map</span>
          </button>
          <button
            type="button"
            onClick={onManualSave}
            disabled={isGenerating || isSleeping}
            aria-label="Save world"
            title="Save game"
            className="pixel-btn hidden sm:flex min-w-[42px] min-h-[42px] px-2 items-center justify-center disabled:opacity-50"
          >
            <PixelSaveIcon className="w-4 h-4 text-[#f4efe1]" />
          </button>
          <button
            type="button"
            onClick={onOpenPause}
            disabled={isGenerating || isSleeping}
            aria-label="Pause and audio settings"
            title="Pause / Menu (P)"
            className="pixel-btn min-w-[40px] min-h-[40px] sm:min-w-[42px] sm:min-h-[42px] px-2 flex items-center justify-center disabled:opacity-50"
          >
            <PixelPauseIcon className="w-4 h-4 text-[#f4efe1]" />
          </button>
          <button
            type="button"
            onClick={toggleDebug}
            aria-expanded={debugOpen}
            aria-label="Toggle debug panel"
            title="World Debug"
            className={`pixel-btn min-w-[40px] min-h-[40px] sm:min-w-[42px] sm:min-h-[42px] px-2 flex items-center justify-center ${
              debugOpen ? 'text-[#84dc62]' : 'text-[#b8aa95]'
            }`}
          >
            <PixelDebugIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Live Fog-of-War Corner Minimap (hidden while debug panel is open to keep viewport clean) */}
        {!debugOpen && hud && (
          <CornerMinimap
            exploration={explorationRef.current}
            playerX={hud.playerTileX}
            playerY={hud.playerTileY}
            biome={hud.biome}
            exploredPct={hud.exploration.exploredPct}
            onOpenMap={onOpenMap}
          />
        )}

        {/* Hidden-by-Default Debug Panel */}
        {debugOpen && debug && (
          <aside
            aria-label="Debug panel"
            className="pixel-panel w-[224px] sm:w-[244px] p-3 text-[11px] leading-snug"
          >
            <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#4b3f35]">
              <span className="text-[11px] text-[#84dc62] tracking-wide">World Debug</span>
              <span className="font-data text-[11px] font-semibold text-[#f4efe1]">
                {debug.fps} FPS
              </span>
            </div>
            <dl className="font-data grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
              <dt className="text-[#b8aa95]">Pos</dt>
              <dd className="text-right">
                {debug.tileX.toFixed(1)}, {debug.tileY.toFixed(1)} · T{debug.elevTier}
              </dd>
              <dt className="text-[#b8aa95]">Biome</dt>
              <dd className="text-right truncate">{debug.biome}</dd>
              <dt className="text-[#b8aa95]">Edge</dt>
              <dd className="text-right text-[10px] text-[#ded3be] truncate">
                {debug.secondaryBiome} ({debug.biomeBlendPct}%)
              </dd>
              <dt className="text-[#b8aa95]">Surface</dt>
              <dd className="text-right">{debug.waterLabel}</dd>
              <dt className="text-[#b8aa95]">Feature</dt>
              <dd className="text-right truncate">{debug.tileFeature}</dd>
              <dt className="text-[#b8aa95]">Chunk</dt>
              <dd className="text-right">
                ({debug.chunkX}, {debug.chunkY}) · {debug.loadedChunks}/{debug.totalChunks}
              </dd>
              <dt className="text-[#b8aa95]">Map</dt>
              <dd className="text-right">{debug.exploredPct.toFixed(1)}% explored</dd>
              <dt className="text-[#b8aa95]">Render</dt>
              <dd className="text-right">
                {debug.rendererType} · {debug.zoom.toFixed(2)}x
              </dd>
              <dt className="text-[#b8aa95]">State</dt>
              <dd className="text-right truncate">{debug.generationStatus}</dd>
            </dl>
            <DebugBiomePreview
              world={worldRef.current}
              playerX={debug.tileX}
              playerY={debug.tileY}
            />
          </aside>
        )}
      </div>

      {/* BOTTOM-CENTER: Interactive Workstation Placement Controls Only */}
      {placing && hud && (
        <div className="fixed safe-bottom left-1/2 -translate-x-1/2 flex flex-col items-center max-w-[92vw] pointer-events-none">
          <div className="pointer-events-auto pixel-panel px-3 py-2 flex items-center gap-2.5">
            <div className="min-w-0">
              <div className="text-[10px] text-[#f4efe1] truncate">
                Place {placeDef?.name ?? hud.placement.kind}
              </div>
              <div
                className={`font-data text-[10px] ${
                  hud.placement.valid ? 'text-[#84dc62]' : 'text-[#ff8585]'
                }`}
              >
                {hud.placement.reason}
              </div>
            </div>
            <button
              type="button"
              disabled={!hud.placement.valid}
              onClick={onConfirmPlacement}
              className={`min-h-[38px] px-3 text-[10px] ${
                hud.placement.valid
                  ? 'pixel-btn pixel-btn-accent'
                  : 'pixel-btn opacity-45 cursor-not-allowed'
              }`}
            >
              Place
            </button>
            <button
              type="button"
              onClick={onCancelPlacement}
              className="pixel-btn min-h-[38px] px-2.5 text-[10px]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* BOTTOM-LEFT: Virtual Joystick + Main Hand Tool Slot + Quick-Food Button */}
      <div className="pointer-events-auto fixed safe-bottom safe-left flex items-end gap-2">
        <VirtualJoystick
          inputState={inputState}
          disabled={isGenerating || isSleeping || radialOpen}
        />
        {!isGenerating && !isSleeping && (
          <div className="flex items-end gap-1.5 relative">
            <button
              type="button"
              onClick={onOpenInventory}
              title={mainDef ? `Equipped: ${mainDef.name}` : 'Main Hand empty — open bag'}
              className="pixel-btn w-11 h-11 flex items-center justify-center relative shrink-0"
            >
              {mainHand ? (
                <img
                  src={getItemIconUrl(mainHand.itemId)}
                  alt={mainDef?.name ?? 'Tool'}
                  className="w-7 h-7 pixelated"
                />
              ) : (
                <PixelHandIcon className="w-4 h-4 text-[#8d7e6c]" />
              )}
            </button>

            <button
              ref={quickFoodBtnRef}
              type="button"
              onPointerDown={handleQuickFoodPointerDown}
              onPointerMove={handleQuickFoodPointerMove}
              onPointerUp={handleQuickFoodPointerUp}
              onPointerCancel={handleQuickFoodPointerCancel}
              onContextMenu={(e) => e.preventDefault()}
              disabled={placing}
              aria-label={
                selectedQuickDef
                  ? `Quick food: ${selectedQuickDef.name}. Tap to eat, hold to choose food`
                  : 'Quick food slot. Hold to choose food'
              }
              title={
                selectedQuickDef
                  ? `${selectedQuickDef.name} (${selectedQuickQty}) · Tap / Q to eat · Hold to switch`
                  : 'Quick Food (Q) · Hold to select food from bag'
              }
              className={`pixel-btn w-11 h-11 flex items-center justify-center relative shrink-0 touch-none ${
                radialOpen ? 'pixel-slot-selected' : ''
              }`}
            >
              {selectedQuickDef ? (
                <>
                  <img
                    src={getItemIconUrl(selectedQuickDef.id)}
                    alt={selectedQuickDef.name}
                    className={`w-7 h-7 pixelated ${selectedQuickQty <= 0 ? 'opacity-35 grayscale' : ''}`}
                  />
                  <span className="font-data absolute right-0.5 bottom-0 text-[9px] font-bold leading-none px-0.5 bg-[#120e0b]/90 text-[#f4efe1]">
                    {selectedQuickQty}
                  </span>
                </>
              ) : (
                <PixelFoodIcon className="w-4 h-4 text-[#8d7e6c]" />
              )}
              <span className="font-data absolute left-0.5 top-0 text-[8px] font-bold leading-none text-[#b8aa95]">
                Q
              </span>
            </button>
          </div>
        )}
      </div>

      {/* BOTTOM-RIGHT: Mobile Touch Action Buttons + Preserved Zoom Controls */}
      <div className="pointer-events-auto fixed safe-bottom safe-right flex items-end gap-2">
        {!isGenerating && !placing && !isSleeping && (
          <div className="flex flex-col items-end gap-1.5">
            {hud?.canFillWaterskin && (
              <button
                type="button"
                onClick={onFillWaterskin}
                className="pixel-btn min-h-[36px] px-2.5 flex items-center gap-1.5 text-[10px] text-[#7ed9f5]"
              >
                <PixelDropIcon className="w-3.5 h-3.5" />
                <span>Fill Flask (F)</span>
              </button>
            )}

            {/* Contextual Primary Action Button (no instructional popups here) */}
            {target && (
              <button
                type="button"
                onClick={onInteract}
                className="pixel-btn pixel-btn-accent min-h-[46px] min-w-[108px] px-3 py-1.5 flex flex-col items-end justify-center relative overflow-hidden"
              >
                <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap">
                  {target.label}
                </span>
                <span className="font-data text-[9px] opacity-90 leading-tight whitespace-nowrap">
                  {target.sublabel} · E
                </span>
                {hud?.isBusyAction && (
                  <span
                    className="absolute left-0 bottom-0 h-1 bg-[#fff8ee]"
                    style={{ width: `${Math.round(hud.actionProgress * 100)}%` }}
                  />
                )}
              </button>
            )}

            {/* Run & Jump Touch Buttons */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleRun}
                aria-pressed={runLatched || hud?.isRunning}
                aria-label="Toggle run"
                title="Run (Shift · needs >=20% stamina)"
                className={`pixel-btn min-w-[46px] min-h-[44px] px-2 flex items-center justify-center gap-1 text-[9px] ${
                  runLatched || hud?.isRunning
                    ? 'pixel-btn-accent'
                    : surv?.warnings.runBlocked
                      ? 'opacity-45'
                      : ''
                }`}
              >
                <PixelRunIcon className="w-4 h-4" />
                <span className="hidden sm:inline">Run</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  inputState.jumpQueued = true;
                }}
                aria-label="Jump"
                title="Jump (Space)"
                className={`pixel-btn min-w-[46px] min-h-[44px] px-2 flex items-center justify-center gap-1 text-[9px] ${
                  hud?.isSwimming ? 'opacity-40' : ''
                }`}
              >
                <PixelJumpIcon className="w-4 h-4" />
                <span className="hidden sm:inline">Jump</span>
              </button>
            </div>
          </div>
        )}

        {/* Preserved V1 Zoom Controls */}
        <div className="flex flex-col items-center gap-1">
          <button
            type="button"
            onClick={onZoomIn}
            disabled={isGenerating}
            aria-label="Zoom in"
            title="Zoom in (+)"
            className="pixel-btn w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center disabled:opacity-60"
          >
            <PixelPlusIcon className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
          <div className="pixel-panel px-1.5 py-0.5 font-data text-[10px] font-semibold text-[#e6dcc8] text-center min-w-[40px] sm:min-w-[44px]">
            {zoom.toFixed(1)}x
          </div>
          <button
            type="button"
            onClick={onZoomOut}
            disabled={isGenerating}
            aria-label="Zoom out"
            title="Zoom out (-)"
            className="pixel-btn w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center disabled:opacity-60"
          >
            <PixelMinusIcon className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>
      </div>
        </>
      )}

      {/* FOREGROUND PORTAL OVERLAY FOR FOOD RADIAL SELECTOR */}
      {foregroundRadialOverlay}

      {/* FULL-SCREEN SLEEP TRANSITION OVERLAY */}
      {sleepOverlay.active && (
        <div
          className={`pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#090b14]/72 transition-opacity duration-300 ${
            sleepOverlay.phase === 'fading_out' ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <div className="pixel-panel px-6 py-4 text-center space-y-2">
            <PixelMoonIcon className="w-7 h-7 text-[#c9dbff] mx-auto" />
            <div className="text-[15px] sm:text-[17px] tracking-widest text-[#f4efe1]">
              {sleepOverlay.label}
            </div>
            {clk && (
              <div className="font-data text-[12px] font-semibold text-[#b9cfff]">
                Day {clk.day} · {clk.formattedTime} &rarr; 6:00 AM
              </div>
            )}
          </div>
        </div>
      )}

      {/* ASYNC WORLD GENERATION OVERLAY */}
      {isGenerating && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#141e1b]/86 px-6">
          <div className="pixel-panel w-full max-w-[300px] p-5 text-center">
            <h1 className="text-[22px] font-bold tracking-[0.2em] text-[#84dc62]">EIGHT</h1>
            <p className="mt-2 font-data text-[11px] text-[#d6cab5] min-h-[16px]">
              {genStage}
            </p>
            <div className="mt-3 h-4 w-full bg-[#120f0d] border-2 border-[#0b0907] p-0.5">
              <div
                className="h-full bg-[#6bd054] transition-[width] duration-150"
                style={{ width: `${Math.max(8, Math.min(100, genProgress))}%` }}
              />
            </div>
            <p className="mt-2 font-data text-[10px] text-[#9e917d]">
              1024 × 1024 world · {Math.round(genProgress)}%
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
