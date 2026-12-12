// Builds the final submission package (Member 5, week 9).
//
//   cd release
//   node package-deliverables.js --reports <folder with the final report files>
//
// Options:
//   --ref <tag or branch>   what to package (default: the release tag v1.0, made by Member 4)
//   --reports <folder>      the final report, user manual, slides... (.docx .pdf .pptx .md .png .jpg)
//   --out <folder>          where the zip is written (default: release/dist)
//
// The source code is taken from git (the tag), NOT from the folder on this computer, so local
// changes, node_modules, .env files and logs can never end up in the package. Before writing,
// it checks that the important files are there and that nothing secret or binary is inside.
// The package has a MANIFEST.md (what, from which commit, checks) and SHA256SUMS.txt (checksums).
// Only Node.js and git are needed (no zip program), so it works on Windows, macOS and Linux.
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const REPO_ROOT = path.join(__dirname, '..');
const DEFAULT_REF = 'v1.0';
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const REPORT_TYPES = ['.docx', '.pdf', '.pptx', '.md', '.png', '.jpg', '.jpeg', '.mp4'];

// Files every submission must contain (the code, how to install it, and the test evidence)
const REQUIRED = [
  'README.md',
  '.github/workflows/ci.yml',
  'backend/package.json',
  'backend/package-lock.json',
  'backend/.env.example',
  'backend/src/server.js',
  'backend/scripts/seed-admin.js',
  'backend/scripts/seed-sensors.js',
  'frontend/login.html',
  'frontend/package.json',
  'e2e/package.json',
  'docs/traceability-matrix.md',
  'docs/test-report-week8.md',
  'docs/performance.md',
];

