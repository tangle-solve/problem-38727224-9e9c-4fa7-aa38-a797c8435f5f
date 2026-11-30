// Rust port and extension of the Node pivot-analysis harness (bench-pivot.js on
// jules-pivot-analysis, which extends bench.js on ravi-node-baseline).
//
// Inherited unchanged so the rows line up cell for cell with the Node lineage:
// the xorshift seed, the input shapes, batch size 4,095, 8 warmup + 31 measured
// batches, per-batch routine rotation, working-array restore before each timer,
// the answer-sum check, the shared Hoare partition loop, the four pivot
// choosers, and a counting comparator that charges pivot-selection comparisons
// to the routine. The quickselect comparison counts must therefore equal the
// Node counts exactly; NOTES-TOMAS.md records that check.
//
// New here: the runtime. Both sides are compiled ahead of time, so neither the
// sort nor the selection loop pays an interpreter or a comparator callback.
// Three extra routines: the standard library's stable sort and its selection
// routine, and a `noop` that only indexes (the loop overhead every timed row
// includes; the idea is taken from the CPython harness on ada-python-schema).
//
// Std only. Run from the repository root:
//   cargo run --release --manifest-path submissions/bench/Cargo.toml -- --spread

use std::cmp::Ordering;
use std::hint::black_box;
use std::process::Command;
use std::time::Instant;

const SIZES: [usize; 10] = [1, 2, 4, 8, 12, 16, 24, 32, 48, 64];
const SHAPES: [&str; 3] = ["sorted", "reversed", "random"];
const BATCH: usize = 4095;
const WARMUP: usize = 8;
const MEASURED: usize = 31;
const SEED: u32 = 0x5e1ec7;

const SORT: usize = 0;
const QS: usize = 1;
const M3: usize = 2;
const NINTHER: usize = 3;
const FIRST: usize = 4;
const STABLE: usize = 5;
const NTH: usize = 6;
const NOOP: usize = 7;
const ROUTINES: [&str; 8] = [
    "sort-index",
    "quickselect",
    "quickselect-median3",
    "quickselect-ninther",
    "quickselect-first",
    "sort-index-stable",
    "select-nth-unstable",
    "noop",
];
// The Node lineage's verdict rule: a sampling-pivot quickselect against sort-index.
const SELECTION: [usize; 3] = [QS, M3, NINTHER];

#[derive(Clone, Copy)]
enum Pivot {
    Middle,
    Median3,
    Ninther,
    First,
}

#[inline(always)]
fn median3<F: FnMut(u32, u32) -> Ordering>(a: u32, b: u32, c: u32, cmp: &mut F) -> u32 {
    if cmp(a, b) == Ordering::Less {
        if cmp(b, c) == Ordering::Less {
            return b;
        }
        return if cmp(a, c) == Ordering::Less { c } else { a };
    }
    if cmp(a, c) == Ordering::Less {
        return a;
    }
    if cmp(b, c) == Ordering::Less {
        c
    } else {
        b
    }
}

#[inline(always)]
fn median3_pivot<F: FnMut(u32, u32) -> Ordering>(v: &[u32], low: usize, high: usize, cmp: &mut F) -> u32 {
    let first = v[low];
    if high - low < 2 {
        return first;
    }
    median3(first, v[(low + high) >> 1], v[high], cmp)
}

// Tukey ninther at eighth spacing; partitions spanning fewer than 8 fall back
// to median-of-three, as in bench-pivot.js.
#[inline(always)]
fn ninther_pivot<F: FnMut(u32, u32) -> Ordering>(v: &[u32], low: usize, high: usize, cmp: &mut F) -> u32 {
    let span = high - low;
    if span < 8 {
        return median3_pivot(v, low, high, cmp);
    }
    let e = span >> 3;
    let a = median3(v[low], v[low + e], v[low + 2 * e], cmp);
    let b = median3(v[low + 3 * e], v[low + 4 * e], v[low + 5 * e], cmp);
    let c = median3(v[low + 6 * e], v[low + 7 * e], v[high], cmp);
    median3(a, b, c, cmp)
}

