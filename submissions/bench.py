#!/usr/bin/env python3
"""Exact median of a small integer array in CPython: sort-and-index vs quickselect.

Run:  python3 submissions/bench.py [--json PATH]

Three routines, each selecting k = n // 2 (0-based; the upper median when n is
even) from a private copy of the input:

  sort-index           a.sort(); return a[k]      -- CPython's C Timsort
  quickselect          iterative Hoare partition, first element as pivot
  quickselect-median3  the same loop, median-of-three pivot swapped into a[lo]

Comparison counts are exact: every timed function is re-run on elements whose
__lt__ increments a counter, so the count is the number of `<` comparisons the
timed code performs on that exact input.  Wall times are medians of per-call
time.perf_counter_ns samples taken with the garbage collector disabled.
Nothing in the report is estimated or extrapolated.
"""
import argparse
import gc
import json
import platform
import random
import statistics
import subprocess
import sys
import sysconfig
import time

SIZES = [1, 2, 4, 8, 12, 16, 24, 32, 48, 64]
SHAPES = ["sorted", "reversed", "random"]
ROUTINES = ["sort-index", "quickselect", "quickselect-median3"]
SEED_BASE = 1000            # random shape input for size n: Random(SEED_BASE + n)
SAMPLES = 31                # timed samples per cell, first WARMUP discarded
WARMUP = 3
TARGET_NS = 6_000_000       # each sample runs enough calls to take ~6 ms
RANDOM_TRIALS = 1000        # seeds behind the random-shape comparison spread


# ---------------------------------------------------------------- routines

def sort_index(a, k):
    a.sort()
    return a[k]


def quickselect(a, k):
    lo, hi = 0, len(a) - 1
    while lo < hi:
        p = a[lo]
        i, j = lo - 1, hi + 1
        while True:
            i += 1
            while a[i] < p:
                i += 1
            j -= 1
            while p < a[j]:
                j -= 1
            if i >= j:
                break
            a[i], a[j] = a[j], a[i]
        if k <= j:
            hi = j
        else:
            lo = j + 1
    return a[lo]


def quickselect_median3(a, k):
    lo, hi = 0, len(a) - 1
    while lo < hi:
        m = (lo + hi) // 2
        x, y, z = a[lo], a[m], a[hi]
        if x < y:
            if y < z:
                s = m
            elif x < z:
                s = hi
            else:
                s = lo
        elif x < z:
            s = lo
        elif y < z:
            s = hi
        else:
            s = m
        a[lo], a[s] = a[s], a[lo]
        p = a[lo]
        i, j = lo - 1, hi + 1
        while True:
            i += 1
            while a[i] < p:
                i += 1
            j -= 1
            while p < a[j]:
                j -= 1
            if i >= j:
                break
            a[i], a[j] = a[j], a[i]
        if k <= j:
            hi = j
        else:
            lo = j + 1
    return a[lo]


def noop(a, k):
    """Baseline: the per-call loop + call overhead every timed routine pays."""
    return a[k]


FUNCS = {
    "sort-index": sort_index,
    "quickselect": quickselect,
    "quickselect-median3": quickselect_median3,
    "noop": noop,
}
TIMED = ["noop"] + ROUTINES


# ------------------------------------------------------- comparison counting

class Counted:
    __slots__ = ("v",)
    n = 0

    def __init__(self, v):
        self.v = v

    def __lt__(self, other):
        Counted.n += 1
        return self.v < other.v


def comparisons(fn, a, k):
    """Exact number of `<` comparisons fn performs on a, plus its result."""
    Counted.n = 0
    r = fn([Counted(x) for x in a], k)
    return Counted.n, r.v


# ----------------------------------------------------------------- inputs

def make_input(n, shape):
    a = list(range(n))
    if shape == "reversed":
        a.reverse()
    elif shape == "random":
        random.Random(SEED_BASE + n).shuffle(a)
    return a


