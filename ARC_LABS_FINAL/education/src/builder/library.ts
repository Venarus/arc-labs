/**
 * The files of the educational circuit library (`assets/circuits/`):
 *
 *   index.json           what the browser of the application shows: categories and, for every
 *                        circuit, its texts, its materials and the checked results
 *   definitions.json     the component definitions the circuits use, once
 *   projects/<id>.json   the project of a circuit without its definitions
 *
 * A project file is what the application saves, minus the embedded definitions, which would be
 * ninety percent of every file (the breadboard alone). The application puts them back when a
 * circuit is opened (`inflateCircuitProject` of the core). Identifiers and dates are fixed, so
 * that building the library twice gives the same files.
 */
import type { ComponentDefinition, Project } from '@notreda/shared';
import {
  CIRCUIT_LIBRARY_FORMAT_VERSION,
  type CircuitDefinitionsDocument,
  type CircuitEntry,
  type CircuitLibraryIndex,
  type CircuitResultEntry,
} from '@notreda/core/src/core/library/circuitLibrary';
import { serializeProject } from '@notreda/core/src/core/project/serialization';
import type { CheckOutcome } from './checks';
import { formatValue, partValue } from './format';
import { BOARD_REFERENCE, type BuiltCircuit } from './project';
import type { Check, CircuitRecipe } from './types';

export const LIBRARY_FORMAT_VERSION = CIRCUIT_LIBRARY_FORMAT_VERSION;
/** Date written into the projects of the library (the files do not change from build to build). */
export const LIBRARY_DATE = new Date('2026-12-12T00:00:00.000Z');

export type CircuitIndexEntry = CircuitEntry;
export type CircuitIndexDocument = CircuitLibraryIndex;
export type { CircuitDefinitionsDocument, CircuitResultEntry };

/** States the models report, in the words of the library. */
const STATE_WORDS: Readonly<Record<string, string>> = {
  active: 'etkin bölge',
  cutoff: 'kesim',
  saturation: 'doyum',
  'saturated-high': 'üst sınırda doymuş',
  dropout: 'düşüm bölgesi',
  intact: 'sağlam',
  blown: 'atmış',
};

function describeOutcome(outcome: CheckOutcome): CircuitResultEntry {
  const { check } = outcome;
  const show = (value: number | boolean | string): string => {
    if (typeof value === 'boolean') return value ? 'evet' : 'hayır';
    if (typeof value === 'string') return STATE_WORDS[value] ?? value;
    if (check.kind === 'logic') return value === 1 ? '1 (yüksek)' : '0 (düşük)';
    if (check.kind === 'duty') return `% ${formatValue(value * 100, '', 3)}`;
    return formatValue(value, outcome.unit, 4);
  };
  let tolerance: string;
  if (typeof outcome.expected !== 'number' || check.kind === 'logic') tolerance = 'tam eşleşme';
  else if (check.absolute === true || outcome.expected === 0) tolerance = `±${formatValue(outcome.tolerance, outcome.unit, 2)}`;
  else tolerance = `±% ${formatValue(outcome.tolerance * 100, '', 2)}`;
  return {
    label: check.label,
    ...(check.when ? { when: check.when.text } : {}),
    expected: show(outcome.expected),
    simulated: show(outcome.actual),
    formula: check.formula,
    tolerance,
  };
}

/** The saved form of a built circuit with stable identifiers, and the definitions it uses. */
export function serializeCircuit(built: BuiltCircuit, appVersion: string): { projectText: string; definitions: ComponentDefinition[]; project: Project } {
  const { lab, recipe } = built;
  const document = lab.project;
  let text = serializeProject(document, { appVersion, now: LIBRARY_DATE });

  // Stable identifiers instead of random ones. Every identifier is a quoted string of its own.
  const renames: [string, string][] = [[document.id, `prj_edu-${recipe.id}`]];
  for (const component of document.components) renames.push([component.id, `cmp_${component.reference}`]);
  document.nets.forEach((net, index) => renames.push([net.id, `net_${index + 1}`]));
  document.wires.forEach((wire, index) => renames.push([wire.id, `wire_${index + 1}`]));
  document.schematic.sheets.forEach((sheet, index) => renames.push([sheet.id, `sheet_${index + 1}`]));
  for (const [from, to] of renames) text = text.split(`"${from}"`).join(`"${to}"`);

  const project = JSON.parse(text) as Project;
  if (project.metadata) project.metadata.createdAt = LIBRARY_DATE.toISOString();
  const definitions = project.definitions ?? [];
  delete project.definitions;
  return { projectText: `${JSON.stringify(project)}\n`, definitions, project };
}

export function indexEntry(built: BuiltCircuit, outcomes: readonly CheckOutcome[]): CircuitIndexEntry {
  const { recipe, lab } = built;
  const materials = lab.project.components
    .filter((component) => component.reference !== BOARD_REFERENCE)
    .map((component) => {
      const definition = lab.library.get(component.definitionId);
      const value = partValue(component.parameters);
      return { reference: component.reference, name: definition.name.tr, ...(value ? { value } : {}) };
    });
  const board = lab.library.get(lab.component(BOARD_REFERENCE).definitionId);
  materials.push({ reference: BOARD_REFERENCE, name: board.name.tr });
  return {
    id: recipe.id,
    file: `projects/${recipe.id}.json`,
    title: recipe.title,
    summary: recipe.summary,
    category: recipe.category,
    level: recipe.level,
    topics: recipe.topics,
    explanation: recipe.explanation,
    tryIt: recipe.tryIt ?? [],
    analysis: built.analysisType,
    componentCount: lab.project.components.length,
    materials,
    results: outcomes.map(describeOutcome),
  };
}

export type { Check, CircuitRecipe };
