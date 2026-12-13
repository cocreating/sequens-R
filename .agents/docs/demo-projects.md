# Bundled demo-project library

Updated 2026-12-13. The twenty-project ambient edition keeps the existing project file names and replaces their arrangements, sounds and scene variations. The prior 84–168 BPM rhythm-archetype catalog is preserved in Git history.

Open **Workspace → Demos**. The first group is Beatless Ambient, followed by Dub Ambient and Ambient Techno. The projects range from 64 to 110 BPM and use two or three modules each. Beatless projects have no drum kit. Each of the other fourteen has one or two active drum lanes across all eight pattern slots.

## Sound and scenes

All twenty projects use the rack's shared WebAssembly Tape delay and Hall reverb, with project-specific feedback, wear, drive, channel sends and returns. Twelve racks feature Resonator across the string, wood, bell and glass models. Dial Tone Loop and Rotary Hood use Acid, whose TypeScript or WebAssembly kernel follows the browser's Workspace → Diagnostics preference. Filter Sunrise uses a hand-entered C Dorian piano phrase. Use project JSON to export that manual Piano roll.

Each module has eight seeded slots. The four scenes select slots 3, 1, 6 and 4 in the interface for **Intro**, **Groove**, **Variation** and **Peak**, respectively. Intro usually removes hits or motion. Variation changes timing, articulation or voicing, and Peak adds a small amount of activity. The project loads with the pattern slots used by Groove. Generated patterns are resolved by the normal generators. The Piano slots in Filter Sunrise store their note edits explicitly.

## Catalog

### Beatless Ambient

| Project | Tempo and key | Modules |
| --- | --- | --- |
| Selected Drift | 68 BPM, A lydian | Drone, Resonator |
| Sequencer Field | 79 BPM, D minor | Drone, Arp |
| Amen Chapel | 72 BPM, F minor | Drone, Resonator |
| Sunday Organ | 66 BPM, B♭ minor | Chords, Resonator |
| Filter Sunrise | 76 BPM, C dorian | Chords, Piano |
| Tape Haze | 64 BPM, D phrygian | Drone, Resonator |

### Dub Ambient

| Project | Tempo and key | Modules |
| --- | --- | --- |
| Dial Tone Loop | 86 BPM, B minor | Drums, Acid, Drone |
| Deep Pocket | 84 BPM, A minor | Drums, Chords, Resonator |
| Schaffel Grain | 91 BPM, D phrygian | Drums, Resonator |
| Bucharest Tick | 93 BPM, D minor | Drums, Euclid, Drone |
| Jack Ledger | 97 BPM, F minor | Drums, Resonator |
| Tech Pocket | 96 BPM, E minor | Drums, Bass, Resonator |
| Garage Slant | 100 BPM, G minor | Drums, Chords |

### Ambient Techno

| Project | Tempo and key | Modules |
| --- | --- | --- |
| Basement Ledger | 104 BPM, A minor | Drums, Drone, Resonator |
| Rotary Hood | 108 BPM, C phrygian | Drums, Acid |
| Motorik Mile | 110 BPM, D minor | Drums, Synth |
| Purpose Signal | 99 BPM, F♯ minor | Drums, Resonator |
| Chrome Cell | 102 BPM, G locrian | Drums, Resonator |
| Autobahn Coast | 94 BPM, C minor | Drums, Drone, Synth |
| Tilt Machine | 98 BPM, F♯ phrygian | Drums, Drone, Resonator |

## Regeneration and verification

- Edit `scripts/generate-demo-projects.ts` and run `npm run demos:generate`. The generator validates the schema 9 project documents before writing them through the production serializer. It uses fixed seeds and timestamps.
- `public/projects/index.json` is fetched by the Workspace picker. Vite copies the individual documents as production assets and the app fetches them on demand. Basic Electro remains available as an unlisted migration fixture.
- `tests/unit/example-project.test.ts` covers the index, import, mixes, module and drum bounds, active patterns and scene assignments. `tests/e2e/phase2.spec.ts` loads a demo from the picker and verifies local persistence.
- On 2026-12-13, two consecutive regenerations produced identical SHA-256 hashes. Four-bar Chrome renders of all 80 scenes produced audio and stayed at or below −5.82 dBTP. The two Acid Groove scenes also rendered with the WebAssembly kernel selected. The browser was isolated per project for this comparison.
- A long series of eight-bar renders in one Chrome page eventually reported Resonator unavailable. The four-bar renders in fresh browser contexts per project produced no Resonator warnings. The cause of the long-run failure is open, along with listening approval and the [physical Android checks](wasm-acceptance-sheet.md).
