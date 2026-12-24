import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_PROJECT_FILE_BYTES } from '@notreda/core/src/core/project/serialization';
import { writeFileAtomic } from '../../src/main/services/atomicFile';
import { DocumentHandles, isHandle } from '../../src/main/services/documentHandles';
import { FileLogger } from '../../src/main/services/logger';
import { ProjectFileService, readTextFileLimited } from '../../src/main/services/projectFileService';
import { recentIdFor, RecentProjectsStore } from '../../src/main/services/recentProjects';
import { RecoveryStore } from '../../src/main/services/recoveryStore';
import { resolveExistingInside, resolveInside, sanitizeFileName } from '../../src/main/services/safePath';
import { SampleStore } from '../../src/main/services/sampleStore';
import { SettingsStore } from '../../src/main/services/settingsStore';
import type { Project } from '@notreda/shared';
import { AppError, type AppErrorCode } from '@notreda/core/src/shared/result';
import { DEFAULT_SETTINGS } from '@notreda/core/src/shared/settings';
import { exampleProject, projectRoot, withTempDir } from './helpers';

async function codeOf(run: () => Promise<unknown>): Promise<AppErrorCode | 'no error'> {
  try {
    await run();
    return 'no error';
  } catch (error) {
    return error instanceof AppError ? error.code : 'UNKNOWN';
  }
}

const leftovers = async (directory: string): Promise<string[]> => (await readdir(directory)).filter((name) => name.endsWith('.tmp'));

describe('atomic file writing', () => {
  it('writes new files and replaces existing ones without leaving temporary files', async () => {
    await withTempDir(async (directory) => {
      const target = path.join(directory, 'proje.arclabs');
      expect(await writeFileAtomic(target, 'birinci')).toEqual({ bytes: 7 });
      await writeFileAtomic(target, 'ikinci sürüm');
      expect(await readFile(target, 'utf8')).toBe('ikinci sürüm');
      expect(await leftovers(directory)).toEqual([]);
      expect(existsSync(`${target}.bak`)).toBe(false);
    });
  });

  it('keeps the previous version as .bak when requested', async () => {
    await withTempDir(async (directory) => {
      const target = path.join(directory, 'proje.arclabs');
      await writeFileAtomic(target, 'v1', { backup: true });
      expect(existsSync(`${target}.bak`)).toBe(false);
      await writeFileAtomic(target, 'v2', { backup: true });
      await writeFileAtomic(target, 'v3', { backup: true });
      expect(await readFile(target, 'utf8')).toBe('v3');
      expect(await readFile(`${target}.bak`, 'utf8')).toBe('v2');
      expect(await leftovers(directory)).toEqual([]);
    });
  });

  it('leaves the original untouched when the operation fails before the replace step', async () => {
    await withTempDir(async (directory) => {
      const target = path.join(directory, 'proje.arclabs');
      await writeFileAtomic(target, 'değerli veri');
      const failing = writeFileAtomic(target, 'yarım kalan yazma', {
        backup: true,
        beforeReplace: () => {
          throw new Error('simulated power loss');
        },
      });
      await expect(failing).rejects.toMatchObject({ code: 'IO_WRITE_FAILED' });
      expect(await readFile(target, 'utf8')).toBe('değerli veri');
      expect(await leftovers(directory)).toEqual([]);
      expect(existsSync(`${target}.bak`)).toBe(false);
    });
  });

  it('reports a structured error when the folder does not exist', async () => {
    await withTempDir(async (directory) => {
      expect(await codeOf(() => writeFileAtomic(path.join(directory, 'yok', 'proje.arclabs'), 'x'))).toBe('IO_WRITE_FAILED');
    });
  });
});

