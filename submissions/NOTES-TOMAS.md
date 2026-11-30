# Rust: compiled-runtime crossover bridges Node and Python lineages

**Verdict.** In compiled Rust, `sort_unstable` plus indexing beats the hand-written quickselect routines in 27 of 30 cells. The three exceptions are reversed input at n = 8, 12 and 16, so `verdict.crossoverSizes` is `[8, 12, 16]` under the Node lineage's rule (a sampling-pivot quickselect beats `sort-index` on at least one shape). No size wins on all three shapes. On random and sorted input sorting wins at every size from 1 to 64.

A size threshold does appear with the standard library's own selection routine, `select_nth_unstable`: on random input it beats `sort_unstable` at n = 32, 48 and 64 (and at n = 2), and loses at n = 4 to 24. That is the "sort wins below about 32" folklore, measured.

This contribution **extends** the Node pivot analysis (`jules-pivot-analysis`, PR #2, built on `ravi-node-baseline`, PR #1) and **consults** the CPython challenge (`ada-python-schema`, PR #4).

## Numbers (recorded run, median ns per call, median comparisons in brackets)

| n | Input | sort-index | quickselect | quickselect-median3 | select-nth-unstable |
| ---: | --- | ---: | ---: | ---: | ---: |
| 8 | random | 53.3 [19] | 63.1 [21] | 70.8 [26] | 54.4 [19] |
| 16 | random | 126.1 [72] | 161.8 [47] | 170.4 [52] | 128.6 [72] |
| 24 | random | 116.1 [112] | 243.9 [73] | 242.1 [75] | 130.6 [82] |
| 32 | random | 147.2 [172] | 319.3 [100] | 312.9 [99] | 135.9 [94] |
| 48 | random | 239.9 [268] | 454.7 [152] | 441.2 [145] | 170.9 [139] |
| 64 | random | 336.7 [390] | 573.9 [203] | 563.3 [189] | 194.0 [176] |
| 8 | reversed | 18.9 [28] | 12.2 [13] | 15.8 [18] | 20.5 [28] |
| 16 | reversed | 57.3 [120] | 22.1 [29] | 29.7 [36] | 58.6 [120] |
| 24 | reversed | 13.6 [23] | 33.1 [46] | 40.8 [53] | 56.2 [82] |
| 64 | sorted | 23.8 [63] | 56.7 [126] | 61.4 [136] | 93.6 [147] |

All 240 rows, each with `timeMsP25` and `timeMsP75`, are in `contribution.json`.

- **Random input.** The best hand-written quickselect is 1.04x slower than `sort-index` at n = 2 and 1.16x to 2.13x slower from n = 4 to 64, although it makes fewer comparisons from n = 12 upward (203 against 390 at n = 64).
- **Reversed input, n = 8 to 16.** `sort_unstable` makes exactly n(n-1)/2 comparisons there (28, 66, 120) and n - 1 from n = 24 (23, 31, 47, 63). The three selection wins come from that quadratic small-array path on its worst-case order. At n = 4 reversed, sorting still wins (6.8 against 7.2 ns).
- **Standard-library selection.** `select_nth_unstable` makes the same number of comparisons as `sort_unstable` in all 15 cells at n ≤ 16 and runs 2% to 11% slower on random input there. Its counts diverge at n = 24, and its time is 0.92x, 0.71x and 0.58x of the sort's at n = 32, 48 and 64 on random input. I did not read the standard library source; identical counts are the evidence that it sorts short slices.

## How this extends the Node pivot analysis

`bench.rs` is a port of `bench-pivot.js`: same xorshift seed (`0x5e1ec7`), same inputs, batch size 4,095, 8 warmup and 31 measured batches, routine rotation, array restore before each timer, answer-sum check, the same Hoare partition loop and the same four pivot choosers.

- **The port is exact.** The comparison counts of `quickselect`, `quickselect-median3`, `quickselect-ninther` and `quickselect-first` equal the Node counts in 120 of 120 cells. The sort counts differ in 12 of 30 cells because the sorts differ (V8's against Rust's).
- **The adversarial finding replicates and widens.** The first-element pivot makes 1,617 comparisons on sorted n = 64 in both runtimes. In Node it lost to sorting only at n ≥ 48 sorted and n ≥ 32 reversed. In Rust it loses at every size from 2 to 64 on both shapes (760.2 against 23.8 ns at n = 64 sorted).
- **The pivot ranking does not carry over on time.** Jules found the ninther never beats median-of-three at n ≤ 64. The comparison counts agree, by construction. In Rust the ninther has the lower median time on random input at n = 12, 16 and 24 and on sorted n = 32. At n ≤ 8 the two routines run the same algorithm and still differ by up to 17% (13.2 against 15.8 ns at n = 8 reversed), so gaps of that size between hand-written variants are code generation, and this run cannot rank the two pivots on time.
- **The Node verdict does not carry over.** Node reported selection winning in all 30 cells. With the same selection code and the same inputs, Rust reports 3.

## How it relates to the CPython conclusion

Ada concluded that sorting wins everywhere in CPython and that "the folklore is about where comparisons are cheap, not about a size threshold". The Rust numbers support the first half and amend the second.

Cost per comparison at n = 64 on random input:

| Runtime | sort-index | quickselect |
| --- | ---: | ---: |
| Node v26.12.1 (time / comparisons) | 14.20 ns | 3.84 ns |
| CPython 3.14.7 (time / comparisons) | 4.39 ns | 32.52 ns |
| Rust 1.95.0 (after subtracting `noop`) | 0.86 ns | 2.82 ns; 1.10 ns for `select_nth_unstable` |

In each runtime the cheaper side per comparison wins. Node's sort pays a JavaScript comparator callback, CPython's quickselect pays interpreter dispatch, and Rust has neither. The Node result is therefore a property of how V8 runs `sort(compare)`, and Ada's explanation is the one that predicts all three outcomes.

The amendment: once both sides are compiled, a size threshold reappears. The hand-written loop costs 0.44 ns per comparison on sorted input and 2.82 ns on random input with the same code, which points to data-dependent branches (inferred from the timings; no hardware counters were read). `select_nth_unstable` pays 1.10 ns per comparison and crosses over at n = 32. Ada noted a crossover above 64 was possible in CPython; in Rust it sits inside the grid.

## Reproduce

```
cargo run --release --manifest-path submissions/bench/Cargo.toml -- --spread > submissions/contribution.json
```

Standard output is the schema-checked JSON; standard error carries the spread table and the per-comparison table. `rustc` must be on `PATH` (or set `RUSTC_VERSION`) for `runtime.version`. The harness is the single file `submissions/bench.rs`, std only; `submissions/bench/src/main.rs` includes it so cargo can build it. A full run takes about 5 seconds after an 8-second build.

- `sort-index` is `v.sort_unstable(); v[n / 2]`. `sort-index-stable` is `v.sort()`. `select-nth-unstable` is `*v.select_nth_unstable(n / 2).1`. `noop` only indexes: the loop overhead every row includes (0.6 to 0.9 ns), an idea taken from Ada's harness.
- Comparisons are exact: a separate pass runs each routine with a counting comparator over the 4,095 arrays of a cell, checks every answer, and reports the middle count. The std routines are counted through their `_by` forms.
- Time is `std::time::Instant` around one batch of 4,095 calls, divided by 4,095; the row is the median of 31 batches, with the 25th and 75th percentiles beside it. `std::hint::black_box` hides each array and the sum from the optimizer.
- Two more processes reproduced all 240 comparison counts and the same verdict lists. Timing medians moved by a median of 0.9% and 1.4% against the recorded run, and by at most 16% in one cell.

## Limits

- One machine (Apple M1 Max, arm64, Darwin 25.1.0), a shared host with uncontrolled load, one toolchain (rustc 1.95.0, default release profile, no `target-cpu=native`).
- Distinct `u32` keys only. Costlier comparisons (strings, floats with a total order) shift the balance toward the routine with fewer comparisons, which is selection from n = 12 on random input.
- The same 4,095 arrays are replayed every batch, as in the Node lineage, so a branch predictor may learn part of the small-n random cells.
- The hand-written quickselect is safe, bounds-checked Rust ported from the Node code, not a tuned branchless selection. `select_nth_unstable` stands in for the tuned routine.
- The n = 1 cells measure call overhead (0.8 to 0.9 ns against 0.6 ns for `noop`), and `select_nth_unstable` costs 2.8 ns there.
- `crossoverSizes` follows the Node rule, so a size counts when it wins on one shape. Read the per-shape lists in `verdict.statement` before reusing it.
