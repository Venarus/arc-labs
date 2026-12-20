/**
 * Manufacturing package: Gerber layers, drill files, BOM, pick-and-place, a
 * machine readable + human readable export report, optionally zipped.
 *
 * The package is always produced from a state in which zone fills are fresh
 * and DRC has been run, and the report states plainly what was exported, what
 * is unsupported and whether the user has reviewed the result. The module never
 * labels output "production ready" on its own.
 */
import { strToU8, zipSync, type Zippable } from 'fflate';
import { buildZoneFillCommand, fillZonesSync, hasStaleZones } from '../copper-zones/zoneFill';
import { runDrc, type DrcResult } from '../drc/drc';
import type { FootprintLibrary } from '../footprints/registry';
import type { FabTransform } from '../geometry/transform';
import { COPPER_ORDER } from '../layers/layers';
import { translate } from '../locales';
import { flattenPcb } from '../pcb/flatten';
import { applyCommand } from '../shared/applyCommand';
import { ModuleError } from '../shared/errors';
import { LIMITS } from '../shared/limits';
import { nmToMm } from '../shared/units';
import type { CopperLayerId, Project } from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';
import { bomToCsv, buildBom } from './bom/bom';
import { buildExcellon, collectDrills } from './excellon/excellon';
import {
  buildCopperLayer,
  buildMaskLayer,
  buildOutlineLayer,
  buildPasteLayer,
  buildSilkLayer,
  type GerberLayerOptions,
} from './gerber/layers';
import { isSafeRelativeName, sanitizeFileStem } from './paths';
import { buildPlacement, placementToCsv } from './pick-place/pickPlace';
import { verifyExcellon, verifyGerber, type FileVerification } from './verify';

export const MODULE_VERSION = '0.3.0';

export interface ManufacturingExportSettings {
  /** Layer file naming. protel = .GTL/.GBL/... extensions, descriptive = -top_copper.gbr ... */
  naming?: 'protel' | 'descriptive';
  /** Coordinate origin of all files: bottom-left corner of the board outline (default) or the document origin. */
  origin?: 'board_bottom_left' | 'document';
  tentVias?: boolean;
  netAttributes?: boolean;
  includePaste?: boolean;
  includeBom?: boolean;
  includePickPlace?: boolean;
  pickPlaceSmdOnly?: boolean;
  bottomRotation?: 'top_view' | 'bottom_mirrored';
  /** Language of CSV headers and of the text report. */
  locale?: string;
  /** ISO 8601 creation date written into the files; fix it for reproducible output. */
  creationDate?: string;
  /** Build a ZIP archive of all files. */
  zip?: boolean;
  /**
   * Set only after the user has looked at the report and the files. Without it
   * the report status stays "not_reviewed".
   */
  userReviewConfirmed?: boolean;
}

export interface ExportFile {
  /** Relative file name (never contains a directory). */
  name: string;
  kind: 'gerber' | 'drill' | 'bom' | 'pick_place' | 'report';
  layer?: string;
  mimeType: string;
  content: string;
}

export interface ExportReport {
  schemaVersion: '1.0.0';
  generator: string;
  projectName: string;
  createdAt: string;
  board: { widthMm: number; heightMm: number; thicknessMm: number; copperLayers: CopperLayerId[]; cutouts: number };
  layers: Array<{ file: string; function: string; flashes: number; draws: number; regions: number }>;
  drill: {
    platedHoles: number;
    nonPlatedHoles: number;
    slots: number;
    tools: Array<{ file: string; diameterMm: number; count: number }>;
  };
  components: { placed: number; smd: number; throughHole: number; excluded: number; bomLines: number };
  routing: { unroutedConnections: number };
  designRules: { errors: number; warnings: number; ruleSummary: Record<string, number> };
  footprints: { used: number; unverified: string[] };
  zones: { count: number; regenerated: boolean };
  unsupported: string[];
  validation: {
    /** Structural re-parse of every generated file by the built-in verifier. */
    internalChecks: Array<{ file: string; ok: boolean; errors: string[] }>;
    allFilesPassed: boolean;
    note: string;
  };
  /**
   * not_reviewed       – default.
   * blocked            – DRC errors, unrouted connections or failed file checks.
   * reviewed_by_user   – the caller confirmed a manual review and nothing blocks.
   * Never a guarantee of manufacturability.
   */
  status: 'not_reviewed' | 'blocked' | 'reviewed_by_user';
  blockers: string[];
  disclaimer: string;
}