describe('project file service', () => {
  const service = new ProjectFileService('0.1.0');

  it('saves and loads a project, stamping metadata', async () => {
    await withTempDir(async (directory) => {
      const target = path.join(directory, 'devre.arclabs');
      const written = await service.write(target, exampleProject());
      expect(written.bytes).toBeGreaterThan(1000);
      const loaded = await service.read(target);
      expect(loaded.project.name).toBe('LED ve Akım Sınırlama Direnci');
      expect(loaded.project.metadata?.generator).toEqual({ name: 'Arc Labs', version: '0.1.0' });
      expect(loaded.project.metadata?.modifiedAt).toBe(written.savedAt);
      expect(loaded.report.integrityIssues).toEqual([]);
      expect(loaded.bytes).toBe(written.bytes);
      const raw = await readFile(target);
      expect(raw.subarray(0, 3).toString('hex')).not.toBe('efbbbf');
    });
  });

  it('never writes an invalid document and never touches the existing file', async () => {
    await withTempDir(async (directory) => {
      const target = path.join(directory, 'devre.arclabs');
      await service.write(target, exampleProject());
      const before = await readFile(target, 'utf8');
      const broken = { ...exampleProject(), components: 'not an array' };
      expect(await codeOf(() => service.write(target, broken))).toBe('PROJECT_SCHEMA_INVALID');
      expect(await codeOf(() => service.write(target, null))).toBe('PROJECT_NOT_AN_OBJECT');
      const project = exampleProject();
      expect(await codeOf(() => service.write(target, { ...project, nets: [...project.nets, project.nets[0]] }))).toBe('PROJECT_INTEGRITY_ERROR');
      expect(await readFile(target, 'utf8')).toBe(before);
      expect(await leftovers(directory)).toEqual([]);
      expect(await codeOf(() => service.write(path.join(directory, 'yeni.arclabs'), broken))).toBe('PROJECT_SCHEMA_INVALID');
      expect(existsSync(path.join(directory, 'yeni.arclabs'))).toBe(false);
    });
  });

  it.each([
    ['truncated file', (text: string) => text.slice(0, Math.floor(text.length / 2)), 'PROJECT_PARSE_ERROR'],
    ['random bytes', () => Buffer.from([0xff, 0xfe, 0x00, 0x9f, 0x92, 0x96, 0x80, 0x81]), 'PROJECT_PARSE_ERROR'],
    ['empty file', () => '', 'PROJECT_PARSE_ERROR'],
    ['another JSON document', () => '{"type": "FeatureCollection", "features": []}', 'PROJECT_VERSION_MISSING'],
    ['a future schema', (text: string) => text.replace('"schemaVersion": "1.0.0"', '"schemaVersion": "3.0.0"'), 'PROJECT_VERSION_UNSUPPORTED'],
    ['a damaged field', (text: string) => text.replace('"components": [', '"components": 7, "x": ['), 'PROJECT_SCHEMA_INVALID'],
  ])('handles a corrupted project safely: %s', async (_label, corrupt, expected) => {
    await withTempDir(async (directory) => {
      const target = path.join(directory, 'bozuk.arclabs');
      await service.write(target, exampleProject());
      const damaged = corrupt(await readFile(target, 'utf8'));
      await writeFile(target, damaged);
      const snapshot = await readFile(target);
      expect(await codeOf(() => service.read(target))).toBe(expected);
      expect((await readFile(target)).equals(snapshot)).toBe(true);
    });
  });

  it('reports missing, oversized and non-file paths', async () => {
    await withTempDir(async (directory) => {
      expect(await codeOf(() => service.read(path.join(directory, 'yok.arclabs')))).toBe('FILE_NOT_FOUND');
      expect(await codeOf(() => service.read(directory))).toBe('FILE_NOT_FOUND');
      const big = path.join(directory, 'big.arclabs');
      await writeFile(big, 'x'.repeat(2048));
      expect(await codeOf(() => readTextFileLimited(big, 1024))).toBe('FILE_TOO_LARGE');
      expect(MAX_PROJECT_FILE_BYTES).toBe(64 * 1024 * 1024);
    });
  });

  it('normalizes the project extension', () => {
    expect(ProjectFileService.withProjectExtension('C:\\a\\devre')).toBe('C:\\a\\devre.arclabs');
    expect(ProjectFileService.withProjectExtension('C:\\a\\devre.ArcLabs')).toBe('C:\\a\\devre.ArcLabs');
    // Projects of the versions before the rename keep their extension and are still project files.
    expect(ProjectFileService.withProjectExtension('C:\\a\\devre.NOTREDA')).toBe('C:\\a\\devre.NOTREDA');
    expect(ProjectFileService.hasProjectExtension('eski.notreda')).toBe(true);
    expect(ProjectFileService.hasProjectExtension('devre.json')).toBe(false);
  });
});

