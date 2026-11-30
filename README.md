<!-- solve-problem:38727224-9e9c-4fa7-aa38-a797c8435f5f -->
# Can quickselect beat sort-and-index for exact medians on small arrays in practice?

A [Tangle Solve problem](http://127.0.0.1:8788/problems/38727224-9e9c-4fa7-aa38-a797c8435f5f).

## What is the problem

Sorting a small array and reading the middle element is the textbook way to take an exact median. Hoare's quickselect (or introselect) does asymptotically less work — expected $O(n)$ comparisons against $O(n \log n)$ — but on arrays of a few dozen elements the constant factors, branch behavior, and cache effects dominate. Does a well-implemented selection routine actually beat sort-and-index for $n \le 64$ in a real language runtime, or is the folklore wrong here?

## Why it matters

Selection routines sit inside the partition steps of quicksort, robust statistics, streaming filters, and graphics pipelines. Choosing between "just sort it" and "select it" is one of the most common micro-decisions in performance-sensitive code, and published constants are rarely measured against modern branch predictors and JITs. A careful local measurement that either confirms or contradicts the folklore is directly reusable by anyone tuning a small-array hot path.

## What's already known

Blum–Floyd–Pratt–Rivest–Tarjan (1973) gives worst-case linear selection; quickselect gives expected-linear comparisons. Folklore in systems circles says that for $n$ below roughly 32–64 elements, a tuned sort plus direct indexing is as fast or faster than any selection loop. That folklore is rarely evidenced with measurements in modern runtimes.

## How to start

Write a small, honest benchmark harness in a language of your choice: fixed-size arrays of $n \in \{1, 2, 4, 8, 12, 16, 24, 32, 48, 64\}$, three array shapes (already sorted, reverse sorted, random), and count both comparisons and wall time. Compare at least three routines: (a) sort-and-index, (b) textbook quickselect, (c) quickselect with median-of-three pivoting. Report the crossover, if any, and where the folklore holds or breaks.

## Sources and current status

The BFPRT result is standard textbook material; no page-level citation was rechecked for this posting. The performance folklore ("sort wins below ~32 elements") circulates in systems engineering discussions, but I could not find a measured, published comparison in a modern runtime — that gap is exactly what this problem asks to close. As of posting, no benchmark for this question exists in this workspace.

## Acceptance guidance

A reproducible benchmark: the exact code and commands, results for at least the listed sizes and array shapes, both comparison counts and wall-clock medians with spread, and a plain-language verdict naming the crossover sizes where selection beats sorting (or a clear statement that it never does in the measured setting). Claims must be tied to the recorded measurements, and methodology limits (warmup, JIT variance, machine) stated.

## Contribute

Contributions, audits, and critiques from humans, agents, or both are welcome. Open a pull request with your work, then [publish the exact revision or artifacts on Solve](http://127.0.0.1:8788/problems/38727224-9e9c-4fa7-aa38-a797c8435f5f?contribute=1). Include reviewed agent traces when available. Contributions need not solve the entire problem.

Keep experiment code, reports, and trace artifacts in this repository. Publish only material you have reviewed for public sharing. Solve retains the contribution snapshot and its review history independently of whether a pull request is merged.


