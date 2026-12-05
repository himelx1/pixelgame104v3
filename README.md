# EIGHT — V2: The Living Survival Update

Isometric pixel-art survival and exploration game built with **Phaser 3**, **React 19**, **TypeScript**, and **Tailwind CSS v4**. All terrain tiles, sprites, 64 directional character animations, item icons, and Web Audio sound/ambient layers are generated procedurally with zero external asset files required.

## Core Features (V1 Preserved + V2 Living Survival)

- **Deterministic 512 × 512 World**: Seed-based domain-warped Simplex/FBM terrain, `32 × 32` chunk streaming (`256` chunks), true `2:1` isometric projection (`64 × 32` px tiles, nearest-neighbor `2×` pixel density), smooth Bayer-dithered Forest, Desert, and Snow biomes, and connected Priority-Flood + D8 rivers, lakes, and ponds.
- **Expanded Character & Movement**: Preserved crimson-cloaked explorer with 16 animation states × 4 directions (`idle`, `walk`, `run`, `jump`, `land`, `swim`, `enter_water`, `exit_water`, `chop`, `mine`, `gather`, `eat`, `drink`, `craft`, `interact`, `sleep`), biome-dependent speeds, shallow wading, deep-water swimming, and pooled ground footprints/splashes/particles.
- **Day/Night Cycle & Lighting**: FPS-independent **5 real minutes = 24 game hours** (`1 game hour = 12.5 real sec`), conventional 12-hour `AM/PM` clock, 8 smooth lighting phases, readable nights, and warm radial cutouts around lit campfires and furnaces.
- **Bed Sleeping Schedule**: Place a Survival Bed to sleep strictly between **8:00 PM and 5:59 AM**. Advances smoothly to `6:00 AM`, applies partial balanced recovery (`+50` stamina, `+18` health, `-10` food, `-12` water, thermal comfort shift), regrows elapsed world nodes, and saves immediately.
- **Five Survival Bars**: Health, Hunger, Thirst, Temperature (`0..100`, `50` mild comfort), and Stamina with exact thresholds:
  - `> 50%` stamina: permits strenuous actions (chopping, mining, entering deep water).
  - `<= 50%` stamina: blocks starting strenuous actions.
  - `< 20%` stamina: disables running.
  - `0%` stamina: blocks strenuous actions (emergency slow paddle prevents getting trapped if already swimming).
- **Inventory, Equipment & 16-Slot Chests**: `24`-slot bag (max stack `64`, overflow drops safely to ground), `Main Hand` / `Off Hand` equipment, desktop drag-and-drop and mobile tap-move/merge/swap/split, plus placeable **Storage Chests** (`16` independent slots × `64` = `1,024` items each).
- **Gathering, Cooking & Workstations**: Hand foraging (apples, berries, carrots, potatoes, mushrooms, branches, loose stones, plant fiber, wild herbs, dry desert sand), axe woodcutting (persistent non-blocking stumps), pickaxe rock & coal mining, natural game-clock food regeneration, fresh-water drinking & waterskin refilling, and 5 placeable workstations (**Campfire**, **Crafting Table**, **Storage Chest**, **Survival Bed**, **Stone Furnace**).
- **Procedural Web Audio**: Autoplay-safe unlock, voice cap, persisted Master / SFX / Ambient / Mute controls, surface footsteps, tool/action foley, and biome/time/water/fire/furnace ambient crossfades.
- **Versioned Persistence**: IndexedDB `eight-world-db` (`schemaVersion: 2`) with automatic V1 save migration, backup-slot fallback, localStorage mirror, auto-save (`20s`), mutation save, manual save, and `visibilitychange`/`pagehide` flush.

## Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Move | `WASD` / Arrow Keys | Bottom-left virtual joystick |
| Run (`>= 20%` stamina) | Hold `Shift` | `Run` toggle button |
| Jump | `Space` | `Jump` button |
| Interact / Gather / Open | `E` or click nearby target | Contextual `Act` button or tap target |
| Fill Empty Waterskin | `F` near river/lake/pond | `Fill Flask` button near water |
| Inventory / Crafting / Pause | `I` / `C` / `P` or `Esc` | Top-right pixel buttons |
| Camera Zoom | Mouse wheel or `+` / `-` | Two-finger pinch or `+` / `-` buttons |

## Launch & Scripts

```bash
npm install
npm run dev      # Start dev server on port 3000
npm run lint     # TypeScript typecheck (tsc --noEmit)
npm run build    # Production Vite build
```