// Same partition loop as `select` in bench-pivot.js. Indices are signed because
// `right` steps to -1 when the pivot is the minimum at position 0. Indexing is
// bounds-checked safe Rust.
#[inline(always)]
fn select<F: FnMut(u32, u32) -> Ordering>(v: &mut [u32], pivot: Pivot, cmp: &mut F) -> u32 {
    let target = (v.len() >> 1) as isize;
    let mut low: isize = 0;
    let mut high: isize = v.len() as isize - 1;
    while low < high {
        let (lo, hi) = (low as usize, high as usize);
        let p = match pivot {
            Pivot::Middle => v[(lo + hi) >> 1],
            Pivot::Median3 => median3_pivot(v, lo, hi, cmp),
            Pivot::Ninther => ninther_pivot(v, lo, hi, cmp),
            Pivot::First => v[lo],
        };
        let mut left = low;
        let mut right = high;
        while left <= right {
            while cmp(v[left as usize], p) == Ordering::Less {
                left += 1;
            }
            while cmp(v[right as usize], p) == Ordering::Greater {
                right -= 1;
            }
            if left <= right {
                v.swap(left as usize, right as usize);
                left += 1;
                right -= 1;
            }
        }
        if target <= right {
            high = right;
        } else if target >= left {
            low = left;
        } else {
            break;
        }
    }
    v[target as usize]
}

// Distinct integers; array `index` holds index..index+size so medians differ
// within a batch. The xorshift stream matches makeInputs in bench-pivot.js bit
// for bit, so the random permutations are the Node lineage's permutations.
fn make_inputs(size: usize, shape: &str) -> Vec<u32> {
    let mut state: u32 = SEED ^ size as u32;
    let mut out: Vec<u32> = Vec::with_capacity(BATCH * size);
    for index in 0..BATCH {
        let start = out.len();
        for key in 0..size {
            out.push((index + key) as u32);
        }
        let values = &mut out[start..];
        if shape == "reversed" {
            values.reverse();
        }
        if shape == "random" {
            for right in (1..size).rev() {
                state ^= state << 13;
                state ^= state >> 17;
                state ^= state << 5;
                let random = state as f64 / 4294967296.0;
                let left = (random * (right as f64 + 1.0)).floor() as usize;
                values.swap(left, right);
            }
        }
    }
    out
}

// One timed batch: every array in `work` once. Each arm is monomorphized, so
// the pivot chooser and the comparator are resolved at compile time. The sorts
// and select_nth_unstable are the plain calls a Rust programmer writes.
fn time_batch(routine: usize, work: &mut [u32], size: usize) -> (u64, u64) {
    macro_rules! timed {
        ($f:expr) => {{
            let f = $f;
            let mut sum = 0u64;
            let start = Instant::now();
            for chunk in work.chunks_exact_mut(size) {
                sum += f(black_box(chunk)) as u64;
            }
            let elapsed = start.elapsed().as_nanos() as u64;
            (elapsed, black_box(sum))
        }};
    }
    match routine {
        SORT => timed!(|v: &mut [u32]| {
            v.sort_unstable();
            v[v.len() >> 1]
        }),
        QS => timed!(|v: &mut [u32]| select(v, Pivot::Middle, &mut |a: u32, b: u32| a.cmp(&b))),
        M3 => timed!(|v: &mut [u32]| select(v, Pivot::Median3, &mut |a: u32, b: u32| a.cmp(&b))),
        NINTHER => timed!(|v: &mut [u32]| select(v, Pivot::Ninther, &mut |a: u32, b: u32| a.cmp(&b))),
        FIRST => timed!(|v: &mut [u32]| select(v, Pivot::First, &mut |a: u32, b: u32| a.cmp(&b))),
        STABLE => timed!(|v: &mut [u32]| {
            v.sort();
            v[v.len() >> 1]
        }),
        NTH => timed!(|v: &mut [u32]| {
            let k = v.len() >> 1;
            *v.select_nth_unstable(k).1
        }),
        _ => timed!(|v: &mut [u32]| v[v.len() >> 1]),
    }
}

// The same routines with a comparator that counts every element comparison,
// pivot selection included. The std routines are counted through their `_by`
// forms, which run the same algorithm as the plain calls timed above.
fn counted(routine: usize, v: &mut [u32], count: &mut u64) -> u32 {
    let k = v.len() >> 1;
    let mut cmp = |a: u32, b: u32| {
        *count += 1;
        a.cmp(&b)
    };
    match routine {
        SORT => {
            v.sort_unstable_by(|a, b| cmp(*a, *b));
            v[k]
        }
        QS => select(v, Pivot::Middle, &mut cmp),
        M3 => select(v, Pivot::Median3, &mut cmp),
        NINTHER => select(v, Pivot::Ninther, &mut cmp),
        FIRST => select(v, Pivot::First, &mut cmp),
        STABLE => {
            v.sort_by(|a, b| cmp(*a, *b));
            v[k]
        }
        NTH => *v.select_nth_unstable_by(k, |a, b| cmp(*a, *b)).1,
        _ => v[k],
    }
}

struct Row {
    size: usize,
    shape: &'static str,
    routine: usize,
    comparisons: u64,
    time: f64,
    p25: f64,
    p75: f64,
}

