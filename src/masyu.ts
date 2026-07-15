// Masyu (ましゅ) engine: an edge model of the single loop, a sound
// constraint-propagation layer, and a backtracking solver that proves a
// puzzle's loop is unique.
//
// Board model. A puzzle is an R×C grid. Some cells carry a WHITE (○) or BLACK
// (●) pearl. You draw ONE closed loop that
//
//   • travels between orthogonally adjacent cell centres,
//   • never crosses or reuses itself,
//   • passes straight through every WHITE pearl and turns in at least one of the
//     two cells immediately before/after it,
//   • turns (90°) on every BLACK pearl and goes straight through the cell
//     immediately on each side of it.
//
// The unknowns are the grid *edges* — one bit each, ON (in the loop) or OFF. A
// cell's degree (its ON edges) is 0 or 2; a pearl's degree is exactly 2. We
// track each edge as UNKNOWN / ON / OFF and shrink it with sound rules to a
// fixpoint: per-cell local patterns (which pairs of edges a plain / white /
// black cell may use), and the black "straight on each side" forcing. When
// logic stalls a fewest-options search branches an edge ON then OFF, propagates,
// and forbids any loop that closes early. A complete assignment is accepted only
// when every pearl rule holds and the ON edges form a *single* cycle. The whole
// file is pure — no DOM, no globals. The UI in ./main drives it.

export const NONE = 0;
export const WHITE = 1; // ○ — straight through, a turn immediately before/after
export const BLACK = 2; // ● — a turn here, straight through each neighbour

export const UNKNOWN = 0;
export const ON = 1;
export const OFF = 2;

export interface Puzzle {
  /** rows */
  R: number;
  /** columns */
  C: number;
  /** pearl at each cell (row-major, length R*C): NONE / WHITE / BLACK. */
  pearls: number[];
}

// Direction indices used throughout: 0=left 1=right 2=up 3=down.
const L = 0,
  R_ = 1,
  U = 2,
  D = 3;

export interface Geom {
  R: number;
  C: number;
  pearls: number[];
  /** number of horizontal edges (V edges follow, offset by H). */
  H: number;
  /** total edge count. */
  E: number;
  /** cell id -> [left,right,up,down] edge id, or -1 where the grid ends. */
  cellEdges: Int32Array;
  /** edge id -> [cellA, cellB]. */
  edgeCells: Int32Array;
  /** per cell: the allowed local edge patterns, each a list of its ON edge ids. */
  patterns: number[][][];
  /** per cell: its existing incident edge ids (2..4 of them). */
  incident: number[][];
  /** per cell: for a BLACK pearl, the [inner, outer] edge id pair per direction
   *  (-1 where absent); undefined for non-black cells. */
  blackArms: (Int32Array | undefined)[];
  /** reusable scratch (single-threaded search) so propagation never allocates. */
  scratch: {
    q: Int32Array; // dirty-cell queue
    inQ: Uint8Array; // membership flag
    deg: Int32Array;
    parent: Int32Array;
    compEdges: Int32Array;
    compOpen: Uint8Array;
  };
}

const hId = (r: number, c: number, C: number) => r * (C - 1) + c;
const vId = (r: number, c: number, C: number, H: number) => H + r * C + c;

/** Build the fixed geometry: edges, per-cell incidence, and the legal local
 *  edge patterns implied by each cell's pearl (or lack of one). */
