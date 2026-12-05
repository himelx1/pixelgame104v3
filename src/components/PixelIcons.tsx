import React from 'react';

interface IconProps {
  className?: string;
}

const BaseIcon: React.FC<{ className?: string; children: React.ReactNode }> = ({
  className = 'w-4 h-4',
  children,
}) => (
  <svg
    viewBox="0 0 12 12"
    fill="currentColor"
    shapeRendering="crispEdges"
    className={className}
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const PixelRefreshIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <BaseIcon className={className}>
    <rect x="4" y="1" width="4" height="2" />
    <rect x="2" y="2" width="2" height="2" />
    <rect x="8" y="2" width="2" height="1" />
    <rect x="10" y="1" width="1" height="4" />
    <rect x="7" y="4" width="3" height="1" />
    <rect x="1" y="4" width="2" height="4" />
    <rect x="9" y="7" width="2" height="2" />
    <rect x="2" y="8" width="2" height="2" />
    <rect x="4" y="9" width="5" height="2" />
  </BaseIcon>
);

export const PixelPlusIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <BaseIcon className={className}>
    <rect x="5" y="2" width="2" height="8" />
    <rect x="2" y="5" width="8" height="2" />
  </BaseIcon>
);

export const PixelMinusIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <BaseIcon className={className}>
    <rect x="2" y="5" width="8" height="2" />
  </BaseIcon>
);

export const PixelDebugIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <BaseIcon className={className}>
    <rect x="1" y="2" width="10" height="2" />
    <rect x="1" y="5" width="6" height="2" />
    <rect x="9" y="5" width="2" height="2" />
    <rect x="1" y="8" width="4" height="2" />
    <rect x="7" y="8" width="4" height="2" />
  </BaseIcon>
);

export const PixelSeedIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="6" y="1" width="3" height="2" />
    <rect x="4" y="3" width="5" height="2" />
    <rect x="3" y="5" width="5" height="3" />
    <rect x="4" y="8" width="3" height="2" />
    <rect x="2" y="10" width="2" height="1" />
  </BaseIcon>
);

export const PixelCloseIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="2" y="2" width="2" height="2" />
    <rect x="8" y="2" width="2" height="2" />
    <rect x="4" y="4" width="4" height="4" />
    <rect x="2" y="8" width="2" height="2" />
    <rect x="8" y="8" width="2" height="2" />
  </BaseIcon>
);

export const PixelCheckIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="9" y="2" width="2" height="2" />
    <rect x="7" y="4" width="2" height="2" />
    <rect x="5" y="6" width="2" height="2" />
    <rect x="1" y="5" width="2" height="2" />
    <rect x="3" y="7" width="2" height="3" />
  </BaseIcon>
);

// --- V2 Survival & Interface Pixel Icons ---

export const PixelHeartIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <BaseIcon className={className}>
    <rect x="2" y="2" width="3" height="2" />
    <rect x="7" y="2" width="3" height="2" />
    <rect x="1" y="3" width="10" height="3" />
    <rect x="2" y="6" width="8" height="2" />
    <rect x="4" y="8" width="4" height="2" />
    <rect x="5" y="10" width="2" height="1" />
  </BaseIcon>
);

export const PixelFoodIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <BaseIcon className={className}>
    <rect x="6" y="1" width="2" height="2" />
    <rect x="3" y="3" width="6" height="2" />
    <rect x="2" y="4" width="8" height="4" />
    <rect x="3" y="8" width="6" height="2" />
    <rect x="4" y="10" width="4" height="1" />
  </BaseIcon>
);

export const PixelDropIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <BaseIcon className={className}>
    <rect x="5" y="1" width="2" height="2" />
    <rect x="4" y="3" width="4" height="2" />
    <rect x="3" y="5" width="6" height="2" />
    <rect x="2" y="7" width="8" height="2" />
    <rect x="3" y="9" width="6" height="2" />
  </BaseIcon>
);

export const PixelTempIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <BaseIcon className={className}>
    <rect x="5" y="1" width="2" height="6" />
    <rect x="4" y="6" width="4" height="2" />
    <rect x="3" y="7" width="6" height="3" />
    <rect x="4" y="10" width="4" height="1" />
  </BaseIcon>
);

export const PixelBoltIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <BaseIcon className={className}>
    <rect x="6" y="1" width="3" height="2" />
    <rect x="5" y="3" width="3" height="2" />
    <rect x="3" y="5" width="6" height="2" />
    <rect x="5" y="7" width="3" height="2" />
    <rect x="4" y="9" width="2" height="2" />
  </BaseIcon>
);

