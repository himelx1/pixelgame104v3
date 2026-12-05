import Phaser from 'phaser';
import { HeldToolVisual } from '../assets/PlayerSpriteBuilder';
import { ensureGameTextures } from '../assets/TextureAtlasBuilder';
import { BALANCE_CONFIG } from '../config/balanceConfig';
import { WORLD_CONFIG } from '../config/worldConfig';
import { getItemDef, isFuelItem, WorkstationKind } from '../data/ItemRegistry';
import { getRecipeDef, isValidFurnaceInputItem, RecipeStation } from '../data/RecipeRegistry';
import {
  computeGroundDepth,
  getVisibleChunkRange,
  screenToTile,
  tileToScreen,
} from '../math/Isometric';
import { clamp } from '../math/Noise';
import { WorldSaveDataV3 } from '../storage/WorldPersistence';
import { audioManager, AudioSettings } from '../systems/AudioManager';
import { ExplorationMapSystem } from '../systems/ExplorationMapSystem';
import { ClockSnapshot, GameClock } from '../systems/GameClock';
import {
  addItemToSlots,
  cloneSlot,
  cloneSlots,
  InventorySlot,
  moveOrMergeBetweenSlots,
  PlayerInventory,
  PlayerInventorySnapshot,
  quickTransferSlot,
  splitStackInSlots,
} from '../systems/InventorySystem';
import { SurvivalSnapshot, SurvivalSystem } from '../systems/SurvivalSystem';
import {
  DroppedItem,
  PlacedObject,
  WorldStateManager,
} from '../systems/WorldStateManager';
import { getRegenMinutesForNodeId } from '../world/VegetationGenerator';
import {
  BIOME_LABELS,
  BiomeId,
  DebugSnapshot,
  ExplorationSnapshot,
  TileFlag,
  WaterDepth,
  WaterType,
  WorldData,
} from '../world/types';
import { ChunkManager } from './ChunkRenderer';
import { DayNightRenderer, LightSourceScreen } from './DayNightRenderer';
import { EffectsSystem, SurfaceType } from './EffectsSystem';
import { SharedInputState } from './InputState';
import {
  FacingDirection,
  PlayerController,
  WORKSTATION_COLLISION_RADIUS,
} from './PlayerController';
import {
  directionToward,
  findBestInteractionTarget,
  findNearestWaterTile,
  InteractionTarget,
  TargetSummary,
} from './WorldInteractionSystem';

export interface PlacementPreviewState {
  active: boolean;
  kind: WorkstationKind | null;
  tileX: number;
  tileY: number;
  valid: boolean;
  reason: string;
}

export interface SleepOverlayState {
  active: boolean;
  phase: 'idle' | 'fading_in' | 'holding' | 'fading_out';
  label: string;
}

export interface HudStateSnapshot {
  seed: string;
  biome: string;
  playerTileX: number;
  playerTileY: number;
  playerFacing: FacingDirection;
  exploration: ExplorationSnapshot;
  clock: ClockSnapshot;
  survival: SurvivalSnapshot;
  inventory: PlayerInventorySnapshot;
  target: TargetSummary | null;
  canFillWaterskin: boolean;
  emptyWaterskinCount: number;
  selectedQuickFoodId: string | null;
  isSleeping: boolean;
  isRunning: boolean;
  isSwimming: boolean;
  isBusyAction: boolean;
  actionProgress: number;
  placement: PlacementPreviewState;
  activeWorkstation: PlacedObject | null;
  paused: boolean;
  zoom: number;
}

export interface SceneBridgeCallbacks {
  input: SharedInputState;
  onDebugUpdate: (snapshot: DebugSnapshot) => void;
  onHudUpdate: (snapshot: HudStateSnapshot) => void;
  onToast: (message: string, tone?: 'info' | 'gain' | 'warn') => void;
  onResourceGain?: (itemId: string, name: string, quantity: number) => void;
  onOpenWorkstation: (objectId: string | null, kind: WorkstationKind | null) => void;
  onSleepFade: (state: SleepOverlayState) => void;
  onSaveRequested: (data: WorldSaveDataV3, isManual?: boolean) => void;
  onToggleModal: (modal: 'inventory' | 'craft' | 'pause' | 'map') => void;
  onExplorationChange?: (system: ExplorationMapSystem | null) => void;
  onReady: (scene: EightScene) => void;
}

interface PlacedVisual {
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Image;
  glow?: Phaser.GameObjects.Image;
  kind: WorkstationKind;
  isLit: boolean;
}

interface DroppedVisual {
  sprite: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Image;
  baseY: number;
  phase: number;
  hopping: boolean;
}

const WATER_LABELS: Record<WaterType, string> = {
  [WaterType.None]: 'Dry Land',
  [WaterType.River]: 'River',
  [WaterType.Lake]: 'Lake',
  [WaterType.Pond]: 'Pond',
};

const DEPTH_LABELS: Record<WaterDepth, string> = {
  [WaterDepth.Land]: '',
  [WaterDepth.Shallow]: 'Shallow',
  [WaterDepth.Medium]: 'Medium',
  [WaterDepth.Deep]: 'Deep',
};

const WS_TEXTURE_IDLE: Record<WorkstationKind, string> = {
  campfire: 'ws_campfire_off',
  crafting_table: 'ws_crafting_table',
  storage_chest: 'ws_storage_chest_closed',
  bed: 'ws_bed',
  furnace: 'ws_furnace_off',
};

export class EightScene extends Phaser.Scene {
  private bridge!: SceneBridgeCallbacks;
  private world: WorldData | null = null;
  private chunkManager: ChunkManager | null = null;
  private playerController: PlayerController | null = null;
  private exploration: ExplorationMapSystem | null = null;
  private effects: EffectsSystem | null = null;
  private dayNight: DayNightRenderer | null = null;

  // Core V2 single-source-of-truth simulation systems
  public readonly clock = new GameClock();
  public readonly survival = new SurvivalSystem();
  public readonly inventory = new PlayerInventory();
  public readonly worldState = new WorldStateManager();

  // Dynamic world visuals
  private playerSprite: Phaser.GameObjects.Sprite | null = null;
  private playerShadow: Phaser.GameObjects.Image | null = null;
  private targetReticle: Phaser.GameObjects.Image | null = null;
  private placementGhost: Phaser.GameObjects.Image | null = null;
  private placedVisuals = new Map<string, PlacedVisual>();
  private droppedVisuals = new Map<string, DroppedVisual>();

  // Camera & zoom
  private cameraTarget = { x: 0, y: 0 };
  private targetZoom: number = WORLD_CONFIG.CAMERA.defaultZoom;
  private lastAnimKey = '';

  // Keyboard bindings
  private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys?: {
    W: Phaser.Input.Keyboard.Key;
    A: Phaser.Input.Keyboard.Key;
    S: Phaser.Input.Keyboard.Key;
    D: Phaser.Input.Keyboard.Key;
    SHIFT: Phaser.Input.Keyboard.Key;
    SPACE: Phaser.Input.Keyboard.Key;
    E: Phaser.Input.Keyboard.Key;
    F: Phaser.Input.Keyboard.Key;
    Q: Phaser.Input.Keyboard.Key;
    I: Phaser.Input.Keyboard.Key;
    C: Phaser.Input.Keyboard.Key;
    M: Phaser.Input.Keyboard.Key;
    P: Phaser.Input.Keyboard.Key;
    ESC: Phaser.Input.Keyboard.Key;
  };

  // Multi-touch pinch zoom state
  private pinchStartDist = 0;
  private pinchStartZoom = 1;

  // Live interaction, quick-food & sleep state
  private currentTarget: InteractionTarget | null = null;
  private canFillWaterskinNow = false;
  private selectedQuickFoodId: string | null = 'berry';
  private openWorkstationId: string | null = null;
  private paused = false;
  private modalBlocksMovement = false;
  private isSleepTransition = false;
  private sleepSession: {
    bedId: string;
    bedX: number;
    bedY: number;
    targetTotalGameMin: number;
    rateGameMinPerSec: number;
    phase: 'advancing' | 'holding';
    holdRemainingSec: number;
    recoveryApplied: boolean;
    uiSyncAccum: number;
  } | null = null;

  private placementKind: WorkstationKind | null = null;
  private placementTileX = 0;
  private placementTileY = 0;
  private placementPinnedByPointer = false;
  private placementValid = false;
  private placementReason = '';

  // Periodic throttled timers
  private hudTimer = 0;
  private debugTimer = 0;
  private regenTimer = 0;
  private ambientTimer = 0;
  private waterfallEffectTimer = 0;
  private autoSaveTimer = 0;
  private dirtySaveTimer = -1;
  private hazardWarnCooldown = 0;
  private lastLavaToastAt = 0;
  private lastRevealX = -999;
  private lastRevealY = -999;
  private invFullWarnCooldownUntil = 0;
  private lastTargetHintKey = '';
  private targetHintCooldownUntil = 0;
  private survivalWarnCooldownUntil: Record<string, number> = {};
  private prevSurvivalWarnFlags: Record<string, boolean> = {};
  private glowPulseTime = 0;
  private smoothedFps = 60;
  private generationStatus = 'Initializing';
  private hudDirty = true;
  private lastWasDead = false;
  private craftCooldownUntil = 0;
  private debugOpen = false;

  constructor() {
    super({ key: 'EightScene' });
  }

  public init(data: { bridge: SceneBridgeCallbacks }): void {
    this.bridge = data.bridge;
  }

  public create(): void {
    this.cameras.main.setBackgroundColor('#182420');
    this.cameras.main.roundPixels = true;

    const minDim = Math.min(this.scale.width, this.scale.height);
    this.targetZoom = minDim < 520 ? 1.1 : 1.0;
    this.cameras.main.setZoom(this.targetZoom);

    this.input.addPointer(2);

    // Build reusable nearest-neighbor V1 + V2 pixel-art textures & 64-clip player spritesheet
    ensureGameTextures(this);

    this.effects = new EffectsSystem(this);
    this.dayNight = new DayNightRenderer(this);

    this.targetReticle = this.add
      .image(0, 0, 'target_reticle')
      .setOrigin(0.5, 0.5)
      .setVisible(false);

    this.placementGhost = this.add
      .image(0, 0, 'ws_campfire_off')
      .setOrigin(0.5, 0.85)
      .setVisible(false);

    // Setup desktop keyboard controls
    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      const KC = Phaser.Input.Keyboard.KeyCodes;
      this.keys = {
        W: this.input.keyboard.addKey(KC.W, false),
        A: this.input.keyboard.addKey(KC.A, false),
        S: this.input.keyboard.addKey(KC.S, false),
        D: this.input.keyboard.addKey(KC.D, false),
        SHIFT: this.input.keyboard.addKey(KC.SHIFT, false),
        SPACE: this.input.keyboard.addKey(KC.SPACE, false),
        E: this.input.keyboard.addKey(KC.E, false),
        F: this.input.keyboard.addKey(KC.F, false),
        Q: this.input.keyboard.addKey(KC.Q, false),
        I: this.input.keyboard.addKey(KC.I, false),
        C: this.input.keyboard.addKey(KC.C, false),
        M: this.input.keyboard.addKey(KC.M, false),
        P: this.input.keyboard.addKey(KC.P, false),
        ESC: this.input.keyboard.addKey(KC.ESC, false),
      };
    }

    // Mouse wheel camera zoom
    this.input.on(
      'wheel',
      (
        _pointer: Phaser.Input.Pointer,
        _objs: Phaser.GameObjects.GameObject[],
        _dx: number,
        dy: number
      ) => {
        if (this.paused || this.modalBlocksMovement) return;
        if (Math.abs(dy) < 1) return;
        const dir = dy > 0 ? -1 : 1;
        this.adjustZoom(dir * 0.14);
      }
    );

