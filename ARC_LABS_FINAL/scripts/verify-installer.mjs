#!/usr/bin/env node
/**
 * Runs the installer the way a user does and checks what it leaves behind:
 *
 *   1. (with --from) an older version is installed first, so that the new one is an update
 *   2. the setup program installs for the user, without administrator rights
 *   3. the entry of "Installed apps", the shortcut of the start menu and the .arclabs files are there
 *   4. the installed application starts and works (scripts/verify-package.mjs)
 *   5. a project file that is opened from Windows opens in the application
 *   6. the uninstaller takes away everything it installed and leaves the projects of the user alone
 *
 *   node scripts/verify-installer.mjs <Arc-Labs-Setup-x.y.z-x64.exe> [--from <older setup>] [--here]
 *
 * It installs and uninstalls on the computer it runs on. That is meant for a machine that is thrown
 * away afterwards (.github/workflows/kurulum.yml); elsewhere it asks for --here, and it never touches an
 * installation that was there before.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { askPowerShell, signatureOf } from './windows.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const productName = JSON.parse(readFileSync(path.join(root, 'apps', 'desktop', 'package.json'), 'utf8')).productName;
const argumentList = process.argv.slice(2);
const here = argumentList.includes('--here');
const fromIndex = argumentList.indexOf('--from');
const older = fromIndex >= 0 ? path.resolve(argumentList[fromIndex + 1]) : null;
const setup = argumentList.find((argument, index) => !argument.startsWith('--') && (fromIndex < 0 || index !== fromIndex + 1));

const stop = (message) => {
  console.error(message);
  process.exit(1);
};
if (process.platform !== 'win32') stop('The installer is a Windows program.');
if (!setup || !existsSync(setup)) stop('Give the setup program: node scripts/verify-installer.mjs release/Arc-Labs-Setup-x.y.z-x64.exe');
if (older && !existsSync(older)) stop(`${older} does not exist.`);
if (!process.env.CI && !here) stop('This installs and uninstalls the application on this computer. Add --here when that is what you want.');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = { verifiedAt: new Date().toISOString(), setup: path.basename(setup), updatedFrom: older ? path.basename(older) : null, windows: os.version(), build: os.release(), steps: [] };
const step = (name, ok, detail = {}) => {
  results.steps.push({ name, ok: Boolean(ok), ...detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
  return Boolean(ok);
};

/** The entry of "Installed apps" for this user, or null. */
function installation() {
  const found = askPowerShell(
    `Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | Where-Object { $_.DisplayName -like '${productName}*' } | Select-Object -First 1 DisplayName, DisplayVersion, DisplayIcon, UninstallString, PSChildName`,
  );
  if (!found) return null;
  const uninstaller = /^"([^"]+)"/.exec(found.UninstallString ?? '')?.[1] ?? found.UninstallString;
  return { version: found.DisplayVersion, uninstaller, folder: path.dirname(uninstaller), name: found.DisplayName };
}

const registryDefault = (key) => askPowerShell(`(Get-Item 'HKCU:\\Software\\Classes\\${key}').GetValue('')`);
/** The program a file of this kind is opened with, for this user. */
function openedWith(extension) {
  const kind = registryDefault(extension);
  return kind ? registryDefault(`${kind}\\shell\\open\\command`) : null;
}

