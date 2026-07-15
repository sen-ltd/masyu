// Board generator for Masyu. Not shipped in the app bundle — it authors the
// pearl grids that go into src/puzzles.ts by hand-off.
//
// Method, in three guaranteed-valid stages:
//   1. Grow ONE rectilinear loop. Start from a 2×2 cell cycle and repeatedly
//      "bump" a straight segment outward into two empty cells. Every bump keeps
//      the drawing a single, self-avoiding closed loop, so the result is always
//      a legal Masyu solution loop.
//   2. Read the pearls the loop *earns*: a straight cell whose line turns in a
//      neighbour is a legal WHITE spot; a turn whose two arms run straight into
//      their neighbours is a legal BLACK spot.
//   3. Keep every eligible pearl, then greedily drop as many as the solver still
//      proves leave a single solution — so the printed board is uniquely solvable
//      by the same engine the app ships.
//
// Run:  npx vite-node tools/generate.mts [seed]

import { geom, solveAll, SearchBudgetError, loopToEdges, edgeKey, NONE, WHITE, BLACK, type Puzzle } from '../src/masyu';

// Uniqueness within a node budget: true / false if decided, null if the proof
// was too slow (so the caller can skip this candidate rather than hang).
const NODE_BUDGET = 300000;
function uniqueBounded(pz: Puzzle): boolean | null {
  try {
    return solveAll(pz, 2, NODE_BUDGET).length === 1;
  } catch (e) {
    if (e instanceof SearchBudgetError) return null;
    throw e;
  }
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

// ---- Stage 1: grow a single rectilinear loop ------------------------------

function growLoop(R: number, C: number, target: number, rand: () => number): number[] | null {
  const r0 = 1 + Math.floor(rand() * Math.max(1, R - 3));
  const c0 = 1 + Math.floor(rand() * Math.max(1, C - 3));
  let loop = [r0 * C + c0, r0 * C + c0 + 1, (r0 + 1) * C + c0 + 1, (r0 + 1) * C + c0];
  const inLoop = new Set(loop);

  let tries = 0;
  while (loop.length < target && tries < target * 200) {
    tries++;
    const i = Math.floor(rand() * loop.length);
    const A = loop[i];
    const B = loop[(i + 1) % loop.length];
    const ar = Math.floor(A / C), ac = A % C;
    const br = Math.floor(B / C), bc = B % C;

    const offs = rand() < 0.5 ? [-1, 1] : [1, -1];
    let done = false;
    for (const off of offs) {
      let nA: number, nB: number;
      if (ar === br) {
        // horizontal segment → push up/down by a row
        const rr = ar + off;
        if (rr < 0 || rr >= R) continue;
        nA = rr * C + ac;
        nB = rr * C + bc;
      } else {
        // vertical segment → push left/right by a column
        const cc = ac + off;
        if (cc < 0 || cc >= C) continue;
        nA = ar * C + cc;
        nB = br * C + cc;
      }
      if (inLoop.has(nA) || inLoop.has(nB)) continue;
      loop.splice((i + 1) % loop.length === 0 ? loop.length : i + 1, 0, nA, nB);
      inLoop.add(nA);
      inLoop.add(nB);
      done = true;
      break;
    }
    void done;
  }
  return loop.length >= 8 ? loop : null;
}

// ---- Stage 2: pearls the loop earns ---------------------------------------

const L = 0, R_ = 1, U = 2, D = 3;

/** For each loop cell, the two loop directions it connects (as a 4-bit mask). */
function shapes(R: number, C: number, loop: number[]): Map<number, Set<number>> {
  const conn = new Map<number, Set<number>>();
  const add = (cell: number, d: number) => {
    if (!conn.has(cell)) conn.set(cell, new Set());
    conn.get(cell)!.add(d);
  };
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    const ar = Math.floor(a / C), ac = a % C;
    const br = Math.floor(b / C), bc = b % C;
    if (ar === br && bc === ac + 1) { add(a, R_); add(b, L); }
    else if (ar === br && bc === ac - 1) { add(a, L); add(b, R_); }
    else if (ac === bc && br === ar + 1) { add(a, D); add(b, U); }
    else if (ac === bc && br === ar - 1) { add(a, U); add(b, D); }
    else throw new Error(`non-adjacent loop step ${a}->${b}`);
  }
  void R;
  return conn;
}

function isStraight(s: Set<number>): 'h' | 'v' | null {
  if (s.has(L) && s.has(R_)) return 'h';
  if (s.has(U) && s.has(D)) return 'v';
  return null;
}

