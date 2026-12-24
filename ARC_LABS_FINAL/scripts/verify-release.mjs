#!/usr/bin/env node
/**
 * Checks the release artifacts in release/ without installing anything on this computer:
 *
 *   1. release/win-unpacked            the packaged application is started and checked from its log
 *                                      (scripts/verify-package.mjs)
 *   2. Arc-Labs-<v>-x64-portable.zip
 *                                      is extracted into a temporary folder whose name contains a
 *                                      space and Turkish letters, and the application is started
 *                                      from there in the same way
 *   3. Arc-Labs-Setup-<v>-x64.exe  the payload of the installer is extracted (not installed)
 *                                      and compared file by file with the application of step 1
 *   4. SHA256SUMS.txt                  checksums of the two files that are handed out
 *
 * The installer itself is not run: installing would add shortcuts, an uninstall entry and the
 * .arclabs file association to the profile of whoever runs this script.
 *
 *   node scripts/verify-release.mjs
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { signatureOf } from './windows.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const release = path.join(root, 'release');
const version = JSON.parse(readFileSync(path.join(root, 'apps', 'desktop', 'package.json'), 'utf8')).version;
const unpacked = path.join(release, 'win-unpacked');
const archive = path.join(release, `Arc-Labs-${version}-x64-portable.zip`);
const installer = path.join(release, `Arc-Labs-Setup-${version}-x64.exe`);
for (const required of [path.join(unpacked, 'Arc Labs.exe'), archive, installer]) {
  if (!existsSync(required)) {
    console.error(`${path.relative(root, required)} is missing. Run "npm run dist" first.`);
    process.exit(1);
  }
}

const run = (command, commandArguments, options = {}) => spawnSync(command, commandArguments, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
const verify = (executable, report) => run(process.execPath, [path.join(root, 'scripts', 'verify-package.mjs'), executable, '--report', report], { stdio: 'inherit' }).status === 0;

function filesBelow(directory, base = directory) {
  const found = new Map();
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) for (const [name, size] of filesBelow(full, base)) found.set(name, size);
    else found.set(path.relative(base, full).replaceAll('\\', '/'), statSync(full).size);
  }
  return found;
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

const results = { verifiedAt: new Date().toISOString(), version, steps: [] };
const step = (name, ok, detail) => {
  results.steps.push({ name, ok, ...detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
};

/* 1. The unpacked application ------------------------------------------------------------ */
console.log('\n[1/4] release/win-unpacked');
step('the packaged application starts and works (release/package-verification.json)', verify(path.join(unpacked, 'Arc Labs.exe'), path.join(release, 'package-verification.json')), {});

/* 2. The portable archive ---------------------------------------------------------------- */
console.log('\n[2/4] portable archive');
const workDir = mkdtempSync(path.join(os.tmpdir(), 'notreda-release-'));
// A folder name as users choose them: with a space and letters outside ASCII.
const portableDir = path.join(workDir, 'Arc Labs taşınabilir sürüm');
mkdirSync(portableDir, { recursive: true });
// bsdtar ships with Windows 10 and 11 and reads ZIP archives.
const extracted = run('tar', ['-xf', archive, '-C', portableDir]);
if (extracted.status !== 0) {
  step('the archive can be extracted', false, { detail: (extracted.stderr || extracted.error?.message || '').slice(0, 400) });
} else {
  const portableFiles = filesBelow(portableDir);
  const unpackedFiles = filesBelow(unpacked);
  const differing = [...unpackedFiles].filter(([name, size]) => portableFiles.get(name) !== size).map(([name]) => name);
  step(`the archive holds the ${unpackedFiles.size} files of the application`, differing.length === 0 && portableFiles.size === unpackedFiles.size, { files: portableFiles.size, differing: differing.slice(0, 10) });
  step('the application starts from the extracted archive (release/portable-verification.json)', verify(path.join(portableDir, 'Arc Labs.exe'), path.join(release, 'portable-verification.json')), {});
}

/* 3. The installer ----------------------------------------------------------------------- */
console.log('\n[3/4] installer payload');
// 7-Zip of the electron-builder cache (it is there after packaging); it unpacks the payload without running the installer.
const cache = path.join(process.env.LOCALAPPDATA ?? '', 'electron-builder', 'Cache');
const sevenZip = existsSync(cache)
  ? readdirSync(cache, { recursive: true })
      .map((entry) => path.join(cache, String(entry)))
      .find((entry) => /[\\/]7za\.exe$/.test(entry))
  : undefined;
if (!sevenZip) {
  step('the payload of the installer was compared with the application', false, { detail: '7za.exe was not found in the electron-builder cache; the installer was not inspected' });
} else {
  const payloadDir = path.join(workDir, 'installer');
  const outer = run(sevenZip, ['x', '-t#', installer, `-o${payloadDir}`, '-y']);
  const inner = outer.status === 0 ? readdirSync(payloadDir).find((name) => name.endsWith('.7z')) : undefined;
  if (!inner) {
    step('the installer contains the application archive', false, { detail: (outer.stderr || '').slice(0, 400) });
  } else {
    const appDir = path.join(payloadDir, 'app');
    const unpack = run(sevenZip, ['x', path.join(payloadDir, inner), `-o${appDir}`, '-y']);
    const installed = unpack.status === 0 ? filesBelow(appDir) : new Map();
    const unpackedFiles = filesBelow(unpacked);
    const missing = [...unpackedFiles].filter(([name, size]) => installed.get(name) !== size).map(([name]) => name);
    const extra = [...installed.keys()].filter((name) => !unpackedFiles.has(name));
    step(`the installer installs the ${unpackedFiles.size} files of the verified application, byte sizes equal`, unpack.status === 0 && missing.length === 0, {
      files: installed.size,
      missingOrDifferent: missing.slice(0, 10),
      additional: extra.slice(0, 10),
    });
    // The executable inside the installer is the one that was started in step 1.
    const same = unpack.status === 0 && (await sha256(path.join(appDir, 'Arc Labs.exe'))) === (await sha256(path.join(unpacked, 'Arc Labs.exe')));
    step('the executable inside the installer is identical to the verified one (SHA-256)', same, {});
    const asarSame = unpack.status === 0 && (await sha256(path.join(appDir, 'resources', 'app.asar'))) === (await sha256(path.join(unpacked, 'resources', 'app.asar')));
    step('the application code inside the installer is identical to the verified one (SHA-256)', asarSame, {});
  }
}
try {
  rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
} catch {
  console.warn(`could not remove ${workDir}`);
}

/* 4. Checksums --------------------------------------------------------------------------- */
console.log('\n[4/4] checksums');
const sums = [];
for (const file of [installer, archive]) sums.push(`${await sha256(file)}  ${path.basename(file)}`);
writeFileSync(path.join(release, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`, 'utf8');
results.artifacts = [installer, archive].map((file, index) => ({ file: path.basename(file), bytes: statSync(file).size, sha256: sums[index].split('  ')[0] }));
results.signature = signatureOf(installer);
results.signed = results.signature.signed;
console.log(results.signed ? `signed by ${results.signature.subject} (${results.signature.status})` : 'not signed (docs/IMZALAMA.md tells how)');
results.installerExecuted = false;
results.passed = results.steps.every((entry) => entry.ok);
writeFileSync(path.join(release, 'release-verification.json'), `${JSON.stringify(results, null, 2)}\n`, 'utf8');
console.log(sums.join('\n'));
console.log(`\n${results.passed ? 'release artifacts verified' : 'RELEASE VERIFICATION FAILED'} (release/release-verification.json)`);
process.exit(results.passed ? 0 : 1);
