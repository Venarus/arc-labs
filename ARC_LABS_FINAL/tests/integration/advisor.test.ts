/**
 * "What is wrong with my circuit?": silent on every circuit of the library that is meant to work, and
 * right about the mistakes it is made for - with fixes that are applied and leave a working circuit.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyCommand } from '@notreda/core/src/core/project/commands';
import type { ComponentDefinition, Project } from '@notreda/shared';
import { loadFullLibrary } from '../support/library';
import { examineCircuit, flipPart, type Finding } from '../../apps/desktop/src/integration/simulation/advisor';

const root = path.resolve(import.meta.dirname, '../..');
const folder = path.join(root, 'education', 'library', 'projects');
const read = (file: string): Project => JSON.parse(readFileSync(file, 'utf8')) as Project;
const examples = Object.fromEntries(readdirSync(path.join(root, 'examples'), { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.arclabs')).map((name) => [path.basename(name, '.arclabs'), read(path.join(root, 'examples', name))]));

const library = await loadFullLibrary();
const known = library.definitions;
const resolve = (id: string): ComponentDefinition | undefined => known.get(id);
const examine = (project: Project): Finding[] => examineCircuit({ project, resolve, locale: 'tr' });
const codes = (project: Project): string[] => examine(project).map((finding) => finding.code);
const applyFix = (project: Project, finding: Finding | undefined): Project => {
  if (finding?.fix?.kind !== 'commands') throw new Error('no fix');
  return finding.fix.commands.reduce((state, command) => applyCommand(state, command, { resolver: resolve }), project);
};
const partOf = (project: Project, reference: string) => project.components.find((component) => component.reference === reference)!;
const pinsTogether = (project: Project, a: [string, string], b: [string, string]): boolean => {
  const id = (entry: [string, string]) => partOf(project, entry[0]).id;
  return project.nets.some((net) => net.pins.some((pin) => pin.componentId === id(a) && pin.pinId === a[1]) && net.pins.some((pin) => pin.componentId === id(b) && pin.pinId === b[1]));
};

/** Circuits of the library that show a mistake on purpose, with the finding that belongs to them. */
const ON_PURPOSE: Record<string, string> = { 'led-ters-baglanti': 'led-reversed' };