// Files that must never be submitted
const FORBIDDEN = [
  [/(^|\/)\.env$/, 'a .env file (passwords and secrets)'],
  [/(^|\/)node_modules\//, 'node_modules (installed packages)'],
  [/\.log$/, 'a log file'],
  [/\.(db|sqlite|sqlite3|bson|wt)$/i, 'a database file'],
  [/\.(pem|key|p12|pfx)$/i, 'a private key or certificate'],
];

function git(args, cwd = REPO_ROOT) {
  return execFileSync('git', args, { cwd, maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

// The full commit id of a tag or branch, or a clear error
function resolveRef(ref, cwd = REPO_ROOT) {
  try {
    return git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], cwd).toString().trim();
  } catch {
    if (ref === DEFAULT_REF) {
      throw new Error(`The release tag ${DEFAULT_REF} does not exist yet (Member 4 creates it). ` +
        'To try the tool before that, use --ref main.');
    }
    throw new Error(`"${ref}" is not a tag, branch or commit of this repository.`);
  }
}

// Every file of the commit: { path, size, sha }
function listFiles(commit, cwd = REPO_ROOT) {
  const out = git(['ls-tree', '-r', '-l', '-z', commit], cwd).toString('utf8');
  return out.split('\0').filter(Boolean).map((line) => {
    const [meta, filePath] = line.split('\t');
    const [, type, sha, size] = meta.trim().split(/\s+/);
    return { path: filePath, type, sha, size: Number(size) };
  }).filter((f) => f.type === 'blob');
}

// Problems with the list of files, as text. An empty list means the files are fine.
function checkFiles(files, required = REQUIRED) {
  const problems = [];
  const paths = new Set(files.map((f) => f.path));
  for (const r of required) if (!paths.has(r)) problems.push(`missing: ${r}`);
  for (const f of files) {
    for (const [pattern, what] of FORBIDDEN) if (pattern.test(f.path)) problems.push(`not allowed: ${f.path} is ${what}`);
    if (f.size > MAX_FILE_BYTES) problems.push(`too large: ${f.path} is ${(f.size / 1048576).toFixed(1)} MB (limit 10 MB)`);
  }
  return problems;
}

// ---------------- a small ZIP writer and reader (no zip program needed) ----------------
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function dosTime(date) {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    day: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

// entries: [{ name, data: Buffer }] -> the bytes of a .zip file
function createZip(entries, date = new Date()) {
  const { time, day } = dosTime(date);
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const deflated = zlib.deflateRawSync(data);
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const crc = crc32(data);
    const fields = (sig, extra) => {
      const b = Buffer.alloc(extra);
      b.writeUInt32LE(sig, 0);
      return b;
    };
    const local = fields(0x04034b50, 30);
    local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(time, 10); local.writeUInt16LE(day, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = fields(0x02014b50, 46);
    central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(useDeflate ? 8 : 0, 10); central.writeUInt16LE(time, 12); central.writeUInt16LE(day, 14);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, body);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

// the bytes of a .zip file -> [{ name, data }], checking every CRC
function readZip(buf) {
  const endAt = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (endAt < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(endAt + 10);
  let p = buf.readUInt32LE(endAt + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compressed = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localAt = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    const start = localAt + 30 + buf.readUInt16LE(localAt + 26) + buf.readUInt16LE(localAt + 28);
    const body = buf.slice(start, start + compressed);
    const data = method === 8 ? zlib.inflateRawSync(body) : body;
    if (crc32(data) !== crc) throw new Error(`damaged file in the zip: ${name}`);
    entries.push({ name, data });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// ---------------- the package ----------------
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const safeName = (ref) => ref.replace(/[^A-Za-z0-9._-]/g, '-');

function reportFiles(folder) {
  if (!folder) return [];
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw new Error(`The reports folder "${folder}" does not exist.`);
  return fs.readdirSync(folder)
    .filter((name) => !name.startsWith('.') && !name.startsWith('~$') && REPORT_TYPES.includes(path.extname(name).toLowerCase()))
    .sort()
    .map((name) => ({ name, data: fs.readFileSync(path.join(folder, name)) }));
}

function buildPackage({ ref = DEFAULT_REF, reportsDir, outDir = path.join(__dirname, 'dist'), cwd = REPO_ROOT, now = new Date() } = {}) {
  const commit = resolveRef(ref, cwd);
  const files = listFiles(commit, cwd);
  const problems = checkFiles(files);
  if (problems.length) throw new Error(`The package was NOT made:\n  - ${problems.join('\n  - ')}`);

  const top = `F2026_Group4-${safeName(ref)}`;
  const entries = files.map((f) => ({ name: `${top}/source/${f.path}`, data: git(['cat-file', 'blob', f.sha], cwd) }));
  const reports = reportFiles(reportsDir);
  for (const r of reports) entries.push({ name: `${top}/reports/${r.name}`, data: r.data });

  const sums = entries.map((e) => `${sha256(e.data)}  ${e.name.slice(top.length + 1)}`).join('\n') + '\n';
  const manifest = [
    '# F2026_Group4 - final submission',
    '',
    'Smart Parking Management System, CSE410 Software Engineering II, Group 4.',
    '',
    '| | |',
    '|---|---|',
    `| Packaged from | ${ref} |`,
    `| Commit | ${commit} |`,
    `| Repository | https://github.com/michaelAk-hub/F2026_Group4/tree/${commit} |`,
    `| Made on | ${now.toISOString()} |`,
    `| Source files | ${files.length} |`,
    `| Report files | ${reports.length} |`,
    '',
    '## Checks done before packaging',
    '',
    `- All ${REQUIRED.length} required files are present (code, installation, tests, test report, traceability matrix, performance results).`,
    '- No .env file, node_modules, log, database file or private key is included.',
    '- No file is larger than 10 MB.',
    '- The source code comes from git, so it is exactly the committed code of the commit above.',
    '- Every file has a SHA-256 checksum in SHA256SUMS.txt.',
    '',
    '## Folders',
    '',
    '- `source/`: the repository at the commit above. Start with source/README.md.',
    '- `reports/`: the final documents of the team.',
    '',
    '## Report files',
    '',
    ...(reports.length ? reports.map((r) => `- ${r.name}`) : ['- (none were given)']),
    '',
  ].join('\n');
  entries.push({ name: `${top}/MANIFEST.md`, data: Buffer.from(manifest) });
  entries.push({ name: `${top}/SHA256SUMS.txt`, data: Buffer.from(sums) });

  const zip = createZip(entries, now);
  readZip(zip); // read it back once: a damaged zip is never handed in
  fs.mkdirSync(outDir, { recursive: true });
  const zipPath = path.join(outDir, `${top}.zip`);
  fs.writeFileSync(zipPath, zip);
  return { zipPath, commit, files: files.length, reports: reports.length, sha256: sha256(zip) };
}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const key = { '--ref': 'ref', '--reports': 'reportsDir', '--out': 'outDir' }[argv[i]];
    if (!key || argv[i + 1] === undefined) throw new Error(`Unknown option "${argv[i]}". Use --ref, --reports and --out.`);
    options[key] = argv[++i];
  }
  return options;
}

if (require.main === module) {
  try {
    const result = buildPackage(parseArgs(process.argv.slice(2)));
    console.log(`Package ready: ${result.zipPath}`);
    console.log(`  commit ${result.commit}, ${result.files} source files, ${result.reports} report files`);
    console.log(`  SHA-256 of the zip: ${result.sha256}`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { buildPackage, checkFiles, listFiles, resolveRef, createZip, readZip, crc32, parseArgs, REQUIRED, DEFAULT_REF };
