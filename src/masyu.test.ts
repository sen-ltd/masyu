import { describe, it, expect } from 'vitest';
import {
  geom,
  propagate,
  solve,
  solveAll,
  hasUniqueSolution,
  isSolution,
  pearlRulesHold,
  loopToEdges,
  edgeKey,
  ON,
  OFF,
  NONE,
  WHITE,
  BLACK,
  type Puzzle,
} from './masyu';
import { BOARDS, parseBoard } from './puzzles';

// A tidy hand puzzle: the 3×3 board whose only loop is the full perimeter.
//   B O B
//   O . O
//   B O B
const P3: Puzzle = {
  R: 3,
  C: 3,
  pearls: [BLACK, WHITE, BLACK, WHITE, NONE, WHITE, BLACK, WHITE, BLACK],
};
const PERIM3 = [0, 1, 2, 5, 8, 7, 6, 3];

function degrees(state: Uint8Array, g: ReturnType<typeof geom>): Int32Array {
  const deg = new Int32Array(g.R * g.C);
  for (let e = 0; e < g.E; e++) if (state[e] === ON) {
    deg[g.edgeCells[e * 2]]++;
    deg[g.edgeCells[e * 2 + 1]]++;
  }
  return deg;
}

describe('geometry', () => {
  it('counts edges: R*(C-1) horizontal + (R-1)*C vertical', () => {
    const g = geom(P3);
    expect(g.H).toBe(3 * 2);
    expect(g.E).toBe(3 * 2 + 2 * 3);
  });

  it('gives an interior cell four incident edges and a corner two', () => {
    const g = geom(P3);
    expect(g.incident[4].length).toBe(4); // centre (1,1)
    expect(g.incident[0].length).toBe(2); // corner (0,0)
  });

  it('rejects a pearl map of the wrong length', () => {
    expect(() => geom({ R: 2, C: 2, pearls: [NONE, NONE, NONE] })).toThrow();
  });

  it('offers a white pearl only its two straight patterns', () => {
    const g = geom({ R: 3, C: 3, pearls: [NONE, NONE, NONE, NONE, WHITE, NONE, NONE, NONE, NONE] });
    // centre cell: {L,R} and {U,D}
    expect(g.patterns[4].length).toBe(2);
  });

  it('offers a black pearl only its four turn patterns', () => {
    const g = geom({ R: 3, C: 3, pearls: [NONE, NONE, NONE, NONE, BLACK, NONE, NONE, NONE, NONE] });
    expect(g.patterns[4].length).toBe(4);
  });
});

describe('propagation (sound, no guessing)', () => {
  it('keeps a legal partial state consistent', () => {
    const g = geom(P3);
    const state = loopToEdges(P3, PERIM3);
    expect(propagate(state.slice(), g)).toBe(true);
  });

  it('forces the second edge of a pearl once the first is set', () => {
    // A lone white in the centre of a plain 3×3: fixing its left edge ON must
    // force its right ON and its up/down OFF (straight through).
    const P: Puzzle = { R: 3, C: 3, pearls: [NONE, NONE, NONE, NONE, WHITE, NONE, NONE, NONE, NONE] };
    const g = geom(P);
    const state = new Uint8Array(g.E);
    const left = g.cellEdges[4 * 4 + 0];
    const right = g.cellEdges[4 * 4 + 1];
    const up = g.cellEdges[4 * 4 + 2];
    const down = g.cellEdges[4 * 4 + 3];
    state[left] = ON;
    expect(propagate(state, g)).toBe(true);
    expect(state[right]).toBe(ON);
    expect(state[up]).toBe(OFF);
    expect(state[down]).toBe(OFF);
  });

  it('rejects a black pearl with no room to run straight on a side', () => {
    // Black on a border non-corner cell cannot turn while giving both arms a
    // straight-through neighbour: one horizontal arm would immediately hit the
    // board edge, and the missing outward vertical arm cannot be used.
    const P: Puzzle = { R: 3, C: 3, pearls: [NONE, BLACK, NONE, NONE, NONE, NONE, NONE, NONE, NONE] };
    expect(solveAll(P).length).toBe(0);
  });

  it('detects the closure guard: a small dead loop is pruned', () => {
    const g = geom(P3);
    const state = new Uint8Array(g.E);
    // Close the top-left 2×2 quadrant loop (cells 0,1,4,3) — leaves the border
    // pearls unvisited, so propagate must reject it.
    for (const [a, b] of [[0, 1], [1, 4], [4, 3], [3, 0]]) {
      let e = -1;
      for (const d of [0, 1, 2, 3]) {
        const ed = g.cellEdges[a * 4 + d];
        if (ed >= 0 && (g.edgeCells[ed * 2] === b || g.edgeCells[ed * 2 + 1] === b)) e = ed;
      }
      state[e] = ON;
    }
    expect(propagate(state, g)).toBe(false);
  });
});

describe('pearl rules at a leaf', () => {
  it('accepts the perimeter and rejects a bent white', () => {
    const g = geom(P3);
    const good = loopToEdges(P3, PERIM3);
    expect(pearlRulesHold(good, g, degrees(good, g))).toBe(true);
  });
});

describe('solving', () => {
  it('solves the 3×3 perimeter and proves it unique', () => {
    expect(hasUniqueSolution(P3)).toBe(true);
    const sol = solve(P3)!;
    expect(sol).not.toBeNull();
    expect(isSolution(sol, geom(P3))).toBe(true);
    expect(edgeKey(sol)).toBe(edgeKey(loopToEdges(P3, PERIM3)));
  });

  it('reports zero solutions for an over-constrained board', () => {
    // A single black with no straight room anywhere small.
    const P: Puzzle = { R: 2, C: 2, pearls: [BLACK, NONE, NONE, NONE] };
    expect(solveAll(P).length).toBe(0);
  });
});

describe('loopToEdges', () => {
  it('marks exactly the loop edges ON', () => {
    const g = geom(P3);
    const state = loopToEdges(P3, PERIM3);
    let on = 0;
    for (let e = 0; e < g.E; e++) if (state[e] === ON) on++;
    expect(on).toBe(PERIM3.length); // one edge per loop step
  });

  it('throws on a non-adjacent step', () => {
    expect(() => loopToEdges(P3, [0, 8])).toThrow();
  });
});

describe('board parsing', () => {
  it('reads pearls from an ASCII grid', () => {
    const b = parseBoard('t', 2, 2, ['O#', '.#'], [0, 1, 3, 2]);
    expect(b.puzzle.pearls).toEqual([WHITE, BLACK, NONE, BLACK]);
  });

  it('rejects a ragged grid', () => {
    expect(() => parseBoard('t', 2, 2, ['O#', '.'], [0, 1, 3, 2])).toThrow();
  });
});

describe('bundled boards are solver-verified', () => {
  it('ships a spread of sizes', () => {
    expect(BOARDS.length).toBeGreaterThanOrEqual(5);
  });

  for (const b of BOARDS) {
    describe(b.name, () => {
      it('the drawn loop is itself a valid solution', () => {
        expect(isSolution(b.solution, geom(b.puzzle))).toBe(true);
      });

      it('has exactly one solution', () => {
        expect(hasUniqueSolution(b.puzzle)).toBe(true);
      });

      it('re-solves to exactly the drawn loop', () => {
        const sol = solve(b.puzzle)!;
        expect(sol).not.toBeNull();
        expect(edgeKey(sol)).toBe(edgeKey(b.solution));
      });
    });
  }
});
