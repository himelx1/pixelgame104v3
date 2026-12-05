import { useCallback, useEffect, useRef, useState } from 'react';
import Phaser from 'phaser';
import { ExplorationMapModal } from './components/ExplorationMapModal';
import { GameHUD, HudNotice } from './components/GameHUD';
import { InventoryModal } from './components/InventoryModal';
import { MainMenuModal } from './components/MainMenuModal';
import {
  BedModal,
  CampfireModal,
  CraftingModal,
  DeathModal,
  FurnaceModal,
  PauseAudioModal,
  StorageModal,
} from './components/WorkstationModals';
import { WORLD_CONFIG } from './game/config/worldConfig';
import { WorkstationKind } from './game/data/ItemRegistry';
import { createEightGame } from './game/engine/createGame';
import {
  EightScene,
  HudStateSnapshot,
  SleepOverlayState,
} from './game/engine/EightScene';
import { createSharedInputState } from './game/engine/InputState';
import { generateRandomSeedString, normalizeSeedString } from './game/math/SeedManager';
import {
  LegacyIncompatibleSaveInfo,
  loadAudioSettings,
  loadWorldSaveStatus,
  saveActiveWorld,
  saveAudioSettings,
  WorldSaveDataV3,
} from './game/storage/WorldPersistence';
import {
  audioManager,
  AudioSettings,
  DEFAULT_AUDIO_SETTINGS,
} from './game/systems/AudioManager';
import { ExplorationMapSystem } from './game/systems/ExplorationMapSystem';
import { generateWorldAsync } from './game/world/WorldGenerator';
import { DebugSnapshot, WorldData } from './game/world/types';

type ActiveModal =
  | null
  | { kind: 'inventory' }
  | { kind: 'craft_hand' }
  | { kind: 'map' }
  | { kind: 'pause' }
  | { kind: 'workstation'; objectId: string; wsKind: WorkstationKind };