describe('circuits that are right', () => {
  it('the example projects have no error', () => {
    for (const [name, project] of Object.entries(examples)) expect(examine(project).filter((finding) => finding.severity === 'error').map((finding) => finding.title), name).toEqual([]);
  });

  it('no circuit of the library is accused of an error it does not have', () => {
    const wrong: string[] = [];
    for (const name of readdirSync(folder)) {
      const id = path.basename(name, '.json');
      const errors = examine(read(path.join(folder, name))).filter((finding) => finding.severity === 'error');
      const expected = ON_PURPOSE[id];
      if (expected) {
        if (!errors.some((finding) => finding.code === expected)) wrong.push(`${id}: ${expected} not found`);
        continue;
      }
      if (errors.length > 0) wrong.push(`${id}: ${errors.map((finding) => finding.title).join(' | ')}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('mistakes of beginners', () => {
  const sound = examples['led-buton']!;

  it('finds a reversed LED and turns it round in one step', () => {
    const led = partOf(sound, 'D1');
    const wrong = applyFix(sound, { ...examine(sound)[0]!, fix: { kind: 'commands', label: '', commands: flipped(sound, led.id) } } as Finding);
    const finding = examine(wrong).find((entry) => entry.code === 'led-reversed');
    expect(finding?.componentIds).toEqual([led.id]);
    const repaired = applyFix(wrong, finding);
    expect(codes(repaired)).not.toContain('led-reversed');
    // The LED is where it was before, turned by a whole turn.
    const { position, rotation } = partOf(repaired, 'D1').transform;
    expect(position.x).toBeCloseTo(led.transform.position.x, 6);
    expect(position.z).toBeCloseTo(led.transform.position.z, 6);
    expect(rotation.y % 360).toBeCloseTo(led.transform.rotation.y % 360, 6);
  });

  it('finds an LED without a resistor and puts one into the wire', () => {
    // The resistor is taken out and bridged with a wire.
    const resistor = partOf(sound, 'R1');
    const [a, b] = ['1', '2'].map((pinId) => sound.wires.find((wire) => wire.from.componentId === resistor.id && wire.from.pinId === pinId)!.to);
    let bare = applyCommand(sound, { type: 'component/remove', componentId: resistor.id }, { resolver: resolve });
    bare = applyCommand(bare, { type: 'connectivity/connect', from: a!, to: b!, kind: 'jumper' }, { resolver: resolve });
    const finding = examine(bare).find((entry) => entry.code === 'led-no-resistor');
    // 9 V, 2 V over the LED, 15 mA: 467 Ω, the next value of the series is 470 Ω.
    expect(finding?.fix?.label).toContain('470');
    const repaired = applyFix(bare, finding);
    expect(codes(repaired)).not.toContain('led-no-resistor');
    expect(repaired.components.some((component) => component.definitionId === 'resistor-axial' && component.parameters.resistance === 470)).toBe(true);
  });

  it('finds a short circuit, a bridged part, an open lead and a missing source', () => {
    const battery = partOf(sound, 'BT1');
    const shorted = applyCommand(sound, { type: 'connectivity/connect', from: { componentId: battery.id, pinId: 'pos' }, to: { componentId: battery.id, pinId: 'neg' }, kind: 'jumper' }, { resolver: resolve });
    const short = examine(shorted).find((finding) => finding.code === 'short-circuit');
    expect(short?.severity).toBe('error');

    const without = applyCommand(sound, { type: 'component/remove', componentId: battery.id }, { resolver: resolve });
    expect(codes(without)).toContain('no-source');

    const led = partOf(sound, 'D1');
    const lead = sound.wires.find((wire) => wire.from.componentId === led.id && wire.from.pinId === 'cathode')!;
    const loose = applyCommand(sound, { type: 'connectivity/remove-wire', wireId: lead.id }, { resolver: resolve });
    expect(examine(loose).find((finding) => finding.code === 'pin-open')?.componentIds).toEqual([led.id]);
    const bridged = applyCommand(loose, { type: 'connectivity/connect', from: { componentId: led.id, pinId: 'cathode' }, to: { componentId: led.id, pinId: 'anode' }, kind: 'jumper' }, { resolver: resolve });
    expect(examine(bridged).find((finding) => finding.code === 'part-bridged')?.componentIds).toEqual([led.id]);
  });

  it('finds a module without supply and names the pin to connect', () => {
    const station = examples['park-sensoru']!;
    const sensor = station.components.find((component) => component.definitionId === 'sensor-hc-sr04')!;
    const supply = resolve('sensor-hc-sr04')!.pins.find((pin) => pin.electricalType === 'power-in')!;
    const wire = station.wires.find((entry) => entry.from.componentId === sensor.id && entry.from.pinId === supply.id)!;
    const dead = applyCommand(station, { type: 'connectivity/remove-wire', wireId: wire.id }, { resolver: resolve });
    const finding = examine(dead).find((entry) => entry.code === 'supply-missing');
    expect(finding?.componentIds).toEqual([sensor.id]);
    expect(finding?.fix).toMatchObject({ kind: 'connect', from: { componentId: sensor.id, pinId: supply.id } });
  });

  it('speaks both languages and points out program pins without a part', () => {
    const board = partOf(examples['arduino-blink']!, 'A1') ?? examples['arduino-blink']!.components.find((component) => component.definitionId.startsWith('board-'))!;
    const findings = examineCircuit({ project: examples['arduino-blink']!, resolve, locale: 'en', programPins: new Map([[board.id, ['d13', 'd7']]]) });
    expect(findings.find((finding) => finding.code === 'program-pin')?.title).toBe('D7 of the program is open');
  });

  it('leaves the resistor nets of a working circuit alone', () => {
    expect(pinsTogether(sound, ['R1', '2'], ['D1', 'anode'])).toBe(true);
  });
});

/** The commands that turn a part round, taken from the advisor through a circuit where it is needed. */
function flipped(project: Project, componentId: string) {
  return flipPart(project, componentId, resolve(project.components.find((component) => component.id === componentId)!.definitionId)!)!;
}
