// variant c6-c3 (from c3-c4-c5): C6 pre-move integrated INTO the C3 global
// weighted budget (never stacked on top of it). Pre-move search is Round 3
// of run(), after the axis search, and every pre-move node is charged to the
// same GLOBAL_BUDGET at W_C1 per node, exactly like the alt-axis calls.
//
// Rules (all generic, no cube singled out):
//   - pre-move set is fixed: P = F only (move 6), 6M raw nodes per attempt
//     (= PREMOVE_W weighted units), twistFlip = true;
//   - trigger: best === null or best.length >= PREMOVE_MIN_BEST (19);
//   - merge order P + S1 (verified: P+S1 replays to solved, S1+P does not),
//     adjacent same-face simplification, accept() replay-verifies on the
//     original cube before adopting;
//   - attempt order in Round 3: worst-first (longest best first, ties by
//     cube id) -- a generic policy: scarce polish budget goes to the
//     solutions furthest from solved. C6C3_ORDER=cube selects plain id
//     order instead (sensitivity check only).
//   - NO wall-clock decision anywhere: every stop is a node count.
//
// Budget: C6C3_BUDGET_G env (billions of weighted units, default 107).
// Configs: A=101, B=104, C=107 (production default); D is the uncapped c6-premove original
// (run separately from its own directory, no budget at all).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, FACES, moveName } from './cube.mjs';
import { initTables, solve, W_BASE, W_C1, W_C2 } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const FACE_NORMAL = [[0,1,0],[1,0,0],[0,0,1],[0,-1,0],[-1,0,0],[0,0,-1]];
const key = (p,n) => `${p.join(',')}/${n.join(',')}`;
const stickers = Array.from({length:54}, (_, i) => {
  const f=(i/9)|0, r=((i%9)/3)|0, c=i%3;
  const p = [[c-1,1,r-1],[1,1-r,1-c],[c-1,1-r,1],
             [c-1,-1,1-r],[-1,1-r,c-1],[1-c,1-r,-1]][f];
  return {p,n:FACE_NORMAL[f]};
});
const index = new Map(stickers.map(({p,n},i)=>[key(p,n),i]));
function makeRotation(rot) {
  const colors=FACE_NORMAL.map(n=>FACE_NORMAL.findIndex(v=>v.join(',')===rot(n).join(',')));
  const unmap=Array.from({length:6},(_,i)=>colors.indexOf(i));
  const perm=stickers.map(({p,n})=>index.get(key(rot(p),rot(n))));
  return {
    cube(c) { const s=c.toFacelets(), out=new Array(54);
      for(let i=0;i<54;i++)out[perm[i]]=FACES[colors[FACES.indexOf(s[i])]];
      return Cube.fromFacelets(out.join(''));
    },
    moves(a) { return a.map(m=>unmap[(m/3)|0]*3+m%3); },
  };
}
// Three different choices of phase-2 axis (proper rotations, never reflections).
const ROTATIONS=[makeRotation(([x,y,z])=>[x,y,z]),makeRotation(([x,y,z])=>[y,z,x]),makeRotation(([x,y,z])=>[z,x,y])];
function inverseCube(c) {
  const inv=new Cube();
  for(let i=0;i<8;i++){inv.cp[c.cp[i]]=i;inv.co[c.cp[i]]=(3-c.co[i])%3;}
  for(let i=0;i<12;i++){inv.ep[c.ep[i]]=i;inv.eo[c.ep[i]]=c.eo[i];}
  return inv;
}
function invertMoves(a){return a.slice().reverse().map(m=>((m/3)|0)*3+2-m%3);}
// Combine adjacent same-face moves (2 moves -> 0 or 1). Only the P|S1 boundary can have
// same-face adjacency, since the solver never emits it inside S1.
function simplifyMoves(moves){
  const out=[];
  for(const m of moves){
    if(out.length&&((out[out.length-1]/3)|0)===((m/3)|0)){
      const prev=out.pop();
      const total=(prev%3+1)+(m%3+1); // quarter turns
      const rem=total%4;
      if(rem!==0)out.push((((prev/3)|0)*3)+(rem-1));
    }else out.push(m);
  }
  return out;
}
function accept(c,best,candidate){
  return candidate!==null && (!best || candidate.length<best.length) && c.clone().apply(candidate).isSolved() ? candidate:best;
}
// All limits are weighted search units (C3; see twophase.mjs): a plain phase-1
// node costs W_BASE, a twistFlip phase-1 node W_C1, a phase-2 node W_P2.
// The per-call caps are the old raw-node caps converted, so each call behaves
// exactly as before; only the shared cap is new.
//   fallback [22, 4M base] = 400M units; [30, 12M base] = 1,200M units
//   axis-0 30M base        = 3,000M units per call
//   alt    6M twistFlip    = 1,080M units per call
//   pre-move 6M twistFlip  = 1,080M units per attempt (charged to the SAME budget)
// Worst case without a global cap: 10 cubes x (400M + 1,200M + 2x3,000M +
// 4x1,080M) + up to 5 pre-move attempts x 1,080M = 124,600M units.
const FALLBACK_W = [4_000_000 * W_BASE, 12_000_000 * W_BASE];
const BASE_W = 30_000_000 * W_BASE;
const ALT_W = 6_000_000 * W_C1;
// C6: fixed pre-move set (F=6) and per-attempt budget. 6M is the proven minimum
// for the i009+F hit (4M finds nothing; 30M finds nothing more).
const PREMOVES = [6];
const PREMOVE_W = 6_000_000 * W_C1;
const PREMOVE_MIN_BEST = 19;
// C3+C6: the global deterministic weighted node budget for the whole set,
// now INCLUDING pre-move search. Set by env so one build tests A/B/C.
const GLOBAL_BUDGET = Math.round((parseFloat(process.env.C6C3_BUDGET_G ?? '107')) * 1_000_000_000);
// Round-3 attempt order: 'worst' (longest best first, ties by id) or 'cube' (id order).
const ORDER = process.env.C6C3_ORDER ?? 'worst';

