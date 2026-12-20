/**
 * Comparing versions of a real circuit (battery, push button, resistor and LED on a breadboard,
 * built with the core library and the core's commands) and the report the comparison dialog
 * shows and saves (apps/desktop/src/renderer/app/compareReport).
 */
import { compareProjects, sameCircuit } from '@notreda/core/src/core/project/compare';
import { createI18n, type Language } from '@notreda/core/src/locales/index';
import type { Project } from '@notreda/shared';
import { describe, expect, it } from 'vitest';
import { comparisonSections, comparisonText, comparisonVerdict, type ReportContext } from '../../apps/desktop/src/renderer/app/compareReport';
import { buildReferenceCircuit } from '../support/circuits';
import type { Lab } from '../support/lab';

function contextFor(lab: Lab, language: Language = 'tr'): ReportContext {
  const i18n = createI18n(language);
  return { t: (key, params) => i18n.tx(key, params), language, definition: (definitionId) => lab.library.resolver(definitionId) };
}

const lines = (lab: Lab, before: Project, after: Project, language: Language = 'tr'): Record<string, string[]> =>
  Object.fromEntries(comparisonSections(compareProjects(before, after), contextFor(lab, language)).map((section) => [section.id, section.lines.map((line) => `${line.tone}|${line.text}`)]));

describe('project comparison on a real circuit', () => {
  it('a changed resistor value is a different circuit, reported with its unit', async () => {
    const lab = await buildReferenceCircuit('Karşılaştırma');
    const before = lab.project;
    lab.setParameter('R1', 'resistance', 1000);
    const comparison = compareProjects(before, lab.project);
    expect(sameCircuit(comparison)).toBe(false);
    expect(comparisonVerdict(comparison, contextFor(lab))).toBe('Elektriksel devre farklı.');
    const report = lines(lab, before, lab.project);
    expect(report.components).toHaveLength(1);
    expect(report.components?.[0]).toMatch(/^changed\|R1: .+: 330 Ω → 1 kΩ$/);
    expect(report.nets).toBeUndefined();
    expect(lines(lab, before, lab.project, 'en').components?.[0]).toMatch(/^changed\|R1: .+: 330 Ω → 1 kΩ$/);
  });

  it('a new LED in parallel: the part, its connections and the nets it joined', async () => {
    const lab = await buildReferenceCircuit('Paralel LED');
    const before = lab.project;
    lab.add('led-5mm');
    lab.plug('D2.anode', 'BB1.b12');
    lab.plug('D2.cathode', 'BB1.b20');
    const comparison = compareProjects(before, lab.project);
    expect(comparison.components.added.map((component) => component.reference)).toEqual(['D2']);
    // Two nets changed (anode side and cathode side), no net appeared or disappeared.
    expect(comparison.nets.added).toEqual([]);
    expect(comparison.nets.removed).toEqual([]);
    // The leads and the tie points they are plugged into join the two nets.
    expect(comparison.nets.changed.flatMap((net) => net.joined).sort()).toEqual(['BB1.b12', 'BB1.b20', 'D2.anode', 'D2.cathode']);
    expect(comparison.nets.changed.every((net) => net.left.length === 0)).toBe(true);
    expect(comparison.wires.added.map((wire) => `${wire.from} ${wire.to} ${wire.kind}`).sort()).toEqual(['BB1.b12 D2.anode contact', 'BB1.b20 D2.cathode contact']);
    const report = lines(lab, before, lab.project);
    expect(report.components?.[0]).toMatch(/^added\|D2 — /);
    expect(report.nets).toHaveLength(2);
    expect(report.nets?.every((line) => line.startsWith('changed|') && /katılan: BB1\.b(12|20), D2\.(anode|cathode)$/.test(line))).toBe(true);
    expect(report.wires).toEqual(['added|BB1.b12 ↔ D2.anode (Doğrudan temas)', 'added|BB1.b20 ↔ D2.cathode (Doğrudan temas)']);
  });

  it('moving a part leaves the circuit the same; a document compared with itself is identical', async () => {
    const lab = await buildReferenceCircuit('Taşıma');
    const before = lab.project;
    const resistor = lab.component('R1');
    lab.session.dispatch({ type: 'component/set-transform', componentId: resistor.id, transform: { ...resistor.transform, position: { ...resistor.transform.position, x: resistor.transform.position.x + 12.7 } } });
    const moved = compareProjects(before, lab.project);
    expect(sameCircuit(moved)).toBe(true);
    expect(comparisonVerdict(moved, contextFor(lab))).toMatch(/^Elektriksel devre aynı/);
    expect(lines(lab, before, lab.project).components).toEqual(['changed|R1: yeri değişti']);

    const same = compareProjects(lab.project, lab.project);
    expect(same.identical).toBe(true);
    expect(comparisonSections(same, contextFor(lab))).toEqual([]);
    expect(comparisonVerdict(same, contextFor(lab, 'en'))).toBe('The two versions are the same: no difference in the circuit, the settings or the layouts.');
  });

  it('the saved report has a heading, the verdict and marked lines', async () => {
    const lab = await buildReferenceCircuit('Rapor');
    const before = lab.project;
    lab.setParameter('R1', 'resistance', 470);
    lab.session.dispatch({ type: 'component/remove', componentId: lab.component('SW1').id });
    const text = comparisonText(compareProjects(before, lab.project), contextFor(lab), { before: 'Rapor.arclabs', after: 'Açık proje' });
    const rows = text.trimEnd().split('\n');
    expect(rows.slice(0, 4)).toEqual(['Proje Karşılaştırması', 'Rapor.arclabs → Açık proje', '', 'Elektriksel devre farklı.']);
    expect(rows).toContain('Bileşenler');
    expect(rows.some((row) => /^ {2}- SW1 — /.test(row))).toBe(true);
    expect(rows.some((row) => /^ {2}~ R1: .+: 330 Ω → 470 Ω$/.test(row))).toBe(true);
    // The button's contacts left their nets.
    expect(rows.some((row) => /^ {2}[~-] .*SW1\.p1/.test(row))).toBe(true);
  });
});
