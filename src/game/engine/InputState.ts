/**
 * Lightweight shared input bridge between React touch controls (VirtualJoystick,
 * mobile Run/Jump/Interact buttons) and the Phaser update loop, avoiding per-frame
 * React state updates.
 */
export interface SharedInputState {
  /** Normalized virtual joystick X in [-1, 1] (right positive) */
  joyX: number;
  /** Normalized virtual joystick Y in [-1, 1] (down positive) */
  joyY: number;
  /** Whether a touch/mouse joystick gesture is currently active */
  joyActive: boolean;
  /** Momentary run hold from touch button */
  runHeld: boolean;
  /** Toggleable mobile run latch */
  runToggle: boolean;
  /** One-shot jump request queued from touch button */
  jumpQueued: boolean;
  /** One-shot primary interact request queued from touch button */
  interactQueued: boolean;
}

export function createSharedInputState(): SharedInputState {
  return {
    joyX: 0,
    joyY: 0,
    joyActive: false,
    runHeld: false,
    runToggle: false,
    jumpQueued: false,
    interactQueued: false,
  };
}
