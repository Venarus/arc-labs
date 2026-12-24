/**
 * @notreda/pcb-schematic/react – React components and mounting helpers.
 *
 * Import the stylesheet once in the host application:
 *   import '@notreda/pcb-schematic/style.css';
 *
 * Nothing in this entry creates an application shell: every export is a
 * workspace, an editor or a panel that the host places inside its own layout.
 */
import './ui/notreda-eda.css';

export { SchematicEditor, type SchematicEditorHandle, type SchematicEditorProps } from './schematic/SchematicEditor';
export { SchematicController, type SchematicTool } from './schematic/controller';
export { PcbEditor, type PcbEditorHandle, type PcbEditorProps } from './pcb/PcbEditor';
export { PcbController, type PcbTool } from './pcb/controller';
export { Pcb3DViewer, type Pcb3DViewerHandle, type Pcb3DViewerProps } from './viewer3d/Pcb3DViewer';
// Types only: the Three.js code itself is loaded on demand by Pcb3DViewer.
export type { ModelPlacement, ModelResolution, ModelSlot, ViewerQuality } from './viewer3d/buildPcbScene';

export { SchematicWorkspace, type SchematicPaper, type SchematicSimulation, type SchematicSimulationState, type SchematicWorkspaceProps } from './ui/workspaces/SchematicWorkspace';
export type { LiveDisplay, SchematicLive, SchematicProbe } from './schematic/live';
export { PcbWorkspace, type PcbWorkspaceProps } from './ui/workspaces/PcbWorkspace';
export { Viewer3DWorkspace, type Viewer3DWorkspaceProps } from './ui/workspaces/Viewer3DWorkspace';
export { DesignCheckWorkspace, type CheckNavigation, type DesignCheckWorkspaceProps } from './ui/workspaces/DesignCheckWorkspace';
export { ManufacturingWorkspace, type ManufacturingWorkspaceProps } from './ui/workspaces/ManufacturingWorkspace';

export { SymbolLibraryPanel, type SymbolLibraryPanelProps } from './ui/panels/SymbolLibraryPanel';
export { SchematicProperties, type SchematicPropertiesProps } from './ui/panels/SchematicProperties';
export { PcbProperties, type PcbPropertiesProps } from './ui/panels/PcbProperties';
export { LayerPanel, type LayerPanelProps } from './ui/panels/LayerPanel';
export { ViolationList, type AnyViolation, type ViolationListProps } from './ui/panels/ViolationList';
export { SyncPanel, type SyncPanelProps } from './ui/panels/SyncPanel';
export { ExportPanel, downloadInBrowser, type ExportPanelProps, type SaveTarget } from './ui/panels/ExportPanel';
export { NetlistPanel, type NetlistPanelProps } from './ui/panels/NetlistPanel';

export { useModuleHistory, useModuleProject, useModuleSelection, useStatusMessage, type FocusRequest, type HistoryState } from './ui/hooks';
export { pcbItemsOf, schematicItemsOf, selectionFromPcb, selectionFromSchematic } from './ui/selection';
export { Badge, CheckField, Field, Icon, Panel, SelectField, ToolButton, ToolSeparator, useTranslator } from './ui/kit';
export { CanvasStage, type CanvasStageHandle, type CanvasStageProps } from './ui/CanvasStage';

export {
  mountDesignCheck,
  mountManufacturingExport,
  mountPcb3DViewer,
  mountPcbEditor,
  mountSchematicEditor,
  type CheckMountOptions,
  type EditorMountOptions,
  type MountHandle,
  type MountOptions,
  type ViewerMountOptions,
} from './integration/mount';