function eligiblePearls(R: number, C: number, loop: number[]): { cell: number; type: number }[] {
  const conn = shapes(R, C, loop);
  const straightOf = (cell: number): 'h' | 'v' | null => (conn.has(cell) ? isStraight(conn.get(cell)!) : null);
  const out: { cell: number; type: number }[] = [];

  for (const [cell, s] of conn) {
    const st = isStraight(s);
    if (st) {
      // WHITE: at least one collinear neighbour turns.
      const nbs = st === 'h' ? [cell - 1, cell + 1] : [cell - C, cell + C];
      const someTurn = nbs.some((n) => conn.has(n) && straightOf(n) !== st);
      if (someTurn) out.push({ cell, type: WHITE });
    } else {
      // BLACK: a turn whose two arms run straight into their neighbours.
      const arms = [...s];
      const straightArm = (d: number): boolean => {
        const n = d === L ? cell - 1 : d === R_ ? cell + 1 : d === U ? cell - C : cell + C;
        const want = d === L || d === R_ ? 'h' : 'v';
        return straightOf(n) === want;
      };
      if (arms.every(straightArm)) out.push({ cell, type: BLACK });
    }
  }
  return out;
}

// ---- Stage 3: trim to a uniquely-solvable clue set ------------------------

function makePuzzle(R: number, C: number, pearls: { cell: number; type: number }[]): Puzzle {
  const arr = new Array(R * C).fill(NONE);
  for (const p of pearls) arr[p.cell] = p.type;
  return { R, C, pearls: arr };
}

function trim(R: number, C: number, loop: number[], all: { cell: number; type: number }[], rand: () => number): { cell: number; type: number }[] | null {
  const target = edgeKey(loopToEdges({ R, C, pearls: new Array(R * C).fill(NONE) }, loop));
  let kept = all.slice();
  // The full eligible set must be provably-unique fast; otherwise this loop is
  // too loose to bother with.
  if (uniqueBounded(makePuzzle(R, C, kept)) !== true) return null;

  // Drop pearls in a shuffled order while the board stays uniquely our loop, but
  // keep it reasonably dense: never remove below ~60% of the eligible pearls, so
  // every uniqueness proof (here and later in the app/tests) stays quick.
  const floorCount = Math.ceil(all.length * 0.55);
  const order = kept.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (const idx of order) {
    if (kept.length <= floorCount) break;
    const pearl = all[idx];
    // Keep at least one black — it's Masyu's signature clue and makes the nicest
    // boards. Never remove the last surviving black pearl.
    if (pearl.type === BLACK && kept.filter((p) => p.type === BLACK).length <= 1) continue;
    const trial = kept.filter((p) => p.cell !== pearl.cell);
    if (trial.length === kept.length) continue;
    if (uniqueBounded(makePuzzle(R, C, trial)) === true) kept = trial;
  }

  const solEdges = edgeKey(loopToEdges(makePuzzle(R, C, kept), loop));
  if (solEdges !== target) return null; // sanity — the loop must still be drawable
  return kept;
}

// ---- Drive ----------------------------------------------------------------

function renderPearls(R: number, C: number, pearls: { cell: number; type: number }[]): string[] {
  const grid: string[] = [];
  const map = new Map(pearls.map((p) => [p.cell, p.type]));
  for (let r = 0; r < R; r++) {
    let line = '';
    for (let c = 0; c < C; c++) {
      const t = map.get(r * C + c) ?? NONE;
      line += t === WHITE ? 'O' : t === BLACK ? '#' : '.';
    }
    grid.push(line);
  }
  return grid;
}

const baseSeed = Number(process.argv[2] ?? 20260715);
const sizes = [
  { R: 5, C: 5, name: '5×5' },
  { R: 5, C: 6, name: '5×6' },
  { R: 5, C: 7, name: '5×7' },
  { R: 6, C: 6, name: '6×6' },
  { R: 6, C: 7, name: '6×7' },
  { R: 7, C: 7, name: '7×7' },
];

let found = 0;
for (let si = 0; si < sizes.length; si++) {
  const { R, C, name } = sizes[si];
  const rand = rng(baseSeed + si * 7919);
  let got = false;
  for (let attempt = 0; attempt < 400 && !got; attempt++) {
    const target = Math.floor(R * C * (0.62 + rand() * 0.22));
    const loop = growLoop(R, C, target, rand);
    if (!loop) continue;
    // sanity: geometry must accept it
    try { geom({ R, C, pearls: new Array(R * C).fill(NONE) }); } catch { continue; }
    const elig = eligiblePearls(R, C, loop);
    if (elig.filter((p) => p.type === BLACK).length < 1) continue; // want some blacks
    if (elig.length < 4) continue;
    const kept = trim(R, C, loop, elig, rand);
    if (!kept) continue;
    const whites = kept.filter((p) => p.type === WHITE).length;
    const blacks = kept.filter((p) => p.type === BLACK).length;
    if (blacks < 1 || whites < 1) continue; // want a mix of both pearl kinds
    found++;
    got = true;
    const grid = renderPearls(R, C, kept);
    console.log(`--- board ${found}: ${name}, loop ${loop.length} cells, ${whites}○ ${blacks}● , attempt ${attempt} ---`);
    console.log(JSON.stringify({ name, R, C, pearls: grid, loop }));
    console.log(grid.join('\n'));
    console.log();
  }
  if (!got) console.log(`!!! no board for ${name}`);
}
console.log(`found ${found}/${sizes.length}`);