export function geom(puzzle: Puzzle): Geom {
  const { R, C, pearls } = puzzle;
  if (pearls.length !== R * C) throw new Error(`pearls has ${pearls.length} entries, expected ${R * C}`);
  if (R < 1 || C < 1) throw new Error(`grid must be at least 1×1`);

  const H = R * (C - 1);
  const E = H + (R - 1) * C;

  const cellEdges = new Int32Array(R * C * 4).fill(-1);
  const edgeCells = new Int32Array(E * 2).fill(-1);

  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      const cell = r * C + c;
      if (c < C - 1) {
        const e = hId(r, c, C);
        cellEdges[cell * 4 + R_] = e;
        edgeCells[e * 2] = cell;
        edgeCells[e * 2 + 1] = cell + 1;
      }
      if (c > 0) cellEdges[cell * 4 + L] = hId(r, c - 1, C);
      if (r < R - 1) {
        const e = vId(r, c, C, H);
        cellEdges[cell * 4 + D] = e;
        edgeCells[e * 2] = cell;
        edgeCells[e * 2 + 1] = cell + C;
      }
      if (r > 0) cellEdges[cell * 4 + U] = vId(r - 1, c, C, H);
    }
  }

  const patterns: number[][][] = new Array(R * C);
  const incident: number[][] = new Array(R * C);
  for (let cell = 0; cell < R * C; cell++) {
    const e = [
      cellEdges[cell * 4 + L],
      cellEdges[cell * 4 + R_],
      cellEdges[cell * 4 + U],
      cellEdges[cell * 4 + D],
    ];
    const has = (d: number) => e[d] >= 0;
    const pearl = pearls[cell];
    const pats: number[][] = [];

    if (pearl === WHITE) {
      // Straight through: the two collinear edges, if both exist.
      if (has(L) && has(R_)) pats.push([e[L], e[R_]]);
      if (has(U) && has(D)) pats.push([e[U], e[D]]);
    } else if (pearl === BLACK) {
      // A right-angle turn: one horizontal and one vertical edge.
      for (const h of [L, R_]) for (const v of [U, D]) if (has(h) && has(v)) pats.push([e[h], e[v]]);
    } else {
      // Plain: unused (degree 0) or any two edges (degree 2).
      const present = e.filter((x) => x >= 0);
      pats.push([]);
      for (let i = 0; i < present.length; i++)
        for (let j = i + 1; j < present.length; j++) pats.push([present[i], present[j]]);
    }

    patterns[cell] = pats;
    incident[cell] = e.filter((x) => x >= 0);
  }

  // Precompute each black pearl's [inner, outer] edge per direction.
  const geomLite = { C, H, R } as { C: number; H: number; R: number };
  const blackArms: (Int32Array | undefined)[] = new Array(R * C);
  for (let cell = 0; cell < R * C; cell++) {
    if (pearls[cell] !== BLACK) continue;
    const arr = new Int32Array(8).fill(-1);
    for (const d of [L, R_, U, D]) {
      arr[d * 2] = cellEdges[cell * 4 + d];
      arr[d * 2 + 1] = blackOuterEdgeAt(geomLite, cell, d);
    }
    blackArms[cell] = arr;
  }

  const cells = R * C;
  const scratch = {
    q: new Int32Array(cells + 1), // +1 slack so a full ring ≠ an empty one
    inQ: new Uint8Array(cells),
    deg: new Int32Array(cells),
    parent: new Int32Array(cells),
    compEdges: new Int32Array(cells),
    compOpen: new Uint8Array(cells),
  };

  return { R, C, pearls, H, E, cellEdges, edgeCells, patterns, incident, blackArms, scratch };
}

/** The outer edge for a black arm in direction `d` — the edge one cell further
 *  that must be ON so the neighbour runs straight. -1 if the grid ends there. */
function blackOuterEdgeAt(g: { C: number; H: number; R: number }, cell: number, d: number): number {
  const r = Math.floor(cell / g.C);
  const c = cell % g.C;
  if (d === L) return c >= 2 ? hId(r, c - 2, g.C) : -1;
  if (d === R_) return c + 2 <= g.C - 1 ? hId(r, c + 1, g.C) : -1;
  if (d === U) return r >= 2 ? vId(r - 2, c, g.C, g.H) : -1;
  return r + 2 <= g.R - 1 ? vId(r + 1, c, g.C, g.H) : -1; // D
}

// ---- Propagation ----------------------------------------------------------
//
// Sound rules only — nothing here guesses. Each cell's edges must match one of
// its precomputed local patterns; a black pearl additionally forces the cell
// just beyond it (in each arm direction) to run straight. Applied to a fixpoint.

/**
 * Propagate to a fixpoint with a dirty-cell worklist, then apply the closure
 * guard. Only cells in `seed` (and whatever their changes cascade to) are
 * examined — so at a search node we pass just the branched edge's two cells and
 * the work is proportional to the cascade, not the whole board. With `seed`
 * omitted every cell is queued (the root, and the exported/test entry point).
 * Reuses g.scratch, so a call allocates nothing.
 */
