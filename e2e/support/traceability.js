// Checks docs/traceability-matrix.md against the real repository (Member 5, week 8).
// Pure functions (text in, list of problems out), so they are easy to test with broken examples.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const STATUSES = ['Covered', 'Partly', 'By design', 'Not tested'];
const ALL_RQS = Array.from({ length: 36 }, (_, i) => `RQ${String(i + 1).padStart(2, '0')}`);

// "RQ08-RQ11, RQ27" -> ['RQ08', 'RQ09', 'RQ10', 'RQ11', 'RQ27']
function expandRqs(text) {
  const result = [];
  for (const m of text.matchAll(/RQ(\d{2})(?:\s*[-–]\s*RQ(\d{2}))?/g)) {
    const from = Number(m[1]);
    const to = m[2] ? Number(m[2]) : from;
    for (let n = from; n <= to; n++) result.push(`RQ${String(n).padStart(2, '0')}`);
  }
  return result;
}

// The rows of the main table: { rq, files: [...], before: [...], e2e: ['TC-MK81'], status }
function parseMatrix(markdown) {
  const rows = [];
  for (const line of markdown.split('\n')) {
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length !== 7 || !/^RQ\d{2}$/.test(cells[0])) continue;
    const paths = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    rows.push({
      rq: cells[0],
      files: paths(cells[3]),
      before: paths(cells[4]),
      e2e: [...cells[5].matchAll(/TC-MK\d+/g)].map((m) => m[0]),
      status: cells[6],
    });
  }
  return rows;
}

// The summary table: { Covered: ['RQ01', ...], ... } and the count written next to it
function parseSummary(markdown) {
  const summary = {};
  for (const line of markdown.split('\n')) {
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length === 3 && STATUSES.includes(cells[0])) {
      summary[cells[0]] = { rqs: expandRqs(cells[1]), count: Number(cells[2]) };
    }
  }
  return summary;
}

// The E2E tests: it('TC-MK81: text (RQ01, RQ02)', ...) -> { id: 'TC-MK81', rqs: ['RQ01', 'RQ02'] }
function parseE2eTests(source) {
  const tests = [];
  for (const m of source.matchAll(/\bit\(\s*'(TC-MK\d+):([^']*)'/g)) {
    const tags = m[2].match(/\(([^()]*RQ\d{2}[^()]*)\)\s*$/);
    tests.push({ id: m[1], rqs: tags ? expandRqs(tags[1]) : [] });
  }
  return tests;
}

// Every problem found, as text. An empty list means the matrix is correct.
function checkMatrix(markdown, e2eTests, exists = (p) => fs.existsSync(path.join(ROOT, p))) {
  const problems = [];
  const rows = parseMatrix(markdown);
  const byRq = new Map();

  for (const row of rows) {
    if (byRq.has(row.rq)) problems.push(`${row.rq} appears more than once`);
    byRq.set(row.rq, row);
    if (!STATUSES.includes(row.status)) problems.push(`${row.rq}: unknown status "${row.status}"`);
    for (const file of [...row.files, ...row.before]) {
      if (!exists(file)) problems.push(`${row.rq}: ${file} does not exist`);
    }
    const tested = row.before.length + row.e2e.length > 0;
    if (row.status === 'Covered' && !tested) problems.push(`${row.rq}: "Covered" but no test is named`);
    if (row.status === 'Not tested' && tested) problems.push(`${row.rq}: "Not tested" but tests are named`);
  }
  for (const rq of ALL_RQS) {
    if (!byRq.has(rq)) problems.push(`${rq} is missing from the matrix`);
  }

  // the summary table must agree with the Status column
  const summary = parseSummary(markdown);
  for (const status of STATUSES) {
    const expected = rows.filter((r) => r.status === status).map((r) => r.rq);
    const written = summary[status] || { rqs: [], count: 0 };
    if (written.rqs.join() !== expected.join() || written.count !== expected.length) {
      problems.push(`summary "${status}" should be ${expected.join(', ') || 'empty'} (${expected.length})`);
    }
  }

  // E2E tests and the matrix must agree in both directions
  const ids = new Set();
  for (const test of e2eTests) {
    if (ids.has(test.id)) problems.push(`${test.id} is used by two E2E tests`);
    ids.add(test.id);
    if (test.rqs.length === 0) problems.push(`${test.id} has no (RQxx) tag in its name`);
    for (const rq of test.rqs) {
      if (!byRq.has(rq) || !byRq.get(rq).e2e.includes(test.id)) problems.push(`${test.id} tests ${rq} but the ${rq} row does not list it`);
    }
  }
  for (const row of rows) {
    for (const id of row.e2e) {
      const test = e2eTests.find((t) => t.id === id);
      if (!test) problems.push(`${row.rq}: ${id} is not an E2E test`);
      else if (!test.rqs.includes(row.rq)) problems.push(`${row.rq}: ${id} is listed but its name has no ${row.rq} tag`);
    }
  }
  return problems;
}

module.exports = { expandRqs, parseMatrix, parseSummary, parseE2eTests, checkMatrix, ALL_RQS, ROOT };
