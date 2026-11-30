'use strict';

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

function middlePivot(values, low, high) {
  return values[(low + high) >>> 1];
}

function medianOfThreePivot(values, low, high, compare) {
  const first = values[low];
  if (high - low < 2) return first;
  const middle = values[(low + high) >>> 1];
  const last = values[high];
  if (compare(first, middle) < 0) {
    if (compare(middle, last) < 0) return middle;
    return compare(first, last) < 0 ? last : first;
  }
  if (compare(first, last) < 0) return first;
  return compare(middle, last) < 0 ? last : middle;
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
];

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
  const spread = [];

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
    if (selection.some(row => row.timeMs < sort.timeMs)) {
      winsByShape.get(shape).push(size);
    }
    const quartiles = samples.map(times => {
      const scale = 1e6; // Convert milliseconds per operation to nanoseconds.
      return [times[7], times[23]].map(time => (time * scale).toFixed(2)).join('–');
    });
    spread.push(`| ${size} | ${shape} | ${quartiles.join(' | ')} |`);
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
  const random64 = measurements.filter(row => row.size === 64 && row.shape === 'random');
  const comparisons = random64.map(row => row.comparisons).join(', ');
  console.log(JSON.stringify({
    schema: 'median-benchmark-submission.v1',
    title: 'Node baseline: sort vs quickselect on small arrays',
    summary: `${statement} At size 64 on random inputs, sort, quickselect and median-of-three used ${comparisons} median comparisons, respectively.`,
    runtime: { language: 'node', version: process.version },
    routines: routines.map(([name]) => name),
    measurements,
    verdict: { crossoverSizes, statement },
  }, null, 2));

  if (process.argv.includes('--spread')) {
    console.error([
      '| Size | Input | sort-index | quickselect | quickselect-median3 |',
      '| ---: | --- | ---: | ---: | ---: |',
      ...spread,
    ].join('\n'));
  }
}

main();
