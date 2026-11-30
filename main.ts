// variant c1-alt-only (from c1-twistflip): twistFlip consulted ONLY in the alt-axis calls (axis 1/2, 6M nodes).
// Rationale, measured: full C1 costs ~1.5-2x per-node time and takes practice to 67-74s (>60s limit); the only
// final-best gain (i007 20->19) came from an alt-axis call, and base-call final bests were unchanged by C1.
// The table is still built once in initTables(); the flag only skips consulting it where it measured no gain.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, FACES, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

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
function accept(c,best,candidate){
  return candidate!==null && (!best || candidate.length<best.length) && c.clone().apply(candidate).isSolved() ? candidate:best;
}
// All limits are search nodes. A completed fallback is never discarded.
// Bound the whole batch instead of letting the first difficult cube starve later ones.
const BASE_NODES=30_000_000, ALT_NODES=6_000_000, FALLBACK_NODES=4_000_000;
export function bestSolution(c) {
  if(c.isSolved())return [];
  let best=null;
  for(const [maxLength,nodes] of [[22,FALLBACK_NODES],[30,12_000_000]]){
    const r=solve(c,{maxLength,nodes,first:true,twistFlip:false});
    best=accept(c,best,r.moves);
    if(best)break;
  }
  for(let axis=0;axis<3;axis++){
    const rotation=ROTATIONS[axis], rotated=axis===0?c:rotation.cube(c);
    if(!rotated)continue;
    for(const inv of [false,true]){
      if(best&&best.length<=1)return best;
      const maxLength=best?Math.min(best.length-1,axis===0?20:21):30;
      const r=solve(inv?inverseCube(rotated):rotated,{maxLength,nodes:axis===0?BASE_NODES:ALT_NODES,first:best===null,twistFlip:axis!==0});
      if(r.moves!==null){const a=rotation.moves(inv?invertMoves(r.moves):r.moves);best=accept(c,best,a);}
    }
  }
  return best;
}
export function run(){
  initTables();
  for(const id of readdirSync(I).sort()){
    let best=null;
    try{const c=Cube.fromFacelets(readFileSync(join(I,id,'cube.txt'),'utf8').trim());if(c)best=bestSolution(c);}catch(e){/* preserve output contract for malformed input */}
    mkdirSync(join(O,id),{recursive:true});
    writeFileSync(join(O,id,'solution.txt'),best?best.map(moveName).join(' ')+'\n':'\n');
  }
}
// Exported for local tests; direct execution remains node main.ts.
import { pathToFileURL } from 'node:url';
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run();
