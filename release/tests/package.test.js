// Tests of the submission package tool (Member 5, week 9). TC-MK104 to TC-MK108.
// Run: cd release && npm test
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildPackage, checkFiles, resolveRef, createZip, readZip, crc32, parseArgs, REQUIRED } = require('../package-deliverables');

const ROOT = path.join(__dirname, '..', '..');
const git = (...args) => execFileSync('git', args, { cwd: ROOT }).toString().trim();
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
let tmp;

describe('Submission package', () => {
  before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'f2026-package-')); });
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('TC-MK104: the zip writer makes standard zip files that keep text and binary data exactly (RQ35)', () => {
    assert.equal(crc32(Buffer.from('123456789')).toString(16), 'cbf43926'); // the standard check value
    const binary = crypto.randomBytes(5000); // does not compress: stored as it is
    const text = Buffer.from('Smart Parking '.repeat(500)); // compresses: deflated
    const entries = [{ name: 'a/text.txt', data: text }, { name: 'b/data.bin', data: binary }, { name: 'empty.txt', data: Buffer.alloc(0) }, { name: 'Ελληνικά.md', data: Buffer.from('ok') }];
    const zip = createZip(entries);
    assert.ok(zip.length < text.length + binary.length, 'the text was compressed');
    assert.deepEqual(readZip(zip).map((e) => [e.name, sha256(e.data)]), entries.map((e) => [e.name, sha256(e.data)]));

    // a damaged zip is noticed
    const broken = Buffer.from(zip);
    broken[40] ^= 0xff;
    assert.throws(() => readZip(broken), /damaged|invalid|incorrect/i);

    // other zip programs can open it (Python's zipfile checks every file), when Python is installed
    const file = path.join(tmp, 'check.zip');
    fs.writeFileSync(file, zip);
    let python = null;
    try { python = execFileSync('python3', ['-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), len(z.namelist()))', file]).toString().trim(); } catch { /* no Python */ }
    if (python !== null) assert.equal(python, 'None 4');
  });

  it('TC-MK105: the checks find missing files, secrets, installed packages, logs, database files and large files (RQ35)', () => {
    const good = REQUIRED.map((p) => ({ path: p, size: 100 }));
    assert.deepEqual(checkFiles(good), []);
    const bad = [
      ...good.filter((f) => f.path !== 'docs/traceability-matrix.md'),
      { path: 'backend/.env', size: 10 },
      { path: 'frontend/node_modules/jest/index.js', size: 10 },
      { path: 'backend/logs/app.log', size: 10 },
      { path: 'backup/parking.bson', size: 10 },
      { path: 'certs/server.key', size: 10 },
      { path: 'demo/video.mp4', size: 11 * 1024 * 1024 },
    ];
    assert.deepEqual(checkFiles(bad), [
      'missing: docs/traceability-matrix.md',
      'not allowed: backend/.env is a .env file (passwords and secrets)',
      'not allowed: frontend/node_modules/jest/index.js is node_modules (installed packages)',
      'not allowed: backend/logs/app.log is a log file',
      'not allowed: backup/parking.bson is a database file',
      'not allowed: certs/server.key is a private key or certificate',
      'too large: demo/video.mp4 is 11.0 MB (limit 10 MB)',
    ]);
    // .env.example is allowed: it has no secrets, only the names of the settings
    assert.deepEqual(checkFiles([...good, { path: 'backend/.env.example', size: 10 }]), []);
  });

  it('TC-MK106: a package of this repository has the code from git, the reports, a manifest and correct checksums (RQ35)', () => {
    const reports = path.join(tmp, 'reports');
    fs.mkdirSync(reports);
    fs.writeFileSync(path.join(reports, 'Final_Report.docx'), 'report');
    fs.writeFileSync(path.join(reports, 'User_Manual.pdf'), 'manual');
    fs.writeFileSync(path.join(reports, '~$Final_Report.docx'), 'Word lock file'); // left out
    fs.writeFileSync(path.join(reports, 'notes.exe'), 'not a document'); // left out

    const result = buildPackage({ ref: 'HEAD', reportsDir: reports, outDir: path.join(tmp, 'out'), now: new Date('2026-12-19T10:00:00Z') });
    assert.equal(result.commit, git('rev-parse', 'HEAD'));
    assert.equal(path.basename(result.zipPath), 'F2026_Group4-HEAD.zip');
    const entries = readZip(fs.readFileSync(result.zipPath));
    const names = entries.map((e) => e.name);

    for (const required of REQUIRED) assert.ok(names.includes(`F2026_Group4-HEAD/source/${required}`), required);
    assert.ok(names.includes('F2026_Group4-HEAD/reports/Final_Report.docx'));
    assert.ok(names.includes('F2026_Group4-HEAD/reports/User_Manual.pdf'));
    assert.equal(names.filter((n) => n.includes('/reports/')).length, 2);
    assert.ok(!names.some((n) => /node_modules|(^|\/)\.env$|\.log$/.test(n)));

    const manifest = entries.find((e) => e.name.endsWith('/MANIFEST.md')).data.toString();
    assert.match(manifest, new RegExp(`\\| Commit \\| ${result.commit} \\|`));
    assert.match(manifest, /\| Made on \| 2026-12-19T10:00:00.000Z \|/);
    assert.match(manifest, /- Final_Report\.docx\n- User_Manual\.pdf/);

    // every checksum is right, and every file (except the two lists) has one
    const sums = entries.find((e) => e.name.endsWith('/SHA256SUMS.txt')).data.toString().trim().split('\n');
    assert.equal(sums.length, entries.length - 2);
    for (const line of sums) {
      const [sum, name] = line.split('  ');
      assert.equal(sha256(entries.find((e) => e.name === `F2026_Group4-HEAD/${name}`).data), sum, name);
    }
  });

  it('TC-MK107: the source in the package is exactly the committed code, never local files (RQ35)', () => {
    const local = path.join(ROOT, 'release', 'dist-test-local-only.txt'); // a file that is NOT committed
    fs.writeFileSync(local, 'not committed');
    try {
      const result = buildPackage({ ref: 'HEAD', outDir: path.join(tmp, 'out2') });
      const entries = readZip(fs.readFileSync(result.zipPath)).filter((e) => e.name.includes('/source/'));
      const committed = git('ls-tree', '-r', '--name-only', 'HEAD').split('\n');
      assert.deepEqual(entries.map((e) => e.name.replace('F2026_Group4-HEAD/source/', '')).sort(), committed.sort());
      for (const file of ['README.md', 'backend/src/server.js', 'frontend/js/map.js']) {
        const inZip = entries.find((e) => e.name.endsWith(`/source/${file}`)).data;
        assert.equal(sha256(inZip), sha256(execFileSync('git', ['show', `HEAD:${file}`], { cwd: ROOT })), file);
      }
      assert.ok(!entries.some((e) => e.name.endsWith('dist-test-local-only.txt')));
    } finally {
      fs.rmSync(local, { force: true });
    }
  });

  it('TC-MK108: wrong input gives a clear message and no package (RQ35)', () => {
    assert.throws(() => resolveRef('no-such-tag-xyz'), /"no-such-tag-xyz" is not a tag, branch or commit/);
    if (!git('tag', '--list', 'v1.0')) {
      assert.throws(() => buildPackage({ outDir: path.join(tmp, 'none') }), /release tag v1\.0 does not exist yet \(Member 4 creates it\)/);
      assert.ok(!fs.existsSync(path.join(tmp, 'none')));
    }
    assert.throws(() => buildPackage({ ref: 'HEAD', reportsDir: path.join(tmp, 'missing'), outDir: tmp }), /reports folder .* does not exist/);
    assert.deepEqual(parseArgs(['--ref', 'v1.0', '--reports', 'final', '--out', 'zip']), { ref: 'v1.0', reportsDir: 'final', outDir: 'zip' });
    assert.throws(() => parseArgs(['--tag', 'v1.0']), /Unknown option "--tag"/);
    assert.throws(() => parseArgs(['--ref']), /Unknown option "--ref"/);
  });
});
