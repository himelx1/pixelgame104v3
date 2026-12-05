import React, { useState } from 'react';
import { generateRandomSeedString, validateCustomSeed } from '../game/math/SeedManager';
import {
  LegacyIncompatibleSaveInfo,
  WorldSaveDataV3,
} from '../game/storage/WorldPersistence';
import { AudioSettings } from '../game/systems/AudioManager';
import { formatGameTime12h } from '../game/systems/GameClock';
import {
  PixelCheckIcon,
  PixelCloseIcon,
  PixelMuteIcon,
  PixelRefreshIcon,
  PixelSeedIcon,
  PixelSoundIcon,
  PixelSunIcon,
} from './PixelIcons';

interface MainMenuModalProps {
  hasActiveSession: boolean;
  activeDay?: number;
  activeFormattedTime?: string;
  savedWorld: WorldSaveDataV3 | null;
  legacyIncompatibleSave?: LegacyIncompatibleSaveInfo | null;
  audio: AudioSettings;
  isGenerating: boolean;
  onResumeSession: () => void;
  onContinueSaved: () => void;
  onCreateNewWorld: (seed: string) => void;
  onUpdateAudio: (next: Partial<AudioSettings>) => void;
}

type MenuView = 'home' | 'new_world';

interface PendingConfirm {
  mode: 'random' | 'custom';
  seed: string;
}

