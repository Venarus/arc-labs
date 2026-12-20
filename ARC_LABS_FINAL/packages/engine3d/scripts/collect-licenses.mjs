#!/usr/bin/env node
// @ts-check
/**
 * Inventory of the third-party packages of @notreda/engine3d and their licences.
 *
 *   npm run build && npm run licenses
 *
 * Reads the exact installed versions from package-lock.json and the licence information
 * from each installed package. The source maps of the builds tell which packages are really
 * shipped inside a bundle:
 *
 *   dist/            the engine library (three and react stay external peer dependencies)
 *   dist-preview/    the standalone preview (bundles three, react and react-dom)
 *
 * Output (all generated):
 *   docs/licenses/third-party-licenses.json   every installed package
 *   docs/licenses/third-party-licenses.md     the same as a table
 *   docs/licenses/texts/                       licence texts of everything that is shipped in
 *                                              a bundle or required at run time
 *
 * The script only reads local files. It never contacts the network.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const outputDir = join(projectRoot, 'docs', 'licenses');
const textsDir = join(outputDir, 'texts');

/** Licences that allow bundling and redistribution with attribution only. */
const PERMISSIVE = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD', 'BlueOak-1.0.0', 'CC0-1.0', 'Unlicense', 'Python-2.0', 'CC-BY-4.0']);

/** @param {string} path */
async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

/** @param {unknown} license */
function licenseName(license) {
  if (typeof license === 'string') {
    return license;
  }
  if (license && typeof license === 'object' && 'type' in license) {
    return String(/** @type {{ type: unknown }} */ (license).type);
  }
  return 'UNKNOWN';
}

/** @param {unknown} repository */
function repositoryUrl(repository) {
  const raw = typeof repository === 'string' ? repository : repository && typeof repository === 'object' && 'url' in repository ? String(/** @type {{ url: unknown }} */ (repository).url) : '';
  const url = raw.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://').replace(/^github:/, 'https://github.com/');
  // "owner/repository" is npm shorthand for a GitHub repository.
  return /^[\w.-]+\/[\w.-]+$/.test(url) ? `https://github.com/${url}` : url;
}

/** Every licence expression must consist of permissive licences only. @param {string} expression */
function isPermissive(expression) {
  const names = expression.replace(/[()]/g, ' ').split(/\s+(?:OR|AND)\s+|\s+/).filter((name) => name.length > 0 && name !== 'OR' && name !== 'AND');
  return names.length > 0 && names.every((name) => PERMISSIVE.has(name));
}

/** Packages whose code is contained in the bundles of a build folder. @param {string} folder */
async function bundledPackages(folder) {
  /** @type {Set<string>} */
  const names = new Set();
  if (!existsSync(folder)) {
    return null;
  }
  /** @param {string} directory */
  const visit = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'assets' && entry.name !== 'types') {
          await visit(path);
        }
      } else if (entry.name.endsWith('.map')) {
        const map = await readJson(path);
        for (const source of map.sources ?? []) {
          const match = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(String(source).replace(/\\/g, '/'));
          if (match) {
            names.add(/** @type {string} */ (match[1]));
          }
        }
      }
    }
  };
  await visit(folder);
  return names;
}

/** @param {string} packageDir */
async function findLicenseFiles(packageDir) {
  const entries = await readdir(packageDir);
  return entries.filter((name) => /^(licen[cs]e|copying|notice)(\.|$)/i.test(name)).sort();
}

