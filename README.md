# DEAD ORBIT

A 3D minimalist sci-fi platformer built from [`dead_orbit_game_design_document.md`](./dead_orbit_game_design_document.md).

Research station *Aegis-9* is falling out of orbit. Play as **UNIT-04**, carrying the last intact **Fusion Core** across 3 collapsing sectors to launch the Escape Pod before atmospheric burn-up.

## Sectors
1. **Cargo Deck** — Static gaps, stacked crates, checkpoints, and MIRA radio logs.
2. **Reactor Bridge** — Collapsing floor plates (0.6s shake, drop, 4.0s reset), timed steam hazards, and a Power Relay Switch that opens the locked airlock door.
3. **Airlock Spine** — Open space backdrop, moving platforms, crumbling sprint path, **90-second hard countdown timer**, and the Escape Pod launch finale.

## Controls
- **Desktop:** `WASD` or `Arrow Keys` to move, `Space` to jump (with `0.1s` coyote time), `Esc` to pause.
- **Mobile / Touch:** On-screen virtual joystick (left) and Jump button (right).

## Development
```bash
npm install
npm run dev
npm run build
```

## Notes
- Original GDD targets Unity 6 LTS (URP) for WebGL & Android. This repository implements the complete playable 3D WebGL game using **Three.js + TypeScript + Vite** with procedural Web Audio SFX/ambient hum and `localStorage` best-time persistence.
