/**
 * electron-builder `afterPack` hook.
 *
 * `electron-builder.yml` packages the Electron runtime that npm already installed
 * (`electronDist: ../../node_modules/electron/dist`), so packaging works offline. A locally
 * supplied runtime is copied unchanged; electron-builder only removes Electron's bundled
 * sample application and the version marker when it downloads the runtime itself.
 * This hook removes the same two files, so the product never ships the sample application.
 *
 * CommonJS on purpose: the package is `"type": "module"` and electron-builder loads
 * `.cjs` hooks with `require`.
 */
const { rm } = require('node:fs/promises');
const path = require('node:path');

exports.default = async function afterPack(context) {
  const removed = [];
  for (const relative of [path.join('resources', 'default_app.asar'), 'version']) {
    const target = path.join(context.appOutDir, relative);
    await rm(target, { force: true });
    removed.push(relative);
  }
  console.log(`  • afterPack   removed ${removed.join(', ')}`);
};
