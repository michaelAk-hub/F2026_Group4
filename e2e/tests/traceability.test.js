// Checks that docs/traceability-matrix.md is complete and matches the code (Member 5, weeks 8-9).
// TC-MK98 checks the real matrix; TC-MK99 proves the checker really finds mistakes.
// No browser and no server are needed, so this runs in under a second.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { expandRqs, parseMatrix, parseE2eTests, checkMatrix, ROOT } = require('../support/traceability');

const MATRIX = fs.readFileSync(path.join(ROOT, 'docs', 'traceability-matrix.md'), 'utf8');
const E2E_TESTS = ['driver.e2e.test.js', 'admin.e2e.test.js', 'demo-rehearsal.e2e.test.js']
  .flatMap((file) => parseE2eTests(fs.readFileSync(path.join(__dirname, file), 'utf8')));

describe('Traceability matrix', () => {
  it('TC-MK98: the matrix lists RQ01-RQ36 once, every named file exists, and it matches the E2E test tags', () => {
    assert.equal(parseMatrix(MATRIX).length, 36);
    assert.equal(E2E_TESTS.length, 21, 'TC-MK81 to TC-MK97 and TC-MK100 to TC-MK103');
    assert.deepEqual(checkMatrix(MATRIX, E2E_TESTS), []);
  });

  it('TC-MK99: the checker finds a missing requirement, a wrong file, a wrong status and a wrong E2E link', () => {
    assert.deepEqual(expandRqs('RQ08-RQ11, RQ27'), ['RQ08', 'RQ09', 'RQ10', 'RQ11', 'RQ27']);

    // each broken copy of the real matrix must give exactly the expected problem
    const broken = [
      [MATRIX.replace(/^\| RQ21 \|.*\n/m, ''), 'RQ21 is missing from the matrix'],
      [MATRIX.replace('`backend/tests/reports.test.js`', '`backend/tests/report.test.js`'), 'RQ20: backend/tests/report.test.js does not exist'],
      [MATRIX.replace('| TC-MK95, TC-MK102 | Covered |', '| TC-MK95, TC-MK102 | Done |'), 'RQ20: unknown status "Done"'],
      [MATRIX.replace('| TC-MK87 | Covered |', '| TC-MK88 | Covered |'), 'TC-MK87 tests RQ13 but the RQ13 row does not list it'],
    ];
    for (const [text, problem] of broken) {
      assert.ok(checkMatrix(text, E2E_TESTS).includes(problem), `expected: ${problem}`);
    }

    // a test without an RQ tag, and a test whose tag is not in the matrix
    const untagged = [...E2E_TESTS, { id: 'TC-MK200', rqs: [] }];
    assert.ok(checkMatrix(MATRIX, untagged).includes('TC-MK200 has no (RQxx) tag in its name'));
    const extraTag = E2E_TESTS.map((t) => (t.id === 'TC-MK95' ? { ...t, rqs: [...t.rqs, 'RQ21'] } : t));
    assert.ok(checkMatrix(MATRIX, extraTag).includes('TC-MK95 tests RQ21 but the RQ21 row does not list it'));
  });
});
