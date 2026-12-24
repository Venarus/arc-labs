/**
 * The workspaces of @notreda/pcb-schematic inside the application shell.
 *
 * The editors bring their own stylesheet, whose class names overlap with those of the shell
 * (both use the prefix "nl-"). Each workspace is therefore mounted in a shadow root: its styles
 * stay inside, the styles of the shell stay outside, and the design tokens of the application
 * are applied on top (eda-theme.css) so that the workspaces look like the rest of the product.
 */
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { MountedView } from '@notreda/core/src/integration/moduleApis';
import {
  boardBounds,
  DARK_THEME,
  fitBoardToContent,
  formatDecimal,
  localizeDecimals,
  updateComponent,
  type FitBoardResult,
  type PcbSchematicModule,
  type Project as EdaProject,
  type SyncChange,
  type SyncPlan,
} from '@notreda/pcb-schematic';
import {
  DesignCheckWorkspace,
  ManufacturingWorkspace,
  PcbWorkspace,
  SchematicWorkspace,
  Viewer3DWorkspace,
  type CheckNavigation,
  type FocusRequest,
  type ModelResolution,
  type ModelSlot,
  type SaveTarget,
  type SchematicPaper,
  type SchematicSimulation,
  type ViewerQuality,
} from '@notreda/pcb-schematic/react';
import edaStylesUrl from '@notreda/pcb-schematic/style.css?url';
import themeStylesUrl from './eda-theme.css?url';
import { computeModelPlacement, isMountedOnBoard, type FootprintModelPlacement } from './modelPlacement';
import type { EdaService } from './service';

// The canvases of the editors draw with the surfaces and the accent of the application.
Object.assign(DARK_THEME, {
  background: '#0b0b0c',
  surface: '#111113',
  gridMinor: '#19191c',
  gridMajor: '#26262b',
  sheetBorder: '#3b3b42',
  text: '#f3f3f4',
  textMuted: '#8c8e95',
  accent: '#c79a6b',
  hover: '#dcb48a',
  error: '#d9695f',
  warning: '#d1a548',
});

export type EdaSurfaceKind = 'schematic' | 'pcb' | 'pcb3d';

export interface EdaSurfaceHost {
  locale(): 'tr' | 'en';
  subscribeLocale(listener: () => void): () => void;
  /** Stores a file the user exports (save dialog of the application). */
  save(target: SaveTarget): Promise<void>;
  /** URL of a file of the component library (GLB models). */
  assetUrl(relativePath: string): string;
  quality(): ViewerQuality;
  /** Shows another workspace of the application. */
  showWorkspace(kind: EdaSurfaceKind): void;
  /** The interface shows its simple form; the paper the schematic is drawn on. */
  view(): EdaView;
  subscribeView(listener: () => void): () => void;
  setPaper(paper: SchematicPaper): void;
  /** The running circuit on the drawing. */
  simulation: SchematicSimulation;
}

/** The same object as long as neither of the two changed. */
export interface EdaView {
  simple: boolean;
  paper: SchematicPaper;
}

/** The size of the board is offered after a placement when the parts need less than this share of its area. */
const FIT_OFFER_SHARE = 0.8;

/** A location to bring into view in the workspace that is opened next (a finding of the design check). */
const pendingFocus: Partial<Record<'schematic' | 'pcb', FocusRequest>> = {};

