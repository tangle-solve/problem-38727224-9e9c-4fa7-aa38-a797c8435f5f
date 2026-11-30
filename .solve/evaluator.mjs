import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

// Base-owned deterministic evaluator for median-benchmark submissions.
// It checks the submission schema only; it never executes contributor code.

const SCHEMA_ID = 'median-benchmark-submission.v1';
const REQUIRED_SIZES = [1, 2, 4, 8, 12, 16, 24, 32, 48, 64];
const REQUIRED_SHAPES = ['sorted', 'reversed', 'random'];
const REQUIRED_ROUTINES = ['sort-index', 'quickselect', 'quickselect-median3'];
const findings = [];
const fail = (code, detail) => findings.push({ code, detail });

const input = JSON.parse(await readFile(process.argv[2], 'utf8'));
const files = await readdir(input.submissionDir).catch(() => null);
if (!files) {
  console.log(JSON.stringify({ status: 'completed', pass: false, findings: [{ code: 'unreadable-submission', detail: 'The submission directory could not be read.' }] }));
  process.exit(0);
}

const contributionPath = join(input.submissionDir, 'submissions', 'contribution.json');
let submission = null;
try {
  submission = JSON.parse(await readFile(contributionPath, 'utf8'));
} catch (error) {
  const missing = error?.code === 'ENOENT';
  fail(missing ? 'missing-contribution' : 'invalid-contribution-json', missing
    ? `No submissions/contribution.json found (present files: ${files.join(', ') || 'none'}). Read CONTRIBUTING.md for the required schema.`
    : `submissions/contribution.json is not valid JSON: ${error?.message ?? 'parse error'}.`);
}

if (submission !== null) {
  if (submission?.schema !== SCHEMA_ID) {
    fail('unknown-submission-schema', `Expected submissions/contribution.json schema "${SCHEMA_ID}", received ${JSON.stringify(submission?.schema ?? null)}. Read CONTRIBUTING.md for the current schema.`);
  }
  if (typeof submission?.title !== 'string' || !submission.title.trim() || submission.title.length > 180) {
    fail('invalid-title', 'title must be a nonempty string of at most 180 characters.');
  }
  if (typeof submission?.summary !== 'string' || submission.summary.trim().length < 40) {
    fail('invalid-summary', 'summary must state your measured verdict in at least 40 characters, tied to your measurements.');
  }
  if (typeof submission?.runtime?.language !== 'string' || typeof submission?.runtime?.version !== 'string') {
    fail('invalid-runtime', 'runtime must record the language and exact version used, e.g. { "language": "node", "version": "v26.12.1" }.');
  }
  const measurements = Array.isArray(submission?.measurements) ? submission.measurements : null;
  if (!measurements || !measurements.length) {
    fail('missing-measurements', 'measurements must be a nonempty array of { size, shape, routine, comparisons, timeMs } rows.');
  } else {
    const seen = new Set();
    for (const [index, row] of measurements.entries()) {
      const at = `measurements[${index}]`;
      if (!Number.isInteger(row?.size) || row?.size < 1 || row?.size > 4096) fail('invalid-size', `${at}.size must be an integer between 1 and 4096.`);
      if (!REQUIRED_SHAPES.includes(row?.shape)) fail('invalid-shape', `${at}.shape must be one of ${REQUIRED_SHAPES.join(', ')}; received ${JSON.stringify(row?.shape)}.`);
      if (typeof row?.routine !== 'string' || !row.routine.trim()) fail('invalid-routine', `${at}.routine must be a nonempty routine name.`);
      if (!Number.isFinite(row?.comparisons) || row?.comparisons < 0) fail('invalid-comparisons', `${at}.comparisons must be a nonnegative number.`);
      if (!Number.isFinite(row?.timeMs) || row?.timeMs <= 0) fail('invalid-time', `${at}.timeMs must be a positive number (milliseconds).`);
      if (Number.isInteger(row?.size) && typeof row?.shape === 'string' && typeof row?.routine === 'string') seen.add(`${row.size}:${row.shape}:${row.routine}`);
    }
    for (const size of REQUIRED_SIZES) for (const shape of REQUIRED_SHAPES) for (const routine of REQUIRED_ROUTINES) {
      if (!seen.has(`${size}:${shape}:${routine}`)) {
        fail('incomplete-grid', `No measurement row for size ${size}, shape ${shape}, routine ${routine}. The acceptance guidance requires the complete grid for the three canonical routines.`);
      }
    }
    if (findings.filter(finding => finding.code === 'incomplete-grid').length > 8) {
      // Bound the report: one summary finding replaces the tail.
      const grid = findings.filter(finding => finding.code === 'incomplete-grid');
      findings.splice(findings.indexOf(grid[8]), grid.length - 8, { code: 'incomplete-grid', detail: `${grid.length - 8} further grid cells are missing; see the acceptance guidance for the required sizes, shapes, and routines.` });
    }
  }
  if (typeof submission?.verdict?.statement !== 'string' || submission.verdict.statement.trim().length < 40) {
    fail('invalid-verdict', 'verdict.statement must state, in at least 40 characters, where selection beats sorting (or that it never does) in the measured setting.');
  }
  if (!Array.isArray(submission?.verdict?.crossoverSizes) || submission.verdict.crossoverSizes.some(size => !Number.isInteger(size) || size < 1)) {
    fail('invalid-crossover', 'verdict.crossoverSizes must be an array of integer sizes (empty when selection never wins).');
  }
}

console.log(JSON.stringify({ status: 'completed', pass: findings.length === 0, findings }));
