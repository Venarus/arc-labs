// @ts-check
/**
 * Connects @notreda/engine3d to the core application (PC 1) by copying the adapter file of
 * the integration kit into the core's adapter folder.
 *
 *   node scripts/install-into-core.mjs                      show what would be done (changes nothing)
 *   node scripts/install-into-core.mjs --apply              copy engine3d.adapter.ts into the core
 *   node scripts/install-into-core.mjs --apply --test-library
 *                                                           also install the TEMPORARY test component
 *                                                           library (adapter + assets/test)
 *   node scripts/install-into-core.mjs --apply --remove     take everything out again
 *   node scripts/install-into-core.mjs --core <folder>      core folder (default: ../NOTREDA_LABS_PC01, or the
 *                                                           project this package is installed in)
 *
 * Without --apply nothing is written. The script never runs npm and never edits an existing
 * file of the core: it adds (or removes) the files listed below and refuses to overwrite a
 * file that is not its own. The remaining steps - installing the package into the core and
 * starting the core - are printed at the end.
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const flag = (/** @type {string} */ name) => args.includes(`--${name}`);
const value = (/** @type {string} */ name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};

/**
 * The core this package belongs to: the project it is installed in when the script runs from
 * node_modules, the folder NOTREDA_LABS_PC01 next to the package otherwise.
 */
function defaultCoreRoot() {
  const marker = `${sep}node_modules${sep}`;
  const index = packageRoot.lastIndexOf(marker);
  return index >= 0 ? packageRoot.slice(0, index) : join(packageRoot, '..', 'NOTREDA_LABS_PC01');
}

const coreRoot = resolve(value('core') ?? defaultCoreRoot());
/** True when this copy of the package is the one installed in the core. */
const installedInCore = !relative(join(coreRoot, 'node_modules'), packageRoot).startsWith('..');
const apply = flag('apply');
const remove = flag('remove');
const withTestLibrary = flag('test-library');
const force = flag('force');

/** @type {string[]} */
const problems = [];
/** @type {string[]} */
const actions = [];

const kit = join(packageRoot, 'integration-kit');
const adapterDir = join(coreRoot, 'src', 'integration', 'adapters');

/** Files of the kit and where they go in the core. */
const files = [
  {
    from: join(kit, 'core', 'src', 'integration', 'adapters', 'engine3d.adapter.ts'),
    to: join(adapterDir, 'engine3d.adapter.ts'),
    always: true,
  },
  {
    from: join(kit, 'optional-test-library', 'src', 'integration', 'adapters', 'components.adapter.ts'),
    to: join(adapterDir, 'components.adapter.ts'),
    always: false,
  },
];
const testAssets = { from: join(packageRoot, 'assets', 'test'), to: join(coreRoot, 'module-assets', 'test') };

/** @param {string} file */
async function text(file) {
  return (await readFile(file, 'utf8')).replace(/\r\n/g, '\n');
}

/** @param {string} a @param {string} b */
async function sameFile(a, b) {
  return existsSync(a) && existsSync(b) && (await text(a)) === (await text(b));
}

/** True when every file below `from` exists below `to` with the same content. */
async function sameTree(/** @type {string} */ from, /** @type {string} */ to) {
  if (!existsSync(to)) {
    return false;
  }
  for (const entry of await readdir(from, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) {
      continue;
    }
    const source = join(entry.parentPath, entry.name);
    const target = join(to, relative(from, source));
    if (!existsSync(target) || !(await readFile(source)).equals(await readFile(target))) {
      return false;
    }
  }
  return true;
}

const shown = (/** @type {string} */ file) => relative(dirname(coreRoot), file).replace(/\\/g, '/');