export function propagate(state: Uint8Array, g: Geom, seed?: number[]): boolean {
  const cells = g.R * g.C;
  const { q, inQ } = g.scratch;
  let head = 0,
    tail = 0;
  inQ.fill(0);
  const push = (cell: number) => {
    if (cell < 0 || inQ[cell]) return;
    inQ[cell] = 1;
    q[tail] = cell;
    tail = (tail + 1) % q.length;
  };
  if (seed) for (const c of seed) push(c);
  else for (let c = 0; c < cells; c++) push(c);

  // Set an edge and re-queue both its endpoint cells; false on contradiction.
  const set = (e: number, v: number): boolean => {
    if (state[e] === v) return true;
    if (state[e] !== UNKNOWN) return false;
    state[e] = v;
    push(g.edgeCells[e * 2]);
    push(g.edgeCells[e * 2 + 1]);
    return true;
  };

  while (head !== tail) {
    const cell = q[head];
    head = (head + 1) % q.length;
    inQ[cell] = 0;

    const inc = g.incident[cell];
    // Which incident edges are forced by the surviving local patterns?
    let survivors = 0;
    let forcedOn = ~0; // bitmask over incident index: ON in every survivor
    let forcedOff = ~0; // OFF in every survivor
    const pats = g.patterns[cell];
    for (let pi = 0; pi < pats.length; pi++) {
      const pat = pats[pi];
      let ok = true;
      let onMask = 0;
      for (let ii = 0; ii < inc.length; ii++) {
        const e = inc[ii];
        const inPat = pat.includes(e);
        if ((inPat && state[e] === OFF) || (!inPat && state[e] === ON)) { ok = false; break; }
        if (inPat) onMask |= 1 << ii;
      }
      if (!ok) continue;
      survivors++;
      forcedOn &= onMask;
      forcedOff &= ~onMask;
    }
    if (survivors === 0) return false;
    for (let ii = 0; ii < inc.length; ii++) {
      const e = inc[ii];
      if (state[e] !== UNKNOWN) continue;
      if (forcedOn & (1 << ii)) { if (!set(e, ON)) return false; }
      else if (forcedOff & (1 << ii)) { if (!set(e, OFF)) return false; }
    }

    // Black "straight on each side".
    const arms = g.blackArms[cell];
    if (arms) {
      for (let d = 0; d < 4; d++) {
        const inner = arms[d * 2];
        if (inner < 0) continue;
        const outer = arms[d * 2 + 1];
        if (state[inner] === ON) {
          if (outer < 0 || state[outer] === OFF) return false;
          if (state[outer] === UNKNOWN && !set(outer, ON)) return false;
        } else if (state[inner] === UNKNOWN && (outer < 0 || state[outer] === OFF)) {
          if (!set(inner, OFF)) return false;
        }
      }
    }
  }

  return closuresOk(state, g);
}

// ---- Closure guard --------------------------------------------------------
//
// A loop that closes on itself can never grow again. So the moment ON edges form
// a completed cycle, that cycle must already BE the whole answer: it has to hold
// every pearl and every ON edge. Any closed cycle that doesn't is a dead branch.