export interface ManufacturingPackage {
  files: ExportFile[];
  report: ExportReport;
  /** ZIP archive of all files when requested. */
  zip?: Uint8Array;
  zipName: string;
  drc: DrcResult;
}

const PROTEL: Record<string, string> = {
  top_copper: 'GTL',
  bottom_copper: 'GBL',
  inner1_copper: 'G2',
  inner2_copper: 'G3',
  top_mask: 'GTS',
  bottom_mask: 'GBS',
  top_silk: 'GTO',
  bottom_silk: 'GBO',
  top_paste: 'GTP',
  bottom_paste: 'GBP',
  outline: 'GKO',
};

export function exportManufacturing(
  source: Project,
  footprints: FootprintLibrary,
  symbols: SymbolLibrary,
  settings: ManufacturingExportSettings = {},
): ManufacturingPackage {
  const locale = settings.locale ?? 'tr';
  const createdAt = settings.creationDate ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const stem = sanitizeFileStem(source.name);
  const naming = settings.naming ?? 'protel';

  // 1. Work on a copy with fresh zone fills, so exported copper equals checked copper.
  let project = source;
  let regenerated = false;
  if (project.pcb.zones.length > 0 && hasStaleZones(project, footprints, symbols)) {
    const outcome = fillZonesSync(project, footprints, symbols);
    project = applyCommand(project, buildZoneFillCommand(project, outcome.fills)).project;
    regenerated = true;
  }
  const drc = runDrc(project, footprints, symbols, { locale });
  const flat = flattenPcb(project, footprints, symbols);
  if (!flat.boardBBox) {
    throw new ModuleError('EXPORT_FAILED', 'The board has no outline; nothing can be exported');
  }
  const transform: FabTransform =
    (settings.origin ?? 'board_bottom_left') === 'board_bottom_left'
      ? { originXNm: flat.boardBBox.minX, originYNm: flat.boardBBox.maxY }
      : { originXNm: 0, originYNm: 0 };
  const layerOptions: GerberLayerOptions = {
    transform,
    attributes: {
      projectName: source.name,
      projectGuid: source.id,
      revision: String(source.revision ?? 0),
      softwareVersion: MODULE_VERSION,
      creationDate: createdAt,
      sameCoordinates: source.id,
    },
    tentVias: settings.tentVias ?? true,
    netAttributes: settings.netAttributes ?? true,
  };
  const files: ExportFile[] = [];
  const layerReport: ExportReport['layers'] = [];
  const fileName = (layer: string): string =>
    naming === 'protel' ? `${stem}.${PROTEL[layer] ?? 'gbr'}` : `${stem}-${layer}.gbr`;
  const addGerber = (layer: string, fileFunction: string, built: { content: string; flashes: number; draws: number; regions: number }): void => {
    const name = fileName(layer);
    files.push({ name, kind: 'gerber', layer, mimeType: 'application/vnd.gerber', content: built.content });
    layerReport.push({ file: name, function: fileFunction, flashes: built.flashes, draws: built.draws, regions: built.regions });
  };

  // 2. Layers.
  const copperLayers = COPPER_ORDER.filter((layer) => project.pcb.stackup.copperLayers.includes(layer));
  for (const layer of copperLayers) {
    addGerber(layer, translate(`layer.${layer}`, {}, 'en'), buildCopperLayer(project, flat, layer, layerOptions));
  }
  for (const side of ['top', 'bottom'] as const) {
    addGerber(`${side}_mask`, translate(`layer.${side}_mask`, {}, 'en'), buildMaskLayer(flat, side, layerOptions));
    addGerber(`${side}_silk`, translate(`layer.${side}_silk`, {}, 'en'), buildSilkLayer(project, footprints, side, layerOptions));
    const hasSmd = flat.pads.some((pad) => pad.smd && pad.side === side);
    if ((settings.includePaste ?? true) && hasSmd) {
      addGerber(`${side}_paste`, translate(`layer.${side}_paste`, {}, 'en'), buildPasteLayer(flat, side, layerOptions));
    }
  }
  addGerber('outline', translate('layer.outline', {}, 'en'), buildOutlineLayer(project, layerOptions));

  // 3. Drill files.
  const drills = collectDrills(flat, transform);
  const drillTools: ExportReport['drill']['tools'] = [];
  let slots = 0;
  const drillNames = naming === 'protel' ? { plated: `${stem}-PTH.DRL`, nonPlated: `${stem}-NPTH.DRL` } : { plated: `${stem}-PTH.drl`, nonPlated: `${stem}-NPTH.drl` };
  for (const plated of [true, false]) {
    const hits = plated ? drills.plated : drills.nonPlated;
    if (hits.length === 0 && !plated) {
      continue;
    }
    const built = buildExcellon(hits, {
      plated,
      copperLayerCount: copperLayers.length,
      softwareVersion: MODULE_VERSION,
      creationDate: createdAt,
    });
    const name = plated ? drillNames.plated : drillNames.nonPlated;
    files.push({ name, kind: 'drill', layer: plated ? 'pth' : 'npth', mimeType: 'text/plain', content: built.content });
    slots += built.slotCount;
    for (const tool of built.tools) {
      drillTools.push({ file: name, diameterMm: tool.diameterMm, count: tool.count });
    }
  }

  // 4. Assembly data.
  const bom = buildBom(project, symbols, footprints, { scope: 'pcb', locale });
  if (settings.includeBom ?? true) {
    files.push({ name: `${stem}-BOM.csv`, kind: 'bom', mimeType: 'text/csv', content: bomToCsv(bom, locale) });
  }
  const placement = buildPlacement(project, footprints, {
    transform,
    smdOnly: settings.pickPlaceSmdOnly ?? false,
    bottomRotation: settings.bottomRotation ?? 'top_view',
  });
  if (settings.includePickPlace ?? true) {
    files.push({ name: `${stem}-PickPlace.csv`, kind: 'pick_place', mimeType: 'text/csv', content: placementToCsv(placement, locale) });
  }

  // 5. Verification of what was just generated.
  const checks: ExportReport['validation']['internalChecks'] = [];
  for (const file of files) {
    let verification: FileVerification | null = null;
    if (file.kind === 'gerber') {
      verification = verifyGerber(file.content);
    } else if (file.kind === 'drill') {
      verification = verifyExcellon(file.content);
    }
    if (verification) {
      checks.push({ file: file.name, ok: verification.ok, errors: verification.errors });
    }
  }
  const allFilesPassed = checks.every((check) => check.ok);

  // 6. Report.
  const usedFootprints = new Map<string, boolean>();
  for (const instance of project.pcb.footprints) {
    const definition = footprints.get(instance.footprintId);
    if (definition) {
      usedFootprints.set(definition.id, definition.verification.status === 'verified');
    }
  }
  const unverified = [...usedFootprints.entries()].filter(([, ok]) => !ok).map(([id]) => id).sort();
  const ruleSummary: Record<string, number> = {};
  for (const violation of drc.violations) {
    ruleSummary[violation.ruleId] = (ruleSummary[violation.ruleId] ?? 0) + 1;
  }
  const unsupported: string[] = [];
  if (slots > 0) {
    unsupported.push(translate('export.unsupported.slots', {}, locale));
  }
  unsupported.push(translate('export.unsupported.blindVias', {}, locale));
  unsupported.push(translate('export.unsupported.silkClipping', {}, locale));
  if (copperLayers.length > 2) {
    unsupported.push(translate('export.unsupported.fourLayer', {}, locale));
    unsupported.push(translate('export.unsupported.stackupDocument', {}, locale));
  }
  const blockers: string[] = [];
  if (drc.errorCount > 0) {
    blockers.push(translate('export.blocker.drcErrors', { count: drc.errorCount }, locale));
  }
  if (drc.unroutedCount > 0) {
    blockers.push(translate('export.blocker.unrouted', { count: drc.unroutedCount }, locale));
  }
  if (!allFilesPassed) {
    blockers.push(translate('export.blocker.fileChecks', {}, locale));
  }
  if (unverified.length > 0) {
    // Each footprint with the parts that use it: "led_5mm (D1, D2)" says where to look.
    const referenceOf = new Map(project.components.map((component) => [component.id, component.reference]));
    const users = (footprintId: string): string => {
      const references = project.pcb.footprints
        .filter((instance) => instance.footprintId === footprintId && instance.componentId)
        .map((instance) => referenceOf.get(instance.componentId as string))
        .filter((reference): reference is string => Boolean(reference));
      if (references.length === 0) {
        return footprintId;
      }
      return `${footprintId} (${references.slice(0, 6).join(', ')}${references.length > 6 ? ', …' : ''})`;
    };
    blockers.push(translate('export.blocker.unverifiedFootprints', { list: unverified.map(users).join(', ') }, locale));
  }
  const excluded = project.components.filter((component) => !project.pcb.footprints.some((instance) => instance.componentId === component.id)).length;
  const report: ExportReport = {
    schemaVersion: '1.0.0',
    generator: `Arc Labs @notreda/pcb-schematic ${MODULE_VERSION}`,
    projectName: source.name,
    createdAt,
    board: {
      widthMm: nmToMm(flat.boardBBox.maxX - flat.boardBBox.minX),
      heightMm: nmToMm(flat.boardBBox.maxY - flat.boardBBox.minY),
      thicknessMm: project.pcb.board.thickness,
      copperLayers,
      cutouts: project.pcb.board.cutouts.length,
    },
    layers: layerReport,
    drill: { platedHoles: drills.plated.length, nonPlatedHoles: drills.nonPlated.length, slots, tools: drillTools },
    components: {
      placed: placement.length,
      smd: placement.filter((line) => line.mounting !== 'through_hole').length,
      throughHole: placement.filter((line) => line.mounting === 'through_hole').length,
      excluded,
      bomLines: bom.length,
    },
    routing: { unroutedConnections: drc.unroutedCount },
    designRules: { errors: drc.errorCount, warnings: drc.warningCount, ruleSummary },
    footprints: { used: usedFootprints.size, unverified },
    zones: { count: project.pcb.zones.length, regenerated },
    unsupported,
    validation: { internalChecks: checks, allFilesPassed, note: translate('export.validationNote', {}, locale) },
    status: blockers.length > 0 ? 'blocked' : settings.userReviewConfirmed ? 'reviewed_by_user' : 'not_reviewed',
    blockers,
    disclaimer: translate('export.disclaimer', {}, locale),
  };
  files.push({ name: `${stem}-report.json`, kind: 'report', mimeType: 'application/json', content: `${JSON.stringify(report, null, 2)}\n` });
  files.push({ name: `${stem}-rapor.txt`, kind: 'report', mimeType: 'text/plain', content: reportToText(report, locale) });

  if (files.length > LIMITS.maxExportFiles) {
    throw new ModuleError('LIMIT_EXCEEDED', 'Too many export files');
  }
  for (const file of files) {
    if (!isSafeRelativeName(file.name)) {
      throw new ModuleError('UNSAFE_PATH', `Generated an unsafe file name: ${file.name}`);
    }
  }
  const result: ManufacturingPackage = { files, report, zipName: `${stem}-uretim.zip`, drc };
  if (settings.zip ?? true) {
    const entries: Zippable = {};
    const stamp = new Date(createdAt);
    const mtime = Number.isNaN(stamp.getTime()) ? new Date('2026-01-01T00:00:00Z') : stamp;
    for (const file of files) {
      entries[file.name] = [strToU8(file.content), { mtime, level: 6 }];
    }
    result.zip = zipSync(entries);
  }
  return result;
}