const TEXT = {
  tr: {
    editor: 'PCB Düzenleyici',
    check: 'Tasarım Kontrolü',
    manufacturing: 'Üretim Dosyaları',
    completed: (symbols: number, wires: number, removed: number): string =>
      [
        symbols > 0 ? `${symbols} bileşenin sembolü otomatik yerleştirildi` : '',
        wires > 0 ? `3D çalışma alanında kurulan bağlantılar için ${wires} hat çizildi` : '',
        removed > 0 ? `3D çalışma alanında kaldırılan bağlantılara ait ${removed} hat çizimden çıkarıldı` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    completedHint: 'Çizim, şematikte ilk değişikliği yaptığınızda projeye kaydedilir.',
    pinNotDrawn: (pins: string): string => `Sembolünde gösterilmeyen bağlı pinler: ${pins}`,
    definitionMissing: (references: string): string => `Kütüphanede tanımı bulunmayan bileşenler şemada gösterilemiyor: ${references}`,
    noProject: 'Açık proje yok.',
    transfer: (count: number, list: string): string => `Devredeki ${count} bileşen karta aktarılmayı bekliyor: ${list}`,
    transferAction: 'Karta Aktar',
    transferHint: 'Ayak izleri kart sınırının altına bırakılır; oradan “Otomatik Yerleştir” ile karta dizilir ya da elle sürüklenir.',
    decisions: (list: string): string =>
      `Ayak izi kararı bekleyen bileşenler: ${list}. Sağ paneldeki “Şemadan Güncelle” bölümünden bir ayak izi atayın veya bileşeni kartın dışında bırakın.`,
    recommended: (list: string): string =>
      `Ayak izi kararı bekleyen bileşenler için öneri: ${list}. Başka bir ayak izi seçmek ya da bileşeni kartın dışında bırakmak için sağ paneldeki “Şemadan Güncelle” bölümünü kullanın.`,
    recommendedAction: (count: number): string => (count === 1 ? 'Önerileni Ata' : `Önerilenleri Ata (${count})`),
    waiting: (count: number, list: string): string => `${count} ayak izi kartın dışında bekliyor: ${list}. Bağlantılarına göre karta dizilebilir; sonra dilediğinizi sürükleyip döndürebilirsiniz.`,
    placeAction: 'Otomatik Yerleştir',
    grown: (width: string, height: string): string => `Kart, parçalar sığsın diye ${width} × ${height} mm olarak büyütüldü.`,
    unplaced: (count: number): string => `${count} ayak izine kartta yer bulunamadı; kartı büyütüp yeniden deneyin.`,
    placeFailed: 'Ayak izleri yerleştirilemedi.',
    fitOffer: (width: string, height: string, fitWidth: string, fitHeight: string): string =>
      `Kart ${width} × ${height} mm; üzerindeki parçalar için ${fitWidth} × ${fitHeight} mm yeterli. Kart boyutu parçalara göre otomatik ayarlanabilir.`,
    fitAction: 'Kartı Sığdır',
    fitKeep: 'Böyle Kalsın',
    fitDone: (width: string, height: string): string => `Kart ${width} × ${height} mm olarak ayarlandı. Boyutu, hiçbir şey seçili değilken sağ paneldeki “Kart” bölümünden elle de değiştirebilirsiniz.`,
    fitFailed: 'Kart boyutu ayarlanamadı.',
    review: (count: number): string =>
      `Devre değişti: ${count} değişiklik karttaki yerleşimi veya bakırı etkiliyor. Hiçbiri kendiliğinden uygulanmaz; sağ paneldeki “Şemadan Güncelle” bölümünde inceleyip onaylayın.`,
    transferFailed: 'Bileşenler karta aktarılamadı.',
  },
  en: {
    editor: 'PCB Editor',
    check: 'Design Check',
    manufacturing: 'Manufacturing Files',
    completed: (symbols: number, wires: number, removed: number): string =>
      [
        symbols > 0 ? `${symbols} symbol(s) were placed automatically` : '',
        wires > 0 ? `${wires} wire(s) were drawn for connections made in the 3D workspace` : '',
        removed > 0 ? `${removed} wire(s) of connections removed in the 3D workspace were taken out` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    completedHint: 'The drawing is stored with the project as soon as you edit the schematic.',
    pinNotDrawn: (pins: string): string => `Connected pins the symbol does not show: ${pins}`,
    definitionMissing: (references: string): string => `Components without a library definition cannot be shown: ${references}`,
    noProject: 'No project is open.',
    transfer: (count: number, list: string): string => `${count} component(s) of the circuit wait to be transferred to the board: ${list}`,
    transferAction: 'Transfer to Board',
    transferHint: 'Footprints are put below the board outline; “Auto Place” puts them on the board, or drag them yourself.',
    decisions: (list: string): string =>
      `Components waiting for a footprint decision: ${list}. Assign a footprint or keep the component off the board in the “Update from Schematic” section of the right panel.`,
    recommended: (list: string): string =>
      `Recommended for the components that wait for a footprint decision: ${list}. To choose another footprint or to keep a component off the board, use the “Update from Schematic” section of the right panel.`,
    recommendedAction: (count: number): string => (count === 1 ? 'Assign Recommended' : `Assign Recommended (${count})`),
    waiting: (count: number, list: string): string => `${count} footprint(s) wait next to the board: ${list}. They can be arranged on it by their connections; drag and rotate any of them afterwards.`,
    placeAction: 'Auto Place',
    grown: (width: string, height: string): string => `The board was enlarged to ${width} × ${height} mm to make room.`,
    unplaced: (count: number): string => `${count} footprint(s) found no room on the board; enlarge it and try again.`,
    placeFailed: 'The footprints could not be placed.',
    fitOffer: (width: string, height: string, fitWidth: string, fitHeight: string): string =>
      `The board is ${width} × ${height} mm; its parts need ${fitWidth} × ${fitHeight} mm. The size of the board can be set to its parts automatically.`,
    fitAction: 'Fit Board',
    fitKeep: 'Keep It',
    fitDone: (width: string, height: string): string => `The board is now ${width} × ${height} mm. With nothing selected, its size can also be typed in the “Board” section of the right panel.`,
    fitFailed: 'The size of the board could not be set.',
    review: (count: number): string =>
      `The circuit changed: ${count} change(s) affect the placement or the copper of the board. Nothing is applied on its own; review and accept them in the “Update from Schematic” section of the right panel.`,
    transferFailed: 'The components could not be transferred to the board.',
  },
} as const;

const useView = (host: EdaSurfaceHost): EdaView => useSyncExternalStore(host.subscribeView, host.view);

function useLocale(host: EdaSurfaceHost): 'tr' | 'en' {
  return useSyncExternalStore(host.subscribeLocale, host.locale);
}

function Notices({ service, locale, kind, simple }: { service: EdaService; locale: 'tr' | 'en'; kind: 'schematic' | 'pcb'; simple: boolean }): ReactNode {
  const state = useSyncExternalStore(service.subscribeState, service.getState);
  const text = TEXT[locale];
  const lines: { tone: 'info' | 'warn'; text: string }[] = [];
  if (kind === 'schematic') {
    // What was completed in the drawing concerns the schematic only.
    const completed = state.reconcile ? text.completed(state.reconcile.addedSymbols, state.reconcile.addedWires, state.reconcile.removedWires) : '';
    // The simple view does not explain what was drawn on its own: the drawing shows it.
    if (completed && !simple) lines.push({ tone: 'info', text: `${completed}. ${text.completedHint}` });
    const hidden = state.notes.filter((note) => note.code === 'PIN_NOT_DRAWN');
    if (hidden.length > 0) lines.push({ tone: 'warn', text: text.pinNotDrawn(hidden.map((note) => `${note.reference}.${note.pinId ?? ''}`).join(', ')) });
  }
  const missing = state.notes.filter((note) => note.code === 'DEFINITION_MISSING');
  if (missing.length > 0) lines.push({ tone: 'warn', text: text.definitionMissing(missing.map((note) => note.reference).join(', ')) });
  if (lines.length === 0) return null;
  return (
    <>
      {lines.map((line) => (
        <div key={line.text} className="nl-eda-notice" data-tone={line.tone} data-testid="eda-notice" role="status">
          {line.text}
        </div>
      ))}
    </>
  );
}

/**
 * What the board still has to take over from the circuit. Components with an assigned footprint
 * are transferred with one click; everything that needs a decision or would remove placement or
 * copper is only announced here and stays with the review panel of the PCB editor.
 */
function TransferNotice({ service, locale }: { service: EdaService; locale: 'tr' | 'en' }): ReactNode {
  const state = useSyncExternalStore(service.subscribeState, service.getState);
  const [failure, setFailure] = useState<string | null>(null);
  /** What the last automatic placement did besides placing: the board grew, some footprints found no room. */
  const [placeNote, setPlaceNote] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);
  /** After an automatic placement the size of the board is offered once: the user takes it or keeps the board. */
  const [fitOffered, setFitOffered] = useState(false);
  const text = TEXT[locale];
  const module = service.module;
  const project = state.project;
  const plan = useMemo<SyncPlan | null>(() => {
    if (!project) return null;
    try {
      return module.computeSyncPlan();
    } catch {
      return null;
    }
    // The plan is a function of the project the editors hold.
  }, [module, project]);
  const waiting = useMemo<string[]>(() => {
    if (!project) return [];
    try {
      return module.footprintsOffBoard();
    } catch {
      return [];
    }
    // Which footprints wait next to the board is a function of the project as well.
  }, [module, project]);
  /** What the board would be when it is set to its parts; only worked out while it is on offer. */
  const fit = useMemo<FitBoardResult | null>(() => {
    if (!project || !fitOffered) return null;
    try {
      return fitBoardToContent(project, module.pcbContext());
    } catch {
      return null;
    }
  }, [module, project, fitOffered]);
  if (!plan || !project) return null;

  const additions = plan.changes.filter((change) => change.type === 'add_footprint');
  const decisions = plan.changes.filter((change): change is Extract<SyncChange, { type: 'decision_required' }> => change.type === 'decision_required');
  const destructive = plan.changes.filter((change) => change.destructive);
  // The offer stands while everything is placed and the board is a good deal larger than its parts need.
  const fitWorthwhile =
    fit !== null && fit.reason === 'fitted' && waiting.length === 0 && fit.waiting.length === 0 && fit.board.width * fit.board.height < FIT_OFFER_SHARE * fit.previous.width * fit.previous.height;
  if (additions.length === 0 && decisions.length === 0 && destructive.length === 0 && waiting.length === 0 && !placeNote && !failure && !fitWorthwhile) return null;

  const transfer = (): void => {
    try {
      setFailure(null);
      setPlaceNote(null);
      module.applySyncPlan(plan, { acceptedChangeIds: new Set(additions.map((change) => change.id)), parkAt: freeParkingPlace(project, module) });
    } catch (error) {
      setFailure(`${text.transferFailed} ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const place = (): void => {
    try {
      setFailure(null);
      const result = module.autoPlace();
      const notes: string[] = [];
      if (result.board) notes.push(text.grown(formatDecimal(result.board.width, locale), formatDecimal(result.board.height, locale)));
      if (result.unplaced.length > 0) notes.push(text.unplaced(result.unplaced.length));
      setPlaceNote(notes.length > 0 ? { text: notes.join(' '), tone: result.unplaced.length > 0 ? 'warn' : 'info' } : null);
      // A board that kept its size may be far larger than the parts need: its size is offered.
      setFitOffered(result.placed.length > 0 && result.unplaced.length === 0);
    } catch (error) {
      setFailure(`${text.placeFailed} ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const fitBoard = (): void => {
    try {
      setFailure(null);
      const result = module.fitBoard();
      setFitOffered(false);
      if (result.reason === 'fitted') setPlaceNote({ text: text.fitDone(formatDecimal(result.board.width, locale), formatDecimal(result.board.height, locale)), tone: 'info' });
    } catch (error) {
      setFailure(`${text.fitFailed} ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const footprintName = (footprintId: string): string => localizeDecimals(module.footprints.get(footprintId)?.name[locale] ?? footprintId, locale);
  const recommended = decisions.filter((change) => change.recommended !== null);
  /** Gives every component that waits for a decision the footprint that is recommended for it: one undo step. */
  const assignRecommended = (): void => {
    try {
      setFailure(null);
      const commands = recommended.map((change) =>
        updateComponent(module.getProject(), module.schematicContext(), { componentId: change.componentId, changes: { footprintId: change.recommended, pcbPolicy: 'include' } }),
      );
      module.dispatch(commands.length === 1 && commands[0] ? commands[0] : { type: 'batch', label: 'Önerilen ayak izlerini ata', commands });
    } catch (error) {
      setFailure(`${text.transferFailed} ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const references = (changes: readonly SyncChange[]): string => changes.map((change) => ('reference' in change ? change.reference : '')).filter(Boolean).join(', ');
  const referenceOf = (footprintInstanceId: string): string => {
    const instance = project.pcb.footprints.find((entry) => entry.id === footprintInstanceId);
    return project.components.find((component) => component.id === instance?.componentId)?.reference ?? instance?.footprintId ?? '';
  };
  const waitingList = waiting.slice(0, 12).map(referenceOf).filter(Boolean).join(', ') + (waiting.length > 12 ? ' …' : '');
  const withoutRecommendation = decisions.filter((change) => change.recommended === null);
  return (
    <>
      {additions.length > 0 && (
        <div className="nl-eda-notice" data-tone="action" data-testid="eda-transfer" role="status">
          <span>
            {text.transfer(additions.length, references(additions))}. {text.transferHint}
          </span>
          <button type="button" data-testid="eda-transfer-apply" onClick={transfer}>
            {text.transferAction}
          </button>
        </div>
      )}
      {recommended.length > 0 && (
        <div className="nl-eda-notice" data-tone="action" data-testid="eda-transfer-decisions" role="status">
          <span>{text.recommended(recommended.map((change) => `${change.reference} → ${footprintName(change.recommended as string)}`).join(', '))}</span>
          <button type="button" data-testid="eda-decisions-apply" onClick={assignRecommended}>
            {text.recommendedAction(recommended.length)}
          </button>
        </div>
      )}
      {withoutRecommendation.length > 0 && (
        <div className="nl-eda-notice" data-tone="warn" data-testid={recommended.length > 0 ? 'eda-transfer-decisions-open' : 'eda-transfer-decisions'} role="status">
          {text.decisions(references(withoutRecommendation))}
        </div>
      )}
      {waiting.length > 0 && (
        <div className="nl-eda-notice" data-tone="action" data-testid="eda-place" role="status">
          <span>{text.waiting(waiting.length, waitingList)}</span>
          <button type="button" data-testid="eda-place-apply" onClick={place}>
            {text.placeAction}
          </button>
        </div>
      )}
      {placeNote && (
        <div className="nl-eda-notice" data-tone={placeNote.tone} data-testid="eda-place-note" role="status">
          {placeNote.text}
        </div>
      )}
      {fitWorthwhile && fit && (
        <div className="nl-eda-notice" data-tone="action" data-testid="eda-fit" role="status">
          <span>
            {text.fitOffer(formatDecimal(fit.previous.width, locale), formatDecimal(fit.previous.height, locale), formatDecimal(fit.board.width, locale), formatDecimal(fit.board.height, locale))}
          </span>
          <button type="button" data-testid="eda-fit-apply" onClick={fitBoard}>
            {text.fitAction}
          </button>
          <button type="button" data-testid="eda-fit-keep" onClick={() => setFitOffered(false)}>
            {text.fitKeep}
          </button>
        </div>
      )}
      {destructive.length > 0 && (
        <div className="nl-eda-notice" data-tone="warn" data-testid="eda-transfer-review" role="status">
          {text.review(destructive.length)}
        </div>
      )}
      {failure && (
        <div className="nl-eda-notice" data-tone="warn" data-testid="eda-transfer-failed" role="alert">
          {failure}
        </div>
      )}
    </>
  );
}

/** Distance of the parking row below the board outline and the gap between parked footprints, millimetres. */
const PARKING_ROW_OFFSET = 12;
const PARKING_GAP = 2.54;

/**
 * Where footprints that are transferred next are put down: in the row below the board outline,
 * to the right of the footprints that already wait there. Without this a second transfer would
 * put its footprints on top of the first ones.
 */
function freeParkingPlace(project: EdaProject, module: PcbSchematicModule): { x: number; y: number } {
  const bounds = boardBounds(project.pcb);
  const rowY = (bounds?.maxY ?? 0) + PARKING_ROW_OFFSET;
  let x = (bounds?.minX ?? 0) + 5;
  for (const instance of project.pcb.footprints) {
    const courtyard = module.footprints.get(instance.footprintId)?.courtyard;
    const halfWidth = courtyard ? Math.max(Math.abs(courtyard.minX), Math.abs(courtyard.maxX), Math.abs(courtyard.minY), Math.abs(courtyard.maxY)) : 2.5;
    // Only footprints near the parking row are in the way.
    if (Math.abs(instance.y - rowY) > halfWidth + 10) continue;
    x = Math.max(x, instance.x + halfWidth + PARKING_GAP);
  }
  return { x, y: rowY };
}

type PcbTab = 'editor' | 'check' | 'manufacturing';
let rememberedPcbTab: PcbTab = 'editor';

function Surface({ kind, service, host }: { kind: EdaSurfaceKind; service: EdaService; host: EdaSurfaceHost }): ReactNode {
  const locale = useLocale(host);
  const view = useView(host);
  const state = useSyncExternalStore(service.subscribeState, service.getState);
  const [tab, setTab] = useState<PcbTab>(kind === 'pcb' && pendingFocus.pcb ? 'editor' : rememberedPcbTab);
  const [focus, setFocus] = useState<FocusRequest | null>(() => {
    if (kind === 'pcb3d') return null;
    const pending = pendingFocus[kind] ?? null;
    delete pendingFocus[kind];
    return pending;
  });
  useEffect(() => {
    service.setLocale(locale);
  }, [service, locale]);

  if (!state.project) return <div className="nl-eda-notice">{TEXT[locale].noProject}</div>;
  const module = service.module;
  const onSave = (target: SaveTarget): Promise<void> => host.save(target);

  if (kind === 'schematic') {
    return (
      <>
        <Notices service={service} locale={locale} kind="schematic" simple={view.simple} />
        <div className="nl-eda-body">
          <SchematicWorkspace module={module} locale={locale} focus={focus} onSave={onSave} simple={view.simple} simulation={host.simulation} paper={view.paper} onPaperChange={host.setPaper} />
        </div>
      </>
    );
  }

  if (kind === 'pcb3d') {
    const placements = new Map<string, FootprintModelPlacement>();
    const resolveModelUrl = (slot: ModelSlot): ModelResolution => {
      const componentId = slot.instance.componentId;
      const part = componentId ? service.partOf(componentId) : undefined;
      const model = part?.core.assets.model;
      if (!componentId || !part || !model) return null;
      // A part that is wired to the board from outside is not on it: the board shows its pads alone.
      if (!isMountedOnBoard(part.core)) return null;
      const padMap = service.getState().project?.components.find((component) => component.id === componentId)?.padMap;
      const key = `${part.core.id}|${slot.definition.id}|${JSON.stringify(padMap ?? null)}`;
      let placement = placements.get(key);
      if (!placement) {
        placement = computeModelPlacement(part.core, part.definition, slot.definition, padMap);
        placements.set(key, placement);
      }
      // A model whose pins do not sit on the pads of this footprint would show something that is not true.
      if (placement.quality !== 'aligned') return null;
      return { url: host.assetUrl(model), offset: placement.offset, rotation: placement.rotation };
    };
    return (
      <div className="nl-eda-body">
        <Viewer3DWorkspace module={module} locale={locale} resolveModelUrl={resolveModelUrl} initialQuality={host.quality()} simple={view.simple} />
      </div>
    );
  }

  const choose = (next: PcbTab): void => {
    rememberedPcbTab = next;
    setTab(next);
  };
  const navigate = (target: CheckNavigation): void => {
    if (target.workspace === 'pcb') {
      setFocus(target.focus);
      choose('editor');
    } else {
      pendingFocus.schematic = target.focus;
      host.showWorkspace('schematic');
    }
  };
  const tabs: { id: PcbTab; label: string }[] = [
    { id: 'editor', label: TEXT[locale].editor },
    { id: 'check', label: TEXT[locale].check },
    { id: 'manufacturing', label: TEXT[locale].manufacturing },
  ];
  return (
    <>
      <div className="nl-eda-tabs" role="tablist">
        {tabs.map((entry) => (
          <button key={entry.id} type="button" role="tab" aria-selected={tab === entry.id} data-testid={`eda-tab-${entry.id}`} onClick={() => choose(entry.id)}>
            {entry.label}
          </button>
        ))}
      </div>
      <Notices service={service} locale={locale} kind="pcb" simple={view.simple} />
      {tab === 'editor' && <TransferNotice service={service} locale={locale} />}
      <div className="nl-eda-body">
        {tab === 'editor' && <PcbWorkspace module={module} locale={locale} focus={focus} simple={view.simple} onShow3D={() => host.showWorkspace('pcb3d')} />}
        {tab === 'check' && <DesignCheckWorkspace module={module} locale={locale} autoRun onNavigate={navigate} />}
        {tab === 'manufacturing' && <ManufacturingWorkspace module={module} locale={locale} onSave={onSave} />}
      </div>
    </>
  );
}

function stylesheet(href: string): { element: HTMLLinkElement; loaded: Promise<void> } {
  const element = document.createElement('link');
  element.rel = 'stylesheet';
  element.href = href;
  const loaded = new Promise<void>((resolve) => {
    element.addEventListener('load', () => resolve(), { once: true });
    // Without its stylesheet a workspace is still usable; it must not stay empty.
    element.addEventListener('error', () => resolve(), { once: true });
  });
  return { element, loaded };
}

/** Mounts one workspace of the editors into a container of the shell. */
export async function mountEdaSurface(container: HTMLElement, kind: EdaSurfaceKind, service: EdaService, host: EdaSurfaceHost): Promise<MountedView> {
  const element = document.createElement('div');
  element.className = 'nl-eda-host';
  // Undo, redo, delete and escape are handled by the editors while the focus is inside.
  element.dataset.moduleKeys = 'own';
  element.dataset.testid = `eda-${kind}`;
  container.appendChild(element);
  const shadow = element.attachShadow({ mode: 'open' });
  const sheets = [stylesheet(edaStylesUrl), stylesheet(themeStylesUrl)];
  for (const sheet of sheets) shadow.appendChild(sheet.element);
  await Promise.all(sheets.map((sheet) => sheet.loaded));

  const mount = document.createElement('div');
  mount.className = 'nl-theme nl-eda-root';
  shadow.appendChild(mount);
  const release = service.retain();
  const root = createRoot(mount);
  root.render(<Surface kind={kind} service={service} host={host} />);
  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      root.unmount();
      release();
      element.remove();
    },
  };
}