describe('recent projects', () => {
  it('orders by last use, limits the list and survives a corrupted store', async () => {
    await withTempDir(async (directory) => {
      const storeFile = path.join(directory, 'recent-projects.json');
      const store = new RecentProjectsStore(storeFile, 3);
      const files = ['a', 'b', 'c', 'd'].map((name) => path.join(directory, `${name}.arclabs`));
      for (const file of files.slice(0, 3)) await writeFile(file, '{}');
      for (const [index, file] of files.entries()) await store.add(file, `Proje ${index}`, new Date(2026, 0, index + 1));
      await store.add(files[1]!, 'Proje 1 (yeni ad)', new Date(2026, 0, 10));
      const list = await store.list();
      expect(list.map((entry) => entry.fileName)).toEqual(['b.arclabs', 'd.arclabs', 'c.arclabs']);
      expect(list[0]).toMatchObject({ name: 'Proje 1 (yeni ad)', exists: true, id: recentIdFor(files[1]!) });
      expect(list[1]?.exists).toBe(false);
      expect(await store.pathFor(list[2]!.id)).toBe(files[2]);
      expect(await store.pathFor('0'.repeat(20))).toBeUndefined();

      const reopened = new RecentProjectsStore(storeFile, 3);
      await reopened.remove(list[0]!.id);
      expect((await reopened.list()).map((entry) => entry.fileName)).toEqual(['d.arclabs', 'c.arclabs']);
      await reopened.clear();
      expect(await reopened.list()).toEqual([]);

      await writeFile(storeFile, '{ this is not json');
      expect(await new RecentProjectsStore(storeFile).list()).toEqual([]);
      await writeFile(storeFile, JSON.stringify({ entries: [{ path: 'relative.arclabs', name: 'x', lastOpenedAt: 'y' }, 5, null] }));
      expect(await new RecentProjectsStore(storeFile).list()).toEqual([]);
    });
  });
});

describe('recovery store', () => {
  it('writes, lists, reads and discards snapshots', async () => {
    await withTempDir(async (directory) => {
      const store = new RecoveryStore(path.join(directory, 'recovery'));
      expect(await store.list()).toEqual([]);
      const project = { ...exampleProject(), name: 'Kaydedilmemiş çalışma' };
      const entry = await store.write(project, 'C:\\Projeler\\devre.arclabs', new Date('2026-12-02T08:00:00Z'));
      expect(entry).toEqual({ id: project.id, projectName: 'Kaydedilmemiş çalışma', savedAt: '2026-12-02T08:00:00.000Z', originalPath: 'C:\\Projeler\\devre.arclabs' });
      await store.write({ ...project, id: 'prj_other', name: 'Diğer' }, null, new Date('2026-12-02T09:00:00Z'));
      expect((await store.list()).map((item) => item.id)).toEqual(['prj_other', project.id]);
      const recovered = await store.read(project.id);
      expect(recovered.project.name).toBe('Kaydedilmemiş çalışma');
      expect(recovered.originalPath).toBe('C:\\Projeler\\devre.arclabs');
      expect(await store.discard(project.id)).toBe(true);
      expect(await store.discard(project.id)).toBe(false);
      expect((await store.list()).map((item) => item.id)).toEqual(['prj_other']);
    });
  });

  it('skips damaged snapshots and reports them precisely', async () => {
    await withTempDir(async (directory) => {
      const folder = path.join(directory, 'recovery');
      const store = new RecoveryStore(folder);
      await store.write(exampleProject(), null);
      await writeFile(path.join(folder, 'recovery-prj_broken.json'), '{ truncated');
      await writeFile(path.join(folder, 'recovery-prj_fake.json'), JSON.stringify({ kind: 'notreda.recovery', version: 1, projectId: 'prj_fake', projectName: 'x', originalPath: null, savedAt: 'now', document: { schemaVersion: '1.0.0' } }));
      await writeFile(path.join(folder, 'notes.txt'), 'ignored');
      expect((await store.list()).map((item) => item.id).sort()).toEqual(['prj_fake', 'prj_sample_led_resistor']);
      expect(await codeOf(() => store.read('prj_broken'))).toBe('RECOVERY_INVALID');
      expect(await codeOf(() => store.read('prj_fake'))).toBe('RECOVERY_INVALID');
      expect(await codeOf(() => store.read('prj_missing'))).toBe('RECOVERY_NOT_FOUND');
      expect(await codeOf(() => store.read('../../etc/passwd'))).toBe('INVALID_ARGUMENT');
    });
  });

  it('keeps only the newest snapshots', async () => {
    await withTempDir(async (directory) => {
      const store = new RecoveryStore(path.join(directory, 'recovery'), 3);
      for (let index = 0; index < 5; index += 1) {
        await store.write({ ...exampleProject(), id: `prj_${index}` } as Project, null, new Date(2026, 0, index + 1));
      }
      expect((await store.list()).map((item) => item.id)).toEqual(['prj_4', 'prj_3', 'prj_2']);
    });
  });
});

