/** An own part as every workspace knows parts: definition, land pattern and binding to its simulation model. */
import type { ComponentDefinition, ParameterDefinition, PinDefinition } from '@notreda/shared';
import { shapeOf } from './model';
import { behaviorOf, OWN_PART_KEY, readOwnPart, type Housing, type OwnPart, type Role } from './spec';

const ELECTRICAL: Readonly<Record<Role, PinDefinition['electricalType']>> = { supply: 'power-in', ground: 'ground', input: 'input', output: 'output', passive: 'passive' };
const PREFIX: Readonly<Record<Housing, string>> = { module: 'A', dip: 'U', leads: 'X' };
const LEAD_END: Readonly<Record<Housing, number>> = { module: -6, dip: -3.3, leads: -5 };

/** An edited part is another part: what is on the bench keeps the one it was placed with. */
export const stemOf = (part: Pick<OwnPart, 'id' | 'revision'>): string => `${part.id}.r${part.revision}`;
export const definitionIdOf = (part: Pick<OwnPart, 'id' | 'revision'>): string => `own.${stemOf(part)}`;
export const footprintIdOf = (part: Pick<OwnPart, 'id' | 'revision'>): string => `own.fp.${stemOf(part)}`;

const local = (text: string): { tr: string; en: string } => ({ tr: text, en: text });

export function definitionOf(part: OwnPart): ComponentDefinition {
  const shape = shapeOf(part);
  const { width, height, depth } = shape.size;
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => ({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } });
  const parameters = part.settings.map((setting, index): ParameterDefinition => {
    const name = local(setting.name.trim());
    if (setting.kind === 'switch') return { id: `s${index + 1}`, name, kind: 'boolean', default: setting.value !== 0 };
    return { id: `s${index + 1}`, name, kind: 'number', ...(setting.unit.trim() ? { unit: setting.unit.trim() } : {}), min: setting.min, max: setting.max, default: setting.value };
  });
  const parameterMap = Object.fromEntries(part.settings.map((setting, index) => [`s${index + 1}`, `${setting.kind === 'switch' ? 'switch' : 'input'}${index + 1}`]));
  const shines = part.rules.some((rule) => rule.kind === 'light');
  const mounting = part.housing === 'module' ? 'module' : 'tht';
  return {
    schemaVersion: '1.0.0',
    id: definitionIdOf(part),
    version: `1.0.${part.revision - 1}`,
    name: local(part.name.trim()),
    ...(part.description.trim() ? { description: local(part.description.trim()) } : {}),
    category: 'basic',
    tags: ['kendi parçam', 'own part'],
    referencePrefix: PREFIX[part.housing],
    pins: part.pins.map((pin, index) => ({ id: `p${index + 1}`, name: pin.name.trim(), number: String(index + 1), electricalType: ELECTRICAL[pin.role], position: shape.pins[index] ?? { x: 0, y: 0, z: 0 }, direction: { x: 0, y: -1, z: 0 } })),
    parameters,
    // As in the library: from the end of the leads to the top.
    dimensions: { width, height: height - LEAD_END[part.housing], depth },
    assets: { model: `own-parts/${stemOf(part)}.glb`, thumbnail: `own-parts/${stemOf(part)}.png` },
    simulation: { model: 'own-part', parameterMap },
    extensions: {
      [OWN_PART_KEY]: part as unknown as Record<string, unknown>,
      '@notreda/components': {
        formatVersion: '1.0.0',
        libraryCategory: 'own',
        role: 'part',
        mounting: { type: mounting, breadboardCompatible: true, package: part.housing === 'dip' ? `DIP-${part.pins.length}` : part.housing === 'module' ? 'PCB' : 'THT' },
        validation: { status: 'requires-validation', pinMapping: 'requires-validation', dimensions: 'nominal-generic' },
        group: { id: 'own-parts', name: { tr: 'Kendi parçalarım', en: 'My own parts' } },
        support: { model3d: 'unverified', simulation: 'validated-simplified', schematic: 'none', pcb: 'unverified' },
      },
      '@notreda/engine3d': {
        formatVersion: '1.0.0',
        category: 'display-motor-relay',
        bounds: box(-width / 2, LEAD_END[part.housing], -depth / 2, width / 2, height, depth / 2),
        placement: { mounting: part.housing === 'module' ? 'plug-in' : 'through-hole', rotationStep: 90 },
        collision: [
          { id: 'body', role: 'body', ...box(-width / 2, 0, -depth / 2, width / 2, height, depth / 2) },
          ...shape.pins.map(({ x, z }, index) => ({ id: `lead-p${index + 1}`, role: 'pin', ...box(x - 0.32, LEAD_END[part.housing], z - 0.32, x + 0.32, 0, z + 0.32) })),
        ],
        pins: Object.fromEntries(shape.pins.map(({ x, z }, index) => [`p${index + 1}`, { contact: part.housing === 'module' ? 'male-pin' : 'lead', label: part.pins[index]?.name.trim() ?? String(index + 1), wireAnchor: { x, y: 0.3, z } }])),
        ...(shines ? { visualBindings: [{ id: 'glow-1', kind: 'emissive', node: 'material:NL_dyn_led_lens', channel: 'brightness', color: '#ffd27a', maxIntensity: 2.4 }] } : {}),
      },
      '@notreda/pcb-schematic': { formatVersion: '1.0.0', role: 'part', numbering: 'part', footprintId: footprintIdOf(part), footprintMatch: 'exact' },
      '@notreda/simulation': {
        formatVersion: '1.0.0',
        kind: 'model',
        modelId: 'own-part',
        pinMap: Object.fromEntries(part.pins.map((_, index) => [`p${index + 1}`, `p${index + 1}`])),
        parameterMap,
        fixed: { behavior: behaviorOf(part) },
        note: { tr: 'Kendi parçanız: davranışı sizin seçtiğiniz kurallardır.', en: 'Your own part: it follows the rules you chose.' },
      },
    },
  };
}

