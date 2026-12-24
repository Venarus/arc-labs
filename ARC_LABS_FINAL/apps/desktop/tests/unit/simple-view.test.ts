import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings, sanitizeSettings } from '@notreda/core/src/shared/settings';
import { LANGUAGES } from '@notreda/core/src/locales/index';
import { createI18n } from '@notreda/core/src/locales/index';
import type { Project } from '@notreda/shared';
import { nextStep } from '../../src/renderer/app/nextStep';

type Bench = Pick<Project, 'components' | 'wires'>;

const bench = (definitionIds: readonly string[], wireKinds: readonly string[] = []): Bench =>
  ({
    components: definitionIds.map((definitionId, index) => ({ id: `c${index}`, definitionId })),
    wires: wireKinds.map((kind, index) => ({ id: `w${index}`, kind })),
  }) as unknown as Bench;

describe('the simple view in the settings', () => {
  it('is what a new installation and a settings file of an earlier version start with', () => {
    expect(DEFAULT_SETTINGS.ui).toMatchObject({ mode: 'simple', hints: true });
    expect(sanitizeSettings({ ui: { leftPanelWidth: 300 } }).ui).toMatchObject({ mode: 'simple', hints: true, leftPanelWidth: 300 });
  });

  it('keeps the choice of the user and drops unknown values', () => {
    const detailed = mergeSettings(DEFAULT_SETTINGS, { ui: { mode: 'full', hints: false } });
    expect(detailed.ui).toEqual({ ...DEFAULT_SETTINGS.ui, mode: 'full', hints: false });
    expect(sanitizeSettings({ ui: { mode: 'expert', hints: 'no' } }).ui).toMatchObject({ mode: 'simple', hints: true });
  });
});

describe('the next step of a new circuit', () => {
  it('goes from the empty bench over parts and wires to the first run', () => {
    expect(nextStep(null, false)).toBeNull();
    expect(nextStep(bench([]), false)).toBe('start');
    expect(nextStep(bench(['breadboard-half-400']), false)).toBe('parts');
    expect(nextStep(bench(['breadboard-half-400', 'board-arduino-uno-r3']), false)).toBe('parts');
    expect(nextStep(bench(['breadboard-half-400', 'led-5mm']), false)).toBe('wire');
    expect(nextStep(bench(['breadboard-half-400', 'led-5mm'], ['contact', 'contact']), false)).toBe('wire');
    expect(nextStep(bench(['breadboard-half-400', 'led-5mm'], ['contact', 'jumper']), false)).toBe('run');
  });

  it('is silent once the circuit ran, and begins again on an empty bench', () => {
    expect(nextStep(bench(['led-5mm'], ['jumper']), true)).toBeNull();
    expect(nextStep(bench(['led-5mm']), true)).toBeNull();
    expect(nextStep(bench([]), true)).toBe('start');
  });
});

describe('the texts of the simple view', () => {
  it('has a short name for every part of the quick list in every language', async () => {
    const { QUICK_PARTS } = await import('../../src/renderer/app/quickParts');
    const i18n = createI18n();
    for (const language of LANGUAGES) {
      i18n.setLanguage(language);
      for (const id of QUICK_PARTS) {
        const name = i18n.tx(`library.quickName.${id}`, undefined, '');
        expect(name, `${language} ${id}`).not.toBe('');
        expect(name.length, `${language} ${id}`).toBeLessThanOrEqual(13);
      }
    }
  });
});