async function main() {
  const lock = await readJson(join(projectRoot, 'package-lock.json'));
  const manifest = await readJson(join(projectRoot, 'package.json'));
  const direct = new Set([...Object.keys(manifest.devDependencies ?? {}), ...Object.keys(manifest.dependencies ?? {})]);
  const peers = new Set(Object.keys(manifest.peerDependencies ?? {}));
  const inLibrary = await bundledPackages(join(projectRoot, 'dist'));
  const inPreview = await bundledPackages(join(projectRoot, 'dist-preview'));
  if (!inLibrary || !inPreview) {
    console.warn('Build output not found: run "npm run build" first to detect which packages are bundled.');
  }

  await rm(textsDir, { recursive: true, force: true });
  await mkdir(textsDir, { recursive: true });

  const packages = [];
  for (const [location, entry] of Object.entries(lock.packages ?? {})) {
    if (!location.startsWith('node_modules/')) {
      continue;
    }
    const packageDir = join(projectRoot, ...location.split('/'));
    if (!existsSync(join(packageDir, 'package.json'))) {
      // Optional platform packages that npm did not install on this machine.
      continue;
    }
    const info = await readJson(join(packageDir, 'package.json'));
    const name = String(info.name);
    const version = String(info.version);
    const license = licenseName(info.license ?? /** @type {any} */ (entry).license);
    const shippedInLibrary = inLibrary?.has(name) ?? false;
    const shippedInPreview = inPreview?.has(name) ?? false;
    const usage = shippedInLibrary
      ? 'bundled in the engine library'
      : shippedInPreview
        ? peers.has(name)
          ? 'peer dependency; bundled in the standalone preview'
          : 'bundled in the standalone preview'
        : name === 'electron'
          ? 'runtime of the standalone preview (not bundled, installed by npm)'
          : 'development tool (not shipped)';
    const licenseFiles = await findLicenseFiles(packageDir);
    const needsText = shippedInLibrary || shippedInPreview || peers.has(name) || name === 'electron';
    /** @type {string[]} */
    const savedTexts = [];
    if (needsText) {
      for (const file of licenseFiles) {
        const target = `${name.replace(/[@/]/g, '_').replace(/^_/, '')}@${version}.${file.replace(/[^A-Za-z0-9.]/g, '_')}.txt`;
        await writeFile(join(textsDir, target), await readFile(join(packageDir, file)));
        savedTexts.push(`texts/${target}`);
      }
    }
    packages.push({
      name,
      version,
      license,
      permissive: isPermissive(license),
      direct: direct.has(name),
      usage,
      repository: repositoryUrl(info.repository),
      licenseFiles,
      savedTexts,
    });
  }
  packages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

  /** @type {Record<string, number>} */
  const byLicense = {};
  for (const entry of packages) {
    byLicense[entry.license] = (byLicense[entry.license] ?? 0) + 1;
  }
  const attention = packages.filter((entry) => !entry.permissive);
  const summary = {
    generatedBy: 'scripts/collect-licenses.mjs',
    generatedAt: new Date().toISOString(),
    package: `${manifest.name}@${manifest.version}`,
    totalPackages: packages.length,
    byLicense,
    bundledInLibrary: packages.filter((entry) => entry.usage === 'bundled in the engine library').map((entry) => `${entry.name}@${entry.version}`),
    bundledInPreview: packages.filter((entry) => entry.usage.includes('standalone preview') && entry.name !== 'electron').map((entry) => `${entry.name}@${entry.version}`),
    needsAttention: attention.map((entry) => `${entry.name}@${entry.version} (${entry.license})`),
    packages,
  };
  await writeFile(join(outputDir, 'third-party-licenses.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');

  const lines = [];
  lines.push('# Third-party packages (generated file)');
  lines.push('');
  lines.push(`Generated by \`npm run licenses\` from package-lock.json and the installed packages of ${summary.package}. Do not edit.`);
  lines.push('');
  lines.push(`- Installed packages: ${packages.length}`);
  lines.push(`- Licences: ${Object.entries(byLicense).sort((a, b) => b[1] - a[1]).map(([name, count]) => `${name} (${count})`).join(', ')}`);
  lines.push(`- Bundled in the engine library (dist/): ${summary.bundledInLibrary.length > 0 ? summary.bundledInLibrary.join(', ') : 'none'}`);
  lines.push(`- Bundled in the standalone preview (dist-preview/): ${summary.bundledInPreview.length > 0 ? summary.bundledInPreview.join(', ') : 'none'}`);
  lines.push(`- Packages with a licence outside the permissive list: ${attention.length > 0 ? summary.needsAttention.join(', ') : 'none'}`);
  lines.push('');
  lines.push('| Package | Version | Licence | Direct | Usage | Source |');
  lines.push('|---|---|---|---|---|---|');
  for (const entry of packages) {
    lines.push(`| ${entry.name} | ${entry.version} | ${entry.license} | ${entry.direct ? 'yes' : ''} | ${entry.usage} | ${entry.repository} |`);
  }
  lines.push('');
  await writeFile(join(outputDir, 'third-party-licenses.md'), lines.join('\n'), 'utf8');

  console.log(`${packages.length} packages: ${Object.entries(byLicense).map(([name, count]) => `${name} ${count}`).join(', ')}`);
  console.log(`bundled in dist/: ${summary.bundledInLibrary.join(', ') || 'none'}`);
  console.log(`bundled in dist-preview/: ${summary.bundledInPreview.join(', ') || 'none'}`);
  if (attention.length > 0) {
    console.log(`needs attention: ${summary.needsAttention.join(', ')}`);
  }
  console.log(`written to ${outputDir}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