    // Desktop hover updates placement tile preview
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (!this.placementKind || !this.world || this.paused) return;
      if (this.bridge.input.joyActive) return;
      if (!pointer.wasTouch || pointer.isDown) {
        const tp = this.pointerToWorldTile(pointer);
        this.placementTileX = Math.floor(tp.tileX) + 0.5;
        this.placementTileY = Math.floor(tp.tileY) + 0.5;
        this.placementPinnedByPointer = true;
        this.hudDirty = true;
      }
    });

    // Tap / click directly on world canvas to place object OR interact with clicked nearby node
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      audioManager.unlock();
      if (!this.world || !this.playerController || this.paused || this.modalBlocksMovement) {
        return;
      }
      if (this.isSleepTransition || this.survival.state.isDead) return;
      if (this.bridge.input.joyActive) return;
      // Ignore right-click
      if (pointer.rightButtonDown()) {
        if (this.placementKind) this.cancelPlacement();
        return;
      }
      // Only react if 1 pointer (don't trigger during 2-finger pinch zoom)
      if (this.input.pointer1.isDown && this.input.pointer2.isDown) return;

      const tp = this.pointerToWorldTile(pointer);
      if (this.placementKind) {
        const tx = Math.floor(tp.tileX) + 0.5;
        const ty = Math.floor(tp.tileY) + 0.5;
        if (
          !pointer.wasTouch &&
          Math.abs(tx - this.placementTileX) < 0.1 &&
          Math.abs(ty - this.placementTileY) < 0.1
        ) {
          this.confirmPlacement();
        } else {
          this.placementTileX = tx;
          this.placementTileY = ty;
          this.placementPinnedByPointer = true;
          this.evaluatePlacementValidity();
          if (!pointer.wasTouch && this.placementValid) {
            this.confirmPlacement();
          }
          this.hudDirty = true;
        }
        return;
      }

      // Check if player tapped/clicked directly on a nearby interactive object/node
      if (this.chunkManager) {
        const st = this.playerController.state;
        const clicked = findBestInteractionTarget({
          world: this.world,
          worldState: this.worldState,
          nearbyProps: this.chunkManager.getNearbyProps(st.tileX, st.tileY),
          playerX: st.tileX,
          playerY: st.tileY,
          playerFacing: st.facing,
          totalGameMin: this.clock.totalGameMinutes,
          equippedTool: this.inventory.getEquippedTool(),
          pointerTile: tp,
        });
        if (clicked) {
          this.currentTarget = clicked;
          this.executeInteraction(clicked);
        }
      }
    });

    // Responsive camera bounds & lightmap resize
    this.scale.on('resize', (gameSize: Phaser.Structs.Size) => {
      this.dayNight?.resize(gameSize.width, gameSize.height);
      if (this.world) {
        this.applyWorldCameraBounds(this.world);
      }
    });

    this.bridge.onReady(this);
  }

  private pointerToWorldTile(pointer: Phaser.Input.Pointer): { tileX: number; tileY: number } {
    const cam = this.cameras.main;
    const wp = cam.getWorldPoint(pointer.x, pointer.y);
    const pTier = this.playerController
      ? this.playerController.sampleTier(
          this.playerController.state.tileX,
          this.playerController.state.tileY
        )
      : 0;
    // Compensate for approximate player terrace elevation so picking feels accurate on hills
    const raw = screenToTile(wp.x, wp.y + pTier * WORLD_CONFIG.ELEV_STEP_PX);
    if (!this.world) return raw;
    const gx = clamp(Math.floor(raw.tileX), 0, this.world.size - 1);
    const gy = clamp(Math.floor(raw.tileY), 0, this.world.size - 1);
    const actualTier = this.world.elevTier[gy * this.world.size + gx];
    if (actualTier !== pTier) {
      return screenToTile(wp.x, wp.y + actualTier * WORLD_CONFIG.ELEV_STEP_PX);
    }
    return raw;
  }

  /**
   * Load or hot-swap a deterministic procedural world cleanly.
   * Pass `save` when restoring an existing V2/migrated world; omit when generating a fresh seed.
   */
  public loadWorld(worldData: WorldData, save?: WorldSaveDataV3 | null): void {
    this.sleepSession = null;
    this.isSleepTransition = false;
    this.bridge.onSleepFade({ active: false, phase: 'idle', label: '' });
    this.cancelPlacement(true);
    this.setOpenWorkstation(null, false);
    this.clearDynamicVisuals();
    this.effects?.clearAll();

    this.world = worldData;
    this.generationStatus = `Ready · ${worldData.generationMs}ms`;

    if (save && save.seed === worldData.seed) {
      this.clock.reset(save.clock.day, save.clock.minuteOfDay);
      this.survival.loadFrom(save.player.survival);
      this.inventory.loadFrom(save.player.inventory, save.player.equipment);
      this.worldState.hydrate(save.changes);
      this.selectedQuickFoodId = save.player.selectedQuickFoodId ?? null;
    } else {
      this.clock.reset(BALANCE_CONFIG.CLOCK.START_DAY, BALANCE_CONFIG.CLOCK.START_MINUTE);
      this.survival.reset();
      this.inventory.initNewGame();
      this.worldState.clear();
      this.selectedQuickFoodId = 'berry';
    }

    this.exploration = new ExplorationMapSystem(
      worldData,
      save && save.seed === worldData.seed ? save.exploration : null
    );
    this.bridge.onExplorationChange?.(this.exploration);

    const totalMin = this.clock.totalGameMinutes;
    if (!this.chunkManager) {
      this.chunkManager = new ChunkManager(this, worldData, this.worldState, totalMin);
    } else {
      this.chunkManager.setWorld(worldData, totalMin);
    }

    const rx = save && save.seed === worldData.seed ? save.player.tileX : undefined;
    const ry = save && save.seed === worldData.seed ? save.player.tileY : undefined;
    const rf = save && save.seed === worldData.seed ? save.player.facing : 'down';

    if (!this.playerController) {
      this.playerController = new PlayerController(worldData, rx, ry, rf);
    } else {
      this.playerController.resetWorld(worldData, rx, ry, rf);
    }

    // Create player shadow & sprite once, reuse across seed regenerations
    if (!this.playerShadow) {
      this.playerShadow = this.add.image(0, 0, 'shadow_player').setOrigin(0.5, 0.5);
    }
    if (!this.playerSprite) {
      this.playerSprite = this.add
        .sprite(0, 0, 'player_sheet', 0)
        .setOrigin(0.5, 0.9);
    }
    this.lastAnimKey = '';
    this.lastWasDead = this.survival.state.isDead;

    // Instantiate sprites for all restored placed workstations & dropped items
    for (const obj of this.worldState.placedObjects.values()) {
      this.createPlacedVisual(obj);
    }
    for (const drop of this.worldState.droppedItems.values()) {
      this.createDroppedVisual(drop);
    }

    this.applyWorldCameraBounds(worldData);

    // Snap camera immediately to player position & reveal initial map area
    const st = this.playerController.state;
    this.exploration.revealAround(
      st.tileX,
      st.tileY,
      this.playerController.sampleTier(st.tileX, st.tileY)
    );
    this.lastRevealX = st.tileX;
    this.lastRevealY = st.tileY;

    const sp = tileToScreen(st.tileX, st.tileY, st.visualElevTier);
    this.cameraTarget.x = sp.x;
    this.cameraTarget.y = sp.y - 22;
    this.cameras.main.centerOn(Math.round(this.cameraTarget.x), Math.round(this.cameraTarget.y));

    this.syncPlayerVisuals();

    // Synchronously bake visible chunks around spawn so frame 1 is complete
    const cam = this.cameras.main;
    const wv = cam.worldView;
    const range = getVisibleChunkRange(
      wv.left,
      wv.top,
      wv.right,
      wv.bottom,
      WORLD_CONFIG.STREAMING.loadBufferChunks
    );
    for (let cy = range.minCy; cy <= range.maxCy; cy++) {
      for (let cx = range.minCx; cx <= range.maxCx; cx++) {
        this.chunkManager.loadChunkImmediate(cx, cy);
      }
    }

    this.autoSaveTimer = 0;
    this.dirtySaveTimer = -1;
    this.refreshInteractionTarget();
    this.emitHudSnapshot();
    this.emitDebugSnapshot();
  }

  public getExplorationSystem(): ExplorationMapSystem | null {
    return this.exploration;
  }

  public setGenerationStatus(label: string): void {
    this.generationStatus = label;
    if (this.world) this.emitDebugSnapshot();
  }

  public setPaused(next: boolean): void {
    this.paused = next;
    this.hudDirty = true;
    this.emitHudSnapshot();
  }

  public setModalOpenState(anyBlockingModalOpen: boolean): void {
    this.modalBlocksMovement = anyBlockingModalOpen;
    if (anyBlockingModalOpen && this.placementKind) {
      this.cancelPlacement(true);
    }
  }

  public setDebugOpen(open: boolean): void {
    this.debugOpen = open;
    if (open && this.world) this.emitDebugSnapshot();
  }

  public setOpenWorkstation(objId: string | null, notifyReact = true): void {
    const prevId = this.openWorkstationId;
    if (prevId && prevId !== objId) {
      const prevObj = this.worldState.placedObjects.get(prevId);
      const prevVis = this.placedVisuals.get(prevId);
      if (prevObj?.kind === 'storage_chest' && prevVis) {
        prevVis.sprite.setTexture('ws_storage_chest_closed');
        audioManager.play('chest_close');
      }
    }

    this.openWorkstationId = objId;
    if (objId) {
      const obj = this.worldState.placedObjects.get(objId);
      const vis = this.placedVisuals.get(objId);
      if (obj?.kind === 'storage_chest' && vis) {
        vis.sprite.setTexture('ws_storage_chest_open');
        audioManager.play('chest_open');
      }
      if (notifyReact && obj) {
        this.bridge.onOpenWorkstation(obj.id, obj.kind);
      }
    } else if (notifyReact) {
      this.bridge.onOpenWorkstation(null, null);
    }
    this.hudDirty = true;
    this.emitHudSnapshot();
  }

  public adjustZoom(delta: number): number {
    this.targetZoom = clamp(
      Math.round((this.targetZoom + delta) * 100) / 100,
      WORLD_CONFIG.CAMERA.minZoom,
      WORLD_CONFIG.CAMERA.maxZoom
    );
    this.hudDirty = true;
    return this.targetZoom;
  }

  public getZoomLevel(): number {
    return this.targetZoom;
  }

  public updateAudioSettings(next: Partial<AudioSettings>): AudioSettings {
    return audioManager.updateSettings(next);
  }

  // --- Save Serialization ---

  public buildSaveData(): WorldSaveDataV3 | null {
    if (!this.world || !this.playerController) return null;
    const st = this.playerController.state;
    return {
      schemaVersion: 3,
      worldGenVersion: BALANCE_CONFIG.WORLD_GEN_VERSION,
      seed: this.world.seed,
      worldSize: this.world.size,
      chunkSize: this.world.chunkSize,
      clock: {
        day: this.clock.day,
        minuteOfDay: this.clock.minuteOfDay,
      },
      player: {
        tileX: Math.round(st.tileX * 1000) / 1000,
        tileY: Math.round(st.tileY * 1000) / 1000,
        facing: st.facing,
        survival: { ...this.survival.state },
        inventory: cloneSlots(this.inventory.slots),
        equipment: {
          mainHand: cloneSlot(this.inventory.equipment.mainHand),
          offHand: cloneSlot(this.inventory.equipment.offHand),
        },
        selectedQuickFoodId: this.selectedQuickFoodId,
      },
      changes: this.worldState.serialize(),
      exploration: this.exploration?.serialize(),
      updatedAt: Date.now(),
    };
  }

  public markSaveDirty(): void {
    if (this.dirtySaveTimer < 0 || this.dirtySaveTimer > 1.2) {
      this.dirtySaveTimer = 1.2;
    }
  }

  public triggerManualSave(): void {
    const data = this.buildSaveData();
    if (!data) return;
    this.dirtySaveTimer = -1;
    this.autoSaveTimer = 0;
    this.bridge.onSaveRequested(data, true);
  }

  private flushSaveNow(): void {
    const data = this.buildSaveData();
    if (!data) return;
    this.dirtySaveTimer = -1;
    this.autoSaveTimer = 0;
    this.bridge.onSaveRequested(data, false);
  }

  // --- Inventory & Equipment Actions (called by React UI) ---

  private findValidDropSpot(
    originX: number,
    originY: number,
    originTier: number,
    scatterIndex: number,
    totalCount: number
  ): { tileX: number; tileY: number; elevTier: number } {
    if (!this.world) return { tileX: originX, tileY: originY, elevTier: originTier };
    const s = this.world.size;
    const baseAngle = scatterIndex * 2.39996 + (totalCount > 1 ? 0.35 : 0);

    for (let attempt = 0; attempt < 10; attempt++) {
      const ang = baseAngle + attempt * (Math.PI * 0.25);
      const dist = attempt === 0 && totalCount === 1 ? 0.38 : 0.48 + (attempt % 3) * 0.22;
      const tx = clamp(originX + Math.cos(ang) * dist, 2, s - 2);
      const ty = clamp(originY + Math.sin(ang) * dist, 2, s - 2);
      const gx = Math.floor(tx);
      const gy = Math.floor(ty);
      const idx = gy * s + gx;
      if (this.world.waterType[idx] !== WaterType.None) continue;
      const tier = this.world.elevTier[idx];
      if (Math.abs(tier - originTier) > 1) continue;
      return { tileX: tx, tileY: ty, elevTier: tier };
    }

    const gx = clamp(Math.floor(originX), 2, s - 2);
    const gy = clamp(Math.floor(originY), 2, s - 2);
    return {
      tileX: clamp(originX, 2, s - 2),
      tileY: clamp(originY, 2, s - 2),
      elevTier: this.world.elevTier[gy * s + gx],
    };
  }

  private spawnWorldDropBatch(
    itemId: string,
    quantity: number,
    originX: number,
    originY: number,
    originTier: number,
    slotOffset = 0,
    totalSlots = 1
  ): void {
    const qty = Math.max(0, Math.floor(quantity));
    if (qty <= 0) return;

    const pieces = Math.min(qty, 4);
    const basePerPiece = Math.floor(qty / pieces);
    let rem = qty % pieces;
    const delayMs = BALANCE_CONFIG.INTERACTION.DROP_PICKUP_DELAY_SEC * 1000;

    for (let i = 0; i < pieces; i++) {
      const pieceQty = basePerPiece + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      const spot = this.findValidDropSpot(
        originX,
        originY,
        originTier,
        slotOffset + i,
        Math.max(totalSlots, pieces)
      );
      const drop = this.worldState.spawnDroppedItem(
        itemId,
        pieceQty,
        spot.tileX,
        spot.tileY,
        spot.elevTier,
        delayMs
      );
      this.createDroppedVisual(drop, { tileX: originX, tileY: originY, elevTier: originTier });
    }
  }

  private giveOrDropItem(itemId: string, quantity: number): { added: number; dropped: number } {
    const res = this.inventory.addItem(itemId, quantity);
    if (res.added > 0) {
      const def = getItemDef(itemId);
      this.bridge.onResourceGain?.(itemId, def?.name ?? itemId, res.added);
    }
    if (res.overflow > 0 && this.playerController && this.world) {
      const st = this.playerController.state;
      const tier = this.playerController.sampleTier(st.tileX, st.tileY);
      this.spawnWorldDropBatch(itemId, res.overflow, st.tileX, st.tileY, tier);
    }
    return { added: res.added, dropped: res.overflow };
  }

  public selectQuickFood(itemId: string | null): void {
    if (itemId === null) {
      this.selectedQuickFoodId = null;
      this.markSaveDirty();
      this.emitHudSnapshot();
      return;
    }
    const def = getItemDef(itemId);
    if (!def || def.category !== 'food' || !def.consume) return;
    this.selectedQuickFoodId = def.id;
    this.bridge.onToast(`Quick Food: ${def.name}`, 'info');
    this.markSaveDirty();
    this.emitHudSnapshot();
  }

  public consumeQuickFood(): boolean {
    if (this.paused || this.survival.state.isDead || this.isSleepTransition) return false;
    if (!this.selectedQuickFoodId) {
      audioManager.play('blocked');
      this.bridge.onToast('Hold Food slot to choose food', 'warn');
      return false;
    }
    const def = getItemDef(this.selectedQuickFoodId);
    const slotIdx = this.inventory.slots.findIndex(
      (s) => s !== null && s.itemId === this.selectedQuickFoodId
    );
    if (slotIdx === -1) {
      audioManager.play('blocked');
      this.bridge.onToast(
        `No ${def?.name ?? 'food'} in bag — hold Food slot to switch`,
        'warn'
      );
      return false;
    }
    return this.consumeInventorySlot(slotIdx);
  }

  public consumeInventorySlot(slotIndex: number): boolean {
    if (this.survival.state.isDead || this.isSleepTransition) return false;
    const slot = this.inventory.slots[slotIndex];
    if (!slot) return false;
    const def = getItemDef(slot.itemId);
    if (!def?.consume) return false;

    const isDrink = def.category === 'drink';
    // Enforce hunger-full validation for food across Inventory, Quick-Food, and shortcuts
    if (!isDrink && (def.consume.hunger ?? 0) > 0 && this.survival.isHungerFull()) {
      audioManager.play('blocked');
      this.bridge.onToast('Hunger is full', 'warn');
      return false;
    }

    const consumedId = this.inventory.consumeFromSlot(slotIndex);
    if (!consumedId) {
      audioManager.play('blocked');
      this.bridge.onToast('Inventory full — cannot hold empty container', 'warn');
      return false;
    }

    this.survival.applyConsumeEffect(def.consume);
    audioManager.play(isDrink ? 'drink' : 'eat');

    if (this.playerController && !this.playerController.state.isSwimming) {
      this.playerController.startAction(
        isDrink ? 'drink' : 'eat',
        isDrink ? BALANCE_CONFIG.INTERACTION.DRINK_SEC : BALANCE_CONFIG.INTERACTION.EAT_SEC
      );
    }

    const parts: string[] = [];
    if (def.consume.hunger) parts.push(`+${def.consume.hunger} food`);
    if (def.consume.thirst) parts.push(`+${def.consume.thirst} water`);
    if (def.consume.stamina) parts.push(`+${def.consume.stamina} stam`);
    if (def.consume.health) parts.push(`+${def.consume.health} hp`);
    this.bridge.onToast(`${def.name}: ${parts.join(', ')}`, 'gain');

    this.markSaveDirty();
    this.emitHudSnapshot();
    return true;
  }

  public equipInventorySlot(
    slotIndex: number,
    target: 'mainHand' | 'offHand' = 'mainHand'
  ): void {
    if (this.inventory.equipFromSlot(slotIndex, target)) {
      audioManager.play('pickup');
      this.markSaveDirty();
      this.refreshInteractionTarget();
      this.emitHudSnapshot();
    } else {
      audioManager.play('blocked');
      this.bridge.onToast('Cannot equip that item there', 'warn');
    }
  }

  public unequipSlot(target: 'mainHand' | 'offHand'): void {
    if (this.inventory.unequip(target)) {
      audioManager.play('pickup');
      this.markSaveDirty();
      this.refreshInteractionTarget();
      this.emitHudSnapshot();
    } else {
      audioManager.play('blocked');
      this.bridge.onToast('Bag is full — free a slot first', 'warn');
    }
  }

  public moveInventorySlot(srcIdx: number, dstIdx: number): void {
    if (moveOrMergeBetweenSlots(this.inventory.slots, srcIdx, this.inventory.slots, dstIdx)) {
      this.markSaveDirty();
      this.emitHudSnapshot();
    }
  }

  public splitInventorySlot(idx: number): void {
    if (splitStackInSlots(this.inventory.slots, idx)) {
      audioManager.play('pickup', 0.6);
      this.markSaveDirty();
      this.emitHudSnapshot();
    } else {
      audioManager.play('blocked', 0.5);
      this.bridge.onToast('Need an empty slot & stack >= 2 to split', 'warn');
    }
  }

  public dropInventorySlot(idx: number): void {
    if (!this.playerController || !this.world) return;
    const s = this.inventory.slots[idx];
    if (!s) return;
    const st = this.playerController.state;
    const tier = this.playerController.sampleTier(st.tileX, st.tileY);
    const off = this.facingOffset(st.facing, 0.72);
    const tx = clamp(st.tileX + off.dx, 2, this.world.size - 2);
    const ty = clamp(st.tileY + off.dy, 2, this.world.size - 2);
    const drop = this.worldState.spawnDroppedItem(s.itemId, s.quantity, tx, ty, tier);
    this.inventory.slots[idx] = null;
    this.createDroppedVisual(drop);
    audioManager.play('place_object', 0.6);
    const def = getItemDef(s.itemId);
    this.bridge.onToast(`Dropped ${def?.name ?? s.itemId} ×${s.quantity}`, 'info');
    this.markSaveDirty();
    this.emitHudSnapshot();
  }

  // --- Crafting (Hand & Crafting Table) ---

  public craftRecipe(recipeId: string, station: RecipeStation): boolean {
    if (this.survival.state.isDead || this.isSleepTransition) return false;
    const now = performance.now();
    if (now < this.craftCooldownUntil) return false;

    const recipe = getRecipeDef(recipeId);
    if (!recipe) return false;
    if (station === 'hand' && recipe.station !== 'hand') return false;
    if (
      station === 'crafting_table' &&
      recipe.station !== 'hand' &&
      recipe.station !== 'crafting_table'
    ) {
      return false;
    }

    // Verify exact required ingredients before removing anything
    for (const ing of recipe.ingredients) {
      if (this.inventory.countItem(ing.itemId) < ing.quantity) {
        audioManager.play('blocked');
        this.bridge.onToast('Missing required materials', 'warn');
        return false;
      }
    }

    // Consume ingredients atomically
    for (const ing of recipe.ingredients) {
      this.inventory.removeItem(ing.itemId, ing.quantity);
    }

    // Deliver result safely (overflow drops on ground, never lost)
    const outRes = this.giveOrDropItem(recipe.outputItemId, recipe.outputQuantity);
    if (recipe.byproductItemId && recipe.byproductQuantity) {
      this.giveOrDropItem(recipe.byproductItemId, recipe.byproductQuantity);
    }

    this.craftCooldownUntil = now + 220;
    audioManager.play('craft');

    if (this.playerController && !this.playerController.state.isSwimming) {
      this.playerController.startAction('craft', BALANCE_CONFIG.INTERACTION.CRAFT_ANIM_SEC);
    }

    const outDef = getItemDef(recipe.outputItemId);
    const dropNote = outRes.dropped > 0 ? ` (${outRes.dropped} dropped)` : '';
    this.bridge.onToast(
      `Crafted ${outDef?.name ?? recipe.name} ×${recipe.outputQuantity}${dropNote}`,
      'gain'
    );

    this.markSaveDirty();
    this.emitHudSnapshot();
    return true;
  }

  // --- Workstation Placement Mode ---

  public startPlacement(kind: WorkstationKind): boolean {
    if (this.survival.state.isDead || this.isSleepTransition) return false;
    if (this.inventory.countItem(kind) < 1) {
      audioManager.play('blocked');
      this.bridge.onToast('You do not have that workstation', 'warn');
      return false;
    }
    this.setOpenWorkstation(null, true);
    this.placementKind = kind;
    this.placementPinnedByPointer = false;
    this.snapPlacementAheadOfPlayer();
    this.evaluatePlacementValidity();
    this.hudDirty = true;
    this.emitHudSnapshot();
    return true;
  }

  public cancelPlacement(silent = false): void {
    if (!this.placementKind) return;
    this.placementKind = null;
    this.placementPinnedByPointer = false;
    this.placementGhost?.setVisible(false);
    this.hudDirty = true;
    if (!silent) this.emitHudSnapshot();
  }

  public confirmPlacement(): boolean {
    if (!this.placementKind || !this.world || !this.playerController) return false;
    this.evaluatePlacementValidity();
    if (!this.placementValid) {
      audioManager.play('blocked');
      this.bridge.onToast(this.placementReason || 'Invalid placement spot', 'warn');
      return false;
    }

    const kind = this.placementKind;
    if (!this.inventory.removeItem(kind, 1)) {
      this.cancelPlacement();
      return false;
    }

    const tier = this.playerController.sampleTier(this.placementTileX, this.placementTileY);
    const obj = this.worldState.createPlacedObject(
      kind,
      this.placementTileX,
      this.placementTileY,
      tier
    );
    this.createPlacedVisual(obj);
    audioManager.play('place_object');
    this.effects?.spawnHarvestPuff(obj.tileX, obj.tileY, tier, 0xd8c39e);

    const def = getItemDef(kind);
    this.bridge.onToast(`Placed ${def?.name ?? kind}`, 'gain');

    this.placementKind = null;
    this.placementGhost?.setVisible(false);
    this.markSaveDirty();
    this.refreshInteractionTarget();
    this.emitHudSnapshot();
    return true;
  }

  private facingOffset(dir: FacingDirection, dist: number): { dx: number; dy: number } {
    // 2:1 isometric visual cardinal directions in tile coordinates
    switch (dir) {
      case 'right':
        return { dx: dist * 0.707, dy: -dist * 0.707 };
      case 'left':
        return { dx: -dist * 0.707, dy: dist * 0.707 };
      case 'up':
        return { dx: -dist * 0.707, dy: -dist * 0.707 };
      case 'down':
      default:
        return { dx: dist * 0.707, dy: dist * 0.707 };
    }
  }

  private snapPlacementAheadOfPlayer(): void {
    if (!this.playerController || !this.world) return;
    const st = this.playerController.state;
    const off = this.facingOffset(st.facing, 1.55);
    const gx = clamp(Math.floor(st.tileX + off.dx), 2, this.world.size - 3);
    const gy = clamp(Math.floor(st.tileY + off.dy), 2, this.world.size - 3);
    this.placementTileX = gx + 0.5;
    this.placementTileY = gy + 0.5;
  }

  private evaluatePlacementValidity(): void {
    if (!this.placementKind || !this.world || !this.playerController || !this.chunkManager) {
      this.placementValid = false;
      this.placementReason = 'Unavailable';
      return;
    }

    const tx = this.placementTileX;
    const ty = this.placementTileY;
    const gx = Math.floor(tx);
    const gy = Math.floor(ty);
    const s = this.world.size;

    if (gx < 2 || gy < 2 || gx >= s - 2 || gy >= s - 2) {
      this.placementValid = false;
      this.placementReason = 'Outside world bounds';
      return;
    }

    const st = this.playerController.state;
    const dist = Math.hypot(tx - st.tileX, ty - st.tileY);
    if (dist > BALANCE_CONFIG.INTERACTION.PLACEMENT_MAX_RANGE) {
      this.placementValid = false;
      this.placementReason = 'Too far away';
      return;
    }

    const rad = WORKSTATION_COLLISION_RADIUS[this.placementKind] ?? 0.4;
    if (dist < rad + WORLD_CONFIG.PLAYER.collisionRadius + 0.15) {
      this.placementValid = false;
      this.placementReason = 'Step back from tile';
      return;
    }

    const idx = gy * s + gx;
    if ((this.world.tileFlags[idx] & TileFlag.Lava) !== 0) {
      this.placementValid = false;
      this.placementReason = 'Cannot place on lava';
      return;
    }
    if (
      this.world.waterType[idx] !== WaterType.None &&
      (this.world.tileFlags[idx] & TileFlag.FrozenWater) === 0
    ) {
      this.placementValid = false;
      this.placementReason = 'Cannot place in water';
      return;
    }

    const tier = this.world.elevTier[idx];
    const pTier = this.playerController.sampleTier(st.tileX, st.tileY);
    if (Math.abs(tier - pTier) > 1) {
      this.placementValid = false;
      this.placementReason = 'Elevation too steep';
      return;
    }

    // Check overlapping placed workstations
    for (const existing of this.worldState.placedObjects.values()) {
      const eRad = WORKSTATION_COLLISION_RADIUS[existing.kind] ?? 0.4;
      if (Math.hypot(tx - existing.tileX, ty - existing.tileY) < rad + eRad + 0.2) {
        this.placementValid = false;
        this.placementReason = 'Space occupied';
        return;
      }
    }

    // Check overlapping living solid trees/rocks/bushes
    const props = this.chunkManager.getNearbyProps(tx, ty);
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const pr = this.chunkManager.getEffectiveCollisionRadius(p);
      if (pr <= 0) continue;
      if (Math.hypot(tx - p.tileX, ty - p.tileY) < rad + pr + 0.18) {
        this.placementValid = false;
        this.placementReason = 'Blocked by obstacle';
        return;
      }
    }

    this.placementValid = true;
    this.placementReason = 'Valid tile';
  }

  public removeWorkstation(objId: string): void {
    const { removed, returnedItems } = this.worldState.removePlacedObject(objId);
    if (!removed) return;

    this.destroyPlacedVisual(objId);
    if (this.openWorkstationId === objId) {
      this.setOpenWorkstation(null, true);
    }

    let droppedAny = 0;
    for (const item of returnedItems) {
      const r = this.giveOrDropItem(item.itemId, item.quantity);
      droppedAny += r.dropped;
    }

    audioManager.play('pickup');
    const def = getItemDef(removed.kind);
    this.bridge.onToast(
      droppedAny > 0
        ? `Picked up ${def?.name ?? removed.kind} (${droppedAny} overflow dropped)`
        : `Picked up ${def?.name ?? removed.kind}`,
      'info'
    );
    this.markSaveDirty();
    this.refreshInteractionTarget();
    this.emitHudSnapshot();
  }

  // --- Campfire Controls ---

  public addCampfireFuel(objId: string, itemId: string): void {
    if (!isFuelItem(itemId)) return;
    const obj = this.worldState.placedObjects.get(objId);
    if (!obj?.campfire) return;
    if (!this.inventory.removeItem(itemId, 1)) {
      audioManager.play('blocked');
      return;
    }
    const wasLit = obj.campfire.isLit;
    this.worldState.addCampfireFuel(objId, itemId);
    this.syncPlacedVisualLit(objId);
    audioManager.play(wasLit ? 'pickup' : 'fire_ignite');
    const def = getItemDef(itemId);
    this.bridge.onToast(
      `Added ${def?.name ?? itemId} (+${def?.fuelBurnSec ?? 0}s burn)`,
      'gain'
    );
    this.markSaveDirty();
    this.emitHudSnapshot();
  }

  public startCampfireCook(objId: string, recipeId: string): void {
    const obj = this.worldState.placedObjects.get(objId);
    const cf = obj?.campfire;
    const recipe = getRecipeDef(recipeId);
    if (!cf || !recipe || recipe.station !== 'campfire') return;

    if (!cf.isLit || cf.burnRemainingSec <= 0) {
      audioManager.play('blocked');
      this.bridge.onToast('Add fuel to light the campfire first', 'warn');
      return;
    }
    if (cf.cookJob) {
      audioManager.play('blocked');
      this.bridge.onToast('Already cooking — wait for completion', 'warn');
      return;
    }
    if (
      cf.readySlot &&
      (cf.readySlot.itemId !== recipe.outputItemId ||
        cf.readySlot.quantity + recipe.outputQuantity >
          (getItemDef(recipe.outputItemId)?.maxStack ?? 64))
    ) {
      audioManager.play('blocked');
      this.bridge.onToast('Collect cooked food first', 'warn');
      return;
    }

    for (const ing of recipe.ingredients) {
      if (this.inventory.countItem(ing.itemId) < ing.quantity) {
        audioManager.play('blocked');
        this.bridge.onToast('Missing ingredients', 'warn');
        return;
      }
    }
    for (const ing of recipe.ingredients) {
      this.inventory.removeItem(ing.itemId, ing.quantity);
    }
    if (recipe.byproductItemId && recipe.byproductQuantity) {
      this.giveOrDropItem(recipe.byproductItemId, recipe.byproductQuantity);
    }

    cf.cookJob = {
      recipeId: recipe.id,
      elapsedSec: 0,
      durationSec: recipe.durationSec,
    };
    audioManager.play('fire_ignite', 0.55);
    this.markSaveDirty();
    this.emitHudSnapshot();
  }

  public collectCampfireReady(objId: string): void {
    const obj = this.worldState.placedObjects.get(objId);
    const cf = obj?.campfire;
    if (!cf?.readySlot) return;

    const { itemId, quantity } = cf.readySlot;
    const res = this.inventory.addItem(itemId, quantity);
    if (res.added <= 0) {
      audioManager.play('blocked');
      this.bridge.onToast('Bag is full!', 'warn');
      return;
    }
    if (res.overflow <= 0) {
      cf.readySlot = null;
    } else {
      cf.readySlot.quantity = res.overflow;
    }
    audioManager.play('pickup');
    const def = getItemDef(itemId);
    this.bridge.onToast(`Collected ${def?.name ?? itemId} ×${res.added}`, 'gain');
    this.markSaveDirty();
    this.emitHudSnapshot();
  }

  // --- Furnace Controls ---

  public furnaceInsertFromBag(
    objId: string,
    bagSlotIdx: number,
    target: 'input' | 'fuel',
    quantity?: number
  ): void {
    const bagSlot = this.inventory.slots[bagSlotIdx];
    if (!bagSlot) return;
    if (target === 'fuel' && !isFuelItem(bagSlot.itemId)) {
      audioManager.play('blocked');
      this.bridge.onToast('Only fuel items (wood, coal, charcoal) go in fuel', 'warn');
      return;
    }
    if (target === 'input' && !isValidFurnaceInputItem(bagSlot.itemId)) {
      audioManager.play('blocked');
      this.bridge.onToast('That item cannot be processed in a furnace', 'warn');
      return;
    }

    const req = clamp(Math.floor(quantity ?? bagSlot.quantity), 1, bagSlot.quantity);
    const res = this.worldState.insertFurnaceSlot(objId, target, bagSlot.itemId, req);
    if (res.added <= 0) {
      audioManager.play('blocked');
      this.bridge.onToast('Furnace slot occupied or full', 'warn');
      return;
    }

    bagSlot.quantity -= res.added;
    if (bagSlot.quantity <= 0) this.inventory.slots[bagSlotIdx] = null;
    audioManager.play('pickup', 0.7);
    this.markSaveDirty();
    this.emitHudSnapshot();
  }

  public furnaceTakeSlot(objId: string, source: 'input' | 'fuel' | 'output'): void {
    const obj = this.worldState.placedObjects.get(objId);
    const fn = obj?.furnace;
    if (!fn) return;
    const slot: InventorySlot =
      source === 'input' ? fn.inputSlot : source === 'fuel' ? fn.fuelSlot : fn.outputSlot;
    if (!slot) return;

    const res = this.inventory.addItem(slot.itemId, slot.quantity);
    if (res.added <= 0) {
      audioManager.play('blocked');
      this.bridge.onToast('Bag is full!', 'warn');
      return;
    }
    if (res.overflow <= 0) {
      if (source === 'input') fn.inputSlot = null;
      else if (source === 'fuel') fn.fuelSlot = null;
      else fn.outputSlot = null;
    } else {
      slot.quantity = res.overflow;
    }
    audioManager.play('pickup');
    this.markSaveDirty();
    this.emitHudSnapshot();
  }

  // --- Storage Chest Controls (exact 16 independent slots x 64 max stack) ---

  public chestMoveOrMerge(
    objId: string,
    srcArea: 'bag' | 'chest',
    srcIdx: number,
    dstArea: 'bag' | 'chest',
    dstIdx: number
  ): void {
    const obj = this.worldState.placedObjects.get(objId);
    if (!obj?.chest) return;
    const src = srcArea === 'bag' ? this.inventory.slots : obj.chest.slots;
    const dst = dstArea === 'bag' ? this.inventory.slots : obj.chest.slots;
    if (moveOrMergeBetweenSlots(src, srcIdx, dst, dstIdx)) {
      this.markSaveDirty();
      this.emitHudSnapshot();
    }
  }

  public chestQuickTransfer(objId: string, srcArea: 'bag' | 'chest', srcIdx: number): void {
    const obj = this.worldState.placedObjects.get(objId);
    if (!obj?.chest) return;
    const src = srcArea === 'bag' ? this.inventory.slots : obj.chest.slots;
    const dst = srcArea === 'bag' ? obj.chest.slots : this.inventory.slots;
    const res = quickTransferSlot(src, srcIdx, dst);
    if (res.moved > 0) {
      audioManager.play('pickup', 0.65);
      this.markSaveDirty();
      this.emitHudSnapshot();
    } else {
      audioManager.play('blocked', 0.6);
      this.bridge.onToast(
        srcArea === 'bag' ? 'Chest is full (16 slots max)' : 'Bag is full',
        'warn'
      );
    }
  }

  public chestSplitSlot(objId: string, area: 'bag' | 'chest', idx: number): void {
    const obj = this.worldState.placedObjects.get(objId);
    if (!obj?.chest) return;
    const arr = area === 'bag' ? this.inventory.slots : obj.chest.slots;
    if (splitStackInSlots(arr, idx)) {
      audioManager.play('pickup', 0.55);
      this.markSaveDirty();
      this.emitHudSnapshot();
    } else {
      audioManager.play('blocked', 0.5);
    }
  }

  // --- Bed Sleeping System (Strictly 8:00 PM through 5:59 AM, accelerated to 6:00 AM) ---

  public startSleep(bedObjId: string): boolean {
    if (
      this.isSleepTransition ||
      this.sleepSession !== null ||
      this.survival.state.isDead ||
      !this.playerController
    ) {
      return false;
    }
    const bed = this.worldState.placedObjects.get(bedObjId);
    if (!bed || bed.kind !== 'bed') return false;

    const st = this.playerController.state;
    if (
      Math.hypot(st.tileX - bed.tileX, st.tileY - bed.tileY) >
      BALANCE_CONFIG.INTERACTION.WORKSTATION_RANGE_TILES + 1.0
    ) {
      audioManager.play('blocked');
      this.bridge.onToast('Move closer to your bed to sleep', 'warn');
      return false;
    }

    if (!this.clock.canSleep()) {
      audioManager.play('blocked');
      this.bridge.onToast('Sleep is only allowed between 8:00 PM and 6:00 AM', 'warn');
      return false;
    }

    const targetTotalGameMin = this.clock.getWakeTargetTotalGameMinutes();
    const remainingGameMin = Math.max(1, targetTotalGameMin - this.clock.totalGameMinutes);
    const rateGameMinPerSec = remainingGameMin / BALANCE_CONFIG.CLOCK.SLEEP_DURATION_SEC;

    this.isSleepTransition = true;
    this.cancelPlacement(true);
    this.setOpenWorkstation(null, true);
    this.playerController.setSleeping(true, bed.tileX, bed.tileY);
    this.syncPlayerVisuals();
    audioManager.play('sleep_start');

    this.sleepSession = {
      bedId: bed.id,
      bedX: bed.tileX,
      bedY: bed.tileY,
      targetTotalGameMin,
      rateGameMinPerSec,
      phase: 'advancing',
      holdRemainingSec: BALANCE_CONFIG.CLOCK.SLEEP_WAKE_HOLD_SEC,
      recoveryApplied: false,
      uiSyncAccum: 0,
    };

    const snap = this.clock.getSnapshot();
    this.bridge.onSleepFade({
      active: true,
      phase: 'fading_in',
      label: `Sleeping · Day ${snap.day} · ${snap.formattedTime}`,
    });
    this.emitHudSnapshot();
    return true;
  }

  private finishSleepSession(): void {
    if (!this.sleepSession || !this.playerController) return;
    const sess = this.sleepSession;
    const bed = this.worldState.placedObjects.get(sess.bedId);
    const anchorX = bed ? bed.tileX : sess.bedX;
    const anchorY = bed ? bed.tileY : sess.bedY;

    this.playerController.setSleeping(false);
    const wakeSpot = this.playerController.findAdjacentSafeTile(anchorX, anchorY, {
      getNearbyProps: (tx, ty) => this.chunkManager!.getNearbyProps(tx, ty),
      getEffectivePropRadius: (p) => this.chunkManager!.getEffectiveCollisionRadius(p),
      getPlacedObjects: () => this.worldState.placedObjects.values(),
    });
    this.playerController.teleportSafe(wakeSpot.tileX, wakeSpot.tileY, 'down');

    this.sleepSession = null;
    this.isSleepTransition = false;
    this.syncPlayerVisuals();
    this.refreshInteractionTarget();
    this.bridge.onSleepFade({ active: false, phase: 'idle', label: '' });
    this.bridge.onToast('Woke rested at 6:00 AM (+50 stamina)', 'gain');
    this.flushSaveNow();
    this.emitHudSnapshot();
  }

  // --- Secondary Waterskin Filling Action ---

  public fillWaterskinAtTarget(): boolean {
    if (
      !this.world ||
      !this.playerController ||
      this.survival.state.isDead ||
      this.isSleepTransition ||
      this.playerController.state.isBusyAction
    ) {
      return false;
    }

    if (this.inventory.countItem('waterskin_empty') < 1) {
      audioManager.play('blocked');
      this.bridge.onToast('No empty waterskin in bag', 'warn');
      return false;
    }

    const st = this.playerController.state;
    const water = findNearestWaterTile(this.world, st.tileX, st.tileY);
    if (!water) {
      audioManager.play('blocked');
      this.bridge.onToast('Move beside a river, lake, or pond to fill', 'warn');
      return false;
    }

    const dir = directionToward(st.tileX, st.tileY, water.tileX, water.tileY, st.facing);
    this.playerController.startAction(
      'gather',
      0.42,
      dir,
      () => {
        audioManager.play('step_water', 0.9);
        this.effects?.spawnWaterRing(water.tileX, water.tileY, water.elevTier - 0.25, 1.0);
      },
      () => {
        if (!this.inventory.removeItem('waterskin_empty', 1)) return;
        const r = this.giveOrDropItem('waterskin_full', 1);
        audioManager.play('pickup');
        this.bridge.onToast(
          r.dropped > 0 ? 'Filled waterskin (dropped nearby)' : 'Filled Fresh Waterskin',
          'gain'
        );
        this.markSaveDirty();
        this.emitHudSnapshot();
      },
      0.45
    );
    return true;
  }

  // --- Primary Contextual World Interaction ---

  public triggerPrimaryInteract(): void {
    if (this.paused || this.modalBlocksMovement || this.isSleepTransition) return;
    if (this.survival.state.isDead) return;
    if (this.placementKind) {
      this.confirmPlacement();
      return;
    }
    this.refreshInteractionTarget();
    if (!this.currentTarget) return;
    this.executeInteraction(this.currentTarget);
  }

  private executeInteraction(target: InteractionTarget): void {
    if (!this.playerController || !this.world || !this.chunkManager) return;
    const st = this.playerController.state;
    if (st.isBusyAction || st.isJumping || st.isSleeping || this.survival.state.isDead) return;

    const faceDir = directionToward(st.tileX, st.tileY, target.tileX, target.tileY, st.facing);

    // 1. Open placed workstation
    if (target.kind === 'workstation') {
      const obj = this.worldState.placedObjects.get(target.object.id);
      if (!obj) return;
      st.facing = faceDir;
      this.setOpenWorkstation(obj.id, true);
      return;
    }

    // 2. Pick up dropped item bundle
    if (target.kind === 'dropped') {
      const drop = this.worldState.droppedItems.get(target.dropped.id);
      if (!drop) return;
      const def = getItemDef(drop.itemId);
      const res = this.inventory.addItem(drop.itemId, drop.quantity);
      if (res.added <= 0) {
        audioManager.play('blocked');
        this.bridge.onToast('Inventory full', 'warn');
        return;
      }
      if (res.overflow <= 0) {
        this.worldState.droppedItems.delete(drop.id);
        this.destroyDroppedVisual(drop.id);
      } else {
        drop.quantity = res.overflow;
      }
      audioManager.play('pickup');
      this.bridge.onResourceGain?.(drop.itemId, def?.name ?? drop.itemId, res.added);
      this.markSaveDirty();
      this.refreshInteractionTarget();
      this.emitHudSnapshot();
      return;
    }

    // 3. Direct safe fresh-water drinking
    if (target.kind === 'water') {
      if (st.isSwimming) {
        audioManager.play('drink');
        this.survival.applyDirectDrink(BALANCE_CONFIG.INTERACTION.DIRECT_DRINK_THIRST);
        this.bridge.onToast(
          `Drank fresh water (+${BALANCE_CONFIG.INTERACTION.DIRECT_DRINK_THIRST} water)`,
          'gain'
        );
        this.markSaveDirty();
        this.emitHudSnapshot();
        return;
      }
      this.playerController.startAction(
        'drink',
        BALANCE_CONFIG.INTERACTION.DRINK_SEC,
        faceDir,
        () => {
          audioManager.play('drink');
          this.effects?.spawnWaterRing(target.tileX, target.tileY, target.elevTier - 0.25, 0.9);
        },
        () => {
          this.survival.applyDirectDrink(BALANCE_CONFIG.INTERACTION.DIRECT_DRINK_THIRST);
          this.bridge.onToast(
            `Drank fresh water (+${BALANCE_CONFIG.INTERACTION.DIRECT_DRINK_THIRST} water)`,
            'gain'
          );
          this.markSaveDirty();
          this.emitHudSnapshot();
        },
        0.4
      );
      return;
    }

    // 4. Dry desert sand scooping
    if (target.kind === 'sand') {
      if (!this.survival.canLightGather()) {
        audioManager.play('blocked');
        this.bridge.onToast('Exhausted — rest to recover stamina', 'warn');
        return;
      }
      this.survival.consumeStamina(BALANCE_CONFIG.SURVIVAL.STAMINA_GATHER_COST);
      this.playerController.startAction(
        'gather',
        BALANCE_CONFIG.INTERACTION.GATHER_SEC,
        faceDir,
        () => {
          audioManager.play('step_sand', 1.0);
          this.effects?.spawnHarvestPuff(target.tileX, target.tileY, target.elevTier, 0xe8c97d);
        },
        () => {
          this.spawnWorldDropBatch('sand', 2, target.tileX, target.tileY, target.elevTier);
          this.markSaveDirty();
          this.emitHudSnapshot();
        },
        0.5
      );
      return;
    }

    // 5. Resource node actions
    if (target.kind === 'node') {
      if (st.isSwimming) {
        audioManager.play('blocked');
        this.bridge.onToast('Cannot gather while swimming', 'warn');
        return;
      }
      const prop = target.prop;
      const ic = BALANCE_CONFIG.INTERACTION;

      if (target.action === 'chop') {
        if (this.inventory.getEquippedTool() !== 'axe') {
          audioManager.play('blocked');
          this.bridge.onToast('Equip Axe', 'warn');
          return;
        }
        if (!this.survival.canPerformStrenuous()) {
          audioManager.play('blocked');
          this.bridge.onToast('Need >50% stamina to chop', 'warn');
          return;
        }
        this.survival.consumeStamina(BALANCE_CONFIG.SURVIVAL.STAMINA_CHOP_COST);
        const maxHp = prop.maxHp ?? ic.TREE_HP;

        this.playerController.startAction(
          'chop',
          ic.CHOP_SWING_SEC,
          faceDir,
          () => {
            audioManager.play('axe_hit');
            this.chunkManager?.shakeNode(prop.nodeId);
            this.effects?.spawnWoodChips(prop.tileX, prop.tileY, prop.elevTier, false);
          },
          () => {
            const cur = this.worldState.getNodeState(prop.nodeId);
            if (cur?.depleted || cur?.isStump) return;
            const nextHp = (cur?.hp ?? maxHp) - 1;
            if (nextHp <= 0) {
              const isStandingTree = prop.kind === 'tree';
              this.worldState.setNodeState({
                nodeId: prop.nodeId,
                hp: 0,
                depleted: !isStandingTree,
                isStump: isStandingTree,
              });
              this.chunkManager?.refreshNodeVisual(prop.nodeId);
              audioManager.play('tree_fall');
              this.effects?.spawnWoodChips(prop.tileX, prop.tileY, prop.elevTier, true);

              const woodQty = isStandingTree ? 3 : 2;
              this.spawnWorldDropBatch('wood', woodQty, prop.tileX, prop.tileY, prop.elevTier, 0, woodQty + (isStandingTree ? 1 : 0));
              if (isStandingTree) {
                this.spawnWorldDropBatch('branch', 1, prop.tileX, prop.tileY, prop.elevTier, woodQty, woodQty + 1);
              }
            } else {
              this.worldState.setNodeState({
                ...cur,
                nodeId: prop.nodeId,
                hp: nextHp,
              });
            }
            this.markSaveDirty();
            this.refreshInteractionTarget();
            this.emitHudSnapshot();
          },
          0.52
        );
        return;
      }

      if (target.action === 'mine') {
        if (this.inventory.getEquippedTool() !== 'pickaxe') {
          audioManager.play('blocked');
          this.bridge.onToast('Need Pickaxe', 'warn');
          return;
        }
        if (!this.survival.canPerformStrenuous()) {
          audioManager.play('blocked');
          this.bridge.onToast('Need >50% stamina to mine', 'warn');
          return;
        }
        this.survival.consumeStamina(BALANCE_CONFIG.SURVIVAL.STAMINA_MINE_COST);
        const isCoal = prop.resourceKind === 'coal_rock';
        const maxHp = prop.maxHp ?? (isCoal ? ic.COAL_ROCK_HP : ic.ROCK_HP);

        this.playerController.startAction(
          'mine',
          ic.MINE_SWING_SEC,
          faceDir,
          () => {
            audioManager.play('pickaxe_hit');
            this.chunkManager?.shakeNode(prop.nodeId);
            this.effects?.spawnRockSparks(prop.tileX, prop.tileY, prop.elevTier, false);
          },
          () => {
            const cur = this.worldState.getNodeState(prop.nodeId);
            if (cur?.depleted) return;
            const nextHp = (cur?.hp ?? maxHp) - 1;
            if (nextHp <= 0) {
              this.worldState.setNodeState({
                nodeId: prop.nodeId,
                hp: 0,
                depleted: true,
              });
              this.chunkManager?.refreshNodeVisual(prop.nodeId);
              audioManager.play('rock_break');
              this.effects?.spawnRockSparks(prop.tileX, prop.tileY, prop.elevTier, true);

              if (isCoal) {
                this.spawnWorldDropBatch('stone', 2, prop.tileX, prop.tileY, prop.elevTier, 0, 4);
                this.spawnWorldDropBatch('coal', 2, prop.tileX, prop.tileY, prop.elevTier, 2, 4);
              } else {
                this.spawnWorldDropBatch('stone', 3, prop.tileX, prop.tileY, prop.elevTier, 0, 3);
              }
            } else {
              this.worldState.setNodeState({
                ...cur,
                nodeId: prop.nodeId,
                hp: nextHp,
              });
            }
            this.markSaveDirty();
            this.refreshInteractionTarget();
            this.emitHudSnapshot();
          },
          0.52
        );
        return;
      }

      // Light hand harvest or ground pickup
      if (!this.survival.canLightGather()) {
        audioManager.play('blocked');
        this.bridge.onToast('Exhausted — pause to recover stamina', 'warn');
        return;
      }
      this.survival.consumeStamina(BALANCE_CONFIG.SURVIVAL.STAMINA_GATHER_COST);

      const isPickup = target.action === 'pickup';
      const dur = isPickup ? ic.PICKUP_SEC : ic.GATHER_SEC;

      const rewardTable: Record<
        string,
        { itemId: string; qty: number; sfx: 'gather_berry' | 'harvest_veg' | 'pickup'; puff: number }
      > = {
        fruit_tree: { itemId: 'apple', qty: 2, sfx: 'gather_berry', puff: 0xe0483e },
        banana_tree: { itemId: 'banana', qty: 2, sfx: 'gather_berry', puff: 0xf7cf46 },
        coconut_palm: { itemId: 'coconut', qty: 2, sfx: 'gather_berry', puff: 0x8f5d38 },
        berry_bush: { itemId: 'berry', qty: 3, sfx: 'gather_berry', puff: 0xd94149 },
        carrot: { itemId: 'carrot', qty: 2, sfx: 'harvest_veg', puff: 0xed8432 },
        potato: { itemId: 'potato', qty: 2, sfx: 'harvest_veg', puff: 0xc9a165 },
        tomato: { itemId: 'tomato', qty: 2, sfx: 'harvest_veg', puff: 0xe04338 },
        cabbage: { itemId: 'cabbage', qty: 1, sfx: 'harvest_veg', puff: 0x6ecf5f },
        corn: { itemId: 'corn', qty: 2, sfx: 'harvest_veg', puff: 0xf5cf47 },
        onion: { itemId: 'onion', qty: 2, sfx: 'harvest_veg', puff: 0xb86694 },
        mushroom: { itemId: 'mushroom', qty: 2, sfx: 'harvest_veg', puff: 0xc9624c },
        branch: { itemId: 'branch', qty: 2, sfx: 'pickup', puff: 0x9c623a },
        stone_pickup: { itemId: 'stone', qty: 2, sfx: 'pickup', puff: 0xaab0c0 },
        fiber: { itemId: 'fiber', qty: 2, sfx: 'harvest_veg', puff: 0x76cc58 },
        herb: { itemId: 'herb', qty: 1, sfx: 'harvest_veg', puff: 0x54b878 },
      };

      const reward = rewardTable[prop.resourceKind];
      if (!reward) return;

      this.playerController.startAction(
        'gather',
        dur,
        faceDir,
        () => {
          audioManager.play(reward.sfx);
          this.effects?.spawnHarvestPuff(prop.tileX, prop.tileY, prop.elevTier, reward.puff);
        },
        () => {
          const prev = this.worldState.getNodeState(prop.nodeId);
          if (prev?.depleted || prev?.isStump) return;
          const regen = prop.regenGameMin ?? 0;
          if (
            regen > 0 &&
            prev?.harvestedAtGameMin !== undefined &&
            this.clock.totalGameMinutes - prev.harvestedAtGameMin < regen
          ) {
            return;
          }
          this.worldState.setNodeState({
            ...prev,
            nodeId: prop.nodeId,
            harvestedAtGameMin: this.clock.totalGameMinutes,
          });
          this.chunkManager?.refreshNodeVisual(prop.nodeId);

          this.spawnWorldDropBatch(
            reward.itemId,
            reward.qty,
            prop.tileX,
            prop.tileY,
            prop.elevTier
          );
          this.markSaveDirty();
          this.refreshInteractionTarget();
          this.emitHudSnapshot();
        },
        0.5
      );
    }
  }

  // --- Respawn after Defeat ---

  public respawnPlayer(): void {
    if (!this.world || !this.playerController) return;
    this.survival.respawn();
    this.lastWasDead = false;

    const lastBed = this.worldState.getLastPlacedBed();
    const tx = lastBed ? lastBed.tileX + 0.9 : this.world.spawn.tileX;
    const ty = lastBed ? lastBed.tileY + 0.9 : this.world.spawn.tileY;
    this.playerController.teleportSafe(tx, ty, 'down');

    // Keep starter waterskin handy if inventory lost all drinkables
    audioManager.play('wake_up');
    this.bridge.onToast(
      lastBed ? 'Recovered beside your bed' : 'Recovered at clearing spawn',
      'info'
    );
    this.syncPlayerVisuals();
    this.flushSaveNow();
    this.emitHudSnapshot();
  }

  // --- Visual Lifecycle for Placed Workstations & Dropped Bundles ---

  private createPlacedVisual(obj: PlacedObject): void {
    const sp = tileToScreen(obj.tileX, obj.tileY, obj.elevTier);
    const rx = Math.round(sp.x);
    const ry = Math.round(sp.y);

    const shadow = this.add
      .image(rx + 4, ry + 3, obj.kind === 'bed' ? 'shadow_medium' : 'shadow_small')
      .setOrigin(0.5, 0.5)
      .setScale(obj.kind === 'bed' ? 1.0 : 0.95)
      .setDepth(-50000 + computeGroundDepth(obj.tileX, obj.tileY) * 0.01);

    const isLit = Boolean(
      obj.campfire?.isLit || (obj.furnace && obj.furnace.burnRemainingSec > 0)
    );
    const sprite = this.add
      .sprite(rx, ry, WS_TEXTURE_IDLE[obj.kind])
      .setOrigin(0.5, 0.85)
      .setDepth(computeGroundDepth(obj.tileX, obj.tileY, 0.15));

    let glow: Phaser.GameObjects.Image | undefined;
    if (obj.kind === 'campfire' || obj.kind === 'furnace') {
      glow = this.add
        .image(rx, ry - 14, 'warm_glow')
        .setOrigin(0.5, 0.5)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(computeGroundDepth(obj.tileX, obj.tileY, 1.5))
        .setScale(obj.kind === 'campfire' ? 2.4 : 1.7)
        .setVisible(isLit);
    }

    this.placedVisuals.set(obj.id, { sprite, shadow, glow, kind: obj.kind, isLit });
    this.syncPlacedVisualLit(obj.id);
  }

  private syncPlacedVisualLit(objId: string): void {
    const obj = this.worldState.placedObjects.get(objId);
    const vis = this.placedVisuals.get(objId);
    if (!obj || !vis) return;

    if (obj.kind === 'campfire' && obj.campfire) {
      vis.isLit = obj.campfire.isLit;
      if (vis.isLit) {
        if (this.anims.exists('campfire_burn')) {
          vis.sprite.play('campfire_burn', true);
        }
      } else {
        vis.sprite.stop();
        vis.sprite.setTexture('ws_campfire_off');
      }
      vis.glow?.setVisible(vis.isLit);
    } else if (obj.kind === 'furnace' && obj.furnace) {
      vis.isLit = obj.furnace.burnRemainingSec > 0;
      if (vis.isLit) {
        if (this.anims.exists('furnace_burn')) {
          vis.sprite.play('furnace_burn', true);
        }
      } else {
        vis.sprite.stop();
        vis.sprite.setTexture('ws_furnace_off');
      }
      vis.glow?.setVisible(vis.isLit);
    }
  }

  private destroyPlacedVisual(objId: string): void {
    const vis = this.placedVisuals.get(objId);
    if (!vis) return;
    vis.sprite.destroy();
    vis.shadow.destroy();
    vis.glow?.destroy();
    this.placedVisuals.delete(objId);
  }

  private createDroppedVisual(
    drop: DroppedItem,
    popFrom?: { tileX: number; tileY: number; elevTier: number }
  ): void {
    const sp = tileToScreen(drop.tileX, drop.tileY, drop.elevTier);
    const rx = Math.round(sp.x);
    const ry = Math.round(sp.y);
    const texKey = this.textures.exists(`drop_${drop.itemId}`)
      ? `drop_${drop.itemId}`
      : 'dropped_bundle';
    const isItemIcon = texKey !== 'dropped_bundle';

    const shadow = this.add
      .image(rx + 1, ry + 2, 'shadow_small')
      .setOrigin(0.5, 0.5)
      .setScale(0.38)
      .setDepth(-50000 + computeGroundDepth(drop.tileX, drop.tileY) * 0.01);

    const baseY = ry - 2;
    const sprite = this.add
      .image(rx, baseY, texKey)
      .setOrigin(0.5, 0.85)
      .setScale(isItemIcon ? 0.58 : 1)
      .setDepth(computeGroundDepth(drop.tileX, drop.tileY, 0.05));

    const vis: DroppedVisual = {
      sprite,
      shadow,
      baseY,
      phase: Math.random() * Math.PI * 2,
      hopping: false,
    };
    this.droppedVisuals.set(drop.id, vis);

    if (popFrom) {
      const startSp = tileToScreen(popFrom.tileX, popFrom.tileY, popFrom.elevTier);
      vis.hopping = true;
      sprite.setPosition(Math.round(startSp.x), Math.round(startSp.y - 12));
      this.tweens.add({
        targets: sprite,
        x: rx,
        y: baseY - 12,
        duration: 145,
        ease: 'Quad.easeOut',
        onComplete: () => {
          if (!sprite.scene) return;
          this.tweens.add({
            targets: sprite,
            y: baseY,
            duration: 155,
            ease: 'Bounce.easeOut',
            onComplete: () => {
              vis.hopping = false;
            },
          });
        },
      });
    }
  }

  private destroyDroppedVisual(dropId: string): void {
    const vis = this.droppedVisuals.get(dropId);
    if (!vis) return;
    vis.sprite.destroy();
    vis.shadow.destroy();
    this.droppedVisuals.delete(dropId);
  }

  private clearDynamicVisuals(): void {
    for (const vis of this.placedVisuals.values()) {
      vis.sprite.destroy();
      vis.shadow.destroy();
      vis.glow?.destroy();
    }
    this.placedVisuals.clear();
    for (const vis of this.droppedVisuals.values()) {
      vis.sprite.destroy();
      vis.shadow.destroy();
    }
    this.droppedVisuals.clear();
  }

  private applyWorldCameraBounds(world: WorldData): void {
    const s = world.size;
    const left = -s * WORLD_CONFIG.TILE_HALF_W - 128;
    const width = s * WORLD_CONFIG.TILE_WIDTH + 256;
    const top = -WORLD_CONFIG.MAX_ELEV_TIER * WORLD_CONFIG.ELEV_STEP_PX - 160;
    const height = s * WORLD_CONFIG.TILE_HEIGHT + 360;
    this.cameras.main.setBounds(left, top, width, height);
  }

  // --- Main Frame Loop ---

  public update(_time: number, deltaMs: number): void {
    if (!this.world || !this.chunkManager || !this.playerController) return;

    const rawDt = Math.min(0.1, Math.max(0, deltaMs / 1000));
    if (deltaMs > 0) {
      const instFps = Math.min(144, 1000 / deltaMs);
      this.smoothedFps = this.smoothedFps * 0.9 + instFps * 0.1;
    }

    // Check keyboard modal toggles even while modals are open
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const isTyping =
      activeEl !== null &&
      (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');

    if (!isTyping && this.keys && !this.isSleepTransition) {
      if (Phaser.Input.Keyboard.JustDown(this.keys.ESC)) {
        if (this.placementKind) {
          this.cancelPlacement();
        } else {
          this.bridge.onToggleModal('pause');
        }
      } else if (Phaser.Input.Keyboard.JustDown(this.keys.P)) {
        this.bridge.onToggleModal('pause');
      } else if (Phaser.Input.Keyboard.JustDown(this.keys.I) && !this.paused) {
        this.bridge.onToggleModal('inventory');
      } else if (Phaser.Input.Keyboard.JustDown(this.keys.C) && !this.paused) {
        this.bridge.onToggleModal('craft');
      } else if (Phaser.Input.Keyboard.JustDown(this.keys.M) && !this.paused) {
        this.bridge.onToggleModal('map');
      }
    }

    // If paused, keep lightmap aligned & mute ambient smoothly without advancing simulation
    if (this.paused) {
      this.ambientTimer += rawDt;
      if (this.ambientTimer >= 0.15) {
        this.ambientTimer = 0;
        audioManager.updateAmbience(audioManager.getLastMix(), 0.15, true);
      }
      this.renderLightingOverlay();
      return;
    }

    // 1. Two-finger pinch-to-zoom
    this.handlePinchZoom();

    // 2. Accelerated Sleep Time State Machine OR Normal FPS-independent Game Clock
    if (this.sleepSession) {
      const sess = this.sleepSession;
      if (sess.phase === 'advancing') {
        const reached = this.clock.stepTowardTotalMinutes(
          sess.targetTotalGameMin,
          sess.rateGameMinPerSec * rawDt
        );
        this.chunkManager.setCurrentGameMin(this.clock.totalGameMinutes);
        sess.uiSyncAccum += rawDt;

        if (reached) {
          sess.phase = 'holding';
          sess.holdRemainingSec = BALANCE_CONFIG.CLOCK.SLEEP_WAKE_HOLD_SEC;
          if (!sess.recoveryApplied) {
            sess.recoveryApplied = true;
            this.survival.applySleepRecovery();
            const totalMin = this.clock.totalGameMinutes;
            const regrown = this.worldState.collectRegrownNodes(totalMin, getRegenMinutesForNodeId);
            for (const id of regrown) this.chunkManager.refreshNodeVisual(id);
            audioManager.play('wake_up');
          }
          this.bridge.onSleepFade({
            active: true,
            phase: 'fading_out',
            label: `Day ${this.clock.day} · 6:00 AM`,
          });
          this.emitHudSnapshot();
        } else if (sess.uiSyncAccum >= 0.07) {
          sess.uiSyncAccum = 0;
          const snap = this.clock.getSnapshot();
          this.bridge.onSleepFade({
            active: true,
            phase: 'holding',
            label: `Sleeping · Day ${snap.day} · ${snap.formattedTime}`,
          });
          this.hudDirty = true;
        }
      } else {
        sess.holdRemainingSec -= rawDt;
        if (sess.holdRemainingSec <= 0) {
          this.finishSleepSession();
        }
      }
    } else if (!this.isSleepTransition && !this.survival.state.isDead) {
      this.clock.advance(rawDt);
      this.chunkManager.setCurrentGameMin(this.clock.totalGameMinutes);
    }

    // 3. Gather directional + action inputs
    let ix = 0;
    let iy = 0;
    let wantsRun = this.bridge.input.runHeld || this.bridge.input.runToggle;
    let wantsJump = false;

    const canControl = !this.modalBlocksMovement && !this.isSleepTransition && !this.survival.state.isDead;
    if (canControl) {
      if (!isTyping && this.cursors && this.keys) {
        if (this.cursors.left.isDown || this.keys.A.isDown) ix -= 1;
        if (this.cursors.right.isDown || this.keys.D.isDown) ix += 1;
        if (this.cursors.up.isDown || this.keys.W.isDown) iy -= 1;
        if (this.cursors.down.isDown || this.keys.S.isDown) iy += 1;
        if (this.keys.SHIFT.isDown) wantsRun = true;
        if (Phaser.Input.Keyboard.JustDown(this.keys.SPACE)) wantsJump = true;
        if (Phaser.Input.Keyboard.JustDown(this.keys.E)) {
          this.triggerPrimaryInteract();
        }
        if (Phaser.Input.Keyboard.JustDown(this.keys.F)) {
          this.fillWaterskinAtTarget();
        }
        if (Phaser.Input.Keyboard.JustDown(this.keys.Q)) {
          this.consumeQuickFood();
        }
      }

      if (this.bridge.input.joyActive) {
        ix = this.bridge.input.joyX;
        iy = this.bridge.input.joyY;
      }
      if (this.bridge.input.jumpQueued) {
        this.bridge.input.jumpQueued = false;
        wantsJump = true;
      }
      if (this.bridge.input.interactQueued) {
        this.bridge.input.interactQueued = false;
        this.triggerPrimaryInteract();
      }
    } else {
      // Clear queued one-shot inputs while locked
      this.bridge.input.jumpQueued = false;
      this.bridge.input.interactQueued = false;
    }

    // 4. Advance decoupled V2 player physics, jumping, swimming, footsteps & timed actions
    const st = this.playerController.state;
    this.playerController.update(ix, iy, wantsRun, wantsJump, rawDt, {
      getNearbyProps: (tx, ty) => this.chunkManager!.getNearbyProps(tx, ty),
      getEffectivePropRadius: (p) => this.chunkManager!.getEffectiveCollisionRadius(p),
      getPlacedObjects: () => this.worldState.placedObjects.values(),
      survival: this.survival,
      onStep: (surface: SurfaceType, isRunning: boolean, parity: number) => {
        const tier = this.playerController!.sampleTier(st.tileX, st.tileY);
        this.effects?.spawnFootprint(st.tileX, st.tileY, tier, surface, isRunning, parity);
        const sfxMap: Record<
          SurfaceType,
          | 'step_grass'
          | 'step_sand'
          | 'step_snow'
          | 'step_stone'
          | 'step_mud'
          | 'step_ice'
          | 'step_ash'
          | 'step_water'
        > = {
          grass: 'step_grass',
          sand: 'step_sand',
          snow: 'step_snow',
          stone: 'step_stone',
          mud: 'step_mud',
          ice: 'step_ice',
          ash: 'step_ash',
          shallow_water: 'step_water',
          deep_water: 'step_water',
        };
        audioManager.play(sfxMap[surface], isRunning ? 1.0 : 0.72);
      },
      onSwimStroke: (tx, ty, tier) => {
        this.effects?.spawnWaterRing(tx, ty, tier - 0.28, 1.05);
        audioManager.play('swim', 0.85);
      },
      onJump: (surface) => {
        const tier = this.playerController!.sampleTier(st.tileX, st.tileY);
        this.effects?.spawnJumpOrLand(st.tileX, st.tileY, tier, surface, false);
        audioManager.play('jump');
      },
      onLand: (surface) => {
        const tier = this.playerController!.sampleTier(st.tileX, st.tileY);
        this.effects?.spawnJumpOrLand(st.tileX, st.tileY, tier, surface, true);
        audioManager.play(
          surface === 'shallow_water' || surface === 'deep_water' ? 'land_water' : 'land'
        );
      },
      onWaterEnter: (tx, ty, tier) => {
        this.effects?.spawnWaterSplash(tx, ty, tier);
        audioManager.play('water_enter');
      },
      onWaterExit: (tx, ty, tier) => {
        this.effects?.spawnWaterRing(tx, ty, tier - 0.25, 1.15);
        audioManager.play('water_exit');
      },
      onBlockedFeedback: (reason) => {
        audioManager.play('blocked', 0.7);
        this.bridge.onToast(reason, 'warn');
      },
    });

    // If stamina dropped below 20%, automatically clear touch run toggle so player isn't spammed
    if (this.bridge.input.runToggle && !this.survival.canRun()) {
      this.bridge.input.runToggle = false;
    }

    // 5. Tick active campfires & furnaces
    const wsTick = this.worldState.tickWorkstations(rawDt);
    for (const changedId of wsTick.litStateChangedIds) {
      this.syncPlacedVisualLit(changedId);
      this.markSaveDirty();
    }
    if (wsTick.anyUiDirty && this.openWorkstationId) {
      this.hudDirty = true;
    }

    // Sync any newly dropped overflow items spawned by campfire completion
    if (this.worldState.droppedItems.size !== this.droppedVisuals.size) {
      for (const drop of this.worldState.droppedItems.values()) {
        if (!this.droppedVisuals.has(drop.id)) this.createDroppedVisual(drop);
      }
    }

    // 5b. Proximity auto-pickup for ready ground drops
    if (
      !this.isSleepTransition &&
      !this.survival.state.isDead &&
      !st.isSwimming &&
      this.worldState.droppedItems.size > 0
    ) {
      const nowMs = performance.now();
      const pickupR = BALANCE_CONFIG.INTERACTION.DROP_PICKUP_RADIUS_TILES;
      let pickedAny = false;
      let hitFull = false;

      for (const drop of Array.from(this.worldState.droppedItems.values())) {
        if (drop.pickupReadyAtMs !== undefined && nowMs < drop.pickupReadyAtMs) {
          continue;
        }
        const dist = Math.hypot(drop.tileX - st.tileX, drop.tileY - st.tileY);
        if (dist > pickupR) continue;

        const res = this.inventory.addItem(drop.itemId, drop.quantity);
        if (res.added > 0) {
          const def = getItemDef(drop.itemId);
          this.bridge.onResourceGain?.(drop.itemId, def?.name ?? drop.itemId, res.added);
          if (res.overflow <= 0) {
            this.worldState.droppedItems.delete(drop.id);
            this.destroyDroppedVisual(drop.id);
          } else {
            drop.quantity = res.overflow;
            hitFull = true;
          }
          pickedAny = true;
        } else {
          hitFull = true;
        }
      }

      if (pickedAny) {
        audioManager.play('pickup');
        this.markSaveDirty();
        this.hudDirty = true;
      }
      if (hitFull && nowMs >= this.invFullWarnCooldownUntil) {
        this.invFullWarnCooldownUntil = nowMs + 2800;
        audioManager.play('blocked', 0.65);
        this.bridge.onToast('Inventory full', 'warn');
      }
    }

    // 5c. Reveal exploration fog of war & discover landmarks as player travels
    if (
      this.exploration &&
      Math.hypot(st.tileX - this.lastRevealX, st.tileY - this.lastRevealY) >= 0.75
    ) {
      this.lastRevealX = st.tileX;
      this.lastRevealY = st.tileY;
      const rev = this.exploration.revealAround(
        st.tileX,
        st.tileY,
        this.playerController.sampleTier(st.tileX, st.tileY)
      );
      if (rev.newlyDiscovered.length > 0) {
        audioManager.play('pickup', 0.85);
        for (const lm of rev.newlyDiscovered) {
          this.bridge.onToast(`Discovered: ${lm.name}`, 'gain');
        }
      }
      if (rev.revealedAny) {
        this.hudDirty = true;
        this.markSaveDirty();
      }
    }

    // 6. Advance 5 survival meters (paused while sleeping or dead)
    const exp = this.computeBiomeExposure(st.tileX, st.tileY);
    const lighting = this.clock.sampleLighting(exp.desert, exp.snow, exp.volcanic);
    if (!this.isSleepTransition && !this.survival.state.isDead) {
      const heatBonus = this.worldState.computeHeatBonusAt(st.tileX, st.tileY);
      const onLava = this.playerController.isOnLava(st.tileX, st.tileY);
      const survRes = this.survival.update({
        dtSec: rawDt,
        biomeTempBase: exp.baseTemp,
        desertExposure: exp.desert,
        clockTempOffset: lighting.tempOffset,
        inShallowWater: st.inShallowWater,
        isSwimming: st.isSwimming,
        isRunning: st.isRunning,
        isMoving: st.isMoving,
        isBusyAction: st.isBusyAction,
        nearbyHeatBonus: heatBonus,
        onLava,
      });
      if (onLava) {
        const nowMs = performance.now();
        if (Math.random() < 0.35) {
          this.effects?.spawnLavaEmberBurst(
            st.tileX,
            st.tileY,
            this.playerController.sampleTier(st.tileX, st.tileY)
          );
        }
        if (nowMs - this.lastLavaToastAt >= 1600) {
          this.lastLavaToastAt = nowMs;
          audioManager.play('lava_burn', 0.9);
          this.bridge.onToast('Molten lava — move away!', 'warn');
        }
      } else if (survRes.tookHazardDamage) {
        this.hazardWarnCooldown -= rawDt;
        if (this.hazardWarnCooldown <= 0) {
          this.hazardWarnCooldown = 3.5;
          audioManager.play('warning', 0.65);
        }
      }
      this.checkSurvivalThresholdAlerts();
      if (!this.lastWasDead && this.survival.state.isDead) {
        this.lastWasDead = true;
        this.cancelPlacement(true);
        this.setOpenWorkstation(null, true);
        this.hudDirty = true;
        this.emitHudSnapshot();
      }
    }

    // 7. Update pooled footprints/particles, waterfall mist & subtle animations
    this.effects?.update(rawDt);
    this.glowPulseTime += rawDt;

    for (const vis of this.droppedVisuals.values()) {
      if (!vis.hopping) {
        vis.sprite.y = Math.round(vis.baseY + Math.sin(this.glowPulseTime * 3.1 + vis.phase) * 2);
      }
    }

    // Waterfall spray & mist bursts near visible cascades
    this.waterfallEffectTimer += rawDt;
    if (this.waterfallEffectTimer >= 0.24) {
      this.waterfallEffectTimer = 0;
      const wfs = this.chunkManager.getLoadedWaterfalls();
      for (let i = 0; i < wfs.length; i++) {
        const wf = wfs[i];
        const d = Math.hypot(wf.tileX - st.tileX, wf.tileY - st.tileY);
        if (d < 16 && Math.random() < 0.42) {
          this.effects?.spawnWaterfallMist(wf.tileX, wf.tileY, wf.elevTier);
        }
      }
    }

    // Subtle warm fire glow pulse
    for (const vis of this.placedVisuals.values()) {
      if (vis.glow && vis.isLit) {
        const baseScale = vis.kind === 'campfire' ? 2.5 : 1.75;
        const flicker = Math.sin(this.glowPulseTime * 7.5 + vis.sprite.x) * 0.08;
        vis.glow.setScale(baseScale + flicker);
        vis.glow.setAlpha(0.22 + lighting.darkness * 0.42);
      }
    }

    // 8. Sync player sprite, placement ghost & interaction reticle
    this.syncPlayerVisuals();
    this.refreshInteractionTarget();
    this.syncTargetReticle();
    this.syncPlacementGhost(st.isMoving);

    // 9. Smooth camera follow & pixel-aligned zoom
    const cam = this.cameras.main;
    const sp = tileToScreen(st.tileX, st.tileY, st.visualElevTier);
    const followT = 1 - Math.exp(-9.5 * Math.min(0.05, rawDt));
    this.cameraTarget.x += (sp.x - this.cameraTarget.x) * followT;
    this.cameraTarget.y += (sp.y - 22 - this.cameraTarget.y) * followT;
    cam.centerOn(Math.round(this.cameraTarget.x), Math.round(this.cameraTarget.y));

    if (Math.abs(cam.zoom - this.targetZoom) > 0.002) {
      const zLerp = 1 - Math.exp(-12 * Math.min(0.05, rawDt));
      cam.setZoom(cam.zoom + (this.targetZoom - cam.zoom) * zLerp);
    } else if (cam.zoom !== this.targetZoom) {
      cam.setZoom(this.targetZoom);
    }

    // 10. Visible chunk streaming (preserved V1 performance optimization)
    const wv = cam.worldView;
    const range = getVisibleChunkRange(
      wv.left,
      wv.top,
      wv.right,
      wv.bottom,
      WORLD_CONFIG.STREAMING.loadBufferChunks
    );
    const focusCx = Math.floor(st.tileX / this.world.chunkSize);
    const focusCy = Math.floor(st.tileY / this.world.chunkSize);
    this.chunkManager.updateStreaming(
      range.minCx,
      range.maxCx,
      range.minCy,
      range.maxCy,
      focusCx,
      focusCy,
      WORLD_CONFIG.STREAMING.unloadBufferChunks,
      WORLD_CONFIG.STREAMING.maxChunkBakesPerFrame
    );

    // 11. Render quarter-res day/night lighting overlay with radial fire & player halos
    this.renderLightingOverlay(lighting);

    // 12. Periodic resource node regrowth check (~every 2s)
    this.regenTimer += rawDt;
    if (this.regenTimer >= 2.0) {
      this.regenTimer = 0;
      const regrown = this.worldState.collectRegrownNodes(
        this.clock.totalGameMinutes,
        getRegenMinutesForNodeId
      );
      for (const id of regrown) {
        this.chunkManager.refreshNodeVisual(id);
      }
    }

    // 13. Smooth ambient audio crossfade (~6 Hz) including waterfall proximity
    this.ambientTimer += rawDt;
    if (this.ambientTimer >= 0.16) {
      const dtAmb = this.ambientTimer;
      this.ambientTimer = 0;
      const nearW = findNearestWaterTile(this.world, st.tileX, st.tileY, 6.5);
      const cfDist = this.worldState.getNearestLitCampfireDist(st.tileX, st.tileY);
      const fnDist = this.worldState.getNearestLitFurnaceDist(st.tileX, st.tileY);

      let minWfDist = Infinity;
      const wfs = this.chunkManager.getLoadedWaterfalls();
      for (let i = 0; i < wfs.length; i++) {
        const d = Math.hypot(wfs[i].tileX - st.tileX, wfs[i].tileY - st.tileY);
        if (d < minWfDist) minWfDist = d;
      }

      audioManager.updateAmbience(
        {
          forestWeight: exp.forest,
          desertWeight: exp.desert,
          snowWeight: exp.snow,
          volcanicWeight: exp.volcanic,
          isNight: lighting.isNight,
          nearWaterFactor: nearW ? clamp(1 - nearW.dist / 6.5, 0, 1) : 0,
          nearWaterfallFactor: Number.isFinite(minWfDist) ? clamp(1 - minWfDist / 9.5, 0, 1) : 0,
          nearCampfireFactor: Number.isFinite(cfDist) ? clamp(1 - cfDist / 7.0, 0, 1) : 0,
          nearFurnaceFactor: Number.isFinite(fnDist) ? clamp(1 - fnDist / 5.5, 0, 1) : 0,
        },
        dtAmb,
        false
      );
    }

    // 14. Throttled React HUD snapshot (~5 Hz or immediately when dirty)
    this.hudTimer += rawDt;
    if (this.hudTimer >= 0.18 || (this.hudDirty && this.hudTimer >= 0.05)) {
      this.hudTimer = 0;
      this.hudDirty = false;
      this.emitHudSnapshot();
    }

    // 15. Throttled debug panel update (only active if panel toggled open)
    if (this.debugOpen) {
      this.debugTimer += rawDt;
      if (this.debugTimer >= 0.2) {
        this.debugTimer = 0;
        this.emitDebugSnapshot();
      }
    }

    // 16. Reliable debounced mutation save & periodic auto-save (every 20s)
    if (this.dirtySaveTimer >= 0) {
      this.dirtySaveTimer -= rawDt;
      if (this.dirtySaveTimer <= 0) {
        this.flushSaveNow();
      }
    }
    this.autoSaveTimer += rawDt;
    if (this.autoSaveTimer >= BALANCE_CONFIG.AUTO_SAVE_INTERVAL_SEC) {
      this.flushSaveNow();
    }
  }

  private computeBiomeExposure(tileX: number, tileY: number): {
    forest: number;
    desert: number;
    snow: number;
    volcanic: number;
    baseTemp: number;
  } {
    if (!this.playerController) {
      return { forest: 1, desert: 0, snow: 0, volcanic: 0, baseTemp: 50 };
    }
    const info = this.playerController.sampleClimateAndBiome(tileX, tileY);
    let forest = 0;
    let desert = 0;
    let snow = 0;
    let volcanic = 0;

    const addWeight = (b: BiomeId, w: number) => {
      if (b === BiomeId.Desert) desert += w;
      else if (b === BiomeId.SnowyMountains) snow += w;
      else if (b === BiomeId.Volcanic) volcanic += w;
      else forest += w;
    };
    addWeight(info.biome, 1 - info.secondaryBlend);
    addWeight(info.secondaryBiome, info.secondaryBlend);
    return { forest, desert, snow, volcanic, baseTemp: info.baseTemp };
  }

  private renderLightingOverlay(precomputed?: ReturnType<GameClock['sampleLighting']>): void {
    if (!this.dayNight || !this.playerController) return;
    const cam = this.cameras.main;
    const st = this.playerController.state;
    const exp = this.computeBiomeExposure(st.tileX, st.tileY);
    const sample = precomputed ?? this.clock.sampleLighting(exp.desert, exp.snow, exp.volcanic);

    const lights: LightSourceScreen[] = [];
    if (sample.darkness > 0.08) {
      const z = cam.zoom || 1;
      const toScreen = (wx: number, wy: number) => ({
        x: (wx - cam.scrollX - cam.width * 0.5) * z + cam.width * 0.5,
        y: (wy - cam.scrollY - cam.height * 0.5) * z + cam.height * 0.5,
      });

      // Gentle readability halo around player so nights stay atmospheric yet playable on mobile
      const pWorld = tileToScreen(st.tileX, st.tileY, st.visualElevTier);
      const ps = toScreen(pWorld.x, pWorld.y - 24);
      lights.push({
        screenX: ps.x,
        screenY: ps.y,
        radiusPx: 140 * z,
        strength: 0.42,
        warm: false,
      });

      // Active campfires & furnaces punch bright warm light out of night darkness
      const flicker = Math.sin(this.glowPulseTime * 6.8) * 10;
      for (const obj of this.worldState.placedObjects.values()) {
        if (obj.campfire?.isLit) {
          const w = tileToScreen(obj.tileX, obj.tileY, obj.elevTier);
          const s = toScreen(w.x, w.y - 14);
          lights.push({
            screenX: s.x,
            screenY: s.y,
            radiusPx: (245 + flicker) * z,
            strength: 0.94,
            warm: true,
          });
        } else if (obj.furnace && obj.furnace.burnRemainingSec > 0) {
          const w = tileToScreen(obj.tileX, obj.tileY, obj.elevTier);
          const s = toScreen(w.x, w.y - 14);
          lights.push({
            screenX: s.x,
            screenY: s.y,
            radiusPx: (170 + flicker * 0.6) * z,
            strength: 0.82,
            warm: true,
          });
        }
      }
    }

    this.dayNight.render(sample, lights, cam);
  }

  private refreshInteractionTarget(): void {
    if (!this.world || !this.chunkManager || !this.playerController) {
      this.currentTarget = null;
      this.canFillWaterskinNow = false;
      return;
    }
    const st = this.playerController.state;
    const nearby = this.chunkManager.getNearbyProps(st.tileX, st.tileY);
    const equippedTool = this.inventory.getEquippedTool();
    this.currentTarget = findBestInteractionTarget({
      world: this.world,
      worldState: this.worldState,
      nearbyProps: nearby,
      playerX: st.tileX,
      playerY: st.tileY,
      playerFacing: st.facing,
      totalGameMin: this.clock.totalGameMinutes,
      equippedTool,
    });

    // Notify in centralized HUD area (with cooldown) when approaching a tool-gated node bare-handed
    const t = this.currentTarget;
    if (
      t &&
      t.kind === 'node' &&
      t.needsTool &&
      equippedTool !== t.needsTool &&
      !this.modalBlocksMovement &&
      !this.isSleepTransition &&
      !this.placementKind
    ) {
      const hintKey = `${t.prop.nodeId}:${t.needsTool}`;
      const nowMs = Date.now();
      if (hintKey !== this.lastTargetHintKey || nowMs >= this.targetHintCooldownUntil) {
        this.lastTargetHintKey = hintKey;
        this.targetHintCooldownUntil = nowMs + 4200;
        this.bridge.onToast(
          t.needsTool === 'axe' ? 'Equip Axe' : 'Need Pickaxe',
          'warn'
        );
      }
    } else if (!t || t.kind !== 'node' || !t.needsTool || equippedTool === t.needsTool) {
      this.lastTargetHintKey = '';
    }

    const hasEmpty = this.inventory.countItem('waterskin_empty') > 0;
    this.canFillWaterskinNow =
      hasEmpty && findNearestWaterTile(this.world, st.tileX, st.tileY) !== null;
  }

  private checkSurvivalThresholdAlerts(): void {
    if (this.modalBlocksMovement || this.isSleepTransition || this.survival.state.isDead) return;
    const w = this.survival.getSnapshot().warnings;
    const checks: Array<[string, boolean, string]> = [
      ['lowHealth', w.lowHealth, 'Low Health — recover soon'],
      ['lowHunger', w.lowHunger, 'Hunger Low — eat food'],
      ['lowThirst', w.lowThirst, 'Thirst Low — drink water'],
      ['extremeCold', w.extremeCold, 'Freezing — seek warmth'],
      ['extremeHot', w.extremeHot, 'Overheating — seek shade or water'],
      ['exhausted', w.exhausted, 'Exhausted — rest to recover stamina'],
    ];
    const nowMs = Date.now();
    for (const [key, active, msg] of checks) {
      const wasActive = Boolean(this.prevSurvivalWarnFlags[key]);
      this.prevSurvivalWarnFlags[key] = active;
      if (active && !wasActive) {
        const nextAllowed = this.survivalWarnCooldownUntil[key] ?? 0;
        if (nowMs >= nextAllowed) {
          this.survivalWarnCooldownUntil[key] = nowMs + 12000;
          this.bridge.onToast(msg, 'warn');
        }
      }
    }
  }

  private syncTargetReticle(): void {
    if (!this.targetReticle) return;
    if (
      !this.currentTarget ||
      this.placementKind ||
      this.isSleepTransition ||
      this.survival.state.isDead ||
      this.currentTarget.kind === 'sand'
    ) {
      this.targetReticle.setVisible(false);
      return;
    }

    const t = this.currentTarget;
    const sp = tileToScreen(t.tileX, t.tileY, t.elevTier);
    const pulse = 0.94 + Math.sin(this.glowPulseTime * 5.2) * 0.06;
    this.targetReticle
      .setPosition(Math.round(sp.x), Math.round(sp.y))
      .setScale(pulse)
      .setAlpha(0.85)
      .setDepth(-40000 + computeGroundDepth(t.tileX, t.tileY) * 0.01)
      .setVisible(true);
  }

  private syncPlacementGhost(playerMoved: boolean): void {
    if (!this.placementGhost || !this.placementKind || !this.playerController) {
      this.placementGhost?.setVisible(false);
      return;
    }
    if (playerMoved && !this.placementPinnedByPointer) {
      this.snapPlacementAheadOfPlayer();
    }
    this.evaluatePlacementValidity();

    const tier = this.playerController.sampleTier(this.placementTileX, this.placementTileY);
    const sp = tileToScreen(this.placementTileX, this.placementTileY, tier);
    this.placementGhost
      .setTexture(WS_TEXTURE_IDLE[this.placementKind])
      .setPosition(Math.round(sp.x), Math.round(sp.y))
      .setTint(this.placementValid ? 0x80ff9e : 0xff6b6b)
      .setAlpha(this.placementValid ? 0.85 : 0.72)
      .setDepth(computeGroundDepth(this.placementTileX, this.placementTileY, 4))
      .setVisible(true);
  }

  private handlePinchZoom(): void {
    if (this.bridge.input.joyActive) {
      this.pinchStartDist = 0;
      return;
    }
    const p1 = this.input.pointer1;
    const p2 = this.input.pointer2;
    if (p1.isDown && p2.isDown) {
      const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      if (this.pinchStartDist === 0) {
        this.pinchStartDist = dist;
        this.pinchStartZoom = this.targetZoom;
      } else if (this.pinchStartDist > 12) {
        const factor = dist / this.pinchStartDist;
        this.targetZoom = clamp(
          this.pinchStartZoom * factor,
          WORLD_CONFIG.CAMERA.minZoom,
          WORLD_CONFIG.CAMERA.maxZoom
        );
      }
    } else {
      this.pinchStartDist = 0;
    }
  }

  private syncPlayerVisuals(): void {
    if (!this.playerController || !this.playerSprite || !this.playerShadow) return;
    const st = this.playerController.state;
    const sp = tileToScreen(st.tileX, st.tileY, st.visualElevTier);
    const rx = Math.round(sp.x);
    const ry = Math.round(sp.y);

    const shadowScale = st.isJumping
      ? clamp(1 - st.jumpHeightPx / 52, 0.52, 1.0)
      : 1.0;
    const shadowAlpha = st.isSwimming ? 0.15 : st.inShallowWater ? 0.35 : st.isSleeping ? 0 : 1.0;

    this.playerShadow
      .setPosition(rx + 4, ry + 2)
      .setScale(shadowScale)
      .setAlpha(shadowAlpha)
      .setDepth(-50000 + computeGroundDepth(st.tileX, st.tileY) * 0.01);

    const waterSink = st.isSwimming ? 6 : st.inShallowWater ? 2 : 0;
    const depthBias = st.isSleeping ? 0.8 : 0.25;
    this.playerSprite
      .setPosition(rx, ry + waterSink - st.jumpHeightPx)
      .setDepth(computeGroundDepth(st.tileX, st.tileY, depthBias));

    const equipped = this.inventory.getEquippedTool();
    const toolVisual: HeldToolVisual =
      equipped === 'axe' ? 'axe' : equipped === 'pickaxe' ? 'pickaxe' : 'none';
    const toolAnimKey = `player_${toolVisual}_${st.animState}_${st.facing}`;
    const animKey = this.anims.exists(toolAnimKey)
      ? toolAnimKey
      : `player_${st.animState}_${st.facing}`;
    if (animKey !== this.lastAnimKey && this.anims.exists(animKey)) {
      this.lastAnimKey = animKey;
      this.playerSprite.play(animKey, true);
    }
  }

  private buildTargetSummary(): TargetSummary | null {
    const t = this.currentTarget;
    if (!t) return null;
    return {
      kind: t.kind,
      label: t.label,
      sublabel: t.sublabel,
      needsTool: t.kind === 'node' ? t.needsTool : undefined,
    };
  }

  private clonePlacedObject(obj: PlacedObject | undefined): PlacedObject | null {
    if (!obj) return null;
    return {
      id: obj.id,
      kind: obj.kind,
      tileX: obj.tileX,
      tileY: obj.tileY,
      elevTier: obj.elevTier,
      campfire: obj.campfire
        ? {
            burnRemainingSec: obj.campfire.burnRemainingSec,
            maxBurnSec: obj.campfire.maxBurnSec,
            isLit: obj.campfire.isLit,
            cookJob: obj.campfire.cookJob ? { ...obj.campfire.cookJob } : null,
            readySlot: cloneSlot(obj.campfire.readySlot),
          }
        : undefined,
      furnace: obj.furnace
        ? {
            inputSlot: cloneSlot(obj.furnace.inputSlot),
            fuelSlot: cloneSlot(obj.furnace.fuelSlot),
            outputSlot: cloneSlot(obj.furnace.outputSlot),
            burnRemainingSec: obj.furnace.burnRemainingSec,
            maxBurnSec: obj.furnace.maxBurnSec,
            processElapsedSec: obj.furnace.processElapsedSec,
            processDurationSec: obj.furnace.processDurationSec,
            activeRecipeId: obj.furnace.activeRecipeId,
          }
        : undefined,
      chest: obj.chest ? { slots: cloneSlots(obj.chest.slots) } : undefined,
    };
  }

  private emitHudSnapshot(): void {
    if (!this.world || !this.playerController) return;
    const st = this.playerController.state;
    const gx = clamp(Math.floor(st.tileX), 0, this.world.size - 1);
    const gy = clamp(Math.floor(st.tileY), 0, this.world.size - 1);
    const biomeId = this.world.biome[gy * this.world.size + gx] as BiomeId;

    const activeWs = this.openWorkstationId
      ? this.clonePlacedObject(this.worldState.placedObjects.get(this.openWorkstationId))
      : null;

    this.bridge.onHudUpdate({
      seed: this.world.seed,
      biome: BIOME_LABELS[biomeId],
      playerTileX: Math.round(st.tileX * 10) / 10,
      playerTileY: Math.round(st.tileY * 10) / 10,
      playerFacing: st.facing,
      exploration: this.exploration?.getSnapshot() ?? {
        gridSize: WORLD_CONFIG.EXPLORATION.GRID_SIZE,
        exploredPct: 0,
        discoveredLandmarks: [],
      },
      clock: this.clock.getSnapshot(),
      survival: this.survival.getSnapshot(),
      inventory: this.inventory.getSnapshot(),
      target: this.buildTargetSummary(),
      canFillWaterskin: this.canFillWaterskinNow,
      emptyWaterskinCount: this.inventory.countItem('waterskin_empty'),
      selectedQuickFoodId: this.selectedQuickFoodId,
      isSleeping: this.isSleepTransition,
      isRunning: st.isRunning,
      isSwimming: st.isSwimming,
      isBusyAction: st.isBusyAction,
      actionProgress: st.activeActionProgress,
      placement: {
        active: this.placementKind !== null,
        kind: this.placementKind,
        tileX: this.placementTileX,
        tileY: this.placementTileY,
        valid: this.placementValid,
        reason: this.placementReason,
      },
      activeWorkstation: activeWs,
      paused: this.paused,
      zoom: Math.round(this.targetZoom * 100) / 100,
    });
  }

  private emitDebugSnapshot(): void {
    if (!this.world || !this.playerController || !this.chunkManager) return;
    const st = this.playerController.state;
    const gx = clamp(Math.floor(st.tileX), 0, this.world.size - 1);
    const gy = clamp(Math.floor(st.tileY), 0, this.world.size - 1);
    const idx = gy * this.world.size + gx;

    const biomeId = this.world.biome[idx] as BiomeId;
    const secId = this.world.secondaryBiome[idx] as BiomeId;
    const blendPct = Math.round((this.world.secondaryBlend[idx] / 255) * 100);
    const wt = this.world.waterType[idx] as WaterType;
    const wd = this.world.waterDepth[idx] as WaterDepth;
    const flags = this.world.tileFlags[idx];
    const waterLabel =
      (flags & TileFlag.Lava) !== 0
        ? 'Molten Lava'
        : (flags & TileFlag.FrozenWater) !== 0
          ? 'Frozen Ice'
          : wt === WaterType.None
            ? WATER_LABELS[wt]
            : `${DEPTH_LABELS[wd]} ${WATER_LABELS[wt]}`;

    const features: string[] = [];
    if ((flags & TileFlag.Path) !== 0) features.push('Path');
    if ((flags & TileFlag.MountainTrail) !== 0) features.push('Mtn Trail');
    if ((flags & TileFlag.PassRamp) !== 0) features.push('Pass Ramp');
    if ((flags & TileFlag.Landmark) !== 0) features.push('Landmark');
    if ((flags & TileFlag.Clearing) !== 0) features.push('Clearing');

    this.bridge.onDebugUpdate({
      seed: this.world.seed,
      tileX: Math.round(st.tileX * 10) / 10,
      tileY: Math.round(st.tileY * 10) / 10,
      elevTier: this.world.elevTier[idx],
      biome: BIOME_LABELS[biomeId],
      secondaryBiome: BIOME_LABELS[secId],
      biomeBlendPct: blendPct,
      waterLabel,
      tileFeature: features.length > 0 ? features.join(' · ') : 'Wilderness',
      chunkX: Math.floor(gx / this.world.chunkSize),
      chunkY: Math.floor(gy / this.world.chunkSize),
      loadedChunks: this.chunkManager.loadedCount,
      totalChunks: this.world.chunksPerSide * this.world.chunksPerSide,
      fps: Math.round(this.smoothedFps),
      generationStatus: `${this.generationStatus} · ${st.animState}`,
      rendererType: this.game.renderer.type === Phaser.WEBGL ? 'WebGL' : 'Canvas',
      zoom: Math.round(this.targetZoom * 100) / 100,
      exploredPct: this.exploration?.getExploredPercentage() ?? 0,
      stats: this.world.stats,
    });
  }

  public shutdownCleanup(): void {
    this.sleepSession = null;
    this.clearDynamicVisuals();
    this.effects?.destroy();
    this.dayNight?.destroy();
    this.chunkManager?.clearAll();
  }
}