// One forward/reverse multi-axis call for one cube. Shared by bestSolution()
// and run(). Returns {best, spent} with spent in weighted units.
function axisCall(c, best, axis, inv, budget) {
  if (best && best.length <= 1) return { best, spent: 0 };
  const rotation = ROTATIONS[axis];
  const rotated = axis === 0 ? c : rotation.cube(c);
  if (!rotated) return { best, spent: 0 };
  const maxLength = best ? Math.min(best.length - 1, axis === 0 ? 20 : 21) : 30;
  const cap = axis === 0 ? BASE_W : ALT_W;
  const r = solve(inv ? inverseCube(rotated) : rotated, {
    maxLength, nodes: Math.min(cap, budget), first: best === null, twistFlip: axis !== 0,
  });
  let nb = best;
  if (r.moves !== null) {
    const a = rotation.moves(inv ? invertMoves(r.moves) : r.moves);
    nb = accept(c, best, a);
  }
  return { best: nb, spent: r.nodes };
}

// One C6 pre-move attempt for one cube. Returns {best, spent} in weighted units.
// Solves C.apply([P]) and merges as P + S1; accept() replay-verifies on C.
function premoveCall(c, best, budget) {
  if (best && best.length <= 1) return { best, spent: 0 };
  let nb = best;
  let spent = 0;
  for (const p of PREMOVES) {
    if (nb && nb.length <= 1) break;
    if (budget - spent <= 0) break;
    const maxLength = nb ? nb.length - 1 : 30;
    const r = solve(c.clone().apply([p]), {
      maxLength, nodes: Math.min(PREMOVE_W, budget - spent), first: nb === null, twistFlip: true,
    });
    spent += r.nodes;
    if (r.moves !== null) nb = accept(c, nb, simplifyMoves([p].concat(r.moves)));
  }
  return { best: nb, spent };
}

// Per-cube solver with no shared budget (the old bestSolution, kept for
// bench.mjs and for comparing solver quality on hard sets). run() below is
// the competition entry point and uses the global budget instead.
// NOTE: bestSolution here has NO pre-move (same as c3-c4-c5); hard-set
// numbers for the integrated version come from the budgeted run() via
// hard-run-test.mjs, which is what would actually ship.
export function bestSolution(c) {
  if (c.isSolved()) return [];
  let best = null;
  for (const [maxLength, w] of [[22, FALLBACK_W[0]], [30, FALLBACK_W[1]]]) {
    const r = solve(c, { maxLength, nodes: w, first: true, twistFlip: false });
    best = accept(c, best, r.moves);
    if (best) break;
  }
  for (let axis = 0; axis < 3; axis++) {
    for (const inv of [false, true]) {
      best = axisCall(c, best, axis, inv, Infinity).best;
    }
  }
  return best;
}

