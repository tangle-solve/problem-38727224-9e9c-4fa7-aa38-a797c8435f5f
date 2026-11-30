'use strict';

// Pivot-strategy extension of Ravi Nair's Node baseline (bench.js on
// ravi-node-baseline). Everything about the measurement methodology is his:
// seed, input shapes, batch size, warmup/measured batch counts, routine
// rotation, working-array restore, answer sum assertion, and the counting
// comparator that includes pivot-selection comparisons.
//
// What is new here:
//   * quickselect-ninther  — Tukey ninther pivot (median of three
//     medians-of-three sampled at eighth spacing). Falls back to
//     median-of-three when a partition spans fewer than 8 elements.
//   * quickselect-first    — first-element pivot, the adversarial probe.
//     Ravi's plain quickselect uses the middle-position pivot, so his sorted
//     inputs are NOT adversarial for it. First-element pivot on an
//     already-sorted array is the classic quadratic tail case, and this
//     routine is measured on the full grid to show it.
// All five routines run the same `select` partition loop; only the pivot
// chooser differs.

const assert = require('node:assert/strict');
const { hrtime } = require('node:process');

const sizes = [1, 2, 4, 8, 12, 16, 24, 32, 48, 64];
const shapes = ['sorted', 'reversed', 'random'];
const batchSize = 4095;
const warmupBatches = 8;
const measuredBatches = 31;
const seed = 0x5e1ec7;

function numericCompare(a, b) {
  return a - b;
}

function sortIndex(values, compare) {
  values.sort(compare);
  return values[values.length >>> 1];
}

function firstPivot(values, low) {
  return values[low];
}

function middlePivot(values, low, high) {
  return values[(low + high) >>> 1];
}

function medianOfThreePivot(values, low, high, compare) {
  const first = values[low];
  if (high - low < 2) return first;
  const middle = values[(low + high) >>> 1];
  const last = values[high];
  return median3(first, middle, last, compare);
}

function median3(a, b, c, compare) {
  if (compare(a, b) < 0) {
    if (compare(b, c) < 0) return b;
    return compare(a, c) < 0 ? c : a;
  }
  if (compare(a, c) < 0) return a;
  return compare(b, c) < 0 ? c : b;
}

// Tukey ninther: nine elements sampled at eighth spacing across [low, high],
// reduced by three medians-of-three and one final median-of-three.
function nintherPivot(values, low, high, compare) {
  const span = high - low;
  if (span < 8) return medianOfThreePivot(values, low, high, compare);
  const eighth = span >> 3;
  const a = median3(values[low], values[low + eighth], values[low + 2 * eighth], compare);
  const b = median3(values[low + 3 * eighth], values[low + 4 * eighth], values[low + 5 * eighth], compare);
  const c = median3(values[low + 6 * eighth], values[low + 7 * eighth], values[high], compare);
  return median3(a, b, c, compare);
}

function select(values, compare, choosePivot) {
  const target = values.length >>> 1;
  let low = 0;
  let high = values.length - 1;
  while (low < high) {
    const pivot = choosePivot(values, low, high, compare);
    let left = low;
    let right = high;
    while (left <= right) {
      while (compare(values[left], pivot) < 0) left++;
      while (compare(values[right], pivot) > 0) right--;
      if (left <= right) {
        const saved = values[left];
        values[left++] = values[right];
        values[right--] = saved;
      }
    }
    if (target <= right) {
      high = right;
    } else if (target >= left) {
      low = left;
    } else {
      break;
    }
  }
  return values[target];
}

const routines = [
  ['sort-index', sortIndex],
  ['quickselect', (values, compare) => select(values, compare, middlePivot)],
  ['quickselect-median3', (values, compare) => select(values, compare, medianOfThreePivot)],
  ['quickselect-ninther', (values, compare) => select(values, compare, nintherPivot)],
  ['quickselect-first', (values, compare) => select(values, compare, firstPivot)],
];

const SELECTION_ROUTINES = new Set(['quickselect', 'quickselect-median3', 'quickselect-ninther']);

function makeInputs(size, shape) {
  let state = seed ^ size;
  function random() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  }

  return Array.from({ length: batchSize }, (_, index) => {
    // Shift the keys so the consumers see different median values within a batch.
    const values = [];
    for (let key = 0; key < size; key++) values.push(index + key);
    if (shape === 'reversed') values.reverse();
    if (shape === 'random') {
      for (let right = size - 1; right > 0; right--) {
        const left = Math.floor(random() * (right + 1));
        const saved = values[left];
        values[left] = values[right];
        values[right] = saved;
      }
    }
    return values;
  });
}

function medianAnswers(size) {
  return Array.from({ length: batchSize }, (_, index) => index + (size >>> 1));
}

function countComparisons(routine, inputs, answers) {
  let count = 0;
  function countingCompare(a, b) {
    count++;
    return numericCompare(a, b);
  }
  const counts = inputs.map((input, index) => {
    count = 0;
    assert.equal(routine(input.slice(), countingCompare), answers[index]);
    return count;
  });
  counts.sort(numericCompare);
  return counts[counts.length >>> 1];
}

