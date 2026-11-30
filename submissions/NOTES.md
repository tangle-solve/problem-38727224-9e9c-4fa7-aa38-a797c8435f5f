# Node median benchmark

At least one quickselect routine had a lower median time than numeric `Array.prototype.sort` and indexing at all ten sizes on sorted, reversed and random inputs. A second Node process reproduced that result and all 90 comparison counts. From size 2 onward, both selection routines' interquartile ranges were below sorting's in the recorded run. The singleton timings were noisy and mostly reflect fixed costs. The baseline still calls `sort` for a singleton.

Run `node submissions/bench.js --spread` from the repository root. Standard output is the schema-checked JSON. Standard error is the spread table below. The recorded run used Node v26.12.1 with V8 14.6.202.34-node.40 on an Apple M1 Max, arm64, macOS 26.1.

Each routine returns the upper middle element. Plain quickselect uses the middle-position pivot. The other version uses the median of the first, middle and last elements when the partition has at least three elements. Both share the same partition code. Inputs are distinct integers in ascending order, descending order or seeded Fisher–Yates permutations. A separate pass instruments element comparisons, including pivot selection, and checks every answer. The reported count is the exact middle count across the 4,095 arrays in each input set.

Each routine warms up for 8 batches and then runs 31 measured batches of 4,095 operations each. The benchmark rotates routine order and restores the working arrays before starting the timer. Each batch uses the same inputs. The timer covers the calls and result accumulation, and the code checks the sum afterward. The JSON gives the median per-operation time across batches in milliseconds. The spread below shows the 25th to 75th percentile of batch times per operation in nanoseconds. JIT tiering, garbage collection and host load can affect these warm, in-place results. The benchmark covers one runtime and machine with distinct integer keys.

<details>
<summary>Per-operation timing spread in nanoseconds</summary>

| Size | Input | sort-index | quickselect | quickselect-median3 |
| ---: | --- | ---: | ---: | ---: |
| 1 | sorted | 15.07–32.17 | 11.78–27.75 | 11.53–27.53 |
| 1 | reversed | 14.97–20.53 | 11.63–14.73 | 11.61–17.18 |
| 1 | random | 8.81–15.08 | 5.69–11.61 | 5.79–11.61 |
| 2 | sorted | 63.95–85.87 | 14.58–15.38 | 15.97–16.77 |
| 2 | reversed | 64.64–79.38 | 14.27–14.54 | 14.23–14.61 |
| 2 | random | 64.27–82.51 | 15.75–17.16 | 15.12–16.74 |
| 4 | sorted | 88.32–106.65 | 14.03–16.86 | 15.63–18.47 |
| 4 | reversed | 99.41–132.32 | 15.57–17.97 | 16.90–19.43 |
| 4 | random | 114.60–130.43 | 35.12–37.90 | 41.03–43.19 |
| 8 | sorted | 117.82–139.28 | 16.95–17.14 | 21.58–21.80 |
| 8 | reversed | 127.68–142.41 | 23.21–23.40 | 24.78–25.22 |
| 8 | random | 260.42–283.08 | 78.52–84.66 | 94.71–100.94 |
| 12 | sorted | 163.06–181.04 | 23.79–24.17 | 31.20–31.79 |
| 12 | reversed | 177.09–198.26 | 32.60–33.48 | 37.15–38.42 |
| 12 | random | 465.70–578.69 | 142.01–151.90 | 169.12–181.92 |
| 16 | sorted | 210.48–586.66 | 27.37–29.35 | 36.40–39.20 |
| 16 | reversed | 228.17–671.67 | 39.46–44.59 | 45.69–47.84 |
| 16 | random | 669.66–3271.76 | 206.30–215.25 | 226.16–245.75 |
| 24 | sorted | 281.41–382.00 | 38.92–39.84 | 52.22–53.71 |
| 24 | reversed | 303.70–328.40 | 52.65–53.31 | 67.48–68.57 |
| 24 | random | 1192.58–1239.67 | 316.45–326.39 | 327.81–341.75 |
| 32 | sorted | 358.98–367.80 | 46.40–46.98 | 64.00–65.03 |
| 32 | reversed | 383.22–401.69 | 66.41–66.81 | 78.69–80.07 |
| 32 | random | 1754.47–1882.23 | 417.26–462.40 | 421.98–445.90 |
| 48 | sorted | 547.81–590.73 | 67.21–69.10 | 92.48–94.38 |
| 48 | reversed | 586.67–741.18 | 99.42–127.53 | 113.26–122.99 |
| 48 | random | 3117.58–3560.80 | 595.38–687.17 | 599.26–636.44 |
| 64 | sorted | 733.14–889.57 | 85.84–92.65 | 119.68–147.29 |
| 64 | reversed | 801.38–903.98 | 132.13–150.75 | 154.77–172.05 |
| 64 | random | 4449.75–5356.29 | 768.19–921.44 | 778.32–974.47 |

</details>
