import React, { useCallback, useRef, useState } from 'react';
import { SharedInputState } from '../game/engine/InputState';

interface VirtualJoystickProps {
  inputState: SharedInputState;
  disabled?: boolean;
}

const BASE_SIZE = 122; // Generous mobile thumb pad
const KNOB_SIZE = 46;
const MAX_RADIUS = 38;
const DEAD_ZONE = 0.14;

/**
 * Multi-touch responsive virtual joystick styled in crisp pixel art.
 * Uses Pointer Capture by pointerId so simultaneous touch buttons work cleanly
 * without triggering accidental browser scrolling or zooming.
 */
export const VirtualJoystick: React.FC<VirtualJoystickProps> = ({
  inputState,
  disabled = false,
}) => {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);
  const centerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [knob, setKnob] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const resetStick = useCallback(() => {
    activePointerId.current = null;
    inputState.joyX = 0;
    inputState.joyY = 0;
    inputState.joyActive = false;
    setKnob({ x: 0, y: 0, active: false });
  }, [inputState]);

  const updateFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const dx = clientX - centerRef.current.x;
      const dy = clientY - centerRef.current.y;
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(dist, MAX_RADIUS);
      const angle = Math.atan2(dy, dx);

      const kx = Math.round(Math.cos(angle) * clampedDist);
      const ky = Math.round(Math.sin(angle) * clampedDist);

      const normMag = clampedDist / MAX_RADIUS;
      if (normMag < DEAD_ZONE) {
        inputState.joyX = 0;
        inputState.joyY = 0;
      } else {
        // Rescale smoothly beyond dead-zone so gentle tilt starts cleanly from 0
        const rescaled = (normMag - DEAD_ZONE) / (1 - DEAD_ZONE);
        inputState.joyX = Math.cos(angle) * rescaled;
        inputState.joyY = Math.sin(angle) * rescaled;
      }
      inputState.joyActive = true;
      setKnob({ x: kx, y: ky, active: true });
    },
    [inputState]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (disabled) return;
      if (activePointerId.current !== null) return;
      e.preventDefault();
      e.stopPropagation();

      const el = baseRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      centerRef.current = {
        x: rect.left + rect.width * 0.5,
        y: rect.top + rect.height * 0.5,
      };
      activePointerId.current = e.pointerId;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Pointer capture may fail in synthetic headless environments
      }
      updateFromClient(e.clientX, e.clientY);
    },
    [disabled, updateFromClient]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointerId.current !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      updateFromClient(e.clientX, e.clientY);
    },
    [updateFromClient]
  );

  const handlePointerEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointerId.current !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      resetStick();
    },
    [resetStick]
  );

  return (
    <div
      ref={baseRef}
      role="application"
      aria-label="Movement joystick"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={resetStick}
      style={{
        width: BASE_SIZE,
        height: BASE_SIZE,
        touchAction: 'none',
      }}
      className={`relative flex items-center justify-center select-none cursor-grab active:cursor-grabbing transition-opacity duration-150 ${
        knob.active ? 'opacity-95' : 'opacity-72 hover:opacity-90'
      }`}
    >
      {/* Crisp stepped pixel-art octagonal pad base */}
      <svg
        viewBox="0 0 30 30"
        shapeRendering="crispEdges"
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        {/* Outer dark border */}
        <path
          d="M9 1 H21 V3 H24 V5 H26 V7 H27 V9 H29 V21 H27 V23 H26 V25 H24 V27 H21 V29 H9 V27 H6 V25 H4 V23 H3 V21 H1 V9 H3 V7 H4 V5 H6 V3 H9 Z"
          fill="#120f0d"
          fillOpacity="0.72"
        />
        {/* Inner warm slate fill */}
        <path
          d="M10 3 H20 V4 H23 V6 H25 V10 H27 V20 H25 V24 H23 V26 H20 V27 H10 V26 H7 V24 H5 V20 H3 V10 H5 V6 H7 V4 H10 Z"
          fill="#26211d"
          fillOpacity="0.62"
        />
        {/* Subtle inner bevel highlight (top-left) */}
        <rect x="10" y="3" width="10" height="1" fill="#6b5c4d" fillOpacity="0.65" />
        <rect x="3" y="10" width="1" height="10" fill="#6b5c4d" fillOpacity="0.65" />
        {/* Cardinal directional pixel notches */}
        <rect x="14" y="5" width="2" height="2" fill="#f4efe1" fillOpacity="0.45" />
        <rect x="14" y="23" width="2" height="2" fill="#f4efe1" fillOpacity="0.45" />
        <rect x="5" y="14" width="2" height="2" fill="#f4efe1" fillOpacity="0.45" />
        <rect x="23" y="14" width="2" height="2" fill="#f4efe1" fillOpacity="0.45" />
        {/* Center crosshair dot */}
        <rect x="14" y="14" width="2" height="2" fill="#b8aa95" fillOpacity="0.32" />
      </svg>

      {/* Movable pixel-art thumb knob */}
      <div
        className="pointer-events-none flex items-center justify-center"
        style={{
          width: KNOB_SIZE,
          height: KNOB_SIZE,
          transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
          transition: knob.active ? 'none' : 'transform 110ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <svg
          viewBox="0 0 14 14"
          shapeRendering="crispEdges"
          className="w-full h-full drop-shadow-[0_3px_0_rgba(10,8,6,0.65)]"
          aria-hidden="true"
        >
          <path
            d="M4 0 H10 V1 H12 V2 H13 V4 H14 V10 H13 V12 H12 V13 H10 V14 H4 V13 H2 V12 H1 V10 H0 V4 H1 V2 H2 V1 H4 Z"
            fill="#120f0d"
          />
          <path
            d="M4 1 H10 V2 H12 V4 H13 V10 H12 V12 H10 V13 H4 V12 H2 V10 H1 V4 H2 V2 H4 Z"
            fill={knob.active ? '#6bd054' : '#e6dcc8'}
          />
          {/* Top-left bright cap highlight */}
          <rect
            x="4"
            y="2"
            width="5"
            height="1"
            fill={knob.active ? '#b0f077' : '#ffffff'}
          />
          <rect
            x="2"
            y="4"
            width="1"
            height="4"
            fill={knob.active ? '#b0f077' : '#ffffff'}
          />
          {/* Bottom-right shade */}
          <rect
            x="4"
            y="11"
            width="6"
            height="1"
            fill={knob.active ? '#3a8c35' : '#9c8f78'}
          />
          <rect
            x="11"
            y="5"
            width="1"
            height="6"
            fill={knob.active ? '#3a8c35' : '#9c8f78'}
          />
          {/* Tactile center pixel nub */}
          <rect
            x="6"
            y="6"
            width="2"
            height="2"
            fill={knob.active ? '#2b6824' : '#786b58'}
          />
        </svg>
      </div>
    </div>
  );
};
