# Rubik's Cube Solver — make.fun bounty

[![make.fun](https://make.fun/badge/bounty/rubiks-cube-solver-01-run-20261206)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node 22](https://img.shields.io/badge/Node-22-green.svg)](https://nodejs.org/)

A 3x3x3 Rubik's Cube solver for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206): one program answers 10 scrambled cubes, each with as short a move string as it can find in the half-turn metric.

## How it works

Kociemba's two-phase algorithm, implemented from scratch in `main.ts` (no dependencies, no network, no clock reads — the search budget is counted in nodes, so two runs write byte-identical answers):

- **Cube model:** corner/edge cubies (`cp/co/ep/eo`) parsed from the 54-letter Kociemba facelet string.
- **Phase 1** reaches the subgroup `G1 = <U, D, R2, L2, F2, B2>` (twist, flip and slice coordinates all zero), guided by three pruning tables built at runtime by BFS: flip×slice, twist×slice, and twist×flip (4,478,976 entries — the one that separates 21-move from 20-move solutions).
- **Phase 2** solves inside G1 (corner-perm, edge-perm and slice-perm coordinates, two more pruning tables), with IDA* over the total length: find any solution at 22 moves, then keep trying one move shorter until the node budget (15M nodes per cube) runs out or no shorter solution exists.
- **Deterministic:** fixed move order, no wall-clock decisions, node-count budgets only.

## Run

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `<input>/<id>/cube.txt` for each instance and writes `<output>/<id>/solution.txt` (`"MOVE MOVE …\n"`).

## Results (practice set, grade-local)

Mean ~20 moves over random 16–18-move scrambles; grade-local score on the kit practice set is reported in the submission. The house baseline (make.fun's own two-phase 1.0.0) scores 585,405 on the same set.
