import { describe, expect, it } from 'vitest';
import {
  describeUnsafePath,
  isSafeRelativePath,
  normalizeRelativePath,
  relativeDirectory,
  resolveAssetUrl,
} from '../../src/assets/pathSafety';
import { EngineError } from '../../src/shared/errors';

describe('asset path safety', () => {
  it('accepts relative, portable paths', () => {
    for (const path of [
      'test/models/resistor-axial.glb',
      './models/led.glb',
      'library/passives/R_0805 (v2).glb',
      'türkçe-klasör/bileşen.glb',
      'a.glb',
    ]) {
      expect(describeUnsafePath(path)).toBeNull();
      expect(isSafeRelativePath(path)).toBe(true);
    }
  });

  it('rejects absolute paths, drive letters, schemes and traversal', () => {
    const cases: Array<[unknown, string]> = [
      ['', 'empty'],
      ['   ', 'empty'],
      ['/etc/passwd', 'absolute'],
      ['~/secrets.glb', 'absolute'],
      ['C:/Windows/system32/a.glb', 'forbidden-character'],
      ['C:\\Windows\\a.glb', 'forbidden-character'],
      ['models\\led.glb', 'forbidden-character'],
      ['https://example.com/a.glb', 'forbidden-character'],
      ['file:///c:/a.glb', 'forbidden-character'],
      ['//server/share/a.glb', 'absolute'],
      ['../outside.glb', 'parent-segment'],
      ['models/../../outside.glb', 'parent-segment'],
      ['models/./led.glb', 'parent-segment'],
      ['models//led.glb', 'empty-segment'],
      ['models/', 'empty-segment'],
      ['models/%2e%2e/led.glb', 'forbidden-character'],
      ['models/led.glb?x=1', 'forbidden-character'],
      ['models/le\u0000d.glb', 'forbidden-character'],
      ['models/CON.glb', 'reserved-name'],
      ['nul', 'reserved-name'],
      ['models/led.glb.', 'trailing-dot-or-space'],
      ['models/led.glb ', 'trailing-dot-or-space'],
      ['x'.repeat(600), 'too-long'],
      [42, 'not-a-string'],
      [null, 'not-a-string'],
    ];
    for (const [path, reason] of cases) {
      expect(describeUnsafePath(path), String(path)).toBe(reason);
      expect(isSafeRelativePath(path)).toBe(false);
    }
  });

  it('normalizes and resolves safe paths', () => {
    expect(normalizeRelativePath('./models/led.glb')).toBe('models/led.glb');
    expect(resolveAssetUrl('https://app.local/assets', 'test/models/led 5mm.glb')).toBe(
      'https://app.local/assets/test/models/led%205mm.glb',
    );
    expect(resolveAssetUrl('assets/', 'test/a.glb')).toBe('assets/test/a.glb');
    expect(resolveAssetUrl('', 'test/a.glb')).toBe('test/a.glb');
    expect(relativeDirectory('test/models/a.glb')).toBe('test/models/');
    expect(relativeDirectory('a.glb')).toBe('');
  });

  it('throws a typed error for unsafe paths', () => {
    expect(() => resolveAssetUrl('assets', '../../etc/passwd')).toThrowError(EngineError);
    try {
      normalizeRelativePath('/abs.glb');
      expect.unreachable();
    } catch (error) {
      expect((error as EngineError).code).toBe('ASSET_PATH_UNSAFE');
      expect((error as EngineError).params.reason).toBe('absolute');
    }
  });
});