async function check() {
  if (!existsSync(join(coreRoot, 'package.json'))) {
    problems.push(`No package.json in ${coreRoot}. Use --core <folder>.`);
    return;
  }
  const corePackage = JSON.parse(await text(join(coreRoot, 'package.json')));
  if (corePackage.name !== '@notreda/core') {
    problems.push(`${coreRoot} is the package "${corePackage.name}", not "@notreda/core".`);
  }
  if (!existsSync(adapterDir)) {
    problems.push(`The core has no adapter folder (${shown(adapterDir)}).`);
  }
  const versionFile = join(coreRoot, 'contracts', 'typescript', 'version.ts');
  if (existsSync(versionFile)) {
    const published = /CONTRACT_VERSION = '([^']+)'/.exec(await text(versionFile))?.[1];
    // package.json carries the contract version, so that the script also works from an
    // installed copy of the package (node_modules/@notreda/engine3d), which has no src/.
    const targeted = JSON.parse(await text(join(packageRoot, 'package.json'))).notreda?.contractVersion;
    console.log(`contract of the core: ${published ?? '?'}   contract this package targets: ${targeted ?? '?'}`);
    if (!published || !targeted || published.split('.')[0] !== targeted.split('.')[0]) {
      problems.push('The major contract versions differ. The core would reject the module as incompatible.');
    }
  }
  if (!existsSync(join(packageRoot, 'dist', 'core.js'))) {
    problems.push('This package is not built yet (dist/core.js is missing). Run "npm run build:lib" first.');
  }
}

async function plan() {
  for (const file of files) {
    const wanted = file.always || withTestLibrary;
    const exists = existsSync(file.to);
    const ours = exists && (await sameFile(file.from, file.to));
    if (remove) {
      if (!exists) {
        continue;
      }
      if (ours || force) {
        actions.push(`delete ${shown(file.to)}`);
        if (apply) {
          await rm(file.to);
        }
      } else {
        problems.push(`${shown(file.to)} differs from the file of the kit; not deleted (use --force to delete it anyway).`);
      }
      continue;
    }
    if (!wanted) {
      continue;
    }
    if (ours) {
      console.log(`up to date: ${shown(file.to)}`);
      continue;
    }
    if (exists && !force) {
      problems.push(`${shown(file.to)} already exists and is not the file of the kit; not overwritten (use --force to replace it).`);
      continue;
    }
    actions.push(`copy ${shown(file.from)} -> ${shown(file.to)}`);
    if (apply) {
      await mkdir(dirname(file.to), { recursive: true });
      await cp(file.from, file.to);
    }
  }

  if (remove) {
    if (existsSync(testAssets.to)) {
      if ((await sameTree(testAssets.from, testAssets.to)) || force) {
        actions.push(`delete ${shown(testAssets.to)}/`);
        if (apply) {
          await rm(testAssets.to, { recursive: true });
        }
      } else {
        problems.push(`${shown(testAssets.to)} differs from assets/test of this package; not deleted (use --force).`);
      }
    }
    return;
  }
  if (withTestLibrary) {
    if (await sameTree(testAssets.from, testAssets.to)) {
      console.log(`up to date: ${shown(testAssets.to)}/`);
    } else {
      actions.push(`copy ${shown(testAssets.from)}/ -> ${shown(testAssets.to)}/  (TEMPORARY test components)`);
      if (apply) {
        await cp(testAssets.from, testAssets.to, { recursive: true });
      }
    }
  }
}

await check();
if (problems.length === 0) {
  await plan();
}

console.log('');
console.log(`core:    ${coreRoot}`);
console.log(`package: ${packageRoot}`);
console.log(`mode:    ${remove ? 'remove' : 'install'}${withTestLibrary ? ' + temporary test library' : ''} - ${apply ? 'APPLYING CHANGES' : 'dry run, nothing is written'}`);
console.log('');
if (actions.length === 0) {
  console.log('Nothing to do.');
} else {
  for (const action of actions) {
    console.log(`${apply ? 'done' : 'would'}: ${action}`);
  }
}
if (problems.length > 0) {
  console.log('');
  for (const problem of problems) {
    console.log(`PROBLEM: ${problem}`);
  }
  process.exitCode = 1;
} else if (!remove) {
  const packagePath = relative(coreRoot, packageRoot).replace(/\\/g, '/');
  console.log('');
  console.log('Then, in the core folder:');
  if (installedInCore) {
    console.log('  npm run dev                      (Araçlar > Modül Yöneticisi shows the module state)');
  } else {
    console.log(`  npm install                      (once, if node_modules is missing)`);
    console.log(`  npm install ${packagePath}   (adds "@notreda/engine3d" to the core's package.json and lockfile)`);
    console.log('  npm run dev                      (Araçlar > Modül Yöneticisi shows the module state)');
  }
  console.log('');
  console.log('The end-to-end tests of the core expect "no module installed" (Modüller 0/4);');
  console.log('they have to be updated by the owner of the core once modules are connected.');
  if (!apply) {
    console.log('');
    console.log('Run again with --apply to copy the files.');
  }
}