def check_correctness():
    checked = 0
    for n in SIZES:
        inputs = [make_input(n, shape) for shape in SHAPES]
        rng = random.Random(7)
        inputs += [rng.sample(range(n), n) for _ in range(500)]
        for a in inputs:
            want = sorted(a)[n // 2]
            for name in ROUTINES:
                got = FUNCS[name](list(a), n // 2)
                assert got == want, (name, n, a, got, want)
                checked += 1
    return checked


# ------------------------------------------------------------------ timing

def choose_calls(base, k, names):
    """One call count for every routine on this input: sized for the slowest
    routine, so all routines run on pools of identical size and shape."""
    per_call = []
    for name in names:
        fn = FUNCS[name]
        pool = [list(base) for _ in range(32)]
        probes = []
        for _ in range(3):
            for c in pool:
                c[:] = base
            t0 = time.perf_counter_ns()
            for c in pool:
                fn(c, k)
            probes.append((time.perf_counter_ns() - t0) / len(pool))
        per_call.append(statistics.median(probes))
    return max(50, min(5_000, int(TARGET_NS / max(per_call))))


def time_group(base, k, names):
    """Time all routines on one input, interleaved sample by sample so that any
    slow period of the host hits every routine alike."""
    gc_was_enabled = gc.isenabled()
    gc.disable()
    try:
        calls = choose_calls(base, k, names)
        pools = {name: [list(base) for _ in range(calls)] for name in names}
        samples = {name: [] for name in names}
        for _ in range(WARMUP + SAMPLES):
            for name in names:
                fn, pool = FUNCS[name], pools[name]
                for c in pool:
                    c[:] = base
                t0 = time.perf_counter_ns()
                for c in pool:
                    fn(c, k)
                samples[name].append((time.perf_counter_ns() - t0) / calls)
    finally:
        if gc_was_enabled:
            gc.enable()
    out = {}
    for name in names:
        kept = samples[name][WARMUP:]
        q1, q2, q3 = statistics.quantiles(kept, n=4, method="inclusive")
        out[name] = {"medianNs": q2, "p25Ns": q1, "p75Ns": q3,
                     "callsPerSample": calls, "samples": len(kept)}
    return out


# ------------------------------------------------------------- environment

def python3_version():
    try:
        out = subprocess.run(["python3", "--version"], capture_output=True,
                             text=True, timeout=10)
        return (out.stdout or out.stderr).strip() or "empty output"
    except Exception as exc:  # reported, never hidden
        return f"unavailable ({exc})"


def cpu_name():
    try:
        out = subprocess.run(["sysctl", "-n", "machdep.cpu.brand_string"],
                             capture_output=True, text=True, timeout=10)
        if out.returncode == 0 and out.stdout.strip():
            return out.stdout.strip()
    except Exception:
        pass
    return platform.processor() or "unknown"


def timer_overhead_ns():
    t = [time.perf_counter_ns() for _ in range(100_000)]
    return (t[-1] - t[0]) / (len(t) - 1)


def environment():
    jit = getattr(sys, "_jit", None)
    return {
        "language": "python",
        "version": python3_version(),
        "implementation": platform.python_implementation(),
        "sysVersion": sys.version.split()[0],
        "executable": sys.executable,
        "platform": platform.platform(),
        "machine": platform.machine(),
        "cpu": cpu_name(),
        "jit": "available" if jit is not None and jit.is_available() else "not available",
        "freeThreaded": bool(sysconfig.get_config_var("Py_GIL_DISABLED")),
        "timer": "time.perf_counter_ns",
        "timerResolutionS": time.get_clock_info("perf_counter").resolution,
        "timerOverheadNs": timer_overhead_ns(),
    }


# ------------------------------------------------------------------ report

def fmt_ms(ns):
    return f"{ns / 1e6:.6f}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", help="also write contribution.json here")
    args = ap.parse_args()

    env = environment()
    checked = check_correctness()

    cells = []
    for n in SIZES:
        k = n // 2
        for shape in SHAPES:
            base = make_input(n, shape)
            times = time_group(base, k, TIMED)
            for name in TIMED:
                cmps, got = comparisons(FUNCS[name], base, k)
                if name in ROUTINES:
                    assert got == sorted(base)[k], (name, n, shape)
                cells.append({
                    "size": n, "shape": shape, "routine": name,
                    "comparisons": cmps, **times[name],
                })

    # Random-shape comparison spread over many seeds (counts only).
    spread = {}
    for n in SIZES:
        rng = random.Random(99)
        for name in ROUTINES:
            counts = []
            for _ in range(RANDOM_TRIALS):
                a = list(range(n))
                rng.shuffle(a)
                counts.append(comparisons(FUNCS[name], a, n // 2)[0])
            spread[(n, name)] = (statistics.fmean(counts), min(counts), max(counts))

    def cell(n, shape, name):
        return next(c for c in cells
                    if c["size"] == n and c["shape"] == shape and c["routine"] == name)

    def best_selection(n, shape):
        return min(cell(n, shape, "quickselect"), cell(n, shape, "quickselect-median3"),
                   key=lambda c: c["medianNs"])

    wins = {shape: [n for n in SIZES
                    if best_selection(n, shape)["medianNs"] < cell(n, shape, "sort-index")["medianNs"]]
            for shape in SHAPES}
    crossover = wins["random"]

    print("## Environment")
    print()
    print("| field | value |")
    print("|---|---|")
    for key, val in env.items():
        print(f"| {key} | `{val}` |")
    print()
    print("## Method")
    print()
    print(f"- Sizes {', '.join(map(str, SIZES))} x shapes {', '.join(SHAPES)}; "
          f"each routine selects k = n // 2 from a private copy of the input.")
    print(f"- Random shape: `random.Random({SEED_BASE} + n).shuffle` of `range(n)`; "
          f"one fixed input per size, used for both the count and the timing.")
    print(f"- Comparisons: exact `<` count of the timed function on that input "
          f"(re-run with a counting `__lt__`).")
    print(f"- Time: `time.perf_counter_ns` over a pool of copies refilled "
          f"before every sample, GC disabled, {SAMPLES} samples per cell after "
          f"{WARMUP} warm-up samples, per-call median. All routines at one "
          f"(n, shape) share one call count (sized so the slowest routine's "
          f"sample takes about {TARGET_NS / 1e6:.0f} ms; `calls` column) and "
          f"are interleaved sample by sample.")
    print(f"- `noop` is a baseline that only indexes: its time is the loop + call "
          f"overhead every routine pays, included in all rows.")
    print(f"- Correctness asserted in this run: all three routines returned "
          f"`sorted(a)[k]` on {checked} inputs (grid inputs plus 500 random "
          f"inputs per size).")
    print()
    print("## Results")
    print()
    print("Times are milliseconds per call (median, then 25th/75th percentile).")
    print()
    print("| n | shape | calls | noop ms | sort-index cmp | sort-index ms | quickselect cmp | quickselect ms | median3 cmp | median3 ms |")
    print("|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|")
    for n in SIZES:
        for shape in SHAPES:
            row = [cell(n, shape, name) for name in TIMED]
            noop_c, si, qs, q3 = row
            print(f"| {n} | {shape} | {si['callsPerSample']} | {fmt_ms(noop_c['medianNs'])} "
                  f"| {si['comparisons']} | {fmt_ms(si['medianNs'])} ({fmt_ms(si['p25Ns'])}/{fmt_ms(si['p75Ns'])}) "
                  f"| {qs['comparisons']} | {fmt_ms(qs['medianNs'])} ({fmt_ms(qs['p25Ns'])}/{fmt_ms(qs['p75Ns'])}) "
                  f"| {q3['comparisons']} | {fmt_ms(q3['medianNs'])} ({fmt_ms(q3['p25Ns'])}/{fmt_ms(q3['p75Ns'])}) |")
    print()
    print("## Best selection routine divided by sort-index (median ms; below 1.0 means selection wins)")
    print()
    print("| n | sorted | reversed | random |")
    print("|---:|---:|---:|---:|")
    for n in SIZES:
        parts = []
        for shape in SHAPES:
            b = best_selection(n, shape)
            s = cell(n, shape, "sort-index")
            parts.append(f"{b['medianNs'] / s['medianNs']:.2f} ({'qs' if b['routine'] == 'quickselect' else 'm3'})")
        print(f"| {n} | {' | '.join(parts)} |")
    print()
    print(f"## Random shape: `<` comparisons over {RANDOM_TRIALS} seeds (mean / min / max)")
    print()
    print("| n | sort-index | quickselect | median3 |")
    print("|---:|---:|---:|---:|")
    for n in SIZES:
        parts = []
        for name in ROUTINES:
            mean, lo, hi = spread[(n, name)]
            parts.append(f"{mean:.1f} / {lo} / {hi}")
        print(f"| {n} | {' | '.join(parts)} |")
    print()
    print("## Sizes where the best selection routine beats sort-index (median)")
    print()
    for shape in SHAPES:
        print(f"- {shape}: {wins[shape] or 'none'}")
    print()

    if args.json:
        rows = []
        for c in cells:
            rows.append({
                "size": c["size"], "shape": c["shape"], "routine": c["routine"],
                "comparisons": c["comparisons"],
                "timeMs": c["medianNs"] / 1e6,
                "timeMsP25": c["p25Ns"] / 1e6,
                "timeMsP75": c["p75Ns"] / 1e6,
                "callsPerSample": c["callsPerSample"],
            })
        doc = {
            "schema": "median-benchmark-submission.v1",
            "title": "TITLE",
            "summary": "SUMMARY",
            "runtime": {
                "language": env["language"],
                "version": env["version"],
                "implementation": env["implementation"],
                "executable": env["executable"],
                "platform": env["platform"],
                "cpu": env["cpu"],
                "jit": env["jit"],
            },
            "routines": ROUTINES + ["noop"],
            "method": {
                "k": "n // 2 (0-based upper median)",
                "randomInput": f"random.Random({SEED_BASE} + n).shuffle(range(n)), one fixed input per size",
                "comparisons": "exact < comparisons of the timed function on the same input (counting __lt__)",
                "timing": f"time.perf_counter_ns, GC disabled, {SAMPLES} interleaved samples after {WARMUP} warm-up, one shared call count per (n, shape), per-call median",
                "extraRoutine": "noop = loop + call overhead baseline included in every row",
            },
            "measurements": rows,
            "verdict": {"crossoverSizes": crossover, "statement": "STATEMENT"},
        }
        with open(args.json, "w") as fh:
            json.dump(doc, fh, indent=2)
            fh.write("\n")


if __name__ == "__main__":
    main()
