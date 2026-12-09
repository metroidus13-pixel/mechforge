# MechForge

Browser 3D mech construction and combat game (TypeScript, React, Three.js, Rapier, Vite).

## Run
    npm install
    npm run dev          # http://localhost:5173
    npm run build        # type-check + production build into dist/
    npm run build:single # also writes dist/mechforge.html (one self-contained file)

## Layout
- src/data        balance data: parts, weapons, enemy archetypes + AI profiles, missions
- src/mech        types, stat calculation, procedural rigged MechModel (IK legs, pistons)
- src/weapons     weapon models, fire control, projectile/hit system
- src/game        Battle loop, Mech entity, camera, player controller, HUD store
- src/ai          AIController (perception, state machine, steering, aiming, fire control)
- src/arena       Foundry 7 industrial arena
- src/effects     pooled particles, flashes, shockwaves, decals
- src/engine      renderer/post-processing, input, synthesized audio, materials
- src/physics     Rapier wrapper (static level, mech character controllers, debris, raycasts)
- src/ui          React screens: menu, garage, HUD, battle, results
- src/save        versioned localStorage profile

## Features by phase
- Phases 1-2: combat, 5 AI archetypes, battle loop and results.
- Phase 3: garage builder with click-to-select parts on the 3D mech, shop tiers, paint, saved designs.
- Phase 4: weapon mods (3 slots), Mk I-IV upgrades, per-weapon fire groups.
- Phase 5 (src/data/progression.ts, src/data/contracts.ts, src/game/economy.ts): pilot XP and 10 ranks with a pay bonus, repair bills, salvage from kills, a bounty board of generated repeatable contracts with modifiers, selling parts at 50%, best times.
- Phase 6 (src/arena): Red Mesa Quarry desert arena, Foundry 7 night variant, 8 campaign missions, procedural menu and battle music (AudioEngine).
- Phase 7: graphics quality presets, music volume, invert Y, camera shake toggle, first-deploy controls briefing, static arena meshes merged per material (arena/merge.ts).
- Bosses (data/archetypes.ts boss_*, ai/BossController.ts): Goliath, Nightmare, Colossus with telegraphed barrage, stomp, shield and blink attacks; each drops a rare part (rare: true, not buyable).
- Campaign: 11 operations in 3 chapters with handler transmissions and debriefs (missions.ts story/debrief).
- Hangar: switch saved designs from the main menu; custom colours, emblems and unit numbers (mech/decals.ts).
