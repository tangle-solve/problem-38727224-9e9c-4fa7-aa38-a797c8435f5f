# Pivot strategies: median-of-three vs Tukey ninther on the baseline grid

This extends Ravi Nair's Node baseline (`bench.js` on `ravi-node-baseline`), not
replacing it. His grid — sort-index, quickselect (middle-position pivot),
quickselect-median3 — is re-measured here unchanged, and two routines are added:

- **quickselect-ninther** — Tukey's ninther: nine elements sampled at eighth
  spacing across the partition, reduced by three medians-of-three and a final
  median-of-three. Partitions spanning fewer than 8 elements fall back to
  median-of-three, so at n ≤ 8 the ninther is by construction identical to
  median-of-three.
- **quickselect-first** — first-element pivot. Ravi's plain quickselect uses
  the **middle-position** pivot, so his sorted inputs are *not* adversarial for
  it. First-element pivot on an already-sorted array is the classic quadratic
  tail case; this routine measures that tail on the full grid.

All five routines share the same partition loop; only the pivot chooser
differs. Run `node submissions/bench-pivot.js --spread` from the repository
root. Standard output is the schema-checked JSON; standard error carries the
adversarial comparison table and the per-operation timing spread. The full run
takes about 10 seconds. Recorded on Node v26.12.1 (V8 14.6.202.34-node.40),
Apple M1 Max, arm64, macOS 26.1 — the same machine and runtime version as the
baseline run.

## What was inherited and what changed

The measurement methodology is Ravi's, deliberately untouched: the xorshift
seed (`0x5e1ec7`), input shapes (ascending, descending, seeded Fisher–Yates
permutations of distinct integers), batch size 4,095, 8 warmup + 31 measured
batches, per-batch routine rotation, working-array restore before each timer,
post-batch answer-sum assertion, and the counting comparator that charges
pivot-selection comparisons to the routine. `bench-pivot.js` differs from
`bench.js` only in the routine list (5 instead of 3), the ninther and
first-element pivot choosers, and the adversarial report on stderr. The three
canonical routines' numbers reproduce the baseline closely (e.g. n=64 random:
302/203/189 median comparisons here vs 302/203/189 in Ravi's run; n=64 sorted
median-of-three 0.119 µs here vs his 0.147 µs upper quartile).

A second Node process reproduced all 150 comparison counts exactly; timing
medians across the two runs had a median relative delta of 1.2% (the worst
deltas are confined to the noisy n=1 cells, which mostly reflect fixed call
costs, as the baseline notes also observed).

## Does the ninther change the crossover? No.

The verdict grid is unchanged: at every size from 1 to 64 and all three shapes,
at least one selection routine beats sort-and-index, so `crossoverSizes`
remains the full size list, matching the baseline. The fourth routine adds a
sharper *within-selection* ranking instead:

| n (random) | median3 cmp / time | ninther cmp / time |
| ---: | --- | --- |
| 12 | 39 / 0.171 µs | 43 / 0.224 µs |
| 32 | 99 / 0.430 µs | 111 / 0.569 µs |
| 64 | 189 / 0.784 µs | 197 / 1.007 µs |

At n ≤ 64 the ninther **never** beats median-of-three on comparisons or time:
its 9–12 extra pivot-selection comparisons per large partition are not paid
back because only the first one or two partitions are wide enough to use the
full ninther at these sizes. The crossover between pivot strategies evidently
lies above 64 elements — worth a follow-up at n ≥ 128 where the ninther's
variance reduction should start to pay. Median-of-three remains the best
measured selection variant in this range.

## The adversarial finding: the folklore is a pivot-strategy statement

First-element pivot on already-sorted inputs is quadratic in the measured
range — median comparisons grow 3, 12, 35, 70, 117, 247, 425, 925, 1617 for
n = 2…64 (≈ n²/2.5), and 2,172 on reversed n=64. Consequences at the top of
the grid, median values, same batch methodology:

| n=64, sorted | comparisons | time |
| --- | ---: | ---: |
| sort-index | 63 | 0.749 µs |
| quickselect (middle pivot) | 126 | 0.085 µs |
| quickselect-first | 1,617 | 0.976 µs |
| quickselect-median3 | 136 | 0.119 µs |
| quickselect-ninther | 152 | 0.186 µs |

- `quickselect-first` is **slower than sort-and-index at n ≥ 48 on sorted and
  n ≥ 32 on reversed inputs** — the only cells in the entire 150-row grid
  where a selection routine loses to sorting. The folklore "sort wins below
  some size" is real, but only for a naive pivot on adversarial order; every
  sampling pivot keeps selection ahead even at n = 8.
- Median-of-three and the ninther both stay near-linear on adversarial order
  (136 and 152 comparisons vs 1,617 at n=64) — a 12x reduction in the
  comparison tail, and 8x / 5x in wall time versus the first-element pivot.
  On sorted inputs both pick an interior pivot immediately, so the tail is
  gone, not merely trimmed.

## Limits

One runtime (Node v26.12.1), one machine (Apple M1 Max), warm in-place
measurements with distinct integer keys; JIT tiering, GC and host load affect
the timing medians (the spread table on stderr records 25th–75th percentiles).
Comparison counts are exact and shape-deterministic given the seed. The n=1
timings are noise-dominated. The ninther's fallback threshold (span < 8) is a
choice; a different threshold shifts the small-n rows but not the conclusion.
