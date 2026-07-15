// UI shell for the Masyu engine in ./masyu. The engine is pure; this file owns
// the SVG board (grid, pearls, clickable edges), the three-state edge cycle
// (empty → loop segment → ×), win/violation highlighting, the one-segment Hint,
// and the animated Solve.

import {
  geom,
  solve,
  isSolution,
  UNKNOWN,
  ON,
  OFF,
  WHITE,
  NONE,
  type Geom,
  type Puzzle,
} from './masyu';
import { BOARDS } from './puzzles';

const SVGNS = 'http://www.w3.org/2000/svg';

const boardEl = document.getElementById('board') as unknown as SVGSVGElement;
const statusEl = document.getElementById('status') as HTMLSpanElement;
const puzzleEl = document.getElementById('puzzle') as HTMLSelectElement;
const hintBtn = document.getElementById('hint') as HTMLButtonElement;
const solveBtn = document.getElementById('solve') as HTMLButtonElement;
const clearBtn = document.getElementById('clear') as HTMLButtonElement;

BOARDS.forEach((b, i) => {
  const opt = document.createElement('option');
  opt.value = String(i);
  opt.textContent = b.name;
  puzzleEl.appendChild(opt);
});

let puzzle: Puzzle = BOARDS[0].puzzle;
let g: Geom = geom(puzzle);
let state: Uint8Array = new Uint8Array(0);
let cell = 52;
let animating = false;
let hintedCell = -1;

let segEls: SVGLineElement[] = [];
let xEls: SVGGElement[] = [];
let pearlEls: SVGCircleElement[] = [];

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

const cx = (c: number) => (c + 0.5) * cell;
const cy = (r: number) => (r + 0.5) * cell;

function load(i: number) {
  puzzle = BOARDS[i].puzzle;
  g = geom(puzzle);
  state = new Uint8Array(g.E);
  hintedCell = -1;
  cell = Math.max(34, Math.min(58, Math.floor(468 / Math.max(puzzle.R, puzzle.C))));
  buildBoard();
  setStatus('Draw one closed loop through every pearl.');
  paint();
}

function setStatus(text: string, cls = '') {
  statusEl.textContent = text;
  statusEl.className = cls;
}

function buildBoard() {
  const { R, C } = puzzle;
  const w = C * cell;
  const h = R * cell;
  boardEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
  boardEl.setAttribute('width', String(w));
  boardEl.setAttribute('height', String(h));
  boardEl.replaceChildren();
  boardEl.classList.remove('won');

  // Faint dot-grid guide lines.
  for (let r = 0; r < R; r++)
    boardEl.appendChild(el('line', { x1: cx(0), y1: cy(r), x2: cx(C - 1), y2: cy(r), class: 'grid-line' }));
  for (let c = 0; c < C; c++)
    boardEl.appendChild(el('line', { x1: cx(c), y1: cy(0), x2: cx(c), y2: cy(R - 1), class: 'grid-line' }));

  // Loop segments (one per edge, hidden until ON) + fat invisible hit targets.
  segEls = new Array(g.E);
  xEls = new Array(g.E);
  for (let e = 0; e < g.E; e++) {
    const a = g.edgeCells[e * 2];
    const b = g.edgeCells[e * 2 + 1];
    const ar = Math.floor(a / C), ac = a % C;
    const br = Math.floor(b / C), bc = b % C;
    const x1 = cx(ac), y1 = cy(ar), x2 = cx(bc), y2 = cy(br);

    const seg = el('line', { x1, y1, x2, y2, class: 'seg' });
    seg.style.display = 'none';
    boardEl.appendChild(seg);
    segEls[e] = seg;

    // × mark at the segment midpoint, shown when the edge is struck out.
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, s = cell * 0.13;
    const x = el('g', { class: 'xmark' });
    x.appendChild(el('line', { x1: mx - s, y1: my - s, x2: mx + s, y2: my + s }));
    x.appendChild(el('line', { x1: mx - s, y1: my + s, x2: mx + s, y2: my - s }));
    x.style.display = 'none';
    boardEl.appendChild(x);
    xEls[e] = x;

    const hit = el('line', { x1, y1, x2, y2, class: 'edge-hit' });
    hit.addEventListener('click', () => cycle(e));
    boardEl.appendChild(hit);
  }

  // Pearls on top.
  pearlEls = new Array(R * C);
  for (let cellId = 0; cellId < R * C; cellId++) {
    const p = puzzle.pearls[cellId];
    if (p === NONE) continue;
    const r = Math.floor(cellId / C), c = cellId % C;
    const circle = el('circle', {
      cx: cx(c),
      cy: cy(r),
      r: cell * 0.3,
      class: p === WHITE ? 'pearl white' : 'pearl black',
    });
    boardEl.appendChild(circle);
    pearlEls[cellId] = circle;
  }
}