export const MainMenuModal: React.FC<MainMenuModalProps> = ({
  hasActiveSession,
  activeDay,
  activeFormattedTime,
  savedWorld,
  legacyIncompatibleSave,
  audio,
  isGenerating,
  onResumeSession,
  onContinueSaved,
  onCreateNewWorld,
  onUpdateAudio,
}) => {
  const [view, setView] = useState<MenuView>('home');
  const [customSeedInput, setCustomSeedInput] = useState('');
  const [seedError, setSeedError] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const hasExistingWorld = hasActiveSession || savedWorld !== null;

  const savedSummary = hasActiveSession
    ? `Current Session · Day ${activeDay ?? 1}${activeFormattedTime ? ` · ${activeFormattedTime}` : ''}`
    : savedWorld
      ? `Saved World · Day ${savedWorld.clock.day} · ${formatGameTime12h(savedWorld.clock.minuteOfDay).formatted}`
      : null;

  const requestRandomWorld = () => {
    const newSeed = generateRandomSeedString();
    if (hasExistingWorld) {
      setPendingConfirm({ mode: 'random', seed: newSeed });
    } else {
      onCreateNewWorld(newSeed);
    }
  };

  const requestCustomWorld = (e: React.FormEvent) => {
    e.preventDefault();
    const res = validateCustomSeed(customSeedInput);
    if (!res.valid) {
      setSeedError(res.error ?? 'Invalid seed.');
      return;
    }
    setSeedError(null);
    if (hasExistingWorld) {
      setPendingConfirm({ mode: 'custom', seed: res.normalized });
    } else {
      onCreateNewWorld(res.normalized);
    }
  };

  const confirmAndCreate = () => {
    if (!pendingConfirm) return;
    const targetSeed = pendingConfirm.seed;
    setPendingConfirm(null);
    onCreateNewWorld(targetSeed);
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#0d1512]/90 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="EIGHT Main Menu"
    >
      <div className="pixel-panel w-full max-w-[440px] max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Menu Header */}
        <div className="px-4 py-3 border-b-2 border-[#120f0d] bg-[#2a221c] flex items-center justify-between gap-3">
          <div>
            <h1 className="text-[20px] sm:text-[22px] font-bold tracking-[0.18em] text-[#84dc62] leading-none">
              EIGHT
            </h1>
            <p className="font-data text-[10px] text-[#b8aa95] mt-1">
              Isometric Pixel-Art Survival
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateAudio({ muted: !audio.muted })}
            aria-label={audio.muted ? 'Unmute audio' : 'Mute audio'}
            className={`pixel-btn min-h-[36px] px-2.5 flex items-center gap-1.5 text-[10px] ${
              audio.muted ? 'text-[#e87a7a]' : 'text-[#84dc62]'
            }`}
          >
            {audio.muted ? (
              <PixelMuteIcon className="w-3.5 h-3.5" />
            ) : (
              <PixelSoundIcon className="w-3.5 h-3.5" />
            )}
            <span>{audio.muted ? 'Muted' : 'Sound'}</span>
          </button>
        </div>

        <div className="pixel-scroll p-4 space-y-3">
          {view === 'home' && (
            <>
              {hasActiveSession ? (
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={onResumeSession}
                  className="pixel-btn pixel-btn-accent w-full min-h-[48px] px-4 py-2.5 flex items-center justify-between gap-2 text-left"
                >
                  <div>
                    <div className="text-[12px] tracking-wide">Resume World</div>
                    <div className="font-data text-[10px] opacity-90">{savedSummary}</div>
                  </div>
                  <PixelSunIcon className="w-4 h-4 shrink-0" />
                </button>
              ) : savedWorld ? (
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={onContinueSaved}
                  className="pixel-btn pixel-btn-accent w-full min-h-[48px] px-4 py-2.5 flex items-center justify-between gap-2 text-left"
                >
                  <div>
                    <div className="text-[12px] tracking-wide">Continue Saved World</div>
                    <div className="font-data text-[10px] opacity-90">{savedSummary}</div>
                  </div>
                  <PixelSunIcon className="w-4 h-4 shrink-0" />
                </button>
              ) : null}

              {!hasActiveSession && !savedWorld && legacyIncompatibleSave && (
                <div
                  role="status"
                  className="bg-[#231915] border-2 border-[#8f4c24] p-3 font-data text-[10px] text-[#f2dec2] space-y-1"
                >
                  <div className="font-pixel text-[10px] text-[#ffbe78]">
                    Legacy V{legacyIncompatibleSave.schemaVersion} Save Preserved
                  </div>
                  <p className="leading-snug text-[#ded3be]">
                    Found an older {legacyIncompatibleSave.worldSize}×{legacyIncompatibleSave.worldSize} world
                    (Seed {legacyIncompatibleSave.seed} · Day {legacyIncompatibleSave.day}). EIGHT V3 uses a
                    new 1024×1024 world generator, so your legacy data has been kept untouched. Start a
                    new V3 world below to explore.
                  </p>
                </div>
              )}

              <button
                type="button"
                disabled={isGenerating}
                onClick={() => {
                  setPendingConfirm(null);
                  setSeedError(null);
                  setView('new_world');
                }}
                className={`w-full min-h-[46px] px-4 py-2.5 flex items-center justify-between gap-2 text-left ${
                  hasExistingWorld ? 'pixel-btn' : 'pixel-btn pixel-btn-accent'
                }`}
              >
                <div>
                  <div className="text-[12px] tracking-wide">New World</div>
                  <div className="font-data text-[10px] text-[#b8aa95]">
                    Random world or enter a custom seed
                  </div>
                </div>
                <PixelSeedIcon className="w-4 h-4 text-[#d7b261] shrink-0" />
              </button>

              <div className="bg-[#1b1612] border-2 border-[#120f0d] p-3 font-data text-[10px] text-[#c7baa5] space-y-1">
                <div className="text-[10px] font-pixel text-[#e6be53] mb-1">Survival Tips</div>
                <div>Explore 9 biomes, volcanic calderas, glacial lakes &amp; mountain passes</div>
                <div>Equip Axe or Pickaxe in Bag to chop trees &amp; mine rock</div>
                <div>Tap Minimap or press M for Exploration Map · Bed sleeps 8PM–6AM</div>
              </div>
            </>
          )}

          {view === 'new_world' && !pendingConfirm && (
            <>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[12px] tracking-wider text-[#f4efe1]">New World</h2>
                <button
                  type="button"
                  onClick={() => {
                    setSeedError(null);
                    setView('home');
                  }}
                  className="pixel-btn min-h-[34px] px-2.5 text-[10px] flex items-center gap-1"
                >
                  <PixelCloseIcon className="w-3 h-3" />
                  <span>Back</span>
                </button>
              </div>

              {/* Option A: Random World */}
              <div className="bg-[#1b1612] border-2 border-[#120f0d] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#84dc62]">Option A — Random World</span>
                  <PixelRefreshIcon className="w-3.5 h-3.5 text-[#84dc62] shrink-0" />
                </div>
                <p className="font-data text-[10px] text-[#b8aa95] leading-snug">
                  Automatically generate a deterministic world from a fresh random seed.
                </p>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={requestRandomWorld}
                  className="pixel-btn pixel-btn-accent w-full min-h-[42px] text-[11px]"
                >
                  Generate Random World
                </button>
              </div>

              {/* Option B: Custom Seed */}
              <form
                onSubmit={requestCustomWorld}
                className="bg-[#1b1612] border-2 border-[#120f0d] p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#d7b261]">Option B — Custom Seed</span>
                  <PixelSeedIcon className="w-3.5 h-3.5 text-[#d7b261] shrink-0" />
                </div>
                <p className="font-data text-[10px] text-[#b8aa95] leading-snug">
                  Enter your own seed so the same base terrain can be recreated anytime.
                </p>
                <input
                  type="text"
                  value={customSeedInput}
                  onChange={(e) => {
                    setCustomSeedInput(e.target.value.toUpperCase());
                    if (seedError) setSeedError(null);
                  }}
                  maxLength={24}
                  placeholder="E.G. PINE-VALLEY-8"
                  aria-label="Custom seed"
                  className="pixel-input w-full font-data text-[12px] font-semibold tracking-wider px-2.5 py-2 uppercase"
                />
                {seedError && (
                  <div className="font-data text-[10px] text-[#ff8585]" role="alert">
                    {seedError}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={isGenerating}
                  className="pixel-btn w-full min-h-[42px] text-[11px] flex items-center justify-center gap-1.5 text-[#f4efe1]"
                >
                  <PixelCheckIcon className="w-3.5 h-3.5 text-[#84dc62]" />
                  <span>Create With Custom Seed</span>
                </button>
              </form>
            </>
          )}

          {view === 'new_world' && pendingConfirm && (
            <div className="bg-[#231915] border-2 border-[#8f4c24] p-3.5 space-y-3">
              <div className="text-[12px] text-[#ffbe78] tracking-wide">
                Replace Existing World?
              </div>
              <p className="font-data text-[11px] text-[#e6dcc8] leading-snug">
                Creating a new world ({pendingConfirm.mode === 'custom' ? `Seed: ${pendingConfirm.seed}` : 'Random Seed'}) will replace your current saved progress
                {savedSummary ? ` (${savedSummary})` : ''}.
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="pixel-btn min-h-[42px] text-[11px]"
                >
                  Keep Existing
                </button>
                <button
                  type="button"
                  onClick={confirmAndCreate}
                  className="pixel-btn pixel-btn-danger min-h-[42px] text-[11px]"
                >
                  Confirm New
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
