import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings, sanitizeSettings, SETTINGS_LIMITS } from '../../src/shared/settings';

describe('settings: recent commands and saved layouts', () => {
  it('defaults have no recent commands and no layouts', () => {
    expect(DEFAULT_SETTINGS.recentCommands).toEqual([]);
    expect(DEFAULT_SETTINGS.layouts).toEqual([]);
    // Settings written by an earlier version (without the new keys) stay valid.
    const { recentCommands: _recent, layouts: _layouts, ...older } = DEFAULT_SETTINGS;
    expect(sanitizeSettings(older)).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps well-formed command identifiers only, without duplicates, up to the limit', () => {
    const ids = ['file.save', 'file.save', 'component.find:cmp_R1', 'Not An Id', 42, 'x'.repeat(200), 'view.orientation:top'];
    const many = Array.from({ length: 30 }, (_, index) => `file.export:f${index}`);
    expect(sanitizeSettings({ recentCommands: ids }).recentCommands).toEqual(['file.save', 'component.find:cmp_R1', 'view.orientation:top']);
    expect(sanitizeSettings({ recentCommands: many }).recentCommands).toHaveLength(SETTINGS_LIMITS.recentCommands);
  });

  it('keeps valid layouts: known workspace, unique name, clamped sizes, at most eight', () => {
    const layout = { name: 'Simülasyon', workspace: 'simulation', leftPanelOpen: false, rightPanelOpen: true, bottomPanelOpen: true, leftPanelWidth: 10, rightPanelWidth: 300, bottomPanelHeight: 9999 };
    const sanitized = sanitizeSettings({
      layouts: [layout, { ...layout, name: 'Simülasyon' }, { ...layout, name: '', workspace: 'pcb' }, { ...layout, name: 'Kötü', workspace: 'kitchen' }, { ...layout, name: '  Çok\u0007 boşluk  ' }],
    }).layouts;
    expect(sanitized.map((entry) => entry.name)).toEqual(['Simülasyon', 'Çok boşluk']);
    expect(sanitized[0]).toEqual({ ...layout, leftPanelWidth: SETTINGS_LIMITS.leftPanelWidth.min, bottomPanelHeight: SETTINGS_LIMITS.bottomPanelHeight.max });
    const twelve = Array.from({ length: 12 }, (_, index) => ({ ...layout, name: `Düzen ${index}` }));
    expect(sanitizeSettings({ layouts: twelve }).layouts).toHaveLength(SETTINGS_LIMITS.layouts);
  });

  it('a patch replaces the lists as a whole', () => {
    const current = sanitizeSettings({ recentCommands: ['file.save'] });
    expect(mergeSettings(current, { recentCommands: ['help.about', 'file.save'] }).recentCommands).toEqual(['help.about', 'file.save']);
    expect(mergeSettings(current, { layouts: [{ name: 'Odak', workspace: 'pcb' }] }).layouts[0]?.workspace).toBe('pcb');
  });
});