export function run() {
  initTables();
  const ids = readdirSync(I).sort();
  const cubes = new Map();
  const best = new Map();
  let remaining = GLOBAL_BUDGET;
  const writeOut = (id) => {
    const b = best.get(id);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), b ? b.map(moveName).join(' ') + '\n' : '\n');
  };
  // Round 1: a valid solution for every cube, written immediately, so that
  // even if the budget runs out later every output file already holds a
  // valid (if longer) solution.
  for (const id of ids) {
    let c = null;
    try {
      c = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    } catch (e) { /* preserve output contract for malformed input */ }
    cubes.set(id, c);
    if (c && !c.isSolved()) {
      let b = null;
      for (const [maxLength, w] of [[22, FALLBACK_W[0]], [30, FALLBACK_W[1]]]) {
        if (remaining <= 0) break;
        const r = solve(c, { maxLength, nodes: Math.min(w, remaining), first: true, twistFlip: false });
        remaining -= r.nodes;
        b = accept(c, b, r.moves);
        if (b) break;
      }
      best.set(id, b);
    } else {
      best.set(id, c ? [] : null);
    }
    writeOut(id);
  }
  console.error(JSON.stringify({ stage: 'after-round1', budgetG: GLOBAL_BUDGET / 1e9, remainingG: +(remaining / 1e9).toFixed(3) }));
  // Round 2: forward/reverse multi-axis search within the fixed global
  // weighted budget. Round-robin over cubes (axis, then direction, then
  // cube) so a binding budget is shared fairly instead of starving the
  // last cubes; every improvement is written out immediately.
  for (let axis = 0; axis < 3 && remaining > 0; axis++) {
    for (const inv of [false, true]) {
      for (const id of ids) {
        if (remaining <= 0) break;
        const c = cubes.get(id);
        if (!c) continue;
        const { best: nb, spent } = axisCall(c, best.get(id), axis, inv, remaining);
        remaining -= spent;
        if (nb !== best.get(id)) {
          best.set(id, nb);
          writeOut(id);
        }
      }
      if (remaining <= 0) break;
    }
  }
  console.error(JSON.stringify({ stage: 'after-round2', budgetG: GLOBAL_BUDGET / 1e9, remainingG: +(remaining / 1e9).toFixed(3), best: ids.map((id) => [id, best.get(id)?.length ?? null]) }));
  // Round 3: C6 pre-move, charged to the SAME global budget. Candidates are
  // cubes still far from solved (best null or >= 19). Order: worst-first
  // (longest best first, ties by id) unless C6C3_ORDER=cube.
  const candidates = ids.filter((id) => {
    const b = best.get(id);
    return cubes.get(id) && (b === null || b.length >= PREMOVE_MIN_BEST);
  });
  if (ORDER === 'worst') {
    candidates.sort((a, b) => (best.get(b)?.length ?? 99) - (best.get(a)?.length ?? 99) || (a < b ? -1 : 1));
  }
  console.error(JSON.stringify({ stage: 'round3-candidates', order: ORDER, candidates: candidates.map((id) => [id, best.get(id)?.length ?? null]) }));
  for (const id of candidates) {
    if (remaining <= 0) break;
    const c = cubes.get(id);
    const before = best.get(id);
    const { best: nb, spent } = premoveCall(c, before, remaining);
    remaining -= spent;
    console.error(JSON.stringify({ stage: 'premove', id, before: before?.length ?? null, spentG: +(spent / 1e9).toFixed(3), after: nb?.length ?? null, remainingG: +(remaining / 1e9).toFixed(3) }));
    if (nb !== before) {
      best.set(id, nb);
      writeOut(id);
    }
  }
  console.error(JSON.stringify({ stage: 'done', budgetG: GLOBAL_BUDGET / 1e9, remainingG: +(remaining / 1e9).toFixed(3), best: ids.map((id) => [id, best.get(id)?.length ?? null]) }));
}
// Exported for local tests; direct execution remains node main.ts.
import { pathToFileURL } from 'node:url';
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run();
