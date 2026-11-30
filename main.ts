// rubiks-cube-solver-01 v1: a Kociemba two-phase solver that beats the house
// baseline (first solution of at most 22 moves) by searching longer, in both
// directions, on fixed node budgets.
//
// How it works, per cube:
//   1. Fallback: the baseline's own first solution of at most 22 moves, so
//      every cube always has a valid answer.
//   2. Forward: the same two-phase search for a solution of at most 20 moves,
//      20M search nodes.
//   3. Inverse: solve the inverse cube with the same budget; inverting that
//      solution solves the original. The inverse cube's search tree is a
//      different tree, and on the practice set it finds shorter solutions
//      the forward search misses (e.g. 18 where forward finds 20).
//   4. Rescue: if a cube is still over 20 moves after both directions, one
//      fresh forward run of 50M nodes, at most 3 rescues per set.
// The best (shortest) solution found is kept. Everything is budgeted in
// search nodes, never wall-clock time, so two runs write identical bytes
// (the harness executes each entry twice and requires identical output).
// Expected wall time on the practice set is about 25 s of the 60 s budget.
//
// The two-phase search itself (twophase.mjs, cube.mjs) is the kit's
// MIT-licensed baseline, Herbert Kociemba's algorithm as cubejs 1.3.2
// implements it; see LICENSE and NOTICE. This file only drives it.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Search nodes per direction (forward and inverse). */
const NODES_EACH = 20000000;
/** Search nodes for a rescue run on a cube no direction could improve. */
const NODES_RESCUE = 50000000;
/** Rescue runs per set, bounding the wall time. */
const MAX_RESCUES = 3;

/** The inverse of a cube: inverse permutation, negated corner twists. */
function inverseCube(c) {
  const inv = new Cube();
  for (let i = 0; i < 8; i++) {
    inv.cp[c.cp[i]] = i;
    inv.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    inv.ep[c.ep[i]] = i;
    inv.eo[c.ep[i]] = c.eo[i];
  }
  return inv;
}

/** The inverse of a move list: reversed, each move inverted. */
function invertMoves(moves) {
  return moves
    .slice()
    .reverse()
    .map((m) => {
      const f = (m / 3) | 0;
      const p = m % 3;
      return f * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1);
    });
}

/** The shortest solution the budgeted searches find, or null. */
function bestSolution(cube) {
  let best = null;
  const fb = solve(cube, { maxLength: 22, first: true });
  if (fb.moves) best = fb.moves;
  const fwd = solve(cube, { maxLength: 20, nodes: NODES_EACH });
  if (fwd.moves && (!best || fwd.moves.length < best.length)) best = fwd.moves;
  const rev = solve(inverseCube(cube), { maxLength: 20, nodes: NODES_EACH });
  if (rev.moves) {
    const back = invertMoves(rev.moves);
    if ((!best || back.length < best.length) && cube.clone().apply(back).isSolved()) best = back;
  }
  return best;
}

initTables();
let rescues = 0;
for (const id of readdirSync(I).sort()) {
  let best = null;
  try {
    const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube !== null) {
      best = bestSolution(cube);
      if (best !== null && best.length > 20 && rescues < MAX_RESCUES) {
        rescues++;
        const r2 = solve(cube, { maxLength: 20, nodes: NODES_RESCUE });
        if (r2.moves && r2.moves.length < best.length) best = r2.moves;
      }
    }
  } catch {
    // A cube that fails to parse or solve still gets a (blank) answer file:
    // one bad instance must never take down the whole set.
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), best ? best.map(moveName).join(' ') + '\n' : '\n');
}
