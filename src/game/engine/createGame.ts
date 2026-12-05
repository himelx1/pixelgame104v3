import Phaser from 'phaser';
import { EightScene, SceneBridgeCallbacks } from './EightScene';

/**
 * Instantiate the Phaser 3 game configured strictly for crisp pixel-art rendering
 * (WebGL primary with automatic Canvas fallback, nearest-neighbor filtering,
 * antialiasing disabled, camera pixel rounding, responsive mobile-first RESIZE scaling).
 */
export function createEightGame(
  parent: HTMLElement,
  bridge: SceneBridgeCallbacks
): Phaser.Game {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: parent.clientWidth || window.innerWidth,
    height: parent.clientHeight || window.innerHeight,
    backgroundColor: '#182420',
    pixelArt: true,
    antialias: false,
    antialiasGL: false,
    roundPixels: true,
    powerPreference: 'high-performance',
    banner: false,
    disableContextMenu: true,
    render: {
      pixelArt: true,
      antialias: false,
      roundPixels: true,
      transparent: false,
    },
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.NO_CENTER,
      width: '100%',
      height: '100%',
    },
    input: {
      touch: {
        capture: true,
      },
    },
    scene: [],
  });

  game.scene.add('EightScene', EightScene, true, { bridge });
  return game;
}
