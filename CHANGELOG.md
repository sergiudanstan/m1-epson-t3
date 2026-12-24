# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.1] - 2026-12-24

### Changed
- Added CI and license badges, process flow and simulation limitations to the README.
- Updated Playwright Core to 1.66.0.
- Station model, robot paths, electrical and pneumatic examples and simulated control logic unchanged.

### Changed
- The credits footer is gone; a small "Credits" link in the header points to the model sources and licences.
- The P&ID button reads "P&ID diagram" and explains the abbreviation (piping and instrumentation diagram).

## [0.1.0] - 2026-12-05

First release: the FabKit M1 inspect-and-sort station with an Epson T3-401S SCARA robot in place of the pneumatic X/Z axes and the orienting turntable. Published at https://sergiudanstan.github.io/m1-epson-t3/.

### Added
- Deterministic simulator of the PLC sequence, the robot program (SPEL+ semantics), valves, gripper, gate, camera and parts; five runs (normal, swapped tubes, unplugged tube, misloaded part, E-stop during the transfer).
- 3D replay with air and electrical views, live ISO 1219 diagram, P&ID overview, PLC and robot I/O, program listing, sequence table, quiz and run log.
- `tools/strip_station.mjs`, which builds the station model from the FabKit M1 model.
- Checks for kinematics, joint limits, clearance, fail-safe sorting and the fault runs, a `--perturb` run that must fail, and a headless page smoke test; CI, CodeQL, OpenSSF Scorecard, a tag-triggered release with build provenance and Dependabot.

[Unreleased]: https://github.com/sergiudanstan/m1-epson-t3/compare/v0.1.1...HEAD
[0.1.0]: https://github.com/sergiudanstan/m1-epson-t3/releases/tag/v0.1.0

[0.1.1]: https://github.com/sergiudanstan/m1-epson-t3/compare/v0.1.0...v0.1.1
