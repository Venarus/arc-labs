/** The assembly guide of library circuits: every part and wire once, the source last, pages the printer accepts. */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Project } from '@notreda/shared';
import { validatePdfPages } from '../../apps/desktop/src/main/services/printDocument';
import { buildGuide, colourName, guidePages, resistorBands, wrap } from '../../apps/desktop/src/renderer/tools/make/guide';
import { loadFullLibrary, workspaceRoot, type TestLibrary } from '../support/library';

let library: TestLibrary;
beforeAll(async () => {
  library = await loadFullLibrary();
});
const resolve = (id: string) => library.resolver(id);
const folder = path.join(workspaceRoot, 'education/library/projects');
const open = (id: string): Project => JSON.parse(readFileSync(path.join(folder, `${id}.json`), 'utf8')) as Project;

describe('assembly guide', () => {
  it('knows the colours of resistors and wires', () => {
    expect(resistorBands(470, 5, 'tr')).toEqual(['sarı', 'mor', 'kahverengi', 'altın']);
    expect(resistorBands(10_000, 5, 'tr')).toEqual(['kahverengi', 'siyah', 'turuncu', 'altın']);
    expect(resistorBands(4.7, 1, 'en')).toEqual(['yellow', 'violet', 'gold', 'brown']);
    expect(resistorBands(999, 5, 'en').slice(0, 3)).toEqual(['brown', 'black', 'red']);
    expect(colourName('#d0312d', 'tr')).toBe('kırmızı');
    expect(colourName('#26272a', 'en')).toBe('black');
  });

  it('says where every leg goes and which way round', () => {
    const guide = buildGuide(open('npn-anahtar-led'), resolve, 'tr');
    const step = (reference: string) => guide.steps.find((entry) => entry.kind === 'part' && entry.title.startsWith(`${reference}:`));
    expect(step('R1')?.lines).toEqual(['Bacakları şu deliklere takın: c2, c6.', 'Renkleri: sarı, mor, kahverengi, altın. Yönü fark etmez.']);
    expect(step('D1')?.lines[1]).toContain('Uzun bacak artıdır (anot): e6');
    expect(guide.steps.at(-2)).toMatchObject({ kind: 'power' });
    expect(guide.steps.at(-2)?.lines.join(' ')).toContain('BT1');
    expect(guide.steps[0]?.kind).toBe('board');
  });

  it('holds every part and every wire of every circuit once', () => {
    for (const file of readdirSync(folder)) {
      const project = JSON.parse(readFileSync(path.join(folder, file), 'utf8')) as Project;
      for (const language of ['tr', 'en'] as const) {
        const guide = buildGuide(project, resolve, language);
        const placed = guide.steps.filter((step) => step.kind === 'board' || step.kind === 'part').flatMap((step) => step.componentIds);
        expect(placed.sort(), file).toEqual(project.components.map((component) => component.id).sort());
        const wired = guide.steps.flatMap((step) => step.wireIds);
        expect(wired.sort(), file).toEqual(project.wires.filter((wire) => wire.kind !== 'contact').map((wire) => wire.id).sort());
        expect(guide.materials.reduce((sum, material) => sum + material.count, 0)).toBe(project.components.length);
        expect(guide.steps.every((step) => step.lines.length > 0 && !step.lines.join(' ').includes('{')), file).toBe(true);
      }
    }
  });

  it('makes pages the printer accepts', () => {
    for (const id of ['npn-anahtar-led', 'arduino-yuruyen-isik', 'kararsiz-multivibrator']) {
      const project = open(id);
      const pages = guidePages(project, buildGuide(project, resolve, 'tr'), resolve, 'tr');
      expect(pages.length).toBeGreaterThan(2);
      expect(validatePdfPages(pages)).toHaveLength(pages.length);
      expect(pages.every((page) => !page.svg.includes('NaN') && !page.svg.includes('undefined'))).toBe(true);
    }
  });

  it('lists every material, also when the first page is full', () => {
    const project = open('npn-anahtar-led');
    const guide = buildGuide(project, resolve, 'tr');
    const materials = Array.from({ length: 75 }, (_, index) => ({ count: 1, name: `Malzeme ${index + 1}.`, value: '', references: [`X${index + 1}`] }));
    const text = guidePages(project, { ...guide, materials }, resolve, 'tr').map((page) => page.svg).join('');
    for (const material of materials) expect(text.split(`>${material.name}<`)).toHaveLength(2);
  });

  it('breaks lines at words', () => {
    expect(wrap('bir iki uc dort', 10, 45)).toEqual(['bir iki', 'uc dort']);
  });
});
