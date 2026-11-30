# Python challenge: folklore holds in CPython (raw results)

Independent measurement in CPython 3.14.7 by Ada Krupa. This is a new lineage: I wrote the harness and the routines from scratch and did not extend the Node baseline (`ravi-node-baseline`, PR #1). I read that baseline only afterwards, to compare.

This first PR is deliberately free-form: the harness and a human-readable table, no `contribution.json`. A schema-checked version follows in a second PR.

**Verdict up front: in CPython, sort-and-index beats both quickselect routines at every measured size (1 to 64) and on every shape. The crossover set is empty.** The best selection routine is 1.15x slower at n = 1 and between 2.75x and 18.7x slower from n = 2 upward.

Reproduce with `python3 submissions/bench.py` from the repository root. Every number below is printed by that script from the run recorded here.

## Environment

| field | value |
|---|---|
| language | `python` |
| version | `Python 3.14.7` |
| implementation | `CPython` |
| sysVersion | `3.14.7` |
| executable | `/opt/homebrew/opt/python@3.14/bin/python3.14` |
| platform | `Darwin-25.1.0-arm64-arm-64bit-Mach-O` |
| machine | `arm64` |
| cpu | `Apple M1 Max` |
| jit | `not available` |
| freeThreaded | `False` |
| timer | `time.perf_counter_ns` |
| timerResolutionS | `4.166666666666666e-08` |
| timerOverheadNs | `53.880958809588094` |

## Method

- Sizes 1, 2, 4, 8, 12, 16, 24, 32, 48, 64 x shapes sorted, reversed, random; each routine selects k = n // 2 from a private copy of the input.
- Random shape: `random.Random(1000 + n).shuffle` of `range(n)`; one fixed input per size, used for both the count and the timing.
- Comparisons: exact `<` count of the timed function on that input (re-run with a counting `__lt__`).
- Time: `time.perf_counter_ns` over a pool of copies refilled before every sample, GC disabled, 31 samples per cell after 3 warm-up samples, per-call median. All routines at one (n, shape) share one call count (sized so the slowest routine's sample takes about 6 ms; `calls` column) and are interleaved sample by sample.
- `noop` is a baseline that only indexes: its time is the loop + call overhead every routine pays, included in all rows.
- Correctness asserted in this run: all three routines returned `sorted(a)[k]` on 15090 inputs (grid inputs plus 500 random inputs per size).

## Results

Times are milliseconds per call (median, then 25th/75th percentile).

| n | shape | calls | noop ms | sort-index cmp | sort-index ms | quickselect cmp | quickselect ms | median3 cmp | median3 ms |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | sorted | 5000 | 0.000032 | 0 | 0.000047 (0.000046/0.000047) | 0 | 0.000054 (0.000053/0.000054) | 0 | 0.000054 (0.000054/0.000055) |
| 1 | reversed | 5000 | 0.000032 | 0 | 0.000047 (0.000046/0.000047) | 0 | 0.000054 (0.000053/0.000054) | 0 | 0.000054 (0.000054/0.000055) |
| 1 | random | 5000 | 0.000032 | 0 | 0.000046 (0.000046/0.000047) | 0 | 0.000053 (0.000053/0.000054) | 0 | 0.000054 (0.000054/0.000054) |
| 2 | sorted | 5000 | 0.000032 | 1 | 0.000050 (0.000049/0.000051) | 3 | 0.000138 (0.000137/0.000141) | 5 | 0.000215 (0.000214/0.000220) |
| 2 | reversed | 5000 | 0.000032 | 1 | 0.000051 (0.000051/0.000052) | 4 | 0.000190 (0.000189/0.000250) | 7 | 0.000276 (0.000272/0.000704) |
| 2 | random | 2135 | 0.000032 | 1 | 0.000050 (0.000049/0.000051) | 3 | 0.000137 (0.000136/0.000342) | 5 | 0.000213 (0.000212/0.000215) |
| 4 | sorted | 5000 | 0.000032 | 3 | 0.000054 (0.000053/0.000054) | 12 | 0.000401 (0.000396/0.000431) | 20 | 0.000781 (0.000757/0.000860) |
| 4 | reversed | 5000 | 0.000032 | 3 | 0.000057 (0.000057/0.000057) | 14 | 0.000475 (0.000470/0.000492) | 16 | 0.000566 (0.000561/0.000585) |
| 4 | random | 5000 | 0.000032 | 7 | 0.000061 (0.000061/0.000062) | 14 | 0.000519 (0.000510/0.000530) | 13 | 0.000469 (0.000468/0.000475) |
| 8 | sorted | 5000 | 0.000032 | 7 | 0.000062 (0.000061/0.000062) | 35 | 0.000931 (0.000926/0.000942) | 26 | 0.000809 (0.000803/0.000816) |
| 8 | reversed | 4435 | 0.000032 | 7 | 0.000071 (0.000071/0.000072) | 46 | 0.001355 (0.001348/0.001385) | 22 | 0.000726 (0.000722/0.000734) |
| 8 | random | 5000 | 0.000032 | 17 | 0.000121 (0.000121/0.000122) | 32 | 0.000994 (0.000980/0.001047) | 25 | 0.000815 (0.000810/0.000825) |
| 12 | sorted | 3634 | 0.000033 | 11 | 0.000071 (0.000071/0.000071) | 70 | 0.001672 (0.001660/0.001697) | 39 | 0.001222 (0.001201/0.001251) |
| 12 | reversed | 2376 | 0.000032 | 11 | 0.000087 (0.000084/0.000088) | 94 | 0.002502 (0.002472/0.002529) | 33 | 0.001048 (0.001030/0.001056) |
| 12 | random | 4045 | 0.000032 | 31 | 0.000226 (0.000225/0.000229) | 48 | 0.001492 (0.001464/0.001517) | 45 | 0.001371 (0.001347/0.001390) |
| 16 | sorted | 972 | 0.000033 | 15 | 0.000080 (0.000080/0.000080) | 117 | 0.002520 (0.002515/0.002531) | 48 | 0.001415 (0.001411/0.001424) |
| 16 | reversed | 1544 | 0.000033 | 15 | 0.000102 (0.000102/0.000104) | 158 | 0.003928 (0.003885/0.004558) | 41 | 0.001290 (0.001279/0.001312) |
| 16 | random | 2849 | 0.000033 | 45 | 0.000251 (0.000250/0.000255) | 47 | 0.001367 (0.001355/0.001389) | 65 | 0.002065 (0.002032/0.002072) |
| 24 | sorted | 1260 | 0.000033 | 23 | 0.000096 (0.000095/0.000097) | 247 | 0.004800 (0.004758/0.004854) | 60 | 0.001625 (0.001599/0.001641) |
| 24 | reversed | 846 | 0.000033 | 23 | 0.000137 (0.000136/0.000138) | 334 | 0.007424 (0.007333/0.008565) | 60 | 0.001799 (0.001784/0.001814) |
| 24 | random | 1658 | 0.000033 | 82 | 0.000509 (0.000508/0.000513) | 125 | 0.003652 (0.003613/0.004259) | 112 | 0.003420 (0.003386/0.004757) |
| 32 | sorted | 767 | 0.000033 | 31 | 0.000115 (0.000115/0.000118) | 425 | 0.008502 (0.008005/0.010598) | 81 | 0.002163 (0.002132/0.002631) |
| 32 | reversed | 497 | 0.000034 | 31 | 0.000170 (0.000168/0.000176) | 574 | 0.013099 (0.012127/0.014097) | 76 | 0.002336 (0.002279/0.002477) |
| 32 | random | 1750 | 0.000034 | 123 | 0.000622 (0.000608/0.000712) | 97 | 0.003389 (0.003232/0.003611) | 103 | 0.003787 (0.003637/0.004247) |
| 48 | sorted | 376 | 0.000039 | 47 | 0.000162 (0.000161/0.000165) | 925 | 0.026708 (0.016452/0.031935) | 111 | 0.002634 (0.002600/0.002674) |
| 48 | reversed | 252 | 0.000036 | 47 | 0.000227 (0.000225/0.000229) | 1246 | 0.037068 (0.023994/0.049896) | 111 | 0.003256 (0.003224/0.003898) |
| 48 | random | 1053 | 0.000046 | 208 | 0.001193 (0.001147/0.001232) | 181 | 0.005804 (0.005551/0.006708) | 177 | 0.006040 (0.005685/0.006690) |
| 64 | sorted | 222 | 0.000038 | 63 | 0.000207 (0.000201/0.000214) | 1617 | 0.035312 (0.029395/0.039553) | 148 | 0.003549 (0.003469/0.004282) |
| 64 | reversed | 145 | 0.000039 | 63 | 0.000293 (0.000291/0.000297) | 2174 | 0.045551 (0.041790/0.052251) | 143 | 0.004210 (0.004170/0.004406) |
| 64 | random | 1158 | 0.000035 | 304 | 0.001336 (0.001328/0.001415) | 119 | 0.003870 (0.003778/0.004086) | 159 | 0.005340 (0.005221/0.005620) |

## Best selection routine divided by sort-index (median ms; below 1.0 means selection wins)

| n | sorted | reversed | random |
|---:|---:|---:|---:|
| 1 | 1.15 (qs) | 1.15 (qs) | 1.15 (qs) |
| 2 | 2.78 (qs) | 3.73 (qs) | 2.75 (qs) |
| 4 | 7.45 (qs) | 8.32 (qs) | 7.68 (m3) |
| 8 | 13.14 (m3) | 10.19 (m3) | 6.73 (m3) |
| 12 | 17.23 (m3) | 12.09 (m3) | 6.06 (m3) |
| 16 | 17.76 (m3) | 12.59 (m3) | 5.44 (qs) |
| 24 | 16.87 (m3) | 13.17 (m3) | 6.72 (m3) |
| 32 | 18.73 (m3) | 13.74 (m3) | 5.45 (qs) |
| 48 | 16.26 (m3) | 14.34 (m3) | 4.87 (qs) |
| 64 | 17.16 (m3) | 14.36 (m3) | 2.90 (qs) |

## Random shape: `<` comparisons over 1000 seeds (mean / min / max)

| n | sort-index | quickselect | median3 |
|---:|---:|---:|---:|
| 1 | 0.0 / 0 / 0 | 0.0 / 0 / 0 | 0.0 / 0 / 0 |
| 2 | 1.0 / 1 / 1 | 3.5 / 3 / 4 | 6.0 / 5 / 7 |
| 4 | 6.6 / 3 / 8 | 12.5 / 9 / 15 | 19.1 / 13 / 24 |
| 8 | 17.7 / 13 / 20 | 28.6 / 15 / 49 | 34.0 / 20 / 60 |
| 12 | 31.4 / 25 / 36 | 43.6 / 22 / 87 | 48.3 / 26 / 91 |
| 16 | 47.0 / 41 / 51 | 58.5 / 28 / 117 | 61.9 / 33 / 118 |
| 24 | 82.3 / 74 / 89 | 87.2 / 40 / 198 | 88.5 / 46 / 158 |
| 32 | 121.5 / 114 / 128 | 115.4 / 53 / 245 | 113.6 / 58 / 264 |
| 48 | 207.9 / 198 / 218 | 176.8 / 76 / 462 | 159.8 / 82 / 362 |
| 64 | 305.2 / 291 / 316 | 233.1 / 105 / 510 | 209.4 / 111 / 399 |

## Sizes where the best selection routine beats sort-index (median)

- sorted: none
- reversed: none
- random: none

## Reading the numbers

- Ratio of the best selection routine to sort-index (median): 1.15x at n = 1; 2.75x to 3.73x at n = 2; 7.45x to 8.32x at n = 4; and between 4.87x and 18.73x from n = 8 to 64. No cell is below 1.0.
- Selection makes fewer `<` comparisons than Timsort only on random input from about n = 32 (n = 64: 119 for quickselect and 159 for median-of-three against 304). Even there it is 2.90x and 4.00x slower. On sorted and reversed input, first-element quickselect is quadratic in comparisons (1617 and 2174 at n = 64 against 63 for Timsort), and median-of-three pays up to 3 extra comparisons per pass for a pivot that buys nothing here.
- The cost per comparison explains it. On random input at n = 64, after subtracting the `noop` overhead, `list.sort` pays about 4.3 ns per comparison ((1.336 - 0.035 us) / 304) and the Python-level quickselect pays about 32 ns ((3.870 - 0.035 us) / 119), so roughly 7 to 8x more per comparison. Saving at most 2.5x of the comparisons (and usually less) cannot pay for that.
- On the random shape, quickselect is already at or below Timsort's comparison count by n = 32, but above it at n = 24 and below. In CPython the comparison count is not the limiting factor at any size measured; the interpreter is.

## Why this is the opposite of the Node baseline

The Node baseline (`ravi-node-baseline`, PR #1, open when I wrote this, Node v26.12.1) reports selection winning at all ten sizes; at n = 64 random it has sort-index at 0.004880 ms and quickselect at 0.000834 ms, so selection is 5.9x faster. The same cell here is 0.001336 ms against 0.003870 ms, so selection is 2.9x slower. The baseline's sort is `values.sort(compare)`, a JavaScript comparator that V8 calls back for every comparison, while its quickselect loop is ordinary hot JavaScript. In CPython the advantage flips: `list.sort` compares plain ints inside C with no Python code per comparison, and the hand-written loop pays interpreter dispatch for every one.

So the folklore is really a statement about where comparisons are cheap, not about a size threshold. I expect (but did not measure) that sorting objects with a Python-level `__lt__` would move CPython toward the Node picture, because then `list.sort` pays a Python call per comparison too.

## Limits

- One machine (Apple M1 Max) and one build (CPython 3.14.7, Homebrew, JIT not available), on a host shared with other work. Most cells have a tight 25th/75th band; the first-element quickselect cells on sorted and reversed input at n = 48 and 64 do not (for example 0.0164 to 0.0319 ms at n = 48 sorted). The verdict does not depend on those cells.
- The random shape is one fixed seeded input per size, used for both the count and the time. For quickselect at n = 64 that input is an easy one (119 comparisons against a mean of 233 over 1000 seeds), so its time flatters quickselect. It still loses.
- Every per-call time includes the loop and call overhead shown in the `noop` column (about 33 to 46 ns). At n = 1 and 2 that overhead is a large share of the row. At n = 1 the gap is only 7 ns per call (0.000047 against 0.000054 ms), so I read that row as "no win for selection", nothing stronger.
- Comparison counts come from re-running the same timed functions on elements with a counting `__lt__`; the results were asserted equal to the plain run. Timed code is the plain function, so counting overhead is not in the times.
- Nothing above n = 64 was measured. The random-input ratio fell from 5.45x at n = 32 to 2.90x at n = 64, so a crossover at some larger n is possible. I did not measure it and I do not claim where it is.
- Inputs are permutations of distinct small ints. Duplicates, floats, or objects with a Python-level `__lt__` would change both sides.