const RESOURCE_HOLD_MS = 1000;
const MESSAGE_HOLD_MS = 1400;
const NOTICE_FADE_MS = 280;

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const gameRef = useRef<Phaser.Game | null>(null);
  const sceneRef = useRef<EightScene | null>(null);
  const worldRef = useRef<WorldData | null>(null);
  const explorationRef = useRef<ExplorationMapSystem | null>(null);
  const inputStateRef = useRef(createSharedInputState());
  const abortRef = useRef<{ cancelled: boolean } | null>(null);
  const noticeCounterRef = useRef(0);

  const [zoom, setZoom] = useState<number>(WORLD_CONFIG.CAMERA.defaultZoom);
  const [hud, setHud] = useState<HudStateSnapshot | null>(null);
  const [debug, setDebug] = useState<DebugSnapshot | null>(null);
  const [hasLoadedWorld, setHasLoadedWorld] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(true);
  const [savedWorld, setSavedWorld] = useState<WorldSaveDataV3 | null>(null);
  const [legacyIncompatibleSave, setLegacyIncompatibleSave] =
    useState<LegacyIncompatibleSaveInfo | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [genStage, setGenStage] = useState<string>('Preparing engine');
  const [genProgress, setGenProgress] = useState<number>(4);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [notices, setNotices] = useState<HudNotice[]>([]);
  const [audio, setAudio] = useState<AudioSettings>({ ...DEFAULT_AUDIO_SETTINGS });
  const [sleepOverlay, setSleepOverlay] = useState<SleepOverlayState>({
    active: false,
    phase: 'idle',
    label: '',
  });

  const modalRef = useRef<ActiveModal>(null);
  modalRef.current = modal;
  const menuOpenRef = useRef<boolean>(menuOpen);
  menuOpenRef.current = menuOpen;
  const hasLoadedWorldRef = useRef<boolean>(hasLoadedWorld);
  hasLoadedWorldRef.current = hasLoadedWorld;

  const pushResourceGain = useCallback(
    (itemId: string, name: string, quantity: number) => {
      if (quantity <= 0) return;
      const now = Date.now();
      const visibleUntil = now + RESOURCE_HOLD_MS;
      const removeAt = visibleUntil + NOTICE_FADE_MS;

      setNotices((prev) => {
        const idx = prev.findIndex(
          (n) => n.kind === 'resource' && n.itemId === itemId
        );
        if (idx !== -1) {
          const existing = prev[idx];
          const updated: HudNotice = {
            ...existing,
            name,
            quantity: (existing.quantity ?? 0) + quantity,
            visibleUntil,
            removeAt,
            fading: false,
          };
          const copy = prev.filter((_, i) => i !== idx);
          copy.push(updated);
          return copy.slice(-4);
        }
        const id = ++noticeCounterRef.current;
        const entry: HudNotice = {
          id,
          kind: 'resource',
          itemId,
          name,
          quantity,
          tone: 'gain',
          visibleUntil,
          removeAt,
          fading: false,
        };
        return [...prev, entry].slice(-4);
      });
    },
    []
  );

  const pushNotice = useCallback(
    (message: string, tone: 'info' | 'gain' | 'warn' = 'info') => {
      const text = message.trim();
      if (!text) return;
      const now = Date.now();
      const visibleUntil = now + MESSAGE_HOLD_MS;
      const removeAt = visibleUntil + NOTICE_FADE_MS;

      setNotices((prev) => {
        const idx = prev.findIndex(
          (n) => n.kind === 'message' && n.message === text
        );
        if (idx !== -1) {
          const existing = prev[idx];
          const updated: HudNotice = {
            ...existing,
            tone,
            visibleUntil,
            removeAt,
            fading: false,
          };
          const copy = prev.filter((_, i) => i !== idx);
          copy.push(updated);
          return copy.slice(-4);
        }
        const id = ++noticeCounterRef.current;
        const entry: HudNotice = {
          id,
          kind: 'message',
          message: text,
          tone,
          visibleUntil,
          removeAt,
          fading: false,
        };
        return [...prev, entry].slice(-4);
      });
    },
    []
  );

  // Real-world elapsed-time expiration & smooth fade ticker (independent of game clock/pause)
  useEffect(() => {
    if (notices.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNotices((prev) => {
        let changed = false;
        const next: HudNotice[] = [];
        for (let i = 0; i < prev.length; i++) {
          const item = prev[i];
          if (now >= item.removeAt) {
            changed = true;
            continue;
          }
          const shouldFade = now >= item.visibleUntil;
          if (shouldFade !== Boolean(item.fading)) {
            changed = true;
            next.push({ ...item, fading: shouldFade });
          } else {
            next.push(item);
          }
        }
        return changed ? next : prev;
      });
    }, 50);
    return () => window.clearInterval(timer);
  }, [notices.length]);

  const closeAllModals = useCallback(() => {
    setModal(null);
    sceneRef.current?.setOpenWorkstation(null, false);
    sceneRef.current?.setPaused(menuOpenRef.current);
    sceneRef.current?.setModalOpenState(menuOpenRef.current);
  }, []);

  // Keep scene pause / movement lock synchronized with menu & modal state
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setPaused(menuOpen || modal?.kind === 'pause');
    scene.setModalOpenState(menuOpen || modal !== null);
  }, [menuOpen, modal]);

  // Unlock Web Audio cleanly on first user gesture anywhere in the viewport
  useEffect(() => {
    const unlock = () => audioManager.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Load persisted audio preferences immediately on startup
  useEffect(() => {
    void loadAudioSettings().then((saved) => {
      const applied = audioManager.updateSettings(saved);
      setAudio(applied);
    });
  }, []);

  const buildAndLoadWorld = useCallback(
    async (requestedSeed?: string, restoreSave?: WorldSaveDataV3 | null) => {
      if (abortRef.current) {
        abortRef.current.cancelled = true;
      }
      const token = { cancelled: false };
      abortRef.current = token;

      setMenuOpen(false);
      setModal(null);
      setNotices([]);
      sceneRef.current?.setOpenWorkstation(null, false);

      const resolvedSeed = requestedSeed
        ? normalizeSeedString(requestedSeed)
        : generateRandomSeedString();

      setIsGenerating(true);
      setGenStage('Seeding 1024×1024 terrain');
      setGenProgress(5);
      sceneRef.current?.setGenerationStatus('Generating...');

      try {
        const nextWorld = await generateWorldAsync(
          resolvedSeed,
          (stage, pct) => {
            if (token.cancelled) return;
            setGenStage(stage);
            setGenProgress(pct);
          },
          token
        );

        if (token.cancelled) return;

        worldRef.current = nextWorld;

        const scene = sceneRef.current;
        if (scene) {
          scene.loadWorld(nextWorld, restoreSave ?? null);
          explorationRef.current = scene.getExplorationSystem();
          scene.setPaused(false);
          scene.setModalOpenState(false);
          setZoom(scene.getZoomLevel());
          const freshSave = scene.buildSaveData();
          if (freshSave) {
            setSavedWorld(freshSave);
            setLegacyIncompatibleSave(null);
            void saveActiveWorld(freshSave);
          }
        }
        setHasLoadedWorld(true);
        setIsGenerating(false);
      } catch (err) {
        if ((err as Error)?.message !== 'WORLD_GEN_CANCELLED') {
          setGenStage('Generation failed — return to Main Menu to retry');
          setIsGenerating(false);
          setMenuOpen(true);
        }
      }
    },
    []
  );

  // Mount Phaser 3 engine once and inspect saved world without auto-overwriting it
  useEffect(() => {
    const parent = mountRef.current;
    if (!parent) return;

    let unmounted = false;

    const game = createEightGame(parent, {
      input: inputStateRef.current,
      onDebugUpdate: (snapshot) => {
        if (unmounted) return;
        setDebug(snapshot);
      },
      onHudUpdate: (snapshot) => {
        if (unmounted) return;
        setHud(snapshot);
        setZoom(snapshot.zoom);
      },
      onToast: (message, tone) => {
        if (unmounted) return;
        pushNotice(message, tone);
      },
      onResourceGain: (itemId, name, quantity) => {
        if (unmounted) return;
        pushResourceGain(itemId, name, quantity);
      },
      onOpenWorkstation: (objectId, wsKind) => {
        if (unmounted) return;
        if (objectId && wsKind) {
          setModal({ kind: 'workstation', objectId, wsKind });
        } else {
          setModal((cur) => (cur?.kind === 'workstation' ? null : cur));
        }
      },
      onSleepFade: (state) => {
        if (unmounted) return;
        setSleepOverlay(state);
      },
      onSaveRequested: (data, isManual) => {
        if (!unmounted) {
          setSavedWorld(data);
        }
        void saveActiveWorld(data).then((ok) => {
          if (isManual && !unmounted) {
            pushNotice(
              ok ? 'World saved' : 'Could not save to browser storage',
              ok ? 'gain' : 'warn'
            );
          }
        });
      },
      onToggleModal: (target) => {
        if (unmounted || !hasLoadedWorldRef.current || menuOpenRef.current) return;
        const cur = modalRef.current;
        if (target === 'pause') {
          if (cur !== null) {
            setModal(null);
            sceneRef.current?.setOpenWorkstation(null, false);
          } else {
            setModal({ kind: 'pause' });
          }
        } else if (target === 'inventory') {
          if (cur?.kind === 'inventory') {
            setModal(null);
          } else {
            sceneRef.current?.setOpenWorkstation(null, false);
            setModal({ kind: 'inventory' });
          }
        } else if (target === 'craft') {
          if (cur?.kind === 'craft_hand') {
            setModal(null);
          } else {
            sceneRef.current?.setOpenWorkstation(null, false);
            setModal({ kind: 'craft_hand' });
          }
        } else if (target === 'map') {
          if (cur?.kind === 'map') {
            setModal(null);
          } else {
            sceneRef.current?.setOpenWorkstation(null, false);
            setModal({ kind: 'map' });
          }
        }
      },
      onExplorationChange: (sys) => {
        if (unmounted) return;
        explorationRef.current = sys;
      },
      onReady: async (scene) => {
        if (unmounted) return;
        sceneRef.current = scene;
        setZoom(scene.getZoomLevel());

        const status = await loadWorldSaveStatus();
        if (unmounted) return;
        setSavedWorld(status.activeSave);
        setLegacyIncompatibleSave(status.legacyIncompatible);
        setMenuOpen(true);
      },
    });

    gameRef.current = game;

    return () => {
      unmounted = true;
      if (abortRef.current) abortRef.current.cancelled = true;
      const finalSave = sceneRef.current?.buildSaveData();
      if (finalSave) void saveActiveWorld(finalSave);
      sceneRef.current?.shutdownCleanup();
      sceneRef.current = null;
      game.destroy(true);
      gameRef.current = null;
    };
  }, [pushNotice, pushResourceGain]);

  // Save reliably when switching tabs, locking mobile screen, or leaving page
  useEffect(() => {
    const flush = () => {
      const data = sceneRef.current?.buildSaveData();
      if (data) void saveActiveWorld(data);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  // Desktop zoom shortcuts (+ / - / =)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!hasLoadedWorldRef.current || menuOpenRef.current) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === '+' || e.key === '=') {
        const next = sceneRef.current?.adjustZoom(WORLD_CONFIG.CAMERA.zoomStep);
        if (next !== undefined) setZoom(next);
      } else if (e.key === '-' || e.key === '_') {
        const next = sceneRef.current?.adjustZoom(-WORLD_CONFIG.CAMERA.zoomStep);
        if (next !== undefined) setZoom(next);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleUpdateAudio = useCallback((next: Partial<AudioSettings>) => {
    const updated = audioManager.updateSettings(next);
    setAudio(updated);
    void saveAudioSettings(updated);
  }, []);

  const handleOpenMainMenu = useCallback(() => {
    const snap = sceneRef.current?.buildSaveData();
    if (snap) {
      setSavedWorld(snap);
      void saveActiveWorld(snap);
    }
    setModal(null);
    sceneRef.current?.setOpenWorkstation(null, false);
    setMenuOpen(true);
  }, []);

  const handleContinueSaved = useCallback(() => {
    if (!savedWorld) return;
    void buildAndLoadWorld(savedWorld.seed, savedWorld);
  }, [buildAndLoadWorld, savedWorld]);

  const handleCreateNewWorld = useCallback(
    (newSeed: string) => {
      void buildAndLoadWorld(newSeed, null);
    },
    [buildAndLoadWorld]
  );

  const activeWs = hud?.activeWorkstation ?? null;
  const isDead = hud?.survival.isDead ?? false;
  const isHungerFull = (hud?.survival.hunger ?? 0) >= 99.95;
  const showGameplayHud = hasLoadedWorld && !menuOpen;

  return (
    <main className="relative w-screen h-[100dvh] overflow-hidden bg-[#182420]">
      <div
        ref={mountRef}
        className="w-full h-full overflow-hidden"
        style={{ touchAction: 'none' }}
      />

      {(showGameplayHud || isGenerating) && (
        <GameHUD
          hud={hud}
          inputState={inputStateRef.current}
          debug={debug}
          worldRef={worldRef}
          explorationRef={explorationRef}
          zoom={zoom}
          isGenerating={isGenerating}
          genStage={genStage}
          genProgress={genProgress}
          notices={notices}
          sleepOverlay={sleepOverlay}
          onZoomIn={() => {
            const next = sceneRef.current?.adjustZoom(WORLD_CONFIG.CAMERA.zoomStep);
            if (next !== undefined) setZoom(next);
          }}
          onZoomOut={() => {
            const next = sceneRef.current?.adjustZoom(-WORLD_CONFIG.CAMERA.zoomStep);
            if (next !== undefined) setZoom(next);
          }}
          onOpenInventory={() => {
            if (hud?.isSleeping) return;
            sceneRef.current?.setOpenWorkstation(null, false);
            setModal((c) => (c?.kind === 'inventory' ? null : { kind: 'inventory' }));
          }}
          onOpenCraft={() => {
            if (hud?.isSleeping) return;
            sceneRef.current?.setOpenWorkstation(null, false);
            setModal((c) => (c?.kind === 'craft_hand' ? null : { kind: 'craft_hand' }));
          }}
          onOpenMap={() => {
            if (hud?.isSleeping) return;
            sceneRef.current?.setOpenWorkstation(null, false);
            setModal((c) => (c?.kind === 'map' ? null : { kind: 'map' }));
          }}
          onOpenPause={() => {
            if (hud?.isSleeping) return;
            sceneRef.current?.setOpenWorkstation(null, false);
            setModal((c) => (c?.kind === 'pause' ? null : { kind: 'pause' }));
          }}
          onManualSave={() => sceneRef.current?.triggerManualSave()}
          onDebugToggle={(open) => sceneRef.current?.setDebugOpen(open)}
          onInteract={() => sceneRef.current?.triggerPrimaryInteract()}
          onFillWaterskin={() => sceneRef.current?.fillWaterskinAtTarget()}
          onQuickEat={() => sceneRef.current?.consumeQuickFood()}
          onSelectQuickFood={(id) => sceneRef.current?.selectQuickFood(id)}
          onConfirmPlacement={() => sceneRef.current?.confirmPlacement()}
          onCancelPlacement={() => sceneRef.current?.cancelPlacement()}
        />
      )}

      {/* Main Menu (Startup + Return from Pause) */}
      {menuOpen && !isGenerating && (
        <MainMenuModal
          hasActiveSession={hasLoadedWorld}
          activeDay={hud?.clock.day}
          activeFormattedTime={hud?.clock.formattedTime}
          savedWorld={savedWorld}
          legacyIncompatibleSave={legacyIncompatibleSave}
          audio={audio}
          isGenerating={isGenerating}
          onResumeSession={() => setMenuOpen(false)}
          onContinueSaved={handleContinueSaved}
          onCreateNewWorld={handleCreateNewWorld}
          onUpdateAudio={handleUpdateAudio}
        />
      )}

      {/* Inventory Modal */}
      {showGameplayHud && !isDead && modal?.kind === 'inventory' && hud && (
        <InventoryModal
          inventory={hud.inventory}
          isHungerFull={isHungerFull}
          onClose={closeAllModals}
          onConsume={(idx) => sceneRef.current?.consumeInventorySlot(idx)}
          onEquip={(idx, hand) => sceneRef.current?.equipInventorySlot(idx, hand)}
          onUnequip={(hand) => sceneRef.current?.unequipSlot(hand)}
          onMove={(src, dst) => sceneRef.current?.moveInventorySlot(src, dst)}
          onSplit={(idx) => sceneRef.current?.splitInventorySlot(idx)}
          onDrop={(idx) => sceneRef.current?.dropInventorySlot(idx)}
          onPlaceWorkstation={(kind) => sceneRef.current?.startPlacement(kind)}
        />
      )}

      {/* Exploration Map Modal */}
      {showGameplayHud && !isDead && modal?.kind === 'map' && hud && explorationRef.current && (
        <ExplorationMapModal
          exploration={explorationRef.current}
          playerTileX={hud.playerTileX}
          playerTileY={hud.playerTileY}
          playerFacing={hud.playerFacing}
          currentBiome={hud.biome}
          onClose={closeAllModals}
        />
      )}

      {/* Hand Crafting Modal */}
      {showGameplayHud && !isDead && modal?.kind === 'craft_hand' && hud && (
        <CraftingModal
          station="hand"
          inventory={hud.inventory}
          onCraft={(id, st) => sceneRef.current?.craftRecipe(id, st)}
          onClose={closeAllModals}
        />
      )}

      {/* Placed Workstation Modals */}
      {showGameplayHud && !isDead && modal?.kind === 'workstation' && hud && activeWs && (
        <>
          {activeWs.kind === 'crafting_table' && (
            <CraftingModal
              station="crafting_table"
              workstationId={activeWs.id}
              inventory={hud.inventory}
              onCraft={(id, st) => sceneRef.current?.craftRecipe(id, st)}
              onRemoveWorkstation={(id) => sceneRef.current?.removeWorkstation(id)}
              onClose={closeAllModals}
            />
          )}
          {activeWs.kind === 'storage_chest' && (
            <StorageModal
              object={activeWs}
              inventory={hud.inventory}
              onMoveOrMerge={(id, sa, si, da, di) =>
                sceneRef.current?.chestMoveOrMerge(id, sa, si, da, di)
              }
              onQuickTransfer={(id, sa, si) =>
                sceneRef.current?.chestQuickTransfer(id, sa, si)
              }
              onSplit={(id, area, idx) => sceneRef.current?.chestSplitSlot(id, area, idx)}
              onRemoveWorkstation={(id) => sceneRef.current?.removeWorkstation(id)}
              onClose={closeAllModals}
            />
          )}
          {activeWs.kind === 'campfire' && (
            <CampfireModal
              object={activeWs}
              inventory={hud.inventory}
              onAddFuel={(id, fuelId) => sceneRef.current?.addCampfireFuel(id, fuelId)}
              onStartCook={(id, rId) => sceneRef.current?.startCampfireCook(id, rId)}
              onCollectReady={(id) => sceneRef.current?.collectCampfireReady(id)}
              onRemoveWorkstation={(id) => sceneRef.current?.removeWorkstation(id)}
              onClose={closeAllModals}
            />
          )}
          {activeWs.kind === 'furnace' && (
            <FurnaceModal
              object={activeWs}
              inventory={hud.inventory}
              onInsertFromBag={(id, idx, target, qty) =>
                sceneRef.current?.furnaceInsertFromBag(id, idx, target, qty)
              }
              onTakeSlot={(id, src) => sceneRef.current?.furnaceTakeSlot(id, src)}
              onRemoveWorkstation={(id) => sceneRef.current?.removeWorkstation(id)}
              onClose={closeAllModals}
            />
          )}
          {activeWs.kind === 'bed' && (
            <BedModal
              object={activeWs}
              clock={hud.clock}
              onSleep={(id) => sceneRef.current?.startSleep(id)}
              onRemoveWorkstation={(id) => sceneRef.current?.removeWorkstation(id)}
              onClose={closeAllModals}
            />
          )}
        </>
      )}

      {/* Pause & Audio Settings Modal */}
      {showGameplayHud && !isDead && modal?.kind === 'pause' && (
        <PauseAudioModal
          audio={audio}
          onUpdateAudio={handleUpdateAudio}
          onManualSave={() => sceneRef.current?.triggerManualSave()}
          onOpenMainMenu={handleOpenMainMenu}
          onResume={closeAllModals}
        />
      )}

      {/* Defeat / Respawn Modal */}
      {showGameplayHud && isDead && hud && !isGenerating && (
        <DeathModal
          cause={hud.survival.deathCause}
          day={hud.clock.day}
          onRespawn={() => sceneRef.current?.respawnPlayer()}
        />
      )}
    </main>
  );
}
