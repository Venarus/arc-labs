#!/usr/bin/env node
/**
 * Refuses to start packaging while the previous package is still in use.
 *
 * electron-builder empties release/win-unpacked before it copies the new files. When the
 * application from that folder is still running (or another program holds one of its files
 * open), half of the folder would be deleted before the build fails. Renaming the folder and
 * renaming it back detects that situation without deleting anything: Windows refuses to
 * rename a folder that contains open files.
 */
import { existsSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The packages are written to release/ in the root of the workspace (see electron-builder.yml).
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// An explicit folder can be passed for testing; packaging uses the default.
const unpacked = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'release', 'win-unpacked');

if (existsSync(unpacked)) {
  const probe = `${unpacked}.in-use-check`;
  try {
    renameSync(unpacked, probe);
  } catch (error) {
    console.error(
      [
        '',
        `${path.relative(root, unpacked) || unpacked} kullanımda; paketleme başlatılmadı.`,
        `${path.relative(root, unpacked) || unpacked} is in use; packaging was not started.`,
        '',
        '  • Bu klasörden çalışan Arc Labs uygulamasını kapatın.',
        '  • Klasördeki dosyaları açık tutan başka programları (dosya gezgini önizlemesi, arşiv aracı,',
        '    geliştirme araçları) kapatın ve yeniden deneyin.',
        '',
        `  (${error.code ?? 'ERROR'}: ${error.message})`,
        '',
      ].join('\n'),
    );
    process.exit(1);
  }
  renameSync(probe, unpacked);
}
