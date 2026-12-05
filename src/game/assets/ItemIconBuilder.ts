import { hexToPacked } from './palettes';
import { PixelBuffer } from './PixelCanvas';

const canvasCache = new Map<string, HTMLCanvasElement>();
const iconCache = new Map<string, string>();

function makeIconCanvas(draw: (b: PixelBuffer) => void, outlineHex = '#1b1410'): HTMLCanvasElement {
  const b = new PixelBuffer(16, 16);
  draw(b);
  b.addOutline(hexToPacked(outlineHex));
  return b.toCanvas(2);
}

/**
 * Generates & caches crisp 32x32 (16x16 art-px @ 2x nearest-neighbor) pixel-art canvases
 * for every item in ItemRegistry (shared by UI icons and ground drop sprites).
 */
export function buildItemIconCanvas(itemId: string): HTMLCanvasElement {
  const cached = canvasCache.get(itemId);
  if (cached) return cached;

  let canvas: HTMLCanvasElement;
  const makeIcon = makeIconCanvas;
  switch (itemId) {
    case 'wood':
      canvas = makeIcon((b) => {
        b.fillRect(3, 5, 10, 6, hexToPacked('#7d4c30'));
        b.fillRect(3, 5, 10, 2, hexToPacked('#a86f46'));
        b.fillRect(3, 9, 10, 2, hexToPacked('#522f1d'));
        b.fillRect(2, 6, 3, 4, hexToPacked('#cf9863'));
        b.setHex(3, 7, '#8f5d38');
        b.setHex(8, 7, '#522f1d');
        b.setHex(11, 8, '#522f1d');
      });
      break;
    case 'plank':
      canvas = makeIcon((b) => {
        b.fillRect(2, 4, 12, 3, hexToPacked('#d49a5d'));
        b.fillRect(2, 4, 12, 1, hexToPacked('#ecc082'));
        b.fillRect(2, 6, 12, 1, hexToPacked('#9e693a'));
        b.fillRect(2, 9, 12, 3, hexToPacked('#c4884c'));
        b.fillRect(2, 9, 12, 1, hexToPacked('#e3b171'));
        b.fillRect(2, 11, 12, 1, hexToPacked('#8c5a30'));
      });
      break;
    case 'branch':
      canvas = makeIcon((b) => {
        b.drawTaperedBranch(3, 12, 12, 4, 1.3, 0.8, hexToPacked('#4f2e1d'), hexToPacked('#7e4f31'), hexToPacked('#a86e47'));
        b.drawTaperedBranch(7, 8, 5, 4, 0.8, 0.5, hexToPacked('#4f2e1d'), hexToPacked('#7e4f31'), hexToPacked('#a86e47'));
        b.drawTaperedBranch(9, 7, 12, 9, 0.7, 0.4, hexToPacked('#4f2e1d'), hexToPacked('#7e4f31'), hexToPacked('#a86e47'));
      });
      break;
    case 'stone':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 9, 5.2, 4.0, hexToPacked('#8f90a6'));
        b.fillEllipse(6.8, 7.6, 3.2, 2.2, hexToPacked('#bebfd1'));
        b.fillEllipse(10, 10.5, 2.8, 1.8, hexToPacked('#66677d'));
      }, '#222436');
      break;
    case 'stone_brick':
      canvas = makeIcon((b) => {
        b.fillRect(2, 5, 12, 7, hexToPacked('#9da2b5'));
        b.fillRect(2, 5, 12, 2, hexToPacked('#cfd3e0'));
        b.fillRect(2, 10, 12, 2, hexToPacked('#6c7185'));
        b.fillRect(2, 8, 12, 1, hexToPacked('#6c7185'));
        b.fillRect(7, 5, 1, 3, hexToPacked('#6c7185'));
        b.fillRect(10, 9, 1, 3, hexToPacked('#6c7185'));
      }, '#222533');
      break;
    case 'fiber':
      canvas = makeIcon((b) => {
        b.drawTaperedBranch(5, 13, 4, 3, 0.9, 0.5, hexToPacked('#2f6e33'), hexToPacked('#53ab4b'), hexToPacked('#8de065'));
        b.drawTaperedBranch(8, 13, 8, 2, 1.0, 0.5, hexToPacked('#2f6e33'), hexToPacked('#53ab4b'), hexToPacked('#8de065'));
        b.drawTaperedBranch(11, 13, 12, 4, 0.9, 0.5, hexToPacked('#2f6e33'), hexToPacked('#53ab4b'), hexToPacked('#8de065'));
        b.fillRect(4, 9, 8, 2, hexToPacked('#c7a052'));
      }, '#18331e');
      break;
    case 'sand':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 10, 5.5, 3.4, hexToPacked('#deb868'));
        b.fillEllipse(7.5, 8.2, 3.6, 2.4, hexToPacked('#f2db99'));
        b.setHex(10, 10, '#b58d43');
        b.setHex(5, 11, '#b58d43');
        b.setHex(7, 7, '#fcf0c7');
      }, '#453016');
      break;
    case 'herb':
      canvas = makeIcon((b) => {
        b.fillRect(7, 6, 2, 7, hexToPacked('#2d7545'));
        b.fillEllipse(5, 7, 2.6, 1.8, hexToPacked('#54c278'));
        b.fillEllipse(11, 7, 2.6, 1.8, hexToPacked('#3ca360'));
        b.fillEllipse(8, 4.5, 2.2, 2.0, hexToPacked('#7ce396'));
        b.setHex(5, 4, '#f5e16e');
        b.setHex(11, 4, '#f5e16e');
      }, '#143322');
      break;
    case 'coal':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 8.8, 4.8, 4.2, hexToPacked('#343842'));
        b.fillEllipse(6.5, 7.2, 2.2, 1.6, hexToPacked('#5c6373'));
        b.setHex(6, 6, '#7b8496');
        b.fillRect(8, 10, 3, 2, hexToPacked('#1f2229'));
      }, '#0d0e12');
      break;
    case 'charcoal':
      canvas = makeIcon((b) => {
        b.fillRect(3, 5, 10, 6, hexToPacked('#3d3d45'));
        b.fillRect(3, 5, 10, 2, hexToPacked('#666673'));
        b.fillRect(3, 9, 10, 2, hexToPacked('#242429'));
        b.setHex(6, 6, '#878796');
        b.setHex(10, 8, '#1f1f24');
      }, '#0f0f12');
      break;
    case 'berry':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 4.5, 3.2, 1.6, hexToPacked('#46a847'));
        b.fillEllipse(6, 9, 2.5, 2.5, hexToPacked('#c92a35'));
        b.fillEllipse(10, 9.5, 2.5, 2.5, hexToPacked('#d93843'));
        b.fillEllipse(8, 11, 2.3, 2.2, hexToPacked('#a81f29'));
        b.setHex(5, 8, '#ff7d82');
        b.setHex(9, 8, '#ff7d82');
      }, '#2b1218');
      break;
    case 'apple':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 9, 4.6, 4.2, hexToPacked('#d63631'));
        b.fillEllipse(6.5, 7.6, 2.2, 2.0, hexToPacked('#f26657'));
        b.setHex(6, 7, '#ffada3');
        b.fillRect(8, 3, 1, 3, hexToPacked('#6e4426'));
        b.fillRect(9, 3, 3, 2, hexToPacked('#5bc24e'));
      }, '#331212');
      break;
    case 'carrot':
      canvas = makeIcon((b) => {
        b.fillRect(10, 2, 3, 3, hexToPacked('#4eb84b'));
        b.fillRect(11, 4, 2, 2, hexToPacked('#358a3b'));
        b.drawTaperedBranch(10, 5, 4, 12, 2.6, 0.7, hexToPacked('#ba571a'), hexToPacked('#eb7d28'), hexToPacked('#f7a74d'));
      }, '#361b0e');
      break;
    case 'potato':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 8.6, 4.8, 3.6, hexToPacked('#c79b5c'));
        b.fillEllipse(6.8, 7.3, 2.8, 1.8, hexToPacked('#e3bc7f'));
        b.setHex(6, 9, '#8c6638');
        b.setHex(10, 8, '#8c6638');
        b.setHex(9, 11, '#8c6638');
      }, '#332211');
      break;
    case 'mushroom':
      canvas = makeIcon((b) => {
        b.fillRect(6, 8, 4, 5, hexToPacked('#ede3ce'));
        b.fillRect(9, 8, 1, 5, hexToPacked('#c4b497'));
        b.fillEllipse(8, 6.8, 5.2, 3.4, hexToPacked('#cc463b'));
        b.setHex(6, 5, '#fff5e6');
        b.setHex(10, 6, '#fff5e6');
        b.setHex(8, 4, '#fff5e6');
      }, '#301614');
      break;
    case 'banana':
      canvas = makeIcon((b) => {
        b.drawTaperedBranch(4, 11, 9, 9, 1.8, 2.2, hexToPacked('#c99422'), hexToPacked('#f2c844'), hexToPacked('#ffea85'));
        b.drawTaperedBranch(9, 9, 12, 4, 2.1, 1.0, hexToPacked('#c99422'), hexToPacked('#f2c844'), hexToPacked('#ffea85'));
        b.setHex(12, 3, '#6e4726');
        b.setHex(3, 11, '#8c6122');
      }, '#33220d');
      break;
    case 'coconut':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 8.5, 4.8, 4.6, hexToPacked('#734b2e'));
        b.fillEllipse(6.8, 7.2, 2.6, 2.4, hexToPacked('#9c6a44'));
        b.fillEllipse(9.6, 10.2, 2.4, 2.0, hexToPacked('#4f311c'));
        b.setHex(6, 6, '#331d10');
        b.setHex(8, 5, '#331d10');
        b.setHex(8, 7, '#331d10');
      }, '#24130a');
      break;
    case 'tomato':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 9, 4.8, 4.0, hexToPacked('#d9342b'));
        b.fillEllipse(6.5, 7.6, 2.2, 1.8, hexToPacked('#f56858'));
        b.setHex(6, 7, '#ffb0a3');
        b.fillRect(6, 4, 4, 2, hexToPacked('#44a644'));
        b.setHex(8, 3, '#6dd15a');
      }, '#2e1010');
      break;
    case 'cabbage':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 8.8, 5.2, 4.6, hexToPacked('#3b8c3f'));
        b.fillEllipse(8, 8.2, 4.0, 3.6, hexToPacked('#66bf52'));
        b.fillEllipse(7.2, 7.4, 2.6, 2.2, hexToPacked('#9be675'));
        b.setHex(6, 6, '#cbf7a8');
        b.fillRect(5, 10, 6, 1, hexToPacked('#2b6b31'));
      }, '#152e1a');
      break;
    case 'corn':
      canvas = makeIcon((b) => {
        b.drawTaperedBranch(5, 11, 11, 4, 2.4, 1.7, hexToPacked('#c7921e'), hexToPacked('#f2c844'), hexToPacked('#ffe878'));
        b.setHex(7, 8, '#d9a429');
        b.setHex(9, 6, '#d9a429');
        b.drawTaperedBranch(4, 12, 6, 7, 1.2, 0.6, hexToPacked('#2d7534'), hexToPacked('#4eb349'), hexToPacked('#7ce067'));
        b.drawTaperedBranch(5, 12, 10, 10, 1.2, 0.6, hexToPacked('#2d7534'), hexToPacked('#4eb349'), hexToPacked('#7ce067'));
      }, '#242912');
      break;
    case 'onion':
      canvas = makeIcon((b) => {
        b.fillRect(7, 3, 2, 3, hexToPacked('#63bd51'));
        b.fillEllipse(8, 9.2, 4.4, 4.2, hexToPacked('#a85985'));
        b.fillEllipse(7, 8.0, 2.4, 2.5, hexToPacked('#cf7ca9'));
        b.setHex(6, 7, '#f2b1d4');
        b.fillRect(7, 13, 2, 1, hexToPacked('#b59065'));
      }, '#2e1624');
      break;
    case 'berry_mix':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 10, 5.0, 3.0, hexToPacked('#8c5937'));
        b.fillEllipse(8, 8.2, 4.4, 2.4, hexToPacked('#c9345d'));
        b.setHex(6, 7, '#ff7da0');
        b.setHex(9, 7, '#64cf59');
        b.setHex(10, 8, '#f0434c');
      });
      break;
    case 'fruit_salad':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 10.4, 5.4, 2.8, hexToPacked('#9e683f'));
        b.fillEllipse(8, 8.0, 4.6, 2.5, hexToPacked('#f2b644'));
        b.fillRect(5, 6, 2, 2, hexToPacked('#e6453c'));
        b.fillRect(9, 6, 2, 2, hexToPacked('#d93860'));
        b.fillRect(7, 5, 2, 2, hexToPacked('#73d455'));
      });
      break;
    case 'baked_potato':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 9.2, 5.0, 3.6, hexToPacked('#a87236'));
        b.fillEllipse(7.5, 8.0, 3.2, 1.8, hexToPacked('#f2d06b'));
        b.fillRect(7, 7, 2, 2, hexToPacked('#fff3b0'));
        b.setHex(6, 4, '#e6edf2');
        b.setHex(9, 3, '#e6edf2');
      });
      break;
    case 'cooked_mushroom':
      canvas = makeIcon((b) => {
        b.drawTaperedBranch(3, 12, 13, 4, 0.5, 0.5, hexToPacked('#8c623d'), hexToPacked('#b58453'), hexToPacked('#d9ab75'));
        b.fillEllipse(6, 9, 2.4, 2.0, hexToPacked('#b56338'));
        b.fillEllipse(10, 6, 2.4, 2.0, hexToPacked('#cf7844'));
        b.setHex(5, 8, '#f0a66e');
        b.setHex(9, 5, '#f0a66e');
      });
      break;
    case 'cooked_veggies':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 10, 5.4, 2.8, hexToPacked('#805434'));
        b.fillRect(4, 7, 3, 2, hexToPacked('#f0822b'));
        b.fillRect(8, 7, 4, 2, hexToPacked('#e6be5c'));
        b.fillRect(6, 6, 3, 2, hexToPacked('#59ba54'));
        b.setHex(7, 3, '#eef4f7');
        b.setHex(10, 4, '#eef4f7');
      });
      break;
    case 'veggie_soup':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 10.4, 5.4, 3.0, hexToPacked('#784c2e'));
        b.fillEllipse(8, 8.4, 4.6, 2.0, hexToPacked('#e38136'));
        b.setHex(6, 8, '#f5d262');
        b.setHex(9, 8, '#65cf59');
        b.setHex(8, 9, '#f25c3c');
        b.setHex(6, 4, '#f0f7fa');
        b.setHex(9, 3, '#f0f7fa');
        b.setHex(9, 5, '#d5e4eb');
      });
      break;
    case 'tomato_soup':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 10.4, 5.4, 3.0, hexToPacked('#784c2e'));
        b.fillEllipse(8, 8.4, 4.6, 2.0, hexToPacked('#d93c2e'));
        b.setHex(7, 8, '#fff2d6');
        b.setHex(8, 8, '#fff2d6');
        b.setHex(9, 7, '#63cf59');
        b.setHex(6, 4, '#f0f7fa');
        b.setHex(9, 3, '#f0f7fa');
      });
      break;
    case 'cooked_corn':
      canvas = makeIcon((b) => {
        b.drawTaperedBranch(3, 13, 12, 4, 0.6, 0.6, hexToPacked('#6e4425'), hexToPacked('#8f5d38'), hexToPacked('#ad7549'));
        b.drawTaperedBranch(6, 10, 12, 4, 2.2, 1.9, hexToPacked('#b56e1b'), hexToPacked('#f0b637'), hexToPacked('#ffe86e'));
        b.setHex(8, 7, '#6e3714');
        b.setHex(10, 6, '#6e3714');
        b.setHex(6, 4, '#eef4f7');
        b.setHex(8, 2, '#eef4f7');
      });
      break;
    case 'veggie_mix':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 10.4, 5.4, 2.8, hexToPacked('#8c5b38'));
        b.fillEllipse(8, 8.0, 4.4, 2.4, hexToPacked('#78cf55'));
        b.fillRect(5, 7, 2, 2, hexToPacked('#e64538'));
        b.fillRect(9, 6, 2, 2, hexToPacked('#c76fa0'));
        b.fillRect(7, 6, 2, 2, hexToPacked('#a8ed7e'));
      });
      break;
    case 'banana_dish':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 10.2, 5.4, 2.8, hexToPacked('#80502f'));
        b.fillEllipse(8, 8.2, 4.6, 2.3, hexToPacked('#ebad3b'));
        b.fillRect(5, 7, 2, 2, hexToPacked('#ffe675'));
        b.fillRect(8, 7, 3, 2, hexToPacked('#ffe675'));
        b.setHex(9, 6, '#60bf52');
        b.setHex(6, 4, '#f0f7fa');
      });
      break;
    case 'waterskin_empty':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 9.5, 4.2, 4.0, hexToPacked('#946c47'));
        b.fillEllipse(7, 8.5, 2.2, 2.2, hexToPacked('#b88c5e'));
        b.fillRect(7, 3, 2, 3, hexToPacked('#6e4c2e'));
        b.fillRect(6, 5, 4, 1, hexToPacked('#d4b46a'));
      });
      break;
    case 'waterskin_full':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 9.5, 4.4, 4.1, hexToPacked('#8c6440'));
        b.fillEllipse(8, 9.6, 2.8, 2.5, hexToPacked('#3caee0'));
        b.setHex(7, 8, '#9be8ff');
        b.fillRect(7, 3, 2, 3, hexToPacked('#6e4c2e'));
        b.fillRect(6, 5, 4, 1, hexToPacked('#54c8f0'));
      }, '#162836');
      break;
    case 'coconut_drink':
      canvas = makeIcon((b) => {
        b.fillEllipse(8, 10.0, 4.6, 3.6, hexToPacked('#734a2d'));
        b.fillEllipse(8, 7.6, 4.2, 2.0, hexToPacked('#f5f2e6'));
        b.fillEllipse(8, 7.6, 3.2, 1.3, hexToPacked('#64d8cf'));
        b.drawTaperedBranch(9, 7, 12, 2, 0.7, 0.6, hexToPacked('#b58d3d'), hexToPacked('#e3bd5c'), hexToPacked('#ffe58c'));
      }, '#24140b');
      break;
    case 'wood_axe':
      canvas = makeIcon((b) => {
        b.drawTaperedBranch(3, 13, 11, 4, 1.0, 0.9, hexToPacked('#5c3822'), hexToPacked('#8c5936'), hexToPacked('#b57c4e'));
        b.fillRect(9, 3, 4, 5, hexToPacked('#9ba3b5'));
        b.fillRect(11, 3, 2, 5, hexToPacked('#dce2ed'));
        b.fillRect(8, 4, 2, 2, hexToPacked('#636a7a'));
      });
      break;
    case 'stone_pickaxe':
      canvas = makeIcon((b) => {
        b.drawTaperedBranch(3, 13, 11, 5, 1.0, 0.9, hexToPacked('#5c3822'), hexToPacked('#8c5936'), hexToPacked('#b57c4e'));
        b.fillRect(6, 3, 6, 2, hexToPacked('#9ba1b3'));
        b.fillRect(11, 4, 2, 5, hexToPacked('#9ba1b3'));
        b.setHex(5, 4, '#cfd4e0');
        b.setHex(12, 9, '#cfd4e0');
        b.fillRect(9, 3, 2, 2, hexToPacked('#cfd4e0'));
      });
      break;
    case 'campfire':
      canvas = makeIcon((b) => {
        b.fillRect(3, 10, 10, 3, hexToPacked('#784a2d'));
        b.fillEllipse(8, 12, 5.2, 1.8, hexToPacked('#858899'));
        b.fillEllipse(8, 7.6, 3.2, 3.6, hexToPacked('#eb6a24'));
        b.fillEllipse(8, 8.5, 2.0, 2.5, hexToPacked('#f7b538'));
        b.fillRect(7, 8, 2, 2, hexToPacked('#fff199'));
      });
      break;
    case 'crafting_table':
      canvas = makeIcon((b) => {
        b.fillRect(2, 5, 12, 4, hexToPacked('#c98e53'));
        b.fillRect(2, 5, 12, 1, hexToPacked('#e8ba7d'));
        b.fillRect(3, 9, 2, 4, hexToPacked('#7a4b2b'));
        b.fillRect(11, 9, 2, 4, hexToPacked('#7a4b2b'));
        b.fillRect(5, 9, 6, 2, hexToPacked('#99623b'));
        b.fillRect(5, 6, 6, 1, hexToPacked('#7a4b2b'));
      });
      break;
    case 'storage_chest':
      canvas = makeIcon((b) => {
        b.fillRect(2, 4, 12, 9, hexToPacked('#a86e3b'));
        b.fillRect(2, 4, 12, 3, hexToPacked('#cc9254'));
        b.fillRect(2, 7, 12, 1, hexToPacked('#4f311b'));
        b.fillRect(4, 4, 1, 9, hexToPacked('#6e4726'));
        b.fillRect(11, 4, 1, 9, hexToPacked('#6e4726'));
        b.fillRect(7, 6, 2, 3, hexToPacked('#f0c850'));
      });
      break;
    case 'bed':
      canvas = makeIcon((b) => {
        b.fillRect(2, 5, 2, 8, hexToPacked('#7d4c2c'));
        b.fillRect(12, 7, 2, 6, hexToPacked('#7d4c2c'));
        b.fillRect(4, 7, 8, 5, hexToPacked('#a82e3d'));
        b.fillRect(4, 7, 4, 3, hexToPacked('#f2ece0'));
        b.fillRect(7, 7, 5, 2, hexToPacked('#cc4152'));
        b.fillRect(4, 11, 8, 1, hexToPacked('#7d4c2c'));
      });
      break;
    case 'furnace':
      canvas = makeIcon((b) => {
        b.fillRect(3, 3, 10, 10, hexToPacked('#7e8394'));
        b.fillRect(3, 3, 10, 2, hexToPacked('#adb3c4'));
        b.fillRect(6, 2, 4, 2, hexToPacked('#666b7a'));
        b.fillRect(5, 8, 6, 5, hexToPacked('#241c1a'));
        b.fillRect(6, 9, 4, 3, hexToPacked('#f07224'));
        b.fillRect(7, 10, 2, 2, hexToPacked('#ffd15c'));
      }, '#1e212b');
      break;
    default:
      canvas = makeIcon((b) => {
        b.fillRect(4, 4, 8, 8, hexToPacked('#b8aa95'));
      });
      break;
  }

  canvasCache.set(itemId, canvas);
  return canvas;
}

export function getItemIconUrl(itemId: string): string {
  const cached = iconCache.get(itemId);
  if (cached) return cached;
  if (typeof document === 'undefined') return '';
  const url = buildItemIconCanvas(itemId).toDataURL();
  iconCache.set(itemId, url);
  return url;
}
