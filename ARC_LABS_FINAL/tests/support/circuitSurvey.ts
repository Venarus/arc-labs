/**
 * One circuit of the educational library taken through the workspaces the way a user does it:
 * opened with the application's own loader, its schematic drawn from its nets, its board made with
 * the automatic steps of the PCB workspace. Used by the cross-module test of the library and by
 * the survey tool of education/ (`node scripts/run-ts-module.mjs education/src/survey.ts`).
 */
import { flattenPcb, updateComponent, type AutorouteResult } from '@notreda/pcb-schematic';
import type { CircuitEntry } from '@notreda/core/src/core/library/circuitLibrary';
import type { CircuitLibraryStore } from '../../apps/desktop/src/main/services/circuitLibraryStore';
import { drawingProblems } from './drawing';
import { createEdaBench } from './eda';
import { Lab } from './lab';

export interface CircuitSurvey {
  id: string;
  /** Components of the project, the breadboard included. */
  components: number;
  /** Parts that are not prototyping aids: each of them needs a symbol and a footprint. */
  parts: number;
  /** Parts that are drawn in the schematic (with one symbol or, for a part with several units, more). */
  symbols: number;
  /** What is wrong with the drawing of the schematic; empty for a clean one. */
  drawing: string[];
  /** Parts without a package of their own and the connector that is recommended for them (null: none). */
  decisions: Record<string, string | null>;
  /** Decisions that are still open after the recommendations were taken. */
  pending: number;
  footprints: number;
  unplaced: number;
  boardGrew: boolean;
  /** Size of the board at the end, millimetres, and its size before it was fitted (when it was). */
  board: { width: number; height: number };
  boardBeforeFit: { width: number; height: number } | null;
  /** "complete 12/12", "partial 11/12", or "-" when there was nothing to route. */
  routing: string;
  failed: AutorouteResult['failed'];
  routerExpansions: number;
  /** Vias the router placed, and the length of its tracks on every copper layer (millimetres). */
  vias: number;
  trackMm: Record<string, number>;
  /** Rule identifiers of the design rule check. */
  drc: string[];
  /** Warnings and refusals the editors reported to the application. */
  notices: string[];
  seconds: number;
}

export interface SurveyOptions {
  /**
   * Sets the board to the size its content needs ("Kartı Sığdır"): right after the placement, so
   * that the router works on the smaller board, or after the routing.
   */
  fitBoard?: 'before-routing' | 'after-routing';
  /** Receives the board after routing (for a dump or a picture). */
  onBoard?(board: { project: ReturnType<ReturnType<typeof createEdaBench>['project']>; pads: unknown[]; failed: AutorouteResult['failed'] }): void;
  log?(line: string): void;
}

export const isClean = (survey: CircuitSurvey): boolean =>
  survey.drawing.length === 0 &&
  survey.symbols === survey.parts &&
  survey.footprints === survey.parts &&
  survey.pending === 0 &&
  survey.unplaced === 0 &&
  (survey.routing === '-' || survey.routing.startsWith('complete')) &&
  survey.drc.length === 0 &&
  survey.notices.length === 0;

export async function surveyCircuit(store: CircuitLibraryStore, entry: CircuitEntry, options: SurveyOptions = {}): Promise<CircuitSurvey> {
  const started = performance.now();
  const loaded = await store.open(entry.id);
  const lab = await Lab.create(entry.title, { expansions: true });
  lab.session.load(loaded.project);
  const survey: CircuitSurvey = {
    id: entry.id,
    components: lab.project.components.length,
    parts: 0,
    symbols: 0,
    drawing: [],
    decisions: {},
    pending: 0,
    footprints: 0,
    unplaced: 0,
    boardGrew: false,
    board: { width: 0, height: 0 },
    boardBeforeFit: null,
    routing: '-',
    failed: [],
    routerExpansions: 0,
    vias: 0,
    trackMm: {},
    drc: [],
    notices: [],
    seconds: 0,
  };
  const bench = createEdaBench(lab);
  try {
    // Schematic: drawn by the application from the nets of the project.
    const drawn = bench.project();
    // A part with several units (the gates of a 74HC08, the two halves of an LM358) is drawn as several symbols.
    survey.symbols = new Set(drawn.schematic.sheets.flatMap((sheet) => sheet.symbols.map((symbol) => symbol.componentId))).size;
    survey.drawing = drawingProblems(drawn, bench);

    // PCB: what is not soldered to a board gets the connector the plan recommends.
    const first = bench.module.computeSyncPlan();
    survey.parts = lab.project.components.length - first.excluded.filter((entry) => entry.reason === 'prototyping').length;
    for (const change of first.changes) {
      options.log?.(`plan ${JSON.stringify(change).slice(0, 400)}`);
      if (change.type !== 'decision_required') continue;
      survey.decisions[change.reference] = change.recommended ?? null;
      if (change.recommended) {
        bench.module.dispatch(updateComponent(bench.project(), bench.module.schematicContext(), { componentId: change.componentId, changes: { footprintId: change.recommended, pcbPolicy: 'include' } }));
      }
    }
    const plan = bench.module.computeSyncPlan();
    survey.pending = plan.pendingDecisions;
    bench.module.applySyncPlan(plan);
    survey.footprints = bench.project().pcb.footprints.length;
    if (survey.footprints > 0) {
      const placement = bench.module.autoPlace();
      survey.unplaced = placement.unplaced.length;
      survey.boardGrew = placement.board !== null;
      const fit = (): void => {
        const fitted = bench.module.fitBoard();
        if (fitted.reason === 'fitted') survey.boardBeforeFit = fitted.previous;
      };
      if (options.fitBoard === 'before-routing') fit();
      const routed = await bench.module.autoRoute({}).promise;
      survey.routing = `${routed.status} ${routed.stats.routedCount}/${routed.stats.connections}`;
      survey.failed = routed.failed;
      survey.routerExpansions = routed.stats.expansions;
      survey.vias = routed.stats.viaCount;
      for (const track of routed.tracks) survey.trackMm[track.layer] = (survey.trackMm[track.layer] ?? 0) + Math.hypot(track.x2 - track.x1, track.y2 - track.y1);
      options.log?.(`router ${JSON.stringify(routed.stats)}`);
      bench.module.applyAutoroute(routed);
      if (options.fitBoard === 'after-routing') fit();
      if (options.onBoard) {
        const flat = flattenPcb(bench.project(), bench.module.footprints, bench.module.symbols);
        options.onBoard({
          project: bench.project(),
          pads: flat.pads.map((pad) => ({ id: pad.id, x: pad.x, y: pad.y, netId: pad.netId, bbox: pad.bbox, layerMask: pad.layerMask, smd: pad.smd })),
          failed: routed.failed,
        });
      }
      const drc = await bench.service.runDrc();
      survey.drc = (drc?.violations ?? []).map((violation) => violation.ruleId);
      const outline = bench.project().pcb.board.outline;
      const xs = outline.map((point) => point.x);
      const ys = outline.map((point) => point.y);
      survey.board = { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    }
    survey.notices = bench.notices.map((notice) => `${notice.severity}: ${notice.message}`);
  } finally {
    bench.dispose();
  }
  survey.seconds = (performance.now() - started) / 1000;
  return survey;
}