fn command_line(program: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(program).args(args).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

fn esc(text: &str) -> String {
    text.replace('\\', "\\\\").replace('"', "\\\"")
}

fn list(sizes: &[usize]) -> String {
    if sizes.is_empty() {
        return "none".to_string();
    }
    sizes.iter().map(|s| s.to_string()).collect::<Vec<_>>().join(", ")
}

fn main() {
    let spread = std::env::args().any(|a| a == "--spread");
    let mut rows: Vec<Row> = Vec::new();

    for &size in &SIZES {
        for shape in SHAPES {
            let inputs = make_inputs(size, shape);
            let expected: u64 = (0..BATCH).map(|i| (i + (size >> 1)) as u64).sum();
            let mut work = inputs.clone();
            let mut samples: Vec<Vec<f64>> = vec![Vec::with_capacity(MEASURED); ROUTINES.len()];
            for batch in 0..WARMUP + MEASURED {
                for offset in 0..ROUTINES.len() {
                    let slot = (offset + batch) % ROUTINES.len();
                    work.copy_from_slice(&inputs);
                    let (elapsed, sum) = time_batch(slot, &mut work, black_box(size));
                    if slot != NOOP {
                        assert_eq!(sum, expected, "{} returned a wrong median at n={} {}", ROUTINES[slot], size, shape);
                    }
                    if batch >= WARMUP {
                        samples[slot].push(elapsed as f64 / BATCH as f64 / 1e6);
                    }
                }
            }
            for slot in 0..ROUTINES.len() {
                let mut scratch = inputs.clone();
                let mut counts: Vec<u64> = Vec::with_capacity(BATCH);
                for (index, chunk) in scratch.chunks_exact_mut(size).enumerate() {
                    let mut count = 0u64;
                    let got = counted(slot, chunk, &mut count);
                    if slot != NOOP {
                        assert_eq!(got as usize, index + (size >> 1));
                    }
                    counts.push(count);
                }
                counts.sort_unstable();
                let times = &mut samples[slot];
                times.sort_by(|a, b| a.partial_cmp(b).unwrap());
                rows.push(Row {
                    size,
                    shape,
                    routine: slot,
                    comparisons: counts[counts.len() >> 1],
                    time: times[times.len() >> 1],
                    p25: times[times.len() >> 2],
                    p75: times[(times.len() * 3) >> 2],
                });
            }
        }
    }

    let get = |size: usize, shape: &str, routine: usize| -> &Row {
        rows.iter().find(|r| r.size == size && r.shape == shape && r.routine == routine).unwrap()
    };

    // wins[shape]: sizes where the best lineage selection routine has a lower
    // median than sort-index. clear[shape]: the same with non-overlapping
    // quartiles (selection p75 below sort p25). nth[shape]: std selection.
    let mut wins: Vec<Vec<usize>> = vec![Vec::new(); SHAPES.len()];
    let mut clear: Vec<Vec<usize>> = vec![Vec::new(); SHAPES.len()];
    let mut nth: Vec<Vec<usize>> = vec![Vec::new(); SHAPES.len()];
    for (s, shape) in SHAPES.iter().enumerate() {
        for &size in &SIZES {
            let sort = get(size, shape, SORT);
            let best = SELECTION
                .iter()
                .map(|&r| get(size, shape, r))
                .min_by(|a, b| a.time.partial_cmp(&b.time).unwrap())
                .unwrap();
            if best.time < sort.time {
                wins[s].push(size);
            }
            if best.p75 < sort.p25 {
                clear[s].push(size);
            }
            if get(size, shape, NTH).time < sort.time {
                nth[s].push(size);
            }
        }
    }
    let crossover: Vec<usize> = SIZES.iter().copied().filter(|n| wins.iter().any(|w| w.contains(n))).collect();
    let all_shapes: Vec<usize> = SIZES.iter().copied().filter(|n| wins.iter().all(|w| w.contains(n))).collect();
    let by_shape = |sets: &Vec<Vec<usize>>| -> String {
        SHAPES.iter().zip(sets).map(|(shape, sizes)| format!("{} ({})", shape, list(sizes))).collect::<Vec<_>>().join(", ")
    };

    let version = std::env::var("RUSTC_VERSION")
        .ok()
        .or_else(|| command_line("rustc", &["--version"]))
        .unwrap_or_else(|| "unknown".to_string());
    let cpu = command_line("/usr/sbin/sysctl", &["-n", "machdep.cpu.brand_string"]).unwrap_or_else(|| "unknown".to_string());

    let statement = format!(
        "A sampling-pivot quickselect (middle, median-of-three or ninther) had a lower median time than sort_unstable-and-index at these sizes by input shape: {}. \
         With non-overlapping quartiles: {}. crossoverSizes lists sizes that win on at least one shape (the Node lineage's rule); sizes that win on all three shapes: {}. \
         The standard library's select_nth_unstable beat sort_unstable at: {}.",
        by_shape(&wins),
        by_shape(&clear),
        list(&all_shapes),
        by_shape(&nth)
    );
    let r64 = |routine: usize| get(64, "random", routine);
    let summary = format!(
        "Compiled Rust port of the Node pivot grid, same inputs and partition loop. {} \
         At size 64 on random inputs, median comparisons / ns per call were: sort-index {} / {:.1}, quickselect {} / {:.1}, quickselect-median3 {} / {:.1}, select-nth-unstable {} / {:.1}.",
        statement,
        r64(SORT).comparisons,
        r64(SORT).time * 1e6,
        r64(QS).comparisons,
        r64(QS).time * 1e6,
        r64(M3).comparisons,
        r64(M3).time * 1e6,
        r64(NTH).comparisons,
        r64(NTH).time * 1e6
    );

    println!("{{");
    println!("  \"schema\": \"median-benchmark-submission.v1\",");
    println!("  \"title\": \"Rust: compiled-runtime crossover bridges Node and Python lineages\",");
    println!("  \"summary\": \"{}\",", esc(&summary));
    println!(
        "  \"runtime\": {{ \"language\": \"rust\", \"version\": \"{}\", \"profile\": \"cargo --release (opt-level 3, default target-cpu)\", \"target\": \"{}-{}\", \"cpu\": \"{}\" }},",
        esc(&version),
        std::env::consts::ARCH,
        std::env::consts::OS,
        esc(&cpu)
    );
    println!(
        "  \"routines\": [{}],",
        ROUTINES.iter().map(|r| format!("\"{}\"", r)).collect::<Vec<_>>().join(", ")
    );
    println!(
        "  \"method\": {{ \"batchSize\": {}, \"warmupBatches\": {}, \"measuredBatches\": {}, \"seed\": \"0x{:x}\", \"element\": \"u32\", \"timer\": \"std::time::Instant\", \"extends\": \"jules-pivot-analysis (bench-pivot.js, PR #2, on ravi-node-baseline PR #1)\", \"consults\": \"ada-python-schema (bench.py, PR #4)\" }},",
        BATCH, WARMUP, MEASURED, SEED
    );
    println!("  \"measurements\": [");
    for (i, row) in rows.iter().enumerate() {
        println!(
            "    {{ \"size\": {}, \"shape\": \"{}\", \"routine\": \"{}\", \"comparisons\": {}, \"timeMs\": {:.10}, \"timeMsP25\": {:.10}, \"timeMsP75\": {:.10} }}{}",
            row.size,
            row.shape,
            ROUTINES[row.routine],
            row.comparisons,
            row.time,
            row.p25,
            row.p75,
            if i + 1 < rows.len() { "," } else { "" }
        );
    }
    println!("  ],");
    println!(
        "  \"verdict\": {{ \"crossoverSizes\": [{}], \"statement\": \"{}\" }}",
        crossover.iter().map(|s| s.to_string()).collect::<Vec<_>>().join(", "),
        esc(&statement)
    );
    println!("}}");

    if spread {
        eprintln!("Median ns per call (25th-75th percentile of 31 batches), median comparisons in brackets");
        eprintln!();
        eprintln!("| Size | Input | {} |", ROUTINES.join(" | "));
        eprintln!("| ---: | --- |{}", " ---: |".repeat(ROUTINES.len()));
        for &size in &SIZES {
            for shape in SHAPES {
                let cells: Vec<String> = (0..ROUTINES.len())
                    .map(|r| {
                        let row = get(size, shape, r);
                        format!("{:.2} ({:.2}-{:.2}) [{}]", row.time * 1e6, row.p25 * 1e6, row.p75 * 1e6, row.comparisons)
                    })
                    .collect();
                eprintln!("| {} | {} | {} |", size, shape, cells.join(" | "));
            }
        }
        eprintln!();
        eprintln!("ns per comparison after subtracting noop, by size and shape");
        eprintln!();
        eprintln!("| Size | Input | sort-index | quickselect | quickselect-median3 | select-nth-unstable |");
        eprintln!("| ---: | --- | ---: | ---: | ---: | ---: |");
        for &size in &SIZES[3..] {
            for shape in SHAPES {
                let noop = get(size, shape, NOOP).time;
                let per = |r: usize| {
                    let row = get(size, shape, r);
                    (row.time - noop) * 1e6 / row.comparisons.max(1) as f64
                };
                eprintln!("| {} | {} | {:.2} | {:.2} | {:.2} | {:.2} |", size, shape, per(SORT), per(QS), per(M3), per(NTH));
            }
        }
    }
}
