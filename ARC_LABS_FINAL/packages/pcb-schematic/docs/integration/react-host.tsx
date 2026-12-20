/**
 * Integration example for PC 1 – a React HOST component that places the
 * reusable workspaces of @notreda/pcb-schematic inside its own layout.
 *
 * In the NOTREDA Labs application the imports come from
 * '@notreda/pcb-schematic' and '@notreda/pcb-schematic/react', and the
 * stylesheet is imported once: import '@notreda/pcb-schematic/style.css'.
 *
 * Controlled mode: the host owns the project. The module only emits commands;
 * the host applies them (here with the reference reducer `applyCommand`, in
 * the real application with the store of @notreda/core) and hands the new
 * snapshot back. tests/ui.test.tsx renders this component and checks the flow.
 *
 * Nothing here was run against the other NOTREDA Labs modules.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  applyCommand,
  createPcbSchematicModule,
  type EditCommand,
  type PcbSchematicModule,
  type Project,
  type Selection,
  type ValidationIssue,
  type WorkerFactory,
} from '../../src/index';
import {
  DesignCheckWorkspace,
  ManufacturingWorkspace,
  PcbWorkspace,
  SchematicWorkspace,
  Viewer3DWorkspace,
  type CheckNavigation,
  type FocusRequest,
  type ModelSlot,
  type SaveTarget,
} from '../../src/react';

export type EdaWorkspaceId = 'schematic' | 'pcb' | 'viewer' | 'check' | 'manufacturing';

export interface EdaHostProps {
  /** The project snapshot owned by the host. A new object means "the project changed". */
  project: Project;
  /** The workspace the host application currently shows. */
  workspace: EdaWorkspaceId;
  locale?: string;
  /**
   * Called with the snapshot that results from an edit, together with the
   * command and its inverse (for the undo stack of the host).
   */
  onProjectChange(project: Project, command: EditCommand, inverse: EditCommand): void;
  /** Whether the history of the host can undo / redo: enables the buttons and shortcuts of the editors. */
  canUndo?: boolean;
  canRedo?: boolean;
  /** The user pressed undo / redo inside an editor. The host performs it and passes the new `project`. */
  onHistoryRequest?(action: 'undo' | 'redo'): void;
  /** A finding was clicked in "Tasarım Kontrolü": switch to that workspace. */
  onWorkspaceChange?(workspace: EdaWorkspaceId): void;
  /** Selection changes, to be mirrored in the 3D workspace of the application. */
  onSelectionChange?(selection: Selection): void;
  /** The host passed a snapshot the module had to refuse. */
  onInvalidProject?(issues: ValidationIssue[]): void;
  /** Creates the engine worker (see INTEGRATION_GUIDE.md, section 4). */
  workerFactory?: WorkerFactory;
  /** Stores an exported file; without it the browser download is used. */
  onSave?(target: SaveTarget): void | Promise<void>;
  /** URL of the GLB model of a footprint instance (assets of @notreda/components). */
  resolveModelUrl?: (slot: ModelSlot) => string | null;
  /** Gives the host access to the instance (netlist, ERC, routing, export API). */
  onModule?(module: PcbSchematicModule | null): void;
}

export function EdaHost(props: EdaHostProps): ReactNode {
  const [module, setModule] = useState<PcbSchematicModule | null>(null);
  const [focus, setFocus] = useState<{ schematic: FocusRequest | null; pcb: FocusRequest | null }>({ schematic: null, pcb: null });
  /** The snapshot the module currently holds. */
  const loaded = useRef<Project | null>(null);
  const callbacks = useRef(props);
  callbacks.current = props;

  // One module instance per mounted host. It is created in an effect (not in
  // useMemo) so that React StrictMode, which mounts every effect twice in
  // development, always pairs one instance with one dispose().
  useEffect(() => {
    const instance = createPcbSchematicModule({
      mode: 'controlled',
      locale: callbacks.current.locale ?? 'tr',
      workerFactory: callbacks.current.workerFactory,
    });
    const unsubscribe = [
      instance.on('command', (command) => {
        const current = loaded.current;
        if (!current) {
          return;
        }
        // Apply synchronously and hand the result straight back, so that the
        // next command of the editor is already built on the new snapshot.
        const { project, inverse } = applyCommand(current, command);
        loaded.current = project;
        instance.loadProject(project);
        callbacks.current.onProjectChange(project, command, inverse);
      }),
      instance.on('history', ({ action }) => callbacks.current.onHistoryRequest?.(action)),
      instance.on('selection', (selection) => callbacks.current.onSelectionChange?.(selection)),
    ];
    loaded.current = null;
    setModule(instance);
    callbacks.current.onModule?.(instance);
    return () => {
      for (const off of unsubscribe) {
        off();
      }
      callbacks.current.onModule?.(null);
      instance.dispose(); // workers, running jobs, listeners
    };
  }, []);

  // Snapshots that come from the host: the first one, undo / redo of the host,
  // edits made in the 3D workspace, a project that was opened.
  useEffect(() => {
    if (!module || loaded.current === props.project) {
      return;
    }
    const result = module.loadProject(props.project);
    if (result.ok) {
      loaded.current = props.project;
    } else {
      callbacks.current.onInvalidProject?.(result.issues);
    }
  }, [module, props.project]);

  useEffect(() => {
    module?.setHistoryState({ canUndo: props.canUndo === true, canRedo: props.canRedo === true });
  }, [module, props.canUndo, props.canRedo]);

  useEffect(() => {
    if (module && props.locale) {
      module.locale = props.locale; // language of ERC / DRC / export messages
    }
  }, [module, props.locale]);

  if (!module) {
    return null;
  }
  const navigate = (target: CheckNavigation): void => {
    setFocus((current) => ({ ...current, [target.workspace]: target.focus }));
    props.onWorkspaceChange?.(target.workspace);
  };
  switch (props.workspace) {
    case 'schematic':
      return <SchematicWorkspace module={module} locale={props.locale} focus={focus.schematic} onSave={props.onSave} />;
    case 'pcb':
      return <PcbWorkspace module={module} locale={props.locale} focus={focus.pcb} />;
    case 'viewer':
      // Three.js is loaded the first time this workspace is rendered.
      return <Viewer3DWorkspace module={module} locale={props.locale} resolveModelUrl={props.resolveModelUrl} />;
    case 'check':
      return <DesignCheckWorkspace module={module} locale={props.locale} autoRun onNavigate={navigate} />;
    case 'manufacturing':
      return <ManufacturingWorkspace module={module} locale={props.locale} onSave={props.onSave} />;
    default:
      return null;
  }
}