/** The part a definition was made from; null for every other definition. */
export function ownPartOf(definition: Pick<ComponentDefinition, 'extensions'> | undefined): OwnPart | null {
  return definition ? readOwnPart(definition.extensions?.[OWN_PART_KEY]) : null;
}

/** Land pattern: a hole for every pin where the model has it, the outline of the body around them. */
export function footprintOf(part: OwnPart): { id: string; [key: string]: unknown } {
  const { pins, size } = shapeOf(part);
  const [x, y] = [size.width / 2, Math.max(size.depth / 2, 1.9)];
  const pad = part.housing === 'dip' ? { width: 1.6, height: 1.6, drill: 0.8 } : part.housing === 'leads' ? { width: 1.8, height: 1.8, drill: 0.9 } : { width: 1.7, height: 1.7, drill: 1 };
  const side = (x1: number, y1: number, x2: number, y2: number) => ({ type: 'line', layer: 'silk', x1, y1, x2, y2, width: 0.15 });
  const reach = Math.max(...pins.map((pin) => Math.abs(pin.x))) + 1.2;
  const span = Math.max(...pins.map((pin) => Math.abs(pin.z))) + 1.2;
  const [cx, cy] = [Math.max(x, reach) + 0.25, Math.max(y, span) + 0.25];
  return {
    id: footprintIdOf(part),
    name: { tr: `${part.name.trim()} (kendi parçam)`, en: `${part.name.trim()} (own part)` },
    packageName: part.housing === 'dip' ? `DIP-${part.pins.length}` : 'Own part',
    mounting: 'through_hole',
    compatibleComponents: [definitionIdOf(part)],
    pads: pins.map((pin, index) => ({ number: String(index + 1), type: 'through_hole', shape: index === 0 ? 'rect' : 'circle', x: pin.x, y: pin.z, width: pad.width, height: pad.height, drill: { diameter: pad.drill } })),
    graphics: [
      { type: 'polygon', layer: 'fab', points: [-x, -y, x, -y, x, y, -x, y], width: 0.1 },
      ...(part.housing === 'dip' ? [side(-x, -1, -x, 1), side(x, -1, x, 1)] : part.housing === 'leads' ? [side(-2.6, -y, 2.6, -y), side(-2.6, y, 2.6, y)] : [side(-x, -y, x, -y), side(-x, -y, -x, y - 4), side(x, -y, x, y - 4)]),
    ],
    courtyard: { minX: -cx, minY: -cy, maxX: cx, maxY: cy },
    origin: 'centre',
    orientation: 'As the 3D model seen from above: +X to the right, the +Z axis of the model down.',
    body: { shape: 'box', width: size.width, length: size.depth, height: size.height, offsetX: 0, offsetY: 0 },
    verification: { status: 'unverified', sources: [], note: 'Made from the form of the user; not compared with a drawing.' },
    keywords: ['own'],
  };
}