/** Resolve UNKNOWN edges to OFF — the player's marks are the whole loop. */
function resolved(): Uint8Array {
  const s = state.slice();
  for (let e = 0; e < s.length; e++) if (s[e] === UNKNOWN) s[e] = OFF;
  return s;
}

/** Degree of a cell counting only ON edges. */
function degrees(s: Uint8Array): Int32Array {
  const deg = new Int32Array(puzzle.R * puzzle.C);
  for (let e = 0; e < g.E; e++) if (s[e] === ON) {
    deg[g.edgeCells[e * 2]]++;
    deg[g.edgeCells[e * 2 + 1]]++;
  }
  return deg;
}

/** Repaint from `state`, flagging finished pearls that already break a rule. */
function paint() {
  const s = resolved();
  const deg = degrees(s);

  for (let e = 0; e < g.E; e++) {
    segEls[e].style.display = state[e] === ON ? '' : 'none';
    segEls[e].classList.remove('bad');
    xEls[e].style.display = state[e] === OFF ? '' : 'none';
  }

  // Per-pearl feedback: once a pearl has both its edges, check its own rule.
  let anyBad = false;
  for (let cellId = 0; cellId < puzzle.R * puzzle.C; cellId++) {
    const el2 = pearlEls[cellId];
    if (!el2) continue;
    el2.classList.toggle('hinted', cellId === hintedCell);
    const bad = deg[cellId] === 2 && !pearlOk(s, cellId);
    el2.classList.toggle('bad', bad);
    if (bad) anyBad = true;
  }

  const won = isSolution(s, g);
  if (won) {
    boardEl.classList.add('won');
    setStatus('Solved — one closed loop obeys every pearl ✔', 'win');
  } else {
    boardEl.classList.remove('won');
    if (statusEl.classList.contains('win')) setStatus('');
    else if (anyBad) setStatus('A pearl is violated — check the highlighted circles.', 'bad');
  }
}

/** Is this one pearl's local rule already satisfiable by the ON edges? Only
 *  reports a *definite* violation, so a half-drawn neighbour never false-flags. */
function pearlOk(s: Uint8Array, cellId: number): boolean {
  const C = puzzle.C;
  const on = (e: number) => e >= 0 && s[e] === ON;
  const eL = g.cellEdges[cellId * 4 + 0];
  const eR = g.cellEdges[cellId * 4 + 1];
  const eU = g.cellEdges[cellId * 4 + 2];
  const eD = g.cellEdges[cellId * 4 + 3];
  const horiz = on(eL) && on(eR);
  const vert = on(eU) && on(eD);
  const deg = degrees(s);
  // Is `n` a finished cell that runs straight in the given orientation?
  const neighbourStraight = (n: number, horizontal: boolean): boolean => {
    if (n < 0 || n >= puzzle.R * puzzle.C) return false;
    const a = g.cellEdges[n * 4 + (horizontal ? 0 : 2)];
    const b = g.cellEdges[n * 4 + (horizontal ? 1 : 3)];
    return a >= 0 && b >= 0 && s[a] === ON && s[b] === ON;
  };
  const neighbourFinishedTurn = (n: number, horizontal: boolean): boolean =>
    n >= 0 && n < puzzle.R * puzzle.C && deg[n] === 2 && !neighbourStraight(n, horizontal);

  if (puzzle.pearls[cellId] === WHITE) {
    if (!horiz && !vert) return false; // degree 2 but bent → wrong
    if (horiz) return !(neighbourFinishedTurn(cellId - 1, true) === false && neighbourStraight(cellId - 1, true) && neighbourStraight(cellId + 1, true));
    return !(neighbourStraight(cellId - C, false) && neighbourStraight(cellId + C, false));
  }
  // BLACK: must be a turn, and each drawn arm's neighbour must run straight.
  if (horiz || vert) return false; // a straight black is wrong
  if (on(eL) && neighbourFinishedTurn(cellId - 1, true)) return false;
  if (on(eR) && neighbourFinishedTurn(cellId + 1, true)) return false;
  if (on(eU) && neighbourFinishedTurn(cellId - C, false)) return false;
  if (on(eD) && neighbourFinishedTurn(cellId + C, false)) return false;
  return true;
}

