import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { FootprintLibrary } from '../footprints/registry';
import type { LayerViewState } from '../layers/layers';
import type { RouteMode } from '../routing/routeSession';
import type { EditCommand } from '../shared/commands';
import type { IdGenerator } from '../shared/ids';
import { DARK_THEME, type EdaTheme } from '../shared/theme';
import type { CopperLayerId, Id, Project, SelectionItem, Vec2 } from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';
import { CanvasStage, type CanvasStageHandle } from '../ui/CanvasStage';
import { PcbController, type PcbTool } from './controller';
import type { PcbMarker } from './render';

export interface PcbEditorProps {
  project: Project;
  symbols: SymbolLibrary;
  footprints: FootprintLibrary;
  idGenerator: IdGenerator;
  selection: readonly SelectionItem[];
  tool: PcbTool;
  layers: LayerViewState;
  /** Snap grid in millimetres (0 = off). */
  grid: number;
  trackWidth: number;
  routeMode: RouteMode;
  /** Net used for new zones and free vias. */
  activeNetId?: Id | null;
  showRatsnest?: boolean;
  /** View the board from the bottom side. */
  flipped?: boolean;
  markers?: readonly PcbMarker[];
  theme?: EdaTheme;
  readOnly?: boolean;
  ariaLabel?: string;
  className?: string;
  onCommand(command: EditCommand): void;
  onSelectionChange(items: SelectionItem[]): void;
  onToolChange(tool: PcbTool): void;
  onActiveLayerChange(layer: CopperLayerId): void;
  onUndo?(): void;
  onRedo?(): void;
  onActivate?(item: SelectionItem): void;
  /** Receives a message key (pcb.status.*) or a plain error message. */
  onStatus?(text: string): void;
  /** Position of the pointer on the board in millimetres, while it moves over the drawing. */
  onCursor?(point: Vec2 | null): void;
  defaultText?(kind: 'silk'): string;
}

export interface PcbEditorHandle {
  zoomToFit(): void;
  focusOn(point: Vec2, scale?: number): void;
  getController(): PcbController | null;
  getStage(): CanvasStageHandle | null;
}

/**
 * Interactive PCB layout editor (Canvas 2D). Controlled component: renders the
 * given project snapshot and reports edits through `onCommand`.
 */
export const PcbEditor = forwardRef<PcbEditorHandle, PcbEditorProps>(function PcbEditor(props, ref) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const stageRef = useRef<CanvasStageHandle | null>(null);
  const controllerRef = useRef<PcbController | null>(null);

  useImperativeHandle(ref, () => ({
    zoomToFit: () => controllerRef.current?.zoomToFit(),
    focusOn: (point, scale) => controllerRef.current?.focusOn(point, scale),
    getController: () => controllerRef.current,
    getStage: () => stageRef.current,
  }));

  useEffect(() => {
    stageRef.current?.invalidate('document');
  }, [props.project, props.selection, props.markers, props.layers, props.grid, props.showRatsnest, props.activeNetId, props.theme]);

  useEffect(() => {
    controllerRef.current?.syncFlip();
    stageRef.current?.invalidate('document');
  }, [props.flipped]);

  useEffect(() => {
    controllerRef.current?.setTool(props.tool);
  }, [props.tool]);

  // Another project: bring its board into view.
  useEffect(() => {
    controllerRef.current?.zoomToFit();
  }, [props.project.id]);

  return (
    <CanvasStage
      ref={stageRef}
      ariaLabel={props.ariaLabel ?? 'PCB çizim alanı'}
      className={props.className}
      createController={(host) => {
        const controller = new PcbController({
          requestRender: host.requestRender,
          getProject: () => propsRef.current.project,
          getSymbols: () => propsRef.current.symbols,
          getFootprints: () => propsRef.current.footprints,
          getIdGenerator: () => propsRef.current.idGenerator,
          getSelection: () => propsRef.current.selection,
          getTheme: () => propsRef.current.theme ?? DARK_THEME,
          getLayers: () => propsRef.current.layers,
          getMarkers: () => propsRef.current.markers ?? [],
          getGrid: () => propsRef.current.grid,
          getTrackWidth: () => propsRef.current.trackWidth,
          getRouteMode: () => propsRef.current.routeMode,
          getActiveNetId: () => propsRef.current.activeNetId ?? null,
          showRatsnest: () => propsRef.current.showRatsnest ?? true,
          isFlipped: () => propsRef.current.flipped ?? false,
          isReadOnly: () => propsRef.current.readOnly ?? false,
          emitCommand: (command) => propsRef.current.onCommand(command),
          setSelection: (items) => propsRef.current.onSelectionChange(items),
          setTool: (tool) => propsRef.current.onToolChange(tool),
          setActiveLayer: (layer) => propsRef.current.onActiveLayerChange(layer),
          requestUndo: () => propsRef.current.onUndo?.(),
          requestRedo: () => propsRef.current.onRedo?.(),
          promptText: (kind, initial) => propsRef.current.defaultText?.(kind) ?? initial,
          activate: (item) => propsRef.current.onActivate?.(item),
          status: (text) => propsRef.current.onStatus?.(text),
          cursor: (point) => propsRef.current.onCursor?.(point),
        });
        controller.setTool(propsRef.current.tool);
        controllerRef.current = controller;
        return controller;
      }}
    />
  );
});