export const PixelSunIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <BaseIcon className={className}>
    <rect x="5" y="0" width="2" height="2" />
    <rect x="5" y="10" width="2" height="2" />
    <rect x="0" y="5" width="2" height="2" />
    <rect x="10" y="5" width="2" height="2" />
    <rect x="2" y="2" width="1" height="1" />
    <rect x="9" y="2" width="1" height="1" />
    <rect x="2" y="9" width="1" height="1" />
    <rect x="9" y="9" width="1" height="1" />
    <rect x="4" y="3" width="4" height="6" />
    <rect x="3" y="4" width="6" height="4" />
  </BaseIcon>
);

export const PixelMoonIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <BaseIcon className={className}>
    <rect x="5" y="1" width="4" height="2" />
    <rect x="3" y="2" width="3" height="2" />
    <rect x="2" y="4" width="3" height="4" />
    <rect x="3" y="8" width="3" height="2" />
    <rect x="5" y="9" width="4" height="2" />
    <rect x="9" y="8" width="1" height="1" />
  </BaseIcon>
);

export const PixelBagIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="4" y="1" width="4" height="2" />
    <rect x="2" y="3" width="8" height="2" />
    <rect x="1" y="5" width="10" height="5" />
    <rect x="2" y="10" width="8" height="1" />
    <rect x="5" y="5" width="2" height="2" fill="#191411" />
  </BaseIcon>
);

export const PixelCraftIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="2" y="2" width="7" height="3" />
    <rect x="8" y="3" width="2" height="2" />
    <rect x="5" y="5" width="2" height="6" />
  </BaseIcon>
);

export const PixelSaveIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="1" y="1" width="8" height="2" />
    <rect x="1" y="3" width="10" height="8" />
    <rect x="3" y="2" width="4" height="3" fill="#191411" />
    <rect x="3" y="7" width="6" height="3" fill="#191411" />
  </BaseIcon>
);

export const PixelPauseIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="2" y="2" width="3" height="8" />
    <rect x="7" y="2" width="3" height="8" />
  </BaseIcon>
);

export const PixelSoundIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="1" y="4" width="3" height="4" />
    <rect x="4" y="3" width="2" height="6" />
    <rect x="6" y="2" width="2" height="8" />
    <rect x="9" y="4" width="1" height="4" />
    <rect x="11" y="3" width="1" height="6" />
  </BaseIcon>
);

export const PixelMuteIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="1" y="4" width="3" height="4" />
    <rect x="4" y="3" width="2" height="6" />
    <rect x="6" y="2" width="2" height="8" />
    <rect x="9" y="3" width="2" height="2" />
    <rect x="10" y="5" width="1" height="2" />
    <rect x="9" y="7" width="2" height="2" />
  </BaseIcon>
);

export const PixelFlameIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="5" y="1" width="2" height="2" />
    <rect x="4" y="3" width="4" height="2" />
    <rect x="3" y="5" width="6" height="3" />
    <rect x="2" y="7" width="8" height="2" />
    <rect x="4" y="9" width="4" height="2" />
  </BaseIcon>
);

export const PixelChestIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="1" y="2" width="10" height="3" />
    <rect x="1" y="6" width="10" height="4" />
    <rect x="5" y="4" width="2" height="3" fill="#e6be53" />
  </BaseIcon>
);

export const PixelBedIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="1" y="3" width="2" height="7" />
    <rect x="3" y="5" width="3" height="2" />
    <rect x="3" y="7" width="8" height="2" />
    <rect x="6" y="6" width="5" height="1" />
    <rect x="9" y="9" width="2" height="1" />
  </BaseIcon>
);

export const PixelRunIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="6" y="1" width="3" height="2" />
    <rect x="4" y="3" width="4" height="2" />
    <rect x="2" y="5" width="6" height="2" />
    <rect x="5" y="7" width="2" height="2" />
    <rect x="7" y="9" width="3" height="2" />
    <rect x="2" y="9" width="3" height="2" />
  </BaseIcon>
);

export const PixelJumpIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="5" y="1" width="2" height="2" />
    <rect x="3" y="3" width="6" height="2" />
    <rect x="5" y="5" width="2" height="4" />
    <rect x="2" y="10" width="8" height="1" />
  </BaseIcon>
);

export const PixelHandIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="4" y="1" width="2" height="5" />
    <rect x="6" y="2" width="2" height="4" />
    <rect x="8" y="3" width="2" height="4" />
    <rect x="2" y="4" width="2" height="4" />
    <rect x="3" y="6" width="7" height="4" />
    <rect x="4" y="10" width="5" height="1" />
  </BaseIcon>
);

export const PixelMapIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <BaseIcon className={className}>
    <rect x="1" y="2" width="3" height="8" />
    <rect x="4" y="3" width="4" height="8" />
    <rect x="8" y="2" width="3" height="8" />
    <rect x="5" y="5" width="2" height="2" fill="#191411" />
  </BaseIcon>
);