function measureCell(size, shape) {
  const inputs = makeInputs(size, shape);
  const expectedSum = medianAnswers(size).reduce((sum, answer) => sum + answer, 0);
  const working = inputs.map(input => input.slice());
  const samples = routines.map(() => []);

  for (let batch = 0; batch < warmupBatches + measuredBatches; batch++) {
    for (let offset = 0; offset < routines.length; offset++) {
      const slot = (offset + batch) % routines.length;
      const [, routine] = routines[slot];
      for (let i = 0; i < inputs.length; i++) {
        for (let j = 0; j < size; j++) {
          working[i][j] = inputs[i][j];
        }
      }

      let sum = 0;
      const start = hrtime.bigint();
      for (const values of working) {
        sum += routine(values, numericCompare);
      }
      const elapsed = hrtime.bigint() - start;
      assert.equal(sum, expectedSum);
      if (batch >= warmupBatches) {
        samples[slot].push(Number(elapsed) / batchSize / 1e6);
      }
    }
  }
  return { size, shape, samples };
}

function main() {
  // Run all timing batches before calling select with the counting comparator.
  const cells = sizes.flatMap(size => shapes.map(shape => measureCell(size, shape)));
  const measurements = [];
  const winsByShape = new Map(shapes.map(shape => [shape, []]));
  const adversarial = [];

  for (const { size, shape, samples } of cells) {
    const inputs = makeInputs(size, shape);
    const answers = medianAnswers(size);
    const rows = routines.map(([routine, run], slot) => {
      const times = samples[slot].sort(numericCompare);
      return {
        size,
        shape,
        routine,
        comparisons: countComparisons(run, inputs, answers),
        timeMs: times[times.length >>> 1],
      };
    });
    measurements.push(...rows);

    const [sort, ...selection] = rows;
    if (selection.some(row => SELECTION_ROUTINES.has(row.routine) && row.timeMs < sort.timeMs)) {
      winsByShape.get(shape).push(size);
    }
    if (shape === 'sorted') {
      const byRoutine = new Map(rows.map(row => [row.routine, row]));
      adversarial.push(
        `| ${size} | ${byRoutine.get('sort-index').comparisons} | ${byRoutine.get('quickselect').comparisons} | ` +
        `${byRoutine.get('quickselect-first').comparisons} | ${byRoutine.get('quickselect-median3').comparisons} | ` +
        `${byRoutine.get('quickselect-ninther').comparisons} |`
      );
    }
  }

  const crossoverSizes = sizes.filter(size =>
    [...winsByShape.values()].some(wins => wins.includes(size)),
  );
  const wins = shapes.map(shape => {
    const sizesForShape = winsByShape.get(shape);
    const list = sizesForShape.length ? sizesForShape.join(', ') : 'none';
    return `${shape} (${list})`;
  });
  const statement = `At least one quickselect routine beat sorting at the following sizes by input shape. ${wins.join(', ')}.`;

  const row = (routine) => measurements.find(m => m.size === 64 && m.shape === 'random' && m.routine === routine);
  const sortedRow = (routine) => measurements.find(m => m.size === 64 && m.shape === 'sorted' && m.routine === routine);
  const sorted64 = ['quickselect', 'quickselect-first', 'quickselect-median3', 'quickselect-ninther']
    .map(routine => `${routine} ${sortedRow(routine).comparisons}`).join(', ');
  const random64 = ['sort-index', 'quickselect', 'quickselect-median3', 'quickselect-ninther', 'quickselect-first']
    .map(routine => `${routine} ${row(routine).comparisons}`).join(', ');

  console.log(JSON.stringify({
    schema: 'median-benchmark-submission.v1',
    title: 'Pivot strategies on the Node baseline: Tukey ninther vs median-of-three',
    summary: `Pivot-strategy extension of the Node baseline. ${statement} ` +
      `At size 64 on random inputs, median comparisons were ${random64}. ` +
      `On already-sorted size-64 inputs, median comparisons were ${sorted64}: the first-element pivot is quadratic there while median-of-three and the ninther stay near-linear.`,
    runtime: { language: 'node', version: process.version },
    routines: routines.map(([name]) => name),
    measurements,
    verdict: { crossoverSizes, statement },
  }, null, 2));

  if (process.argv.includes('--spread')) {
    console.error([
      'Median element comparisons on already-sorted inputs (the adversarial case',
      'for a first-element pivot; Ravi\'s plain quickselect uses the middle-position',
      'pivot, so sorted inputs are benign for it):',
      '',
      '| Size | sort-index | quickselect (middle) | quickselect-first | quickselect-median3 | quickselect-ninther |',
      '| ---: | ---: | ---: | ---: | ---: | ---: |',
      ...adversarial,
      '',
      'Median per-operation time in nanoseconds (25th–75th percentile of batch times):',
      '',
      ...cells.flatMap(({ size, shape, samples }) => {
        const quartiles = samples.map(times => {
          const scale = 1e6;
          return [times[7], times[23]].map(time => (time * scale).toFixed(2)).join('–');
        });
        return [`| ${size} | ${shape} | ${quartiles.join(' | ')} |`];
      }),
    ].join('\n'));
  }
}

main();
