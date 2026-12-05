/**
 * Cohesive hue-shifted pixel-art color palettes for EIGHT V3 (9 biomes, frozen ice, lava, trails).
 * Sunlight direction: top-left (warm sunlit highlights, cool teal/indigo shadows).
 */

export type RGB = readonly [number, number, number];

export function hexToRgb(hex: string): RGB {
  const v = parseInt(hex.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function packRgba(r: number, g: number, b: number, a = 255): number {
  return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
}

export function hexToPacked(hex: string, a = 255): number {
  const [r, g, b] = hexToRgb(hex);
  return packRgba(r, g, b, a);
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

export function blendThreeRgb(
  normal: RGB,
  desert: RGB,
  snow: RGB,
  wn: number,
  wd: number,
  ws: number
): RGB {
  return [
    Math.round(normal[0] * wn + desert[0] * wd + snow[0] * ws),
    Math.round(normal[1] * wn + desert[1] * wd + snow[1] * ws),
    Math.round(normal[2] * wn + desert[2] * wd + snow[2] * ws),
  ];
}

export interface BiomeTerrainColors {
  light: RGB;
  mid: RGB;
  rich: RGB;
  dark: RGB;
  soil: RGB;
  soilDark: RGB;
  bank: RGB;
  accent: RGB;
  cliffLeft: RGB;
  cliffLeftDark: RGB;
  cliffRight: RGB;
  cliffRightDark: RGB;
  cliffLip: RGB;
  cliffOutline: RGB;
}

export interface BiomeWaterColors {
  shallow: RGB;
  medium: RGB;
  deep: RGB;
  caustic: RGB;
  causticDeep: RGB;
  foam: RGB;
}

export const TERRAIN_PALETTE = {
  // 0: Forest
  normal: {
    light: hexToRgb('#84dc62'),
    mid: hexToRgb('#67c74f'),
    rich: hexToRgb('#54b445'),
    dark: hexToRgb('#439d3d'),
    soil: hexToRgb('#9e724d'),
    soilDark: hexToRgb('#805737'),
    bank: hexToRgb('#c8aa74'),
    accent: hexToRgb('#a8c456'),
    cliffLeft: hexToRgb('#8d5b3e'),
    cliffLeftDark: hexToRgb('#73462d'),
    cliffRight: hexToRgb('#653d29'),
    cliffRightDark: hexToRgb('#4d2c1c'),
    cliffLip: hexToRgb('#3d8b37'),
    cliffOutline: hexToRgb('#2c1911'),
  },
  // 1: Desert
  desert: {
    light: hexToRgb('#f5e0a2'),
    mid: hexToRgb('#e8c97d'),
    rich: hexToRgb('#d7b261'),
    dark: hexToRgb('#be9548'),
    soil: hexToRgb('#a77d42'),
    soilDark: hexToRgb('#8b6434'),
    bank: hexToRgb('#b9904c'),
    accent: hexToRgb('#faebb8'),
    cliffLeft: hexToRgb('#c69653'),
    cliffLeftDark: hexToRgb('#aa7b3f'),
    cliffRight: hexToRgb('#946834'),
    cliffRightDark: hexToRgb('#744e25'),
    cliffLip: hexToRgb('#cca155'),
    cliffOutline: hexToRgb('#462d16'),
  },
  // 2: Snowy Mountains
  snow: {
    light: hexToRgb('#f5fafe'),
    mid: hexToRgb('#e5f0f9'),
    rich: hexToRgb('#d0e2f2'),
    dark: hexToRgb('#b2cce4'),
    soil: hexToRgb('#828ea1'),
    soilDark: hexToRgb('#636f82'),
    bank: hexToRgb('#98b4cf'),
    accent: hexToRgb('#ffffff'),
    cliffLeft: hexToRgb('#7e8da3'),
    cliffLeftDark: hexToRgb('#647287'),
    cliffRight: hexToRgb('#546175'),
    cliffRightDark: hexToRgb('#3e4959'),
    cliffLip: hexToRgb('#bfd6ea'),
    cliffOutline: hexToRgb('#273140'),
  },
  // 3: Meadow (bright sunny lime-clover grass)
  meadow: {
    light: hexToRgb('#9be86b'),
    mid: hexToRgb('#7fd656'),
    rich: hexToRgb('#68be47'),
    dark: hexToRgb('#54a33c'),
    soil: hexToRgb('#a67953'),
    soilDark: hexToRgb('#875d3b'),
    bank: hexToRgb('#d1b379'),
    accent: hexToRgb('#c4ed6b'),
    cliffLeft: hexToRgb('#946342'),
    cliffLeftDark: hexToRgb('#784c31'),
    cliffRight: hexToRgb('#6b422a'),
    cliffRightDark: hexToRgb('#52301d'),
    cliffLip: hexToRgb('#58ad40'),
    cliffOutline: hexToRgb('#2e1a12'),
  },
  // 4: Fruit Grove (warm orchard spring-emerald turf)
  fruit_grove: {
    light: hexToRgb('#8de268'),
    mid: hexToRgb('#71cd54'),
    rich: hexToRgb('#5bb849'),
    dark: hexToRgb('#489e3f'),
    soil: hexToRgb('#9c6e49'),
    soilDark: hexToRgb('#7a5132'),
    bank: hexToRgb('#ccae72'),
    accent: hexToRgb('#b8db63'),
    cliffLeft: hexToRgb('#8c5b3b'),
    cliffLeftDark: hexToRgb('#70442a'),
    cliffRight: hexToRgb('#613a25'),
    cliffRightDark: hexToRgb('#4a2a19'),
    cliffLip: hexToRgb('#4aa33e'),
    cliffOutline: hexToRgb('#2a1810'),
  },
  // 5: Jungle (deep vibrant tropical emerald moss)
  jungle: {
    light: hexToRgb('#59bf58'),
    mid: hexToRgb('#3fa148'),
    rich: hexToRgb('#2d8740'),
    dark: hexToRgb('#216e38'),
    soil: hexToRgb('#6b482e'),
    soilDark: hexToRgb('#4f321e'),
    bank: hexToRgb('#87744c'),
    accent: hexToRgb('#73d466'),
    cliffLeft: hexToRgb('#69452e'),
    cliffLeftDark: hexToRgb('#4f311f'),
    cliffRight: hexToRgb('#472d1e'),
    cliffRightDark: hexToRgb('#331f14'),
    cliffLip: hexToRgb('#247539'),
    cliffOutline: hexToRgb('#1a120d'),
  },
  // 6: Swamp (olive peat, muddy turf, damp moss)
  swamp: {
    light: hexToRgb('#6d8c52'),
    mid: hexToRgb('#597545'),
    rich: hexToRgb('#49613a'),
    dark: hexToRgb('#3b4f30'),
    soil: hexToRgb('#594a36'),
    soilDark: hexToRgb('#423526'),
    bank: hexToRgb('#6b5a42'),
    accent: hexToRgb('#829c5a'),
    cliffLeft: hexToRgb('#5c4b39'),
    cliffLeftDark: hexToRgb('#453729'),
    cliffRight: hexToRgb('#3e3226'),
    cliffRightDark: hexToRgb('#2e241b'),
    cliffLip: hexToRgb('#475e38'),
    cliffOutline: hexToRgb('#1c1712'),
  },
  // 7: Rocky Highlands (granite slab & cool highland lichen turf)
  rocky_highlands: {
    light: hexToRgb('#a6a49d'),
    mid: hexToRgb('#8c8a84'),
    rich: hexToRgb('#73726e'),
    dark: hexToRgb('#5c5b59'),
    soil: hexToRgb('#706b63'),
    soilDark: hexToRgb('#54504a'),
    bank: hexToRgb('#827d73'),
    accent: hexToRgb('#7d8f61'),
    cliffLeft: hexToRgb('#7d7b78'),
    cliffLeftDark: hexToRgb('#636160'),
    cliffRight: hexToRgb('#545354'),
    cliffRightDark: hexToRgb('#3d3d40'),
    cliffLip: hexToRgb('#94928c'),
    cliffOutline: hexToRgb('#242429'),
  },
  // 8: Volcanic (charred basalt & dark warm ash)
  volcanic: {
    light: hexToRgb('#695854'),
    mid: hexToRgb('#524442'),
    rich: hexToRgb('#403433'),
    dark: hexToRgb('#302626'),
    soil: hexToRgb('#3b2f2e'),
    soilDark: hexToRgb('#291f1f'),
    bank: hexToRgb('#473532'),
    accent: hexToRgb('#874636'),
    cliffLeft: hexToRgb('#4d3e3d'),
    cliffLeftDark: hexToRgb('#382b2b'),
    cliffRight: hexToRgb('#302526'),
    cliffRightDark: hexToRgb('#211819'),
    cliffLip: hexToRgb('#5e4946'),
    cliffOutline: hexToRgb('#171011'),
  },
} as const;

export const BIOME_TERRAIN_LIST: readonly BiomeTerrainColors[] = [
  TERRAIN_PALETTE.normal,
  TERRAIN_PALETTE.desert,
  TERRAIN_PALETTE.snow,
  TERRAIN_PALETTE.meadow,
  TERRAIN_PALETTE.fruit_grove,
  TERRAIN_PALETTE.jungle,
  TERRAIN_PALETTE.swamp,
  TERRAIN_PALETTE.rocky_highlands,
  TERRAIN_PALETTE.volcanic,
];

export const WATER_PALETTE = {
  normal: {
    shallow: hexToRgb('#5ccbe6'),
    medium: hexToRgb('#359ed0'),
    deep: hexToRgb('#1f6fa8'),
    caustic: hexToRgb('#9be7f7'),
    causticDeep: hexToRgb('#2d89bf'),
    foam: hexToRgb('#d8f6fc'),
  },
  desert: {
    shallow: hexToRgb('#61dbc9'),
    medium: hexToRgb('#33b0a6'),
    deep: hexToRgb('#1d7b7e'),
    caustic: hexToRgb('#a6f2e5'),
    causticDeep: hexToRgb('#299691'),
    foam: hexToRgb('#e3f9f2'),
  },
  snow: {
    shallow: hexToRgb('#8bc7e3'),
    medium: hexToRgb('#528db8'),
    deep: hexToRgb('#2e5c87'),
    caustic: hexToRgb('#c8e8f7'),
    causticDeep: hexToRgb('#437aa6'),
    foam: hexToRgb('#eef7fc'),
  },
  jungle: {
    shallow: hexToRgb('#4cccb5'),
    medium: hexToRgb('#299c8c'),
    deep: hexToRgb('#196c6b'),
    caustic: hexToRgb('#91ede0'),
    causticDeep: hexToRgb('#24877d'),
    foam: hexToRgb('#d5f7f0'),
  },
  swamp: {
    shallow: hexToRgb('#5e856c'),
    medium: hexToRgb('#436351'),
    deep: hexToRgb('#2b4539'),
    caustic: hexToRgb('#89ad8f'),
    causticDeep: hexToRgb('#375444'),
    foam: hexToRgb('#b6ccb3'),
  },
} as const;

export const BIOME_WATER_LIST: readonly BiomeWaterColors[] = [
  WATER_PALETTE.normal, // Forest
  WATER_PALETTE.desert, // Desert
  WATER_PALETTE.snow, // SnowyMountains
  WATER_PALETTE.normal, // Meadow
  WATER_PALETTE.normal, // FruitGrove
  WATER_PALETTE.jungle, // Jungle
  WATER_PALETTE.swamp, // Swamp
  WATER_PALETTE.snow, // RockyHighlands
  WATER_PALETTE.swamp, // Volcanic
];

export const SPECIAL_SURFACE_PALETTE = {
  ice: {
    light: hexToRgb('#d9f1fc'),
    mid: hexToRgb('#aedbf0'),
    deep: hexToRgb('#82badb'),
    crack: hexToRgb('#679ec2'),
    gleam: hexToRgb('#ffffff'),
  },
  lava: {
    crust: hexToRgb('#382320'),
    red: hexToRgb('#c73618'),
    orange: hexToRgb('#f06d1d'),
    gold: hexToRgb('#ffbe3b'),
    core: hexToRgb('#fff08c'),
  },
  path: {
    light: hexToRgb('#cfb080'),
    mid: hexToRgb('#b89463'),
    dark: hexToRgb('#9c774b'),
    pebble: hexToRgb('#85643e'),
  },
  trail: {
    light: hexToRgb('#b3aa9c'),
    mid: hexToRgb('#948b7e'),
    dark: hexToRgb('#787066'),
    stone: hexToRgb('#5e5750'),
  },
} as const;

export interface TreePalette {
  outline: string;
  barkOutline: string;
  barkDark: string;
  barkMid: string;
  barkLight: string;
  leafDeep: string;
  leafDark: string;
  leafMid: string;
  leafLight: string;
  leafHighlight: string;
  hasLeaves: boolean;
  sparseLeaves: boolean;
  hasSnowCap: boolean;
  hasFrostSpecks: boolean;
}

export const TREE_PALETTES: Record<string, TreePalette> = {
  normal_green: {
    outline: '#163329',
    barkOutline: '#2a170f',
    barkDark: '#522f1d',
    barkMid: '#7d4c30',
    barkLight: '#a66d46',
    leafDeep: '#215438',
    leafDark: '#2f7a44',
    leafMid: '#4eb04c',
    leafLight: '#7cd858',
    leafHighlight: '#b0f077',
    hasLeaves: true,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
  normal_deep: {
    outline: '#122926',
    barkOutline: '#26150e',
    barkDark: '#4a2a1a',
    barkMid: '#6e4229',
    barkLight: '#945f3c',
    leafDeep: '#1a4238',
    leafDark: '#256147',
    leafMid: '#398c50',
    leafLight: '#5eb85b',
    leafHighlight: '#8edf72',
    hasLeaves: true,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
  oak: {
    outline: '#132b1c',
    barkOutline: '#24140d',
    barkDark: '#422618',
    barkMid: '#633c26',
    barkLight: '#875739',
    leafDeep: '#1a4528',
    leafDark: '#266634',
    leafMid: '#3b8f3f',
    leafLight: '#63bf50',
    leafHighlight: '#96e36b',
    hasLeaves: true,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
  birch: {
    outline: '#21331a',
    barkOutline: '#2b2e36',
    barkDark: '#888e99',
    barkMid: '#cfd4dc',
    barkLight: '#f2f5f7',
    leafDeep: '#375e20',
    leafDark: '#528c2c',
    leafMid: '#79bd3c',
    leafLight: '#afe055',
    leafHighlight: '#dcf582',
    hasLeaves: true,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
  pine: {
    outline: '#0d2421',
    barkOutline: '#21120c',
    barkDark: '#402216',
    barkMid: '#613824',
    barkLight: '#824f34',
    leafDeep: '#112e2a',
    leafDark: '#19473c',
    leafMid: '#24694f',
    leafLight: '#3a8f64',
    leafHighlight: '#5eb87e',
    hasLeaves: true,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
  pine_snow: {
    outline: '#142936',
    barkOutline: '#211411',
    barkDark: '#40261e',
    barkMid: '#5e3b2e',
    barkLight: '#7d5242',
    leafDeep: '#123036',
    leafDark: '#1b4b4c',
    leafMid: '#286d63',
    leafLight: '#42917f',
    leafHighlight: '#6bb89e',
    hasLeaves: true,
    sparseLeaves: false,
    hasSnowCap: true,
    hasFrostSpecks: false,
  },
  autumn_orange: {
    outline: '#361614',
    barkOutline: '#291711',
    barkDark: '#502e1f',
    barkMid: '#784932',
    barkLight: '#9e6848',
    leafDeep: '#6c251d',
    leafDark: '#9e3a21',
    leafMid: '#d26227',
    leafLight: '#ee9235',
    leafHighlight: '#f9c75e',
    hasLeaves: true,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
  autumn_yellow: {
    outline: '#362312',
    barkOutline: '#291911',
    barkDark: '#543522',
    barkMid: '#7e5436',
    barkLight: '#a6754e',
    leafDeep: '#694b19',
    leafDark: '#997520',
    leafMid: '#cba72d',
    leafLight: '#ebd047',
    leafHighlight: '#f9ec82',
    hasLeaves: true,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
  desert_dry: {
    outline: '#382518',
    barkOutline: '#382518',
    barkDark: '#6b4d35',
    barkMid: '#967150',
    barkLight: '#bd9772',
    leafDeep: '#5b5e36',
    leafDark: '#727844',
    leafMid: '#8e9656',
    leafLight: '#abb36c',
    leafHighlight: '#c6cc84',
    hasLeaves: false,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
  desert_sparse: {
    outline: '#2b2d1d',
    barkOutline: '#382518',
    barkDark: '#694a33',
    barkMid: '#916c4c',
    barkLight: '#b8916b',
    leafDeep: '#484f2c',
    leafDark: '#65703b',
    leafMid: '#88944f',
    leafLight: '#adb869',
    leafHighlight: '#cdd688',
    hasLeaves: true,
    sparseLeaves: true,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
  snow_frosted: {
    outline: '#1e3345',
    barkOutline: '#221c1d',
    barkDark: '#473a36',
    barkMid: '#68564f',
    barkLight: '#8c776e',
    leafDeep: '#1f444a',
    leafDark: '#2f6266',
    leafMid: '#468282',
    leafLight: '#6ca3a0',
    leafHighlight: '#9bc4c0',
    hasLeaves: true,
    sparseLeaves: false,
    hasSnowCap: true,
    hasFrostSpecks: false,
  },
  winter_bare: {
    outline: '#202633',
    barkOutline: '#202633',
    barkDark: '#403c42',
    barkMid: '#615b61',
    barkLight: '#857e85',
    leafDeep: '#8aa7c2',
    leafDark: '#adc6de',
    leafMid: '#d1e3f2',
    leafLight: '#e8f3fb',
    leafHighlight: '#f7fbff',
    hasLeaves: false,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: true,
  },
  jungle_canopy: {
    outline: '#0d261a',
    barkOutline: '#24140d',
    barkDark: '#3d2417',
    barkMid: '#5c3823',
    barkLight: '#7d4f32',
    leafDeep: '#124028',
    leafDark: '#1c6335',
    leafMid: '#2e8f42',
    leafLight: '#52bd54',
    leafHighlight: '#8be86d',
    hasLeaves: true,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
  swamp_willow: {
    outline: '#192418',
    barkOutline: '#241d15',
    barkDark: '#3d3427',
    barkMid: '#594c39',
    barkLight: '#78684f',
    leafDeep: '#2c3d22',
    leafDark: '#41572e',
    leafMid: '#5a753c',
    leafLight: '#79944e',
    leafHighlight: '#9eb567',
    hasLeaves: true,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
  volcanic_scorched: {
    outline: '#141010',
    barkOutline: '#141010',
    barkDark: '#261e1e',
    barkMid: '#3b3030',
    barkLight: '#544544',
    leafDeep: '#332b2b',
    leafDark: '#473c3c',
    leafMid: '#5c4e4e',
    leafLight: '#756564',
    leafHighlight: '#917f7d',
    hasLeaves: false,
    sparseLeaves: false,
    hasSnowCap: false,
    hasFrostSpecks: false,
  },
};

export const SNOW_CAP_COLORS = {
  outline: '#2d455e',
  shadow: '#9ab7d4',
  mid: '#cfe2f2',
  light: '#eaf4fc',
  highlight: '#ffffff',
} as const;
