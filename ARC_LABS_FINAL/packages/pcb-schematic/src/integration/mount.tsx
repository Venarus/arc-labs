/**
 * Imperative mounting API for hosts that do not render React themselves (or
 * that want to keep the EDA workspaces in their own React root).
 *
 *   const module = createPcbSchematicModule({ mode: 'controlled' });
 *   const view = mountSchematicEditor(module, element);
 *   ...
 *   view.unmount();
 *
 * Every function returns a handle; `unmount()` releases the DOM, the canvas
 * contexts, the WebGL context and every listener the view registered.
 */
import { createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { FocusRequest } from '../ui/hooks';
import type { SaveTarget } from '../ui/panels/ExportPanel';
import { DesignCheckWorkspace, type CheckNavigation } from '../ui/workspaces/DesignCheckWorkspace';
import { ManufacturingWorkspace } from '../ui/workspaces/ManufacturingWorkspace';
import { PcbWorkspace } from '../ui/workspaces/PcbWorkspace';
import { SchematicWorkspace } from '../ui/workspaces/SchematicWorkspace';
import { Viewer3DWorkspace } from '../ui/workspaces/Viewer3DWorkspace';
import type { ModelResolution, ModelSlot, ViewerQuality } from '../viewer3d/buildPcbScene';
import type { PcbSchematicModule } from './module';

export interface MountOptions {
  /** Defaults to the module locale ("tr"). */
  locale?: string;
  className?: string;
}

export interface EditorMountOptions extends MountOptions {
  focus?: FocusRequest | null;
  onSave?(target: SaveTarget): void | Promise<void>;
}

export interface ViewerMountOptions extends MountOptions {
  resolveModelUrl?: (slot: ModelSlot) => ModelResolution;
  quality?: ViewerQuality;
}

export interface CheckMountOptions extends MountOptions {
  autoRun?: boolean;
  onNavigate?(target: CheckNavigation): void;
}

export interface MountHandle<O> {
  /** Re-renders with changed options (for example a new focus request). */
  update(options: Partial<O>): void;
  unmount(): void;
}

function mount<O extends MountOptions>(container: Element, initial: O, render: (options: O) => ReactElement): MountHandle<O> {
  if (!container || typeof (container as Element).appendChild !== 'function') {
    throw new TypeError('A DOM element is required to mount a view');
  }
  let options = initial;
  let root: Root | null = createRoot(container);
  root.render(render(options));
  return {
    update(changes) {
      if (root) {
        options = { ...options, ...changes };
        root.render(render(options));
      }
    },
    unmount() {
      root?.unmount();
      root = null;
    },
  };
}

/** Mounts the schematic workspace (toolbar, symbol library, editor canvas, properties, live ERC). */
export function mountSchematicEditor(module: PcbSchematicModule, container: Element, options: EditorMountOptions = {}): MountHandle<EditorMountOptions> {
  return mount(container, options, (current) =>
    createElement(SchematicWorkspace, { module, locale: current.locale, className: current.className, focus: current.focus, onSave: current.onSave }),
  );
}

/** Mounts the PCB workspace (layout editor, layers, routing, zones, schematic sync, DRC). */
export function mountPcbEditor(module: PcbSchematicModule, container: Element, options: EditorMountOptions = {}): MountHandle<EditorMountOptions> {
  return mount(container, options, (current) => createElement(PcbWorkspace, { module, locale: current.locale, className: current.className, focus: current.focus }));
}

/** Mounts the Three.js PCB viewer. Without WebGL it shows a notice; nothing else is affected. */
export function mountPcb3DViewer(module: PcbSchematicModule, container: Element, options: ViewerMountOptions = {}): MountHandle<ViewerMountOptions> {
  return mount(container, options, (current) =>
    createElement(Viewer3DWorkspace, {
      module,
      locale: current.locale,
      className: current.className,
      resolveModelUrl: current.resolveModelUrl,
      initialQuality: current.quality,
    }),
  );
}

/** Mounts the combined ERC / DRC workspace. */
export function mountDesignCheck(module: PcbSchematicModule, container: Element, options: CheckMountOptions = {}): MountHandle<CheckMountOptions> {
  return mount(container, options, (current) =>
    createElement(DesignCheckWorkspace, { module, locale: current.locale, className: current.className, autoRun: current.autoRun, onNavigate: current.onNavigate }),
  );
}

/** Mounts the manufacturing export workspace. */
export function mountManufacturingExport(module: PcbSchematicModule, container: Element, options: EditorMountOptions = {}): MountHandle<EditorMountOptions> {
  return mount(container, options, (current) => createElement(ManufacturingWorkspace, { module, locale: current.locale, className: current.className, onSave: current.onSave }));
}
