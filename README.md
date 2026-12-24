# M1 × Epson T3 — inspect-and-sort station with a SCARA robot

[![CI](https://github.com/sergiudanstan/m1-epson-t3/actions/workflows/ci.yml/badge.svg)](https://github.com/sergiudanstan/m1-epson-t3/actions/workflows/ci.yml)
[![CodeQL](https://github.com/sergiudanstan/m1-epson-t3/actions/workflows/codeql.yml/badge.svg)](https://github.com/sergiudanstan/m1-epson-t3/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/sergiudanstan/m1-epson-t3/badge)](https://scorecard.dev/viewer/?uri=github.com/sergiudanstan/m1-epson-t3)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)


Interactive browser demo of the FabKit M1 inspect-and-sort station in which the two pneumatic axes are
replaced by an **Epson T3-401S** SCARA robot. Same idea as the FabKit M1 student demo: replay a simulated
cycle with the air, the signals and the PLC / robot I/O, step through it, click any part, try the fault runs.

**[Launch the inspect-and-sort demo](https://sergiudanstan.github.io/m1-epson-t3/)** · [Releases](https://github.com/sergiudanstan/m1-epson-t3/releases)

> Educational browser simulation. The virtual signals, wiring examples, interlocks and robot program are not certified electrical or pneumatic drawings, deployable machine-control code or physical safety validation.

## Process workflow

```mermaid
flowchart LR
  A[Part feed and nest] --> B[Modeled smart-camera inspection]
  B --> C[Simulated SCARA transfer]
  C --> D[Good part chute]
  C --> E[Reject sorting]
```

Explore the simulated sequence, compare the pneumatic and robot variants, and inspect fault-run behavior.

## Quick start

Locally: open `Open demo.command` (macOS), or run `python3 -m http.server 8795 --bind 127.0.0.1` in this folder and
visit http://127.0.0.1:8795/. Tests: `npm ci --ignore-scripts && npm test && npm run test:smoke` (see CONTRIBUTING.md).

## What changed against the pneumatic M1

| M1 (pneumatic) | T3 variant |
|---|---|
| X axis -MM1 (ISO 15552 Ø32×200) + Z axis -MM2 (guided Ø20×75), rail, energy chain, -BG1..-BG4, valves -QM1/-QM2 | Epson T3-401S (-MR1) on a 145 mm riser in front of the line; controller integrated in the base |
| Orienting turntable -MM4, valve -QM5, sensors -BG9/-BG10 | J4 turns OK parts 90° on the way to the chute (`Jump P_land :U(90)`); fixed nest pad |
| Gripper valve -QM3 switched by the PLC, sensors to PLC DI4/DI5 | -QM3 switched by robot Out 8 / Out 9; -BG5/-BG6 to robot In 8 / In 9 through the T3 user wiring; T06/T07 through the T3 internal air lines |
| Beam with valve manifold and camera bracket | manifold on the cabinet top (stations 3–5 blanked), camera on a post behind the nest, stack light on the left post |
| — | 7 discrete PLC ↔ robot signals: R_RUN, R_PICK, R_ORIENT90 → robot; READY, NEST_CLEAR, DONE, ERROR → PLC |

Kept: gravity lane and nest, smart camera -BF1, chute with trapdoor gate -MM5/-QM4 (fail-safe: only a
positive OK opens it), totes, FRL, soft-start/dump valve -QM6, cabinet, E-stop, buttons, stack light.

Simulated cycle time 2.18 s (M1 with pneumatic axes: 4.756 s). Robot motion uses illustrative
trapezoidal profiles at "Speed 60 / Accel 60", not Epson's own motion planner.

## Runs

Normal (GOOD 4 / REJECT 2) · swapped tubes T06/T07 (robot error 8002, PLC holds in S1) · unplugged T06
(error 8001 in S9) · misloaded part (GOOD 3 / REJECT 3) · E-stop during the transfer (manifold dump, the
double-acting gripper drops the part).

## Files

- `js/sim.js` — deterministic simulator: PLC sequence, robot program (SPEL+ semantics), valves, gripper, gate, camera, parts.
- `js/kin.js`, `js/layout.js` — T3 kinematics, profiles, station layout and taught points.
- `js/clearance.js` — coarse clearance check of the robot links and tool against the station.
- `js/iso.js` — live ISO 1219 diagram and P&ID overview. `js/app.js` — 3D scene and UI. `js/data.js` — I/O, steps, program, runs, quiz.
- `tools/strip_station.mjs` — builds `assets/station.glb` from `FabKit_M1_machine.glb` (removes the axes, moves the manifold, camera, stack light, gripper).
- `tests/run.mjs` — `node tests/run.mjs` (29 checks: kinematics, joint limits, clearance ≥ 10 mm, fail-safe sorting, fault runs);
  `node tests/run.mjs --perturb` removes the gate interlock and must fail.

## Credits and limits

Station model and component data: [FabKit M1 pick-and-place](https://fabkit.dev/use-cases/m1-pick-and-place),
CC BY 4.0, modified as listed above. Robot model: Epson T3-401S CAD, Seiko Epson retains all rights.
Three.js (MIT). Code: MIT (`LICENSE`); third-party files: `THIRD_PARTY_NOTICES.md`. This is a teaching model, not a validated machine design: clearances, cycle time, the
gripper hold on air loss and the safety concept need checking on real equipment and in Epson RC+.
