import { describe, it, expect } from 'vitest';
import { geom, solve, solveAll, hasUniqueSolution, isSolution, loopToEdges, edgeKey, WHITE, BLACK, NONE, type Puzzle } from './masyu';

// 3×3, pearls on all 8 border cells; the only legal loop is the full perimeter.
//   B W B
//   W . W
//   B W B
const P: Puzzle = {
  R: 3,
  C: 3,
  pearls: [BLACK, WHITE, BLACK, WHITE, NONE, WHITE, BLACK, WHITE, BLACK],
};
const PERIMETER = [0, 1, 2, 5, 8, 7, 6, 3];

describe('smoke: 3×3 perimeter', () => {
  it('the drawn perimeter is itself a valid solution', () => {
    const g = geom(P);
    expect(isSolution(loopToEdges(P, PERIMETER), g)).toBe(true);
  });
  it('solver recovers exactly the perimeter and it is unique', () => {
    expect(hasUniqueSolution(P)).toBe(true);
    const sol = solve(P)!;
    expect(sol).not.toBeNull();
    expect(edgeKey(sol)).toBe(edgeKey(loopToEdges(P, PERIMETER)));
  });
  it('an empty 2×2 quadrant loop is rejected (whites would turn)', () => {
    // Only 1 solution total, so no stray sub-loops sneak through.
    expect(solveAll(P, 5).length).toBe(1);
  });
});