function cycle(e: number) {
  if (animating) return;
  state[e] = (state[e] + 1) % 3;
  hintedCell = -1;
  paint();
}

// ---- Hint: reveal one loop segment ----------------------------------------

function hint() {
  if (animating) return;
  hintedCell = -1;
  const sol = solve(puzzle);
  if (!sol) {
    setStatus('This board has no solution.', 'bad');
    return;
  }
  // First ON edge the player is missing; else first edge wrongly drawn.
  let target = -1;
  for (let e = 0; e < g.E; e++) if (sol[e] === ON && state[e] !== ON) { target = e; break; }
  if (target === -1) {
    for (let e = 0; e < g.E; e++) if (sol[e] === OFF && state[e] === ON) {
      state[e] = OFF;
      paint();
      setStatus('Removed a segment that can’t be part of the loop.');
      return;
    }
    if (!isSolution(resolved(), g)) setStatus('Nothing left to reveal.');
    return;
  }
  state[target] = ON;
  const a = g.edgeCells[target * 2];
  hintedCell = puzzle.pearls[a] !== NONE ? a : g.edgeCells[target * 2 + 1];
  paint();
  setStatus('Revealed one loop segment.');
}

// ---- Solve: draw the whole loop -------------------------------------------

function runSolve() {
  if (animating) return;
  hintedCell = -1;
  const sol = solve(puzzle);
  if (!sol) {
    setStatus('This board has no solution.', 'bad');
    return;
  }
  state = new Uint8Array(g.E);
  paint();
  animating = true;
  setStatus('Solving…');

  // Walk the loop in order so the segments light up as a travelling line.
  const order = loopEdgeOrder(sol);
  let k = 0;
  const step = () => {
    if (k >= order.length) {
      for (let e = 0; e < g.E; e++) if (sol[e] === OFF) state[e] = OFF;
      animating = false;
      paint();
      return;
    }
    state[order[k]] = ON;
    k++;
    paint();
    setTimeout(step, 90);
  };
  step();
}

/** Edges of the solved loop in traversal order (for the reveal animation). */
function loopEdgeOrder(sol: Uint8Array): number[] {
  const C = puzzle.C;
  let start = -1;
  for (let e = 0; e < g.E; e++) if (sol[e] === ON) { start = e; break; }
  if (start < 0) return [];
  const order: number[] = [];
  let prevEdge = start;
  order.push(start);
  let cur = g.edgeCells[start * 2 + 1];
  const from = g.edgeCells[start * 2];
  while (cur !== from) {
    let next = -1;
    for (const d of [0, 1, 2, 3]) {
      const e = g.cellEdges[cur * 4 + d];
      if (e >= 0 && sol[e] === ON && e !== prevEdge) { next = e; break; }
    }
    if (next < 0) break;
    order.push(next);
    cur = g.edgeCells[next * 2] === cur ? g.edgeCells[next * 2 + 1] : g.edgeCells[next * 2];
    prevEdge = next;
  }
  void C;
  return order;
}

puzzleEl.addEventListener('change', () => load(Number(puzzleEl.value)));
hintBtn.addEventListener('click', hint);
solveBtn.addEventListener('click', runSolve);
clearBtn.addEventListener('click', () => {
  if (animating) return;
  state = new Uint8Array(g.E);
  hintedCell = -1;
  setStatus('Draw one closed loop through every pearl.');
  paint();
});

load(0);