function closuresOk(state: Uint8Array, g: Geom): boolean {
  const cells = g.R * g.C;
  const { deg, parent, compEdges, compOpen } = g.scratch;
  deg.fill(0);
  let totalOn = 0;
  for (let e = 0; e < g.E; e++) {
    if (state[e] !== ON) continue;
    totalOn++;
    deg[g.edgeCells[e * 2]]++;
    deg[g.edgeCells[e * 2 + 1]]++;
  }
  if (totalOn === 0) return true;

  for (let i = 0; i < cells; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  for (let e = 0; e < g.E; e++) {
    if (state[e] !== ON) continue;
    parent[find(g.edgeCells[e * 2])] = find(g.edgeCells[e * 2 + 1]);
  }

  // Per component (indexed by root): total incident-edge count and whether it
  // has any degree-1 cell (a still-open path end).
  compEdges.fill(0);
  compOpen.fill(0);
  for (let cell = 0; cell < cells; cell++) {
    if (deg[cell] === 0) continue;
    const root = find(cell);
    compEdges[root] += deg[cell];
    if (deg[cell] === 1) compOpen[root] = 1;
  }
  for (let root = 0; root < cells; root++) {
    if (compEdges[root] === 0 || compOpen[root]) continue; // empty, or still growing
    // A closed cycle: it must already be the entire solution-in-progress.
    if (compEdges[root] / 2 !== totalOn) return false; // ON edges live outside it
    for (let cell = 0; cell < cells; cell++) if (g.pearls[cell] !== NONE && find(cell) !== root) return false;
  }
  return true;
}

// ---- Full validation ------------------------------------------------------

/** True iff `state` (fully decided) is a legal Masyu solution: one closed loop,
 *  every cell degree 0 or 2, and every pearl rule satisfied. */
export function isSolution(state: Uint8Array, g: Geom): boolean {
  const cells = g.R * g.C;
  const deg = new Int32Array(cells);
  let totalOn = 0;
  for (let e = 0; e < g.E; e++) {
    if (state[e] === UNKNOWN) return false;
    if (state[e] !== ON) continue;
    totalOn++;
    deg[g.edgeCells[e * 2]]++;
    deg[g.edgeCells[e * 2 + 1]]++;
  }
  if (totalOn === 0) return false;
  for (let cell = 0; cell < cells; cell++) {
    if (deg[cell] !== 0 && deg[cell] !== 2) return false;
    if (g.pearls[cell] !== NONE && deg[cell] !== 2) return false;
  }
  if (!pearlRulesHold(state, g, deg)) return false;
  return singleLoop(state, g, deg, totalOn);
}

/** The non-local pearl rules that propagation leaves for the leaf: WHITE must
 *  turn on a neighbour, BLACK must run straight through each neighbour. */
export function pearlRulesHold(state: Uint8Array, g: Geom, deg: Int32Array): boolean {
  for (let cell = 0; cell < g.R * g.C; cell++) {
    const pearl = g.pearls[cell];
    if (pearl === NONE) continue;
    if (deg[cell] !== 2) return false;
    const eL = g.cellEdges[cell * 4 + L];
    const eR = g.cellEdges[cell * 4 + R_];
    const eU = g.cellEdges[cell * 4 + U];
    const eD = g.cellEdges[cell * 4 + D];
    const on = (e: number) => e >= 0 && state[e] === ON;
    const horiz = on(eL) && on(eR);
    const vert = on(eU) && on(eD);

    if (pearl === WHITE) {
      if (!horiz && !vert) return false; // must be straight through
      if (horiz && vert) return false;
      // A turn in at least one of the two collinear neighbours.
      if (horiz) {
        const leftStraight = straightThrough(state, g, cell - 1, true);
        const rightStraight = straightThrough(state, g, cell + 1, true);
        if (leftStraight && rightStraight) return false;
      } else {
        const upStraight = straightThrough(state, g, cell - g.C, false);
        const downStraight = straightThrough(state, g, cell + g.C, false);
        if (upStraight && downStraight) return false;
      }
    } else {
      // BLACK: exactly one horizontal + one vertical arm (a turn).
      const hArm = (on(eL) ? 1 : 0) + (on(eR) ? 1 : 0);
      const vArm = (on(eU) ? 1 : 0) + (on(eD) ? 1 : 0);
      if (hArm !== 1 || vArm !== 1) return false;
      // Each neighbour the arm points to must run straight.
      if (on(eL) && !straightThrough(state, g, cell - 1, true)) return false;
      if (on(eR) && !straightThrough(state, g, cell + 1, true)) return false;
      if (on(eU) && !straightThrough(state, g, cell - g.C, false)) return false;
      if (on(eD) && !straightThrough(state, g, cell + g.C, false)) return false;
    }
  }
  return true;
}

/** True iff `cell` runs straight in the given orientation (both its horizontal
 *  edges ON, or both vertical). */
function straightThrough(state: Uint8Array, g: Geom, cell: number, horizontal: boolean): boolean {
  if (cell < 0 || cell >= g.R * g.C) return false;
  const a = g.cellEdges[cell * 4 + (horizontal ? L : U)];
  const b = g.cellEdges[cell * 4 + (horizontal ? R_ : D)];
  return a >= 0 && b >= 0 && state[a] === ON && state[b] === ON;
}

/** True iff the ON edges form exactly one cycle through every loop cell. */
function singleLoop(state: Uint8Array, g: Geom, deg: Int32Array, totalOn: number): boolean {
  // Walk from any loop cell along ON edges; the walk length must equal totalOn.
  let start = -1;
  for (let cell = 0; cell < g.R * g.C; cell++) if (deg[cell] === 2) { start = cell; break; }
  if (start < 0) return false;

  let prevEdge = -1;
  let cur = start;
  let steps = 0;
  do {
    let nextEdge = -1;
    for (const d of [L, R_, U, D]) {
      const e = g.cellEdges[cur * 4 + d];
      if (e >= 0 && state[e] === ON && e !== prevEdge) {
        nextEdge = e;
        break;
      }
    }
    if (nextEdge < 0) return false;
    cur = g.edgeCells[nextEdge * 2] === cur ? g.edgeCells[nextEdge * 2 + 1] : g.edgeCells[nextEdge * 2];
    prevEdge = nextEdge;
    steps++;
  } while (cur !== start && steps <= totalOn);

  return cur === start && steps === totalOn;
}

// ---- Backtracking solver --------------------------------------------------

/** Pick the UNKNOWN edge to branch on. First choice: extend an existing loop
 *  fragment (a cell holding exactly one ON edge) — that decision is nearly
 *  forced. Otherwise apply MRV: branch an edge of the cell with the FEWEST
 *  surviving local patterns, so the tightest structure resolves first and the
 *  search never wanders the empty interior. Returns -1 when all edges decided. */
function chooseEdge(state: Uint8Array, g: Geom): number {
  const deg = g.scratch.deg;
  deg.fill(0);
  for (let e = 0; e < g.E; e++) if (state[e] === ON) {
    deg[g.edgeCells[e * 2]]++;
    deg[g.edgeCells[e * 2 + 1]]++;
  }
  // Extend a fragment endpoint if one exists.
  for (let cell = 0; cell < g.R * g.C; cell++) {
    if (deg[cell] !== 1) continue;
    for (const d of [L, R_, U, D]) {
      const e = g.cellEdges[cell * 4 + d];
      if (e >= 0 && state[e] === UNKNOWN) return e;
    }
  }
  // MRV over the remaining undecided cells.
  let best = -1;
  let bestCount = Infinity;
  for (let cell = 0; cell < g.R * g.C; cell++) {
    const inc = g.incident[cell];
    let openEdge = -1;
    for (const e of inc) if (state[e] === UNKNOWN) { openEdge = e; break; }
    if (openEdge < 0) continue; // fully decided cell
    let count = 0;
    for (const pat of g.patterns[cell]) {
      let ok = true;
      for (const e of inc) {
        const inPat = pat.includes(e);
        if ((inPat && state[e] === OFF) || (!inPat && state[e] === ON)) { ok = false; break; }
      }
      if (ok) count++;
    }
    if (count < bestCount) {
      bestCount = count;
      best = openEdge;
      if (count <= 2) break;
    }
  }
  return best;
}

/** Thrown by solveAll when a search exceeds its optional node budget. The app
 *  and tests never set a budget, so they never see it; only the generator does,
 *  to skip candidate boards whose uniqueness is too slow to prove. */
export class SearchBudgetError extends Error {}

/** Enumerate solutions (as ON/OFF edge arrays), stopping after `limit`. Pass a
 *  finite `maxNodes` to cap the search — it throws SearchBudgetError if hit. */
export function solveAll(puzzle: Puzzle, limit = Infinity, maxNodes = Infinity): Uint8Array[] {
  const g = geom(puzzle);
  const solutions: Uint8Array[] = [];
  let nodes = 0;

  const search = (state: Uint8Array, seed?: number[]): void => {
    if (solutions.length >= limit) return;
    if (++nodes > maxNodes) throw new SearchBudgetError(`exceeded ${maxNodes} nodes`);
    if (!propagate(state, g, seed)) return;

    const e = chooseEdge(state, g);
    if (e === -1) {
      if (isSolution(state, g)) solutions.push(state.slice());
      return;
    }
    const a = g.edgeCells[e * 2];
    const b = g.edgeCells[e * 2 + 1];
    for (const v of [ON, OFF]) {
      if (solutions.length >= limit) return;
      const next = state.slice();
      next[e] = v;
      search(next, [a, b]); // only the changed edge's cells need re-examining
    }
  };

  search(new Uint8Array(g.E)); // root: all UNKNOWN, every cell seeded
  return solutions;
}

/** The first solution's ON/OFF edge array, or null. */
export function solve(puzzle: Puzzle): Uint8Array | null {
  const sols = solveAll(puzzle, 1);
  return sols.length ? sols[0] : null;
}

/** True iff the puzzle has exactly one loop that satisfies every rule. */
export function hasUniqueSolution(puzzle: Puzzle): boolean {
  return solveAll(puzzle, 2).length === 1;
}

// ---- Loop <-> edges helpers (used by puzzles/tests/generator) -------------

/** The ON/OFF edge array for a loop given as an ordered, closed list of cells. */
export function loopToEdges(puzzle: Puzzle, loop: number[]): Uint8Array {
  const g = geom(puzzle);
  const state = new Uint8Array(g.E).fill(OFF);
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    let found = -1;
    for (const d of [L, R_, U, D]) {
      const e = g.cellEdges[a * 4 + d];
      if (e >= 0 && (g.edgeCells[e * 2] === b || g.edgeCells[e * 2 + 1] === b)) { found = e; break; }
    }
    if (found < 0) throw new Error(`loop cells ${a} and ${b} are not adjacent`);
    state[found] = ON;
  }
  return state;
}

/** A stable string key for the set of ON edges, so two solutions can be compared. */
export function edgeKey(state: Uint8Array): string {
  const on: number[] = [];
  for (let e = 0; e < state.length; e++) if (state[e] === ON) on.push(e);
  return on.join(',');
}
