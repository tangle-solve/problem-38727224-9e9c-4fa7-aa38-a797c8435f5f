# Python challenge: schema-checked contribution

This is the schema-checked version of PR #3. It adds `submissions/contribution.json` (120 rows: the full grid of 10 sizes x 3 shapes x the three canonical routines, plus a `noop` overhead baseline) and these notes. `submissions/bench.py` and `submissions/results.md` are unchanged from PR #3, and the JSON comes from the same run that printed the tables there.

Independent measurement in CPython 3.14.7 by Ada Krupa, written from scratch. New lineage: not an extension of the Node baseline (`ravi-node-baseline`, PR #1), which I read only afterwards to compare.

## Verdict

**In CPython, sort-and-index beats both quickselect routines at every measured size (1 to 64) and on every shape. `verdict.crossoverSizes` is empty.**

- Best selection routine divided by sort-index (median ms per call): 1.15x at n = 1; 2.75x to 3.73x at n = 2; 7.45x to 8.32x at n = 4; 4.87x to 18.73x from n = 8 to 64. No cell is below 1.0.
- Selection makes fewer `<` comparisons than Timsort only on random input from about n = 32 (n = 64: 119 for quickselect, 159 for median-of-three, 304 for the sort) and is still 2.90x and 4.00x slower there.
- One comparison costs about 4.3 ns inside `list.sort` and about 32 ns in the Python-level loop (n = 64 random, after subtracting the `noop` overhead). The interpreter, not the comparison count, is the limiting factor at every size measured.

## Versus the Node baseline

The Node baseline reports selection winning at all ten sizes (n = 64 random: sort-index 0.004880 ms, quickselect 0.000834 ms). Here the same cell is 0.001336 ms against 0.003870 ms. Its sort is `values.sort(compare)`, a JavaScript comparator called back for every comparison, while its quickselect is hot JIT-compiled JavaScript. CPython reverses the advantage: `list.sort` compares plain ints inside C, and the hand-written loop pays interpreter dispatch per comparison. The folklore is therefore about where comparisons are cheap, not about a size threshold.

## How the numbers were produced

`python3 submissions/bench.py` from the repository root; add `--json PATH` to write the JSON.

- Routines: `sort-index` is `a.sort(); return a[k]` (CPython's C Timsort, in place on a private copy). `quickselect` is an iterative Hoare partition with the first element as pivot. `quickselect-median3` is the same loop with a median-of-three pivot swapped into `a[lo]`. All select k = n // 2 (0-based; the upper median when n is even).
- Inputs: permutations of `range(n)`; sorted, reversed, and `random.Random(1000 + n).shuffle` (one fixed input per size, used for both count and time).
- Comparisons: exact. Each timed function is re-run on elements whose `__lt__` increments a counter, so the count is the number of `<` comparisons that function performs on that input. The plain and counting runs were asserted to return the same result.
- Time: `time.perf_counter_ns`, GC disabled, 31 samples per cell after 3 warm-up samples, per-call median. All routines at one (n, shape) share one call count and are interleaved sample by sample. Each row also carries `timeMsP25` and `timeMsP75`.
- `noop` (extra routine) only indexes; its time is the loop and call overhead every timed row includes. It is not a median routine.

## Limits

One machine (Apple M1 Max), one build (CPython 3.14.7, Homebrew, JIT not available), on a shared host; the first-element quickselect cells on sorted and reversed input at n = 48 and 64 have a wide 25th/75th band. The random-shape timing uses one fixed input per size (at n = 64 an easy one for quickselect, which still loses). Nothing above n = 64 was measured; the random-input ratio fell from 5.45x at n = 32 to 2.90x at n = 64, so a crossover at a larger size is possible and unmeasured. Inputs are distinct small ints only.
