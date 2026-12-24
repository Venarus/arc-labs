import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { EditCommand } from '../shared/commands';
import type { IdGenerator } from '../shared/ids';
import { DARK_THEME, type EdaTheme } from '../shared/theme';
import type { ViewTransform } from '../geometry/transform';
import type { Id, PinReference, Project, SelectionItem, Vec2 } from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';
import { CanvasStage, type CanvasStageHandle } from '../ui/CanvasStage';
import { SchematicController, type SchematicTool } from './controller';
import { DEFAULT_LIVE_DISPLAY, type LiveDisplay, type ProbeKind, type SchematicLive, type SchematicProbe } from './live';
import type { SchematicMarker } from './render';

export interface SchematicEditorProps {
  /** Current project snapshot (the editor never mutates it). */
  project: Project;
  sheetId: Id;
  library: SymbolLibrary;
  idGenerator: IdGenerator;
  selection: readonly SelectionItem[];
  tool: SchematicTool;
  /** Component definition dropped by the "place" tool. */
  placingDefinitionId?: string | null;
  markers?: readonly SchematicMarker[];
  theme?: EdaTheme;
  readOnly?: boolean;
  ariaLabel?: string;
  className?: string;
  /** Every edit is reported here as one undoable command. */
  onCommand(command: EditCommand): void;
  onSelectionChange(items: SelectionItem[]): void;
  onToolChange(tool: SchematicTool): void;
  onUndo?(): void;
  onRedo?(): void;
  /** Double-click on an object. */
  onActivate?(item: SelectionItem): void;
  onStatus?(text: string): void;
  /** Default text for new labels / power symbols / annotations. */
  defaultText?(kind: 'label' | 'text' | 'power'): string;
  /** What a running simulation shows on the drawing (live.ts). */
  live?: SchematicLive | null;
  liveDisplay?: LiveDisplay;
  probes?: readonly SchematicProbe[];
  locale?: string;
  onOperate?(componentId: Id, down: boolean): void;
  onProbeAdd?(kind: ProbeKind, pin: PinReference): void;
  onProbeRemove?(probeId: Id): void;
  /** The user moved or zoomed the view. */
  onViewChange?(view: ViewTransform): void;
}

export interface SchematicEditorHandle {
  zoomToFit(): void;
  focusOn(point: Vec2, scale?: number): void;
  /** Controller for advanced hosts and automated tests. */
  getController(): SchematicController | null;
  getStage(): CanvasStageHandle | null;
}

/**
 * Interactive schematic editor (Canvas 2D). Controlled component: it renders
 * the given project snapshot and reports edits through `onCommand`.
 */
export const SchematicEditor = forwardRef<SchematicEditorHandle, SchematicEditorProps>(function SchematicEditor(props, ref) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const stageRef = useRef<CanvasStageHandle | null>(null);
  const controllerRef = useRef<SchematicController | null>(null);

  useImperativeHandle(ref, () => ({
    zoomToFit: () => controllerRef.current?.zoomToFit(),
    focusOn: (point, scale) => controllerRef.current?.focusOn(point, scale),
    getController: () => controllerRef.current,
    getStage: () => stageRef.current,
  }));

  useEffect(() => {
    stageRef.current?.invalidate('document');
  }, [props.project, props.sheetId, props.selection, props.markers, props.theme, props.library]);

  useEffect(() => {
    controllerRef.current?.setTool(props.tool, props.placingDefinitionId ?? undefined);
  }, [props.tool, props.placingDefinitionId]);

  // Live values lie on the overlay; the arrows of the currents move while the simulation runs.
  const moving = props.live?.running === true && props.liveDisplay?.currentFlow !== false;
  useEffect(() => {
    stageRef.current?.invalidate('overlay');
  }, [props.live, props.liveDisplay, props.probes, props.locale]);
  useEffect(() => {
    if (!moving) {
      return undefined;
    }
    const timer = setInterval(() => stageRef.current?.invalidate('overlay'), 50);
    return () => clearInterval(timer);
  }, [moving]);

  // Another project or sheet: bring its content into view.
  useEffect(() => {
    controllerRef.current?.zoomToFit();
  }, [props.project.id, props.sheetId]);

  return (
    <CanvasStage
      ref={stageRef}
      ariaLabel={props.ariaLabel ?? 'Şematik çizim alanı'}
      className={props.className}
      createController={(host) => {
        const controller = new SchematicController({
          requestRender: (layer) => {
            host.requestRender(layer);
            const current = controllerRef.current;
            if (layer === 'view' && current) {
              propsRef.current.onViewChange?.(current.view);
            }
          },
          getProject: () => propsRef.current.project,
          getSheetId: () => propsRef.current.sheetId,
          getLibrary: () => propsRef.current.library,
          getIdGenerator: () => propsRef.current.idGenerator,
          getSelection: () => propsRef.current.selection,
          getTheme: () => propsRef.current.theme ?? DARK_THEME,
          getMarkers: () => propsRef.current.markers ?? [],
          isReadOnly: () => propsRef.current.readOnly ?? false,
          emitCommand: (command) => propsRef.current.onCommand(command),
          setSelection: (items) => propsRef.current.onSelectionChange(items),
          setTool: (tool) => propsRef.current.onToolChange(tool),
          requestUndo: () => propsRef.current.onUndo?.(),
          requestRedo: () => propsRef.current.onRedo?.(),
          promptText: (kind, initial) => propsRef.current.defaultText?.(kind) ?? initial,
          activate: (item) => propsRef.current.onActivate?.(item),
          status: (text) => propsRef.current.onStatus?.(text),
          getLive: () => propsRef.current.live ?? null,
          getLiveDisplay: () => propsRef.current.liveDisplay ?? DEFAULT_LIVE_DISPLAY,
          getProbes: () => propsRef.current.probes ?? [],
          getLocale: () => propsRef.current.locale ?? 'tr',
          operate: (componentId, down) => propsRef.current.onOperate?.(componentId, down),
          addProbe: (kind, pin) => propsRef.current.onProbeAdd?.(kind, pin),
          removeProbe: (probeId) => propsRef.current.onProbeRemove?.(probeId),
        });
        controller.setTool(propsRef.current.tool, propsRef.current.placingDefinitionId ?? undefined);
        controllerRef.current = controller;
        return controller;
      }}
    />
  );
});