const startMenu = path.join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${productName}.lnk`);
const shortcutTarget = (file) => askPowerShell('(New-Object -ComObject WScript.Shell).CreateShortcut($env:ARC_FILE).TargetPath', { ARC_FILE: file });

/** Installs quietly and waits until the entry of the installation names a version. */
async function install(program) {
  const started = Date.now();
  // "/S" is the switch of the installer for an installation without questions; it keeps the defaults of its pages.
  const outcome = spawnSync(program, ['/S'], { windowsHide: true, timeout: 600_000 });
  for (let waited = 0; waited < 60_000 && !installation(); waited += 1000) await sleep(1000);
  return { code: outcome.status, seconds: Math.round((Date.now() - started) / 100) / 10, entry: installation() };
}

if (installation()) stop(`${productName} is already installed for this user. This check leaves it alone; remove it first or use another computer.`);

const signature = signatureOf(path.resolve(setup));
results.signature = signature;
console.log(signature.signed ? `signed by ${signature.subject} (${signature.status})` : 'the setup program is not signed');

const workDir = mkdtempSync(path.join(os.tmpdir(), 'arclabs-setup-'));
let entry = null;
if (older) {
  const before = await install(older);
  step(`the older version ${before.entry?.version ?? '?'} is installed`, before.code === 0 && before.entry, { code: before.code, seconds: before.seconds });
}

const installed = await install(path.resolve(setup));
entry = installed.entry;
const wanted = /Setup-(\d+\.\d+\.\d+)/.exec(path.basename(setup))?.[1];
step(`the setup program installs version ${wanted} for the user${older ? ' over the older one' : ''}`, installed.code === 0 && entry?.version === wanted, { code: installed.code, version: entry?.version ?? null, seconds: installed.seconds });

if (entry) {
  const executable = path.join(entry.folder, `${productName}.exe`);
  results.folder = entry.folder.replace(os.homedir(), '~');
  step('the application is in the folder of the entry', existsSync(executable), { folder: results.folder });
  step('it is in the folder of the user, where no administrator is needed', entry.folder.toLowerCase().startsWith((process.env.LOCALAPPDATA ?? '?').toLowerCase()));
  const target = existsSync(startMenu) ? shortcutTarget(startMenu) : null;
  step('the start menu has a shortcut to it', target?.toLowerCase() === executable.toLowerCase(), { target });
  const command = openedWith('.arclabs');
  step('.arclabs files are opened with it', command?.toLowerCase().includes(executable.toLowerCase()), { command });

  const report = path.join(workDir, 'installed.json');
  const works = spawnSync(process.execPath, [path.join(root, 'scripts', 'verify-package.mjs'), executable, '--report', report], { stdio: 'inherit' });
  step('the installed application starts and works', works.status === 0);
  if (existsSync(report)) results.application = JSON.parse(readFileSync(report, 'utf8'));

  // A project whose folder and name have a space and Turkish letters, opened the way the explorer opens it.
  const folder = path.join(workDir, 'Ödevlerim ışık');
  mkdirSync(folder, { recursive: true });
  const project = path.join(folder, 'düğmeli lamba.arclabs');
  copyFileSync(path.join(root, 'examples', 'led-buton.arclabs'), project);
  const userData = path.join(workDir, 'profile');
  spawnSync('cmd.exe', ['/d', '/s', '/c', `"start "" "${project}""`], { env: { ...process.env, NOTREDA_USER_DATA_DIR: userData }, windowsVerbatimArguments: true, windowsHide: true });
  const log = path.join(userData, 'logs', 'notreda.log');
  let opened = false;
  for (let waited = 0; waited < 90_000 && !opened; waited += 1000) {
    await sleep(1000);
    opened = existsSync(log) && /\[(?:renderer:)?engine3d\] Scene: /.test(readFileSync(log, 'utf8'));
  }
  step('a project file opened from Windows opens in the application', opened, opened ? {} : { log: existsSync(log) ? readFileSync(log, 'utf8').slice(-600) : 'no log' });
  spawnSync('taskkill', ['/IM', `${productName}.exe`, '/T', '/F'], { stdio: 'ignore' });
  await sleep(2000);

  // The uninstaller copies itself away and returns at once: what counts is what is left after a while.
  spawnSync(entry.uninstaller, ['/S'], { windowsHide: true, timeout: 300_000 });
  for (let waited = 0; waited < 120_000 && (installation() || existsSync(executable)); waited += 1000) await sleep(1000);
  step('the uninstaller removes the application and its entry', !installation() && !existsSync(executable));
  step('the shortcut and the file association are gone', !existsSync(startMenu) && !openedWith('.arclabs')?.toLowerCase().includes(executable.toLowerCase()), { command: openedWith('.arclabs') });
  step('the project of the user is still there', existsSync(project));
}

rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
results.passed = results.steps.length > 3 && results.steps.every((check) => check.ok);
mkdirSync(path.join(root, 'release'), { recursive: true });
writeFileSync(path.join(root, 'release', 'installer-verification.json'), `${JSON.stringify(results, null, 2)}\n`, 'utf8');
console.log(`\n${results.passed ? 'the installer was verified' : 'INSTALLER VERIFICATION FAILED'} (release/installer-verification.json)`);
process.exit(results.passed ? 0 : 1);