/** Human readable report in the requested language. */
export function reportToText(report: ExportReport, locale = 'tr'): string {
  const t = (key: string, params?: Record<string, string | number>): string => translate(key, params, locale);
  const lines: string[] = [];
  lines.push(`Arc Labs - ${t('export.report.title')}`);
  lines.push(`${t('export.report.project')}: ${report.projectName}`);
  lines.push(`${t('export.report.created')}: ${report.createdAt}`);
  lines.push(`${t('export.report.status')}: ${t(`export.status.${report.status}`)}`);
  lines.push('');
  lines.push(
    `${t('export.report.board')}: ${report.board.widthMm.toFixed(3)} x ${report.board.heightMm.toFixed(3)} mm, ${report.board.thicknessMm} mm, ${report.board.copperLayers.length} ${t('export.report.copperLayers')}`,
  );
  lines.push('');
  lines.push(`${t('export.report.layers')}:`);
  for (const layer of report.layers) {
    lines.push(`  ${layer.file}  (${layer.function}; flash ${layer.flashes}, draw ${layer.draws}, region ${layer.regions})`);
  }
  lines.push('');
  lines.push(`${t('export.report.holes')}: PTH ${report.drill.platedHoles}, NPTH ${report.drill.nonPlatedHoles}, ${t('export.report.slots')} ${report.drill.slots}`);
  for (const tool of report.drill.tools) {
    lines.push(`  ${tool.file}  Ø${tool.diameterMm.toFixed(3)} mm x ${tool.count}`);
  }
  lines.push('');
  lines.push(
    `${t('export.report.components')}: ${report.components.placed} (SMD ${report.components.smd}, THT ${report.components.throughHole}), ${t('export.report.notOnBoard')} ${report.components.excluded}`,
  );
  lines.push(`${t('export.report.unrouted')}: ${report.routing.unroutedConnections}`);
  lines.push(`${t('export.report.drc')}: ${report.designRules.errors} ${t('common.errors')}, ${report.designRules.warnings} ${t('common.warnings')}`);
  for (const [rule, count] of Object.entries(report.designRules.ruleSummary)) {
    lines.push(`  ${rule}: ${count}`);
  }
  lines.push(`${t('export.report.unverifiedFootprints')}: ${report.footprints.unverified.length === 0 ? '-' : report.footprints.unverified.join(', ')}`);
  lines.push('');
  lines.push(`${t('export.report.fileChecks')}: ${report.validation.allFilesPassed ? t('common.passed') : t('common.failed')}`);
  for (const check of report.validation.internalChecks) {
    lines.push(`  ${check.ok ? 'OK ' : '!! '} ${check.file}${check.errors.length > 0 ? `: ${check.errors.join('; ')}` : ''}`);
  }
  lines.push(`  ${report.validation.note}`);
  lines.push('');
  lines.push(`${t('export.report.unsupported')}:`);
  for (const item of report.unsupported) {
    lines.push(`  - ${item}`);
  }
  if (report.blockers.length > 0) {
    lines.push('');
    lines.push(`${t('export.report.blockers')}:`);
    for (const blocker of report.blockers) {
      lines.push(`  - ${blocker}`);
    }
  }
  lines.push('');
  lines.push(report.disclaimer);
  return `${lines.join('\r\n')}\r\n`;
}
