import { solve, solveAll, hasUniqueSolution, isSolution, geom, loopToEdges, edgeKey, WHITE, BLACK, NONE, type Puzzle } from '../src/masyu';

// 3×3 perimeter — correctness check after the MRV change.
const P: Puzzle = { R: 3, C: 3, pearls: [BLACK, WHITE, BLACK, WHITE, NONE, WHITE, BLACK, WHITE, BLACK] };
const PERIM = [0, 1, 2, 5, 8, 7, 6, 3];
const t0 = Date.now();
console.log('3x3 unique:', hasUniqueSolution(P), 'matches drawn:', edgeKey(solve(P)!) === edgeKey(loopToEdges(P, PERIM)), 'valid:', isSolution(loopToEdges(P, PERIM), geom(P)));
console.log('3x3 solutions:', solveAll(P, 5).length, `(${Date.now() - t0}ms)`);

// Time an all-eligible-ish 8×8 uniqueness proof to gauge solver speed. Use a
// near-full ring loop with black corners as a stress board.
function ringLoop(R: number, C: number): number[] {
  const loop: number[] = [];
  for (let c = 0; c < C; c++) loop.push(c); // top
  for (let r = 1; r < R; r++) loop.push(r * C + (C - 1)); // right
  for (let c = C - 2; c >= 0; c--) loop.push((R - 1) * C + c); // bottom
  for (let r = R - 2; r >= 1; r--) loop.push(r * C); // left
  return loop;
}
for (const N of [7, 8, 9, 10]) {
  const loop = ringLoop(N, N);
  const pearls = new Array(N * N).fill(NONE);
  // black corners, white on the edge midpoints
  for (const corner of [0, N - 1, N * N - 1, N * N - N]) pearls[corner] = BLACK;
  pearls[Math.floor(N / 2)] = WHITE;
  pearls[(N - 1) * N + Math.floor(N / 2)] = WHITE;
  const pz: Puzzle = { R: N, C: N, pearls };
  const t = Date.now();
  const unique = hasUniqueSolution(pz);
  const sol = solve(pz);
  const ok = sol ? edgeKey(sol) === edgeKey(loopToEdges(pz, loop)) : false;
  console.log(`${N}x${N} ring: unique=${unique} matchesRing=${ok} (${Date.now() - t}ms)`);
}