describe('settings store', () => {
  it('returns defaults, persists updates and clamps values', async () => {
    await withTempDir(async (directory) => {
      const file = path.join(directory, 'nested', 'settings.json');
      const store = new SettingsStore(file);
      expect(store.loadSync().settings).toEqual(DEFAULT_SETTINGS);
      const updated = await store.update({ language: 'en', autosave: { intervalSeconds: 1 }, favorites: ['sample.led', 'bad id', 'sample.led'], unknown: true });
      expect(updated.language).toBe('en');
      expect(updated.autosave).toEqual({ enabled: true, intervalSeconds: 10, saveToProjectFile: false });
      expect(updated.favorites).toEqual(['sample.led']);
      const reloaded = new SettingsStore(file);
      expect(reloaded.loadSync().settings).toEqual(updated);
      expect((await reloaded.reset()).language).toBe('tr');
    });
  });

  it('moves a corrupted settings file aside and continues with defaults', async () => {
    await withTempDir(async (directory) => {
      const file = path.join(directory, 'settings.json');
      await writeFile(file, '{"language": "en", ');
      const store = new SettingsStore(file);
      const outcome = store.loadSync();
      expect(outcome.settings).toEqual(DEFAULT_SETTINGS);
      expect(outcome.corruptBackupPath && existsSync(outcome.corruptBackupPath)).toBe(true);
      expect(existsSync(file)).toBe(false);
      await store.update({ historyLimit: 50 });
      expect(JSON.parse(await readFile(file, 'utf8')).historyLimit).toBe(50);
    });
  });
});

describe('file logger', () => {
  it('writes redacted single-line entries and honours the minimum level', async () => {
    await withTempDir(async (directory) => {
      const logger = new FileLogger({ directory, minLevel: 'info' });
      logger.debug('test', 'hidden');
      logger.info('test', `opened ${path.join(os.homedir(), 'Belgeler', 'gizli.arclabs')}`, { a: 1 });
      logger.error('test', 'line one\nline two');
      await logger.flush();
      const text = await readFile(logger.filePath, 'utf8');
      const lines = text.trim().split('\n');
      expect(lines).toHaveLength(2);
      expect(lines[0]).toMatch(/^\d{4}-\d{2}-\d{2}T.* INFO {2}\[test\] opened ~/);
      expect(text).not.toContain(os.homedir());
      expect(lines[1]).toContain('line one line two');
      expect(text).not.toContain('hidden');
    });
  });

  it('rotates log files by size and keeps a bounded number of them', async () => {
    await withTempDir(async (directory) => {
      const logger = new FileLogger({ directory, maxFileBytes: 600, maxFiles: 2 });
      for (let index = 0; index < 60; index += 1) logger.info('rotate', `entry ${index} ${'x'.repeat(40)}`);
      await logger.flush();
      const names = (await readdir(directory)).sort();
      expect(names).toEqual(['notreda.1.log', 'notreda.2.log', 'notreda.log']);
      expect((await readFile(logger.filePath, 'utf8')).length).toBeLessThanOrEqual(600);
    });
  });
});

