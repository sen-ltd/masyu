// The bundled boards. Each is authored as its own SOLVED loop (an ordered list
// of cells) plus the pearl grid the loop earns, so the clue can never drift out
// of sync with an answer.
//
// The pearl grid is one character per cell: '.' none, 'O' a white pearl (the
// loop runs straight through with a turn beside it), '#' a black pearl (the loop
// turns with straight neighbours). The `loop` is the solved path as cell indices
// (row-major, r*C + c) in traversal order. Every board here was emitted by
// tools/generate.mts, which grows one rectilinear loop, reads the legal pearls
// off it, and keeps only clue sets the solver proves admit a single solution.
// src/masyu.test.ts re-solves each one and asserts it recovers exactly this loop.

import { WHITE, BLACK, NONE, loopToEdges, type Puzzle } from './masyu';

export interface Board {
  name: string;
  puzzle: Puzzle;
  /** the drawn solution loop as an ON/OFF edge array. */
  solution: Uint8Array;
}

/** Parse a pearl grid + solved loop into a puzzle and its solution edges. */
export function parseBoard(name: string, R: number, C: number, grid: string[], loop: number[]): Board {
  if (grid.length !== R) throw new Error(`board "${name}" has ${grid.length} rows, expected ${R}`);
  const pearls: number[] = [];
  for (let r = 0; r < R; r++) {
    const row = grid[r];
    if (row.length !== C) throw new Error(`board "${name}" row ${r} has ${row.length} cells, expected ${C}`);
    for (let c = 0; c < C; c++) {
      const ch = row[c];
      pearls.push(ch === 'O' ? WHITE : ch === '#' ? BLACK : NONE);
    }
  }
  const puzzle: Puzzle = { R, C, pearls };
  return { name, puzzle, solution: loopToEdges(puzzle, loop) };
}

interface Raw {
  name: string;
  R: number;
  C: number;
  pearls: string[];
  loop: number[];
}

const RAW: Raw[] = [
  {
    name: '5×5',
    R: 5,
    C: 5,
    pearls: ['.....', '.OO..', '....#', 'O.O.O', '.....'],
    loop: [12, 13, 14, 19, 24, 23, 18, 17, 16, 21, 20, 15, 10, 11, 6, 1, 2, 7],
  },
  {
    name: '5×6',
    R: 5,
    C: 6,
    pearls: ['....O.', 'O.O...', 'O..#O.', '......', '....O.'],
    loop: [8, 9, 3, 4, 5, 11, 10, 16, 22, 23, 29, 28, 27, 21, 15, 14, 13, 19, 18, 12, 6, 0, 1, 7],
  },
  {
    name: '5×7',
    R: 5,
    C: 7,
    pearls: ['#..O...', '..OO...', 'O......', '...O...', '...O...'],
    loop: [15, 16, 23, 24, 25, 32, 31, 30, 29, 22, 21, 14, 7, 0, 1, 2, 3, 4, 11, 10, 9, 8],
  },
  {
    name: '6×6',
    R: 6,
    C: 6,
    pearls: ['.O....', '...O.O', '.O.O..', '....O.', '.#..OO', '......'],
    loop: [9, 10, 4, 5, 11, 17, 23, 29, 35, 34, 28, 22, 16, 15, 14, 20, 21, 27, 26, 25, 19, 13, 7, 6, 0, 1, 2, 8],
  },
  {
    name: '6×7',
    R: 6,
    C: 7,
    pearls: ['.......', '.O..OO.', '.O...O.', '.O#..O.', '...O...', '.......'],
    loop: [16, 9, 8, 7, 0, 1, 2, 3, 4, 5, 6, 13, 12, 11, 10, 17, 18, 19, 20, 27, 26, 25, 24, 31, 38, 37, 30, 23, 22, 21, 14, 15],
  },
  {
    name: '7×7',
    R: 7,
    C: 7,
    pearls: ['.......', '...OO..', '....O..', '.O.#..O', '..O....', '....O.O', '.O.O...'],
    loop: [25, 26, 19, 20, 27, 34, 41, 48, 47, 40, 33, 32, 39, 46, 45, 44, 43, 42, 35, 36, 37, 38, 31, 30, 29, 28, 21, 22, 23, 24, 17, 10, 3, 4, 11, 18],
  },
];

export const BOARDS: Board[] = RAW.map((b) => parseBoard(b.name, b.R, b.C, b.pearls, b.loop));
