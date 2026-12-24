/** The parts wired to a board of the project, handed to the generator of `starter.ts`. */
import { readSimulationExtension } from '@notreda/components';
import type { Project } from '@notreda/shared';
import type { SketchBoardInfo } from '@notreda/simulation';
import { modelPinsOf, wiringOf, type BoardPart } from './boards';
import { definitionOf } from './environment';
import { buildStarter, type Rail, type StarterSketch, type StarterUse } from './starter';

type BoardPin = SketchBoardInfo['pins'][number];

/** The parts wired to a board, as the rules want them. */
export function usesAround(project: Project, board: BoardPart, locale: 'tr' | 'en'): StarterUse[] {
  const wiring = wiringOf(project, board.id);
  const found = new Map<string, { modelId: string; pins: Record<string, BoardPin> }>();
  for (const pin of board.info.pins) {
    for (const part of wiring.pins.get(pin.id)?.parts ?? []) {
      if (part.modelPin === null) continue;
      let entry = found.get(part.component.id);
      if (!entry) {
        entry = { modelId: part.modelId, pins: {} };
        found.set(part.component.id, entry);
      }
      entry.pins[part.modelPin] ??= pin;
    }
  }
  return project.components.flatMap((component) => {
    const entry = found.get(component.id);
    // A plain resistor on a pin is a divider or a pull-up, two boards are a link the program cannot guess.
    if (!entry || entry.modelId === 'resistor' || entry.modelId === 'capacitor') return [];
    const definition = definitionOf(component);
    const binding = definition ? readSimulationExtension(definition) : null;
    const parameters: Record<string, unknown> = binding?.kind === 'model' ? { ...binding.fixed } : {};
    if (binding?.kind === 'model') {
      for (const parameter of definition?.parameters ?? []) {
        const name = binding.parameterMap[parameter.id];
        if (name !== undefined) parameters[name] = component.parameters[parameter.id] ?? parameter.default;
      }
    }
    const rails: Record<string, Rail> = {};
    for (const [modelPin, pinId] of Object.entries(modelPinsOf(component))) {
      const rail = wiring.railAt(component.id, pinId);
      if (rail) rails[modelPin] = rail;
    }
    return [{ reference: component.reference, name: definition?.name[locale] ?? definition?.name.tr ?? component.reference, modelId: entry.modelId, parameters, pins: entry.pins, rails }];
  });
}

/** A first program for the circuit a board is wired into. */
export function sketchFromCircuit(project: Project, board: BoardPart, locale: 'tr' | 'en'): StarterSketch {
  return buildStarter(usesAround(project, board, locale), board.info, locale, locale === 'en' ? `${project.name}: created from the circuit` : `${project.name}: devreden oluşturuldu`);
}
