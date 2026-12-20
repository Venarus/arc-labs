/**
 * Shared helpers of the test suite.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProjectBuilder } from '../src/integration/projectBuilder';
import type { Net, Project } from '../src/shared/types';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(join(ROOT, relativePath), 'utf8')) as T;
}

export function readText(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), 'utf8');
}

/** Nets as sorted "R1.2" lists, sorted by content: an order independent description of the connectivity. */
export function netPins(project: Project): string[][] {
  const reference = new Map(project.components.map((component) => [component.id, component.reference]));
  return project.nets
    .map((net) => net.pins.map((pin) => `${reference.get(pin.componentId) ?? '?'}.${pin.pinId}`).sort())
    .sort((a, b) => a.join(',').localeCompare(b.join(',')));
}

export function netWith(project: Project, pinRef: string): Net | undefined {
  const [reference, pinId] = pinRef.split('.') as [string, string];
  const component = project.components.find((entry) => entry.reference === reference);
  return project.nets.find((net) => net.pins.some((pin) => pin.componentId === component?.id && pin.pinId === pinId));
}

/** True when the two pins ("R1.2") are in the same net. */
export function connected(project: Project, a: string, b: string): boolean {
  const net = netWith(project, a);
  return net !== undefined && net === netWith(project, b);
}

/** Resistor + LED + two-pin terminal, wired as a series circuit on a 36 x 22 mm board (not routed). */
export function ledCircuit(namespace = 't'): ProjectBuilder {
  const b = new ProjectBuilder('Test LED', { idNamespace: namespace });
  b.place('screw_terminal_2', 'J1', 40, 60);
  b.place('resistor', 'R1', 85, 60, { value: '330' });
  b.place('led', 'D1', 115, 60);
  b.wire('J1.1', 'R1.1');
  b.wire('R1.2', 'D1.A');
  b.supply('+5V', { x: 62.5, y: 60 }, 0, -7.5);
  b.ground('D1.K', 7.5, 7.5, 'GND', 'horizontal');
  b.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');
  b.board(36, 22);
  b.footprint('J1', 7.62, 11.43, 270);
  b.footprint('R1', 20.32, 6.35);
  b.footprint('D1', 29.21, 15.24);
  return b;
}
