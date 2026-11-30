# rubiks-cube-solver-01 — c1-alt-only

A solver for make.fun's `rubiks-cube-solver-01-run-20261129` ($175, 50 paid
places): one program answers a set of 10 scrambled 3×3×3 cubes with a move
string each, as short as possible in the half-turn metric.

## Run

```sh
node main.ts
```

Reads `/input/<id>/cube.txt` (or `$MAKEFUN_INPUT_DIR`), writes
`/output/<id>/solution.txt` (or `$MAKEFUN_OUTPUT_DIR`). Node 22+, no
dependencies, no network. One run over a 10-cube set takes about 53 s of
CPU time (57.8 s wall on this host) of the 60 s wall budget (1 CPU,
512 MB). The margin is thin: a slower machine risks exceeding the limit.

## Method

Kociemba's two-phase algorithm (the kit's MIT-licensed baseline,
`twophase.mjs` / `cube.mjs`, derived from cubejs 1.3.2 — see `LICENSE` and
`NOTICE`), driven harder than the house baseline, which stops at its first
solution of at most 22 moves. Per cube:

1. **Fallback** — a loop of `[maxLength, nodes]` budgets `[[22, 4M],
   [30, 12M]]`, so every cube always has a valid answer and a completed
   fallback is never discarded.
2. **Multi-axis** — the same cube is searched under three proper rotations
   of the phase-2 axis (identity, `[y,z,x]`, `[z,x,y]`), each forward and
   inverse. Axis 0 gets 30M nodes at maxLength 20; the other axes get 6M
   nodes at maxLength 21. Searching a rotated cube (and its inverse) is a
   different search tree and finds shorter solutions the plain forward
   search misses.
3. **Keep the shortest** — every candidate is replayed and verified
   (`cube.clone().apply(candidate).isSolved()`); the shortest verified
   solution is kept. All budgets are in search nodes, never wall-clock
   time, so two runs write identical bytes.
4. **Third pruning table, alt axes only** — the kit's `dist1` takes the max
   of two phase-1 pruning tables (sliceFlip, sliceTwist); this build adds
   Kociemba's third table, twistFlip (twist × flip, 2187 × 2048, built once
   by BFS in `initTables()`), but consults it only in the alt-axis calls.
   Consulting it everywhere costs ~1.5× per node and takes the set to
   67–74 s, over the 60 s limit; the only measured gain (i007 20 → 19)
   came from an alt-axis call, and the base-axis results are unchanged
   by it.

## Local results (practice set, kit scorer)

| instance | L (scramble) | par | solution | points |
|----------|-----|-----|----------|--------|
| i001 | 16 | 14 | 16 | 813 |
| i002 | 17 | 15 | 17 | 823 |
| i003 | 16 | 14 | 18 | 684 |
| i004 | 16 | 14 | 20 | 592 |
| i005 | 18 | 16 | 17 | 909 |
| i006 | 16 | 14 | 19 | 634 |
| i007 | 16 | 14 | 19 | 634 |
| i008 | 17 | 15 | 19 | 699 |
| i009 | 18 | 16 | 20 | 712 |
| i010 | 17 | 15 | 17 | 823 |

Score **732,209** (10/10 solved, mean 732.2/1,000 per cube), against
base30-gptfixes' 727,974, v2's 721,246, v1's 689,828 and the house
baseline's 564,967 on the same set. Every solution is verified by
replaying the moves; determinism verified by running twice and diffing
the output (identical).

## Layout

- `main.ts` — the entry point (plain JavaScript in a `.ts` file; Node
  strips types natively).
- `cube.mjs`, `twophase.mjs` — the kit baseline's cube model and two-phase
  search; `twophase.mjs` adds the twistFlip pruning table (see above).
- `.makefun/owner.json` — the entry's wallet address (public only).
