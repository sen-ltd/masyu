# masyu

**Masyu** (ましゅ / 真珠 "pearls") with a **single-loop constraint-propagation
solver** inside. The unknowns are the grid **edges** — one bit each, *in the
loop* or *not*. Every cell has degree **0 or 2**; a pearl's degree is exactly 2.
Two things run to a **fixpoint**: each cell's edges must match one of its legal
**local patterns** (a plain cell is unused or bent-or-straight; a **white ○** runs
straight; a **black ●** turns), and a black pearl **forces the cell just beyond
each arm to run straight**. A **closure guard** kills any loop that closes before
it has swallowed every pearl. When logic stalls a **fewest-options** backtracking
search takes over and **proves** every bundled board has a *single* loop. Each
board is authored as its own solved loop, so the pearls are read off the answer
and can never drift. TypeScript, no runtime dependencies.

![Masyu](assets/screenshot.png)

**Live demo:** https://sen.ltd/portfolio/masyu/

## Run

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # vitest
npm run build    # production build to dist/
```

Click the gap between two cells to lay a loop segment, again for a × pencil-mark,
once more to clear. *Hint* reveals one guaranteed segment; *Solve* draws the
whole loop.

## The rules, and the logic that follows

A Masyu grid is **R×C**. You draw one closed loop between orthogonally adjacent
cell centres that never crosses or reuses itself, and:

1. **White ○** — the loop passes **straight through**, and **turns** in at least
   one of the two cells immediately before/after it.
2. **Black ●** — the loop **turns** here, and runs **straight through** the cell
   immediately on each side.

We model the loop by its **edges**. Each edge is `UNKNOWN` / `ON` / `OFF`, and we
shrink it with rules that are strict deductions, never guesses:

- **Local patterns.** Every cell's ON edges must equal one of a small fixed set:
  a plain cell may be empty or use any two edges; a **white** may only use its
  two *collinear* edges; a **black** may only use one horizontal + one vertical.
  Whenever every surviving pattern agrees on an edge, it's forced.
- **Black straight-sides.** If a black's arm points a way, the cell one step
  further **must run straight** — so we force that outer edge ON (and if it can't
  exist, the arm is impossible and goes OFF).
- **Closure guard.** A closed cycle can never grow. So the instant ON edges form
  a finished loop, it must already contain **every pearl and every ON edge** —
  any early closure is a dead branch.

```ts
// black arm ON  ⇒  the neighbour beyond it runs straight
if (state[inner] === ON) {
  if (outer < 0 || state[outer] === OFF) return false;
  if (state[outer] === UNKNOWN) { state[outer] = ON; changed = true; }
}
```

`propagate()` applies all of this to a **fixpoint**, then checks the closure
guard.

## When logic stalls: search that proves uniqueness

Some boards need a guess. The backtracking solver branches on the edge that
**extends an existing loop fragment** (a cell already holding one ON edge), tries
it `ON` then `OFF`, and lets propagation prune. A complete assignment is accepted
only when `isSolution()` holds: every cell degree 0 or 2, every pearl rule
(including the *non-local* white-turn and black-straight neighbours), and the ON
edges form **exactly one** cycle.

```ts
export function hasUniqueSolution(puzzle: Puzzle): boolean {
  return solveAll(puzzle, 2).length === 1;
}
```

`solveAll` enumerates up to a limit; `hasUniqueSolution` stops at two, and the
test suite asserts every bundled puzzle stops at exactly one.

## Puzzles are solver-verified, not hand-keyed

Each board is authored as **its solved loop** — an ordered list of cells — plus
the pearls the loop earns. The generator (`tools/generate.mts`) grows one
rectilinear loop by repeatedly **bumping a straight segment outward** into two
empty cells (every bump keeps it a single self-avoiding loop), reads every
**legal** white/black spot off the finished loop, then **greedily drops** pearls
while the solver still proves a single solution. The tests re-solve every board
and assert it recovers **exactly** the drawn loop:

```ts
expect(hasUniqueSolution(b.puzzle)).toBe(true);        // exactly one loop
expect(edgeKey(solve(b.puzzle)!)).toBe(edgeKey(b.solution)); // and it's the drawn one
```

Same discipline as the Hashiwokakero, Star Battle, Kakuro and Akari entries: ship
your levels through your solver.

```
src/masyu.ts       — pure engine: edge model, local-pattern + black-side
                     propagation, closure guard, single-loop validation,
                     fewest-options backtracking, uniqueness count
src/masyu.test.ts  — geometry, propagation, pearl rules, uniqueness, solver-exactness
src/puzzles.ts     — solved loops, all generator-made and solver-verified
src/main.ts        — SVG UI: clickable edges, the segment / × / empty cycle,
                     pearl-violation highlighting, Hint, animated Solve
tools/generate.mts — loop-growth + pearl-selection generator
```

## License

MIT

<!-- sen-publish:links -->
## Links

- 🌐 Demo: https://sen.ltd/portfolio/masyu/
- 📝 記事: https://qiita.com/sen-ltd/items/11036ec781a61d7590ef
- 📝 dev.to: https://dev.to/sendotltd/solving-masyu-with-constraint-propagation-an-edge-model-local-patterns-a-closure-guard-and-a-36g2
<!-- /sen-publish:links -->
