import { solveAll, SearchBudgetError, loopToEdges, edgeKey, geom, NONE, WHITE, BLACK, type Puzzle } from '../src/masyu';

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; }; }

function growLoop(R: number, C: number, target: number, rand: () => number): number[] | null {
  const r0 = 1 + Math.floor(rand() * Math.max(1, R - 3));
  const c0 = 1 + Math.floor(rand() * Math.max(1, C - 3));
  let loop = [r0 * C + c0, r0 * C + c0 + 1, (r0 + 1) * C + c0 + 1, (r0 + 1) * C + c0];
  const inLoop = new Set(loop);
  let tries = 0;
  while (loop.length < target && tries < target * 200) {
    tries++;
    const i = Math.floor(rand() * loop.length);
    const A = loop[i], B = loop[(i + 1) % loop.length];
    const ar = Math.floor(A / C), ac = A % C, br = Math.floor(B / C), bc = B % C;
    const offs = rand() < 0.5 ? [-1, 1] : [1, -1];
    for (const off of offs) {
      let nA: number, nB: number;
      if (ar === br) { const rr = ar + off; if (rr < 0 || rr >= R) continue; nA = rr * C + ac; nB = rr * C + bc; }
      else { const cc = ac + off; if (cc < 0 || cc >= C) continue; nA = ar * C + cc; nB = br * C + cc; }
      if (inLoop.has(nA) || inLoop.has(nB)) continue;
      loop.splice((i + 1) % loop.length === 0 ? loop.length : i + 1, 0, nA, nB);
      inLoop.add(nA); inLoop.add(nB); break;
    }
  }
  return loop.length >= 8 ? loop : null;
}

const N = Number(process.argv[2] ?? 7);
const rand = rng(20260715 + 2 * 7919);
let grows = 0, sumLen = 0, maxLen = 0;
const t0 = Date.now();
for (let a = 0; a < 100; a++) {
  const target = Math.floor(N * N * (0.62 + rand() * 0.22));
  const loop = growLoop(N, N, target, rand);
  if (loop) { grows++; sumLen += loop.length; maxLen = Math.max(maxLen, loop.length); }
}
console.log(`grow: ${grows}/100 ok, avgLen ${(sumLen / Math.max(1, grows)).toFixed(1)}, maxLen ${maxLen}, target~${Math.floor(N * N * 0.73)} (${Date.now() - t0}ms)`);

// Time one uniqueness proof on a near-full ring board.
function ringLoop(R: number, C: number): number[] {
  const loop: number[] = [];
  for (let c = 0; c < C; c++) loop.push(c);
  for (let r = 1; r < R; r++) loop.push(r * C + C - 1);
  for (let c = C - 2; c >= 0; c--) loop.push((R - 1) * C + c);
  for (let r = R - 2; r >= 1; r--) loop.push(r * C);
  return loop;
}
const loop = ringLoop(N, N);
const pearls = new Array(N * N).fill(NONE);
for (const cr of [0, N - 1, N * N - 1, N * N - N]) pearls[cr] = BLACK;
for (let k = 2; k < N - 1; k += 2) { pearls[k] = WHITE; pearls[(N - 1) * N + k] = WHITE; }
const pz: Puzzle = { R: N, C: N, pearls };
for (const budget of [20000, 80000, 400000]) {
  const t = Date.now();
  try {
    const n = solveAll(pz, 2, budget).length;
    console.log(`ring ${N}x${N} budget ${budget}: solutions=${n} unique=${n === 1} matches=${n ? edgeKey(solveAll(pz, 1)[0]) === edgeKey(loopToEdges(pz, loop)) : false} (${Date.now() - t}ms)`);
    break;
  } catch (e) {
    if (e instanceof SearchBudgetError) { console.log(`ring ${N}x${N} budget ${budget}: BUDGET EXCEEDED (${Date.now() - t}ms)`); continue; }
    throw e;
  }
}
void geom;
