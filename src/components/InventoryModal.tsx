import React, { useState } from 'react';
import { getItemIconUrl } from '../game/assets/ItemIconBuilder';
import { getItemDef, WorkstationKind } from '../game/data/ItemRegistry';
import { InventorySlot, PlayerInventorySnapshot } from '../game/systems/InventorySystem';
import { PixelBagIcon, PixelCloseIcon } from './PixelIcons';

interface InventoryModalProps {
  inventory: PlayerInventorySnapshot;
  isHungerFull?: boolean;
  onClose: () => void;
  onConsume: (slotIndex: number) => void;
  onEquip: (slotIndex: number, target: 'mainHand' | 'offHand') => void;
  onUnequip: (target: 'mainHand' | 'offHand') => void;
  onMove: (srcIdx: number, dstIdx: number) => void;
  onSplit: (slotIndex: number) => void;
  onDrop: (slotIndex: number) => void;
  onPlaceWorkstation: (kind: WorkstationKind) => void;
}

export const InventoryModal: React.FC<InventoryModalProps> = ({
  inventory,
  isHungerFull = false,
  onClose,
  onConsume,
  onEquip,
  onUnequip,
  onMove,
  onSplit,
  onDrop,
  onPlaceWorkstation,
}) => {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [moveFromIdx, setMoveFromIdx] = useState<number | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const selectedSlot: InventorySlot =
    selectedIdx !== null ? inventory.slots[selectedIdx] ?? null : null;
  const selectedDef = selectedSlot ? getItemDef(selectedSlot.itemId) : undefined;
  const usedCount = inventory.slots.filter((s) => s !== null).length;

  const handleSlotClick = (idx: number) => {
    if (moveFromIdx !== null) {
      if (moveFromIdx !== idx) {
        onMove(moveFromIdx, idx);
        setSelectedIdx(idx);
      }
      setMoveFromIdx(null);
      return;
    }
    setSelectedIdx(idx);
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#0e0c0a]/72 p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="pixel-panel w-full max-w-[520px] max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Inventory"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2.5 border-b-2 border-[#120f0d] bg-[#2e2620]">
          <div className="flex items-center gap-2">
            <PixelBagIcon className="w-4 h-4 text-[#e6be53]" />
            <h2 className="text-[13px] tracking-wider text-[#f4efe1]">Inventory</h2>
            <span className="font-data text-[11px] text-[#b8aa95]">
              {usedCount}/{inventory.slots.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inventory"
            className="pixel-btn w-9 h-9 flex items-center justify-center"
          >
            <PixelCloseIcon className="w-4 h-4" />
          </button>
        </div>

        <div className="pixel-scroll p-3 space-y-3">
          {/* Equipment Bar: Main Hand & Off Hand */}
          <div className="grid grid-cols-2 gap-2">
            {(['mainHand', 'offHand'] as const).map((hand) => {
              const eq = inventory.equipment[hand];
              const def = eq ? getItemDef(eq.itemId) : undefined;
              const label = hand === 'mainHand' ? 'Main Hand' : 'Off Hand';
              const hint = hand === 'mainHand' ? 'Axe / Pickaxe' : 'Waterskin / Tool';
              return (
                <div
                  key={hand}
                  className="bg-[#1e1814] border-2 border-[#120f0d] p-2 flex items-center gap-2.5"
                >
                  <div className="pixel-slot w-11 h-11 shrink-0 flex items-center justify-center relative">
                    {eq ? (
                      <img
                        src={getItemIconUrl(eq.itemId)}
                        alt={def?.name ?? eq.itemId}
                        className="w-8 h-8 pixelated pointer-events-none"
                      />
                    ) : (
                      <span className="font-data text-[9px] text-[#6d5f50] uppercase">
                        {hand === 'mainHand' ? 'Tool' : 'Off'}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] text-[#b8aa95]">{label}</div>
                    <div className="font-data text-[11px] font-semibold text-[#f4efe1] truncate">
                      {def ? def.name : hint}
                    </div>
                  </div>
                  {eq && (
                    <button
                      type="button"
                      onClick={() => onUnequip(hand)}
                      className="pixel-btn px-2 py-1 text-[9px] shrink-0"
                    >
                      Take
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {moveFromIdx !== null && (
            <div className="bg-[#1e2d1b] border-2 border-[#469c38] px-2.5 py-1.5 flex items-center justify-between text-[11px] font-data text-[#c9f5be]">
              <span>Tap any slot to move, merge (max 64), or swap.</span>
              <button
                type="button"
                onClick={() => setMoveFromIdx(null)}
                className="underline ml-2 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {/* 24-Slot Backpack Grid (6 cols) */}
          <div className="grid grid-cols-6 gap-1.5">
            {inventory.slots.map((slot, idx) => {
              const def = slot ? getItemDef(slot.itemId) : undefined;
              const isSelected = selectedIdx === idx;
              const isMoving = moveFromIdx === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  draggable={slot !== null}
                  onDragStart={(e) => {
                    if (!slot) return;
                    setDragIdx(idx);
                    e.dataTransfer.setData('text/plain', String(idx));
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const src = dragIdx ?? Number(e.dataTransfer.getData('text/plain'));
                    setDragIdx(null);
                    if (Number.isInteger(src) && src !== idx) {
                      onMove(src, idx);
                      setSelectedIdx(idx);
                    }
                  }}
                  onDragEnd={() => setDragIdx(null)}
                  onClick={() => handleSlotClick(idx)}
                  aria-label={def ? `${def.name} x${slot?.quantity}` : `Empty slot ${idx + 1}`}
                  className={`pixel-slot aspect-square min-h-[46px] relative flex items-center justify-center cursor-pointer ${
                    isMoving
                      ? 'pixel-slot-move'
                      : isSelected
                        ? 'pixel-slot-selected'
                        : ''
                  }`}
                >
                  {slot && (
                    <>
                      <img
                        src={getItemIconUrl(slot.itemId)}
                        alt={def?.name ?? slot.itemId}
                        className="w-8 h-8 sm:w-9 sm:h-9 pixelated pointer-events-none"
                      />
                      {slot.quantity > 1 && (
                        <span className="absolute bottom-0.5 right-1 font-data text-[10px] font-bold text-[#fff8ee] drop-shadow-[0_1px_0_#000]">
                          {slot.quantity}
                        </span>
                      )}
                    </>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Item Detail & Action Drawer */}
          <div className="bg-[#1b1612] border-2 border-[#120f0d] p-2.5 min-h-[96px]">
            {selectedSlot && selectedDef && selectedIdx !== null ? (
              <div className="space-y-2">
                <div className="flex items-start gap-2.5">
                  <div className="pixel-slot w-11 h-11 shrink-0 flex items-center justify-center">
                    <img
                      src={getItemIconUrl(selectedSlot.itemId)}
                      alt={selectedDef.name}
                      className="w-8 h-8 pixelated"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12px] text-[#f4efe1] truncate">
                        {selectedDef.name}
                      </span>
                      <span className="font-data text-[11px] text-[#e6be53] shrink-0">
                        {selectedSlot.quantity}/{selectedDef.maxStack}
                      </span>
                    </div>
                    <p className="font-data text-[11px] text-[#b8aa95] leading-snug mt-0.5">
                      {selectedDef.description}
                    </p>
                    {selectedDef.consume && (
                      <p className="font-data text-[10px] text-[#84dc62] mt-1">
                        {[
                          selectedDef.consume.hunger && `+${selectedDef.consume.hunger} Food`,
                          selectedDef.consume.thirst && `+${selectedDef.consume.thirst} Water`,
                          selectedDef.consume.stamina && `+${selectedDef.consume.stamina} Stamina`,
                          selectedDef.consume.health && `+${selectedDef.consume.health} Health`,
                          selectedDef.consume.temperature &&
                            `${selectedDef.consume.temperature > 0 ? '+' : ''}${selectedDef.consume.temperature} Temp`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    {selectedDef.fuelBurnSec && (
                      <p className="font-data text-[10px] text-[#f09d4d] mt-0.5">
                        Fuel burn: {selectedDef.fuelBurnSec}s
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {selectedDef.consume && (() => {
                    const isFood = selectedDef.category !== 'drink';
                    const blockedByFull =
                      isFood && (selectedDef.consume.hunger ?? 0) > 0 && isHungerFull;
                    return (
                      <button
                        type="button"
                        onClick={() => onConsume(selectedIdx)}
                        className={`min-h-[36px] px-3 text-[10px] ${
                          blockedByFull
                            ? 'pixel-btn opacity-65 text-[#ffbe78]'
                            : 'pixel-btn pixel-btn-accent'
                        }`}
                      >
                        {selectedDef.category === 'drink'
                          ? 'Drink'
                          : blockedByFull
                            ? 'Hunger Full'
                            : 'Eat'}
                      </button>
                    );
                  })()}
                  {selectedDef.toolType && (
                    <button
                      type="button"
                      onClick={() => onEquip(selectedIdx, 'mainHand')}
                      className="pixel-btn pixel-btn-accent min-h-[36px] px-3 text-[10px]"
                    >
                      Equip
                    </button>
                  )}
                  {(selectedDef.category === 'drink' ||
                    selectedDef.category === 'container') && (
                    <button
                      type="button"
                      onClick={() => onEquip(selectedIdx, 'offHand')}
                      className="pixel-btn min-h-[36px] px-2.5 text-[10px]"
                    >
                      Off-Hand
                    </button>
                  )}
                  {selectedDef.workstationKind && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onPlaceWorkstation(selectedDef.workstationKind!);
                      }}
                      className="pixel-btn pixel-btn-warm min-h-[36px] px-3 text-[10px]"
                    >
                      Place
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMoveFromIdx(selectedIdx)}
                    className="pixel-btn min-h-[36px] px-2.5 text-[10px]"
                  >
                    Move
                  </button>
                  {selectedSlot.quantity >= 2 && (
                    <button
                      type="button"
                      onClick={() => onSplit(selectedIdx)}
                      className="pixel-btn min-h-[36px] px-2.5 text-[10px]"
                    >
                      Split
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onDrop(selectedIdx);
                      setSelectedIdx(null);
                    }}
                    className="pixel-btn pixel-btn-danger min-h-[36px] px-2.5 text-[10px] ml-auto"
                  >
                    Drop
                  </button>
                </div>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center font-data text-[11px] text-[#8d7e6c] text-center py-4">
                Select an item to use, equip, place, split, or drop. Drag slots on desktop or tap Move on mobile.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
