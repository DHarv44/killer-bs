# Killer B's

A phone-first browser rally team manager set in the Group B era, 1982–1986. You run the team: hire drivers and staff, buy or build cars, develop and homologate them, sign sponsors, spy on rivals. On the stage, you watch. Every car in the spotlight is driven by an AI on full vehicle physics, through stages full of crowds that scatter as the cars arrive.

Fictional teams, manufacturers, people and rallies; the history is inspiration only.

## Run it

```sh
npm install
npm run dev        # local dev server
npm test           # headless tests (physics, stages, sim, career, ragdolls)
npm run typecheck
npm run build      # static build in dist/
SINGLE_FILE=1 npx vite build   # one self-contained HTML file in dist-single/
```

## How it fits together

- `src/physics` — rigid body, raycast suspension, tire model (slip angle and slip ratio, friction circle, load sensitivity), drivetrain. Fixed 60 Hz with 4 substeps.
- `src/stage` — seeded stage generation: road layout with hairpins and switchbacks, width and roughness, jumps, terrain, trees and rocks, the racing line, crowds. A `StageSpec` gives each stage its rally's character (surface, roughness, abrasion, jumps, crowd).
- `src/sim` — the AI driver, stage runs (headless, deterministic, recorded at 20 Hz), crowd checks with real momentum exchange on hits, and the web worker that runs a stage in the background.
- `src/watch` — playback of recordings on one broadcast clock, the TV director, live timing, incident replays and ragdolls.
- `src/render` — three.js scene, cars, crowds, dust, cameras, the garage.
- `src/career` — the career model: world and calendar, people, cars and parts, rally fields, stage resolution (physics cars plus a calibrated time model for the rest of the field), service, injuries, money, sponsors, development, homologation, espionage, seasons and the 1986 ending.
- `src/ui` — career screens (works in portrait and landscape).
- `src/app` — the watch session and quick-stage mode; `src/main.ts` wires it together.

Saves are a single JSON career in local storage.