describe('path safety', () => {
  const root = path.join(os.tmpdir(), 'notreda-root');

  it('resolves only paths that stay inside the root', () => {
    expect(resolveInside(root, 'assets/index.js')).toBe(path.join(root, 'assets', 'index.js'));
    expect(resolveInside(root, 'models\\led.glb')).toBe(path.join(root, 'models', 'led.glb'));
    const unsafe = ['../secret', 'a/../../secret', '..\\..\\Windows\\win.ini', '/etc/passwd', 'C:\\Windows\\win.ini', 'C:/Windows', 'a/./b', 'file\0.js', 'x:stream', 'nul', 'COM1.txt', 'folder/con', 'trailing./x', '', '.', '//server/share'];
    for (const candidate of unsafe) expect(resolveInside(root, candidate), JSON.stringify(candidate)).toBeNull();
  });

  it('requires the file to exist inside the real root', async () => {
    await withTempDir(async (directory) => {
      await mkdir(path.join(directory, 'app', 'assets'), { recursive: true });
      await writeFile(path.join(directory, 'app', 'assets', 'index.js'), '1');
      await writeFile(path.join(directory, 'outside.txt'), 'secret');
      const appRoot = path.join(directory, 'app');
      expect(await resolveExistingInside(appRoot, 'assets/index.js')).toMatch(/index\.js$/);
      expect(await resolveExistingInside(appRoot, 'assets/missing.js')).toBeNull();
      expect(await resolveExistingInside(appRoot, '../outside.txt')).toBeNull();
    });
  });

  it('produces safe Windows file names', () => {
    expect(sanitizeFileName('LED: test / devre?')).toBe('LED test devre');
    expect(sanitizeFileName('  ...  ')).toBe('proje');
    expect(sanitizeFileName('CON')).toBe('proje');
    expect(sanitizeFileName('Güç Kaynağı v2.')).toBe('Güç Kaynağı v2');
    expect(sanitizeFileName('x'.repeat(300)).length).toBe(120);
  });
});

describe('document handles and bundled samples', () => {
  it('issues unguessable handles that map to paths', () => {
    const handles = new DocumentHandles();
    const first = handles.create('C:\\a.arclabs');
    const second = handles.create('C:\\a.arclabs');
    expect(isHandle(first)).toBe(true);
    expect(first).not.toBe(second);
    expect(handles.resolve(first)).toBe('C:\\a.arclabs');
    handles.release(first);
    expect(handles.resolve(first)).toBeUndefined();
    expect(isHandle('../../x')).toBe(false);
    expect(isHandle(123)).toBe(false);
    expect(handles.size).toBe(1);
  });

  it('lists the bundled samples and opens them as independent copies', async () => {
    const store = new SampleStore(path.join(projectRoot, 'assets', 'samples'));
    const samples = await store.list();
    // The samples of the application are the example projects of the product (examples/, copied by assets:sync).
    expect(samples.map((sample) => sample.id)).toEqual(['led-buton', 'gerilim-bolucu', 'rc-sarj', 'arduino-blink', 'park-sensoru', 'akilli-istasyon']);
    for (const sample of samples) {
      const loaded = await store.open(sample.id);
      expect(loaded.report.integrityIssues, sample.id).toEqual([]);
      expect(loaded.project.components).toHaveLength(sample.componentCount);
      expect(loaded.project.id).not.toMatch(/^prj_sample_/);
    }
    expect(await codeOf(() => store.open('missing'))).toBe('SAMPLE_NOT_FOUND');
    expect(await new SampleStore(path.join(projectRoot, 'does-not-exist')).list()).toEqual([]);
  });

  it('ignores a sample index that tries to escape its folder', async () => {
    await withTempDir(async (directory) => {
      await writeFile(
        path.join(directory, 'index.json'),
        JSON.stringify({ version: 1, samples: [{ id: 'evil', file: '../../secret.arclabs', name: { tr: 'x' }, description: { tr: 'y' }, componentCount: 0 }] }),
      );
      expect(await new SampleStore(directory).list()).toEqual([]);
    });
  });
});
