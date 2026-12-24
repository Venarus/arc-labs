import { Activity, Box, CircuitBoard, Layers, Pause, Play, Redo2, Save, Square, Undo2, Workflow } from 'lucide-react';
import type { ReactNode } from 'react';
import { actions } from '../app/actions';
import { useModules, useSession, useSimpleView, useStore, useT } from '../app/hooks';
import { setWorkspace } from '../app/services';
import { simulationStore, uiStore, WORKSPACES, type WorkspaceId } from '../app/stores';
import { CAPABILITIES } from '@notreda/core/src/integration/capabilities';
import type { ModuleRecord } from '@notreda/core/src/integration/moduleTypes';
import { ICON } from '../ui/icons';
import { ToolsButton } from '../tools/ToolsButton';
import { useNextStep } from './StartGuide';

const WORKSPACE_ICONS: Record<WorkspaceId, ReactNode> = {
  design3d: <Box {...ICON} />,
  schematic: <Workflow {...ICON} />,
  simulation: <Activity {...ICON} />,
  pcb: <CircuitBoard {...ICON} />,
  pcb3d: <Layers {...ICON} />,
};

/** Capability a workspace needs before it can show more than a placeholder. */
export const WORKSPACE_CAPABILITY: Record<WorkspaceId, string> = {
  design3d: CAPABILITIES.engine3dViewport,
  schematic: CAPABILITIES.schematicEditor,
  simulation: CAPABILITIES.simulationRun,
  pcb: CAPABILITIES.pcbEditor,
  pcb3d: CAPABILITIES.pcbView3d,
};

export const hasCapability = (modules: readonly ModuleRecord[], capability: string): boolean =>
  modules.some((record) => record.status === 'active' && record.capabilities.includes(capability));

interface ToolButtonProps {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** Tooltip; for disabled controls it explains why. */
  tip: string;
  testId: string;
  className?: string;
}

/**
 * Toolbar button that stays hoverable while disabled (`aria-disabled`), so
 * its tooltip can explain why the command is unavailable.
 */
function ToolButton({ label, icon, onClick, disabled = false, tip, testId, className }: ToolButtonProps) {
  return (
    <button
      type="button"
      className={`nl-button nl-button--ghost nl-toolbutton${className ? ` ${className}` : ''}`}
      aria-disabled={disabled}
      data-tip={tip}
      data-testid={testId}
      onClick={disabled ? undefined : onClick}
    >
      {icon}
      <span className="nl-button__label">{label}</span>
    </button>
  );
}

export function Toolbar() {
  const { t, tx } = useT();
  const canUndo = useSession((state) => state.canUndo);
  const canRedo = useSession((state) => state.canRedo);
  const undoLabel = useSession((state) => state.undoLabel);
  const redoLabel = useSession((state) => state.redoLabel);
  const workspace = useStore(uiStore, (state) => state.workspace);
  const simulation = useStore(simulationStore, (state) => state.status);
  const modules = useModules();
  const simple = useSimpleView();
  // The run button draws the eye once a new circuit is ready to be tried.
  const runIsNext = useNextStep() === 'run';

  const simulationAvailable = simulation !== 'unavailable';
  const running = simulation === 'running';
  const paused = simulation === 'paused';
  const unavailableTip = t('toolbar.simulationUnavailable');
  const describe = (label: string | null): string => (label ? tx(`history.${label}`, undefined, label) : '');

  return (
    <div className="nl-toolbar">
      <div className="nl-toolbar__group">
        <ToolButton label={t('toolbar.save')} icon={<Save {...ICON} />} onClick={actions.save} tip={`${t('toolbar.save')} (Ctrl+S)`} testId="toolbar-save" />
        <span className="nl-toolbar__divider" />
        <ToolButton
          label={t('toolbar.undo')}
          icon={<Undo2 {...ICON} />}
          onClick={actions.undo}
          disabled={!canUndo}
          tip={canUndo ? `${t('toolbar.undo')}: ${describe(undoLabel)} (Ctrl+Z)` : t('toolbar.nothingToUndo')}
          testId="toolbar-undo"
        />
        <ToolButton
          label={t('toolbar.redo')}
          icon={<Redo2 {...ICON} />}
          onClick={actions.redo}
          disabled={!canRedo}
          tip={canRedo ? `${t('toolbar.redo')}: ${describe(redoLabel)} (Ctrl+Y)` : t('toolbar.nothingToRedo')}
          testId="toolbar-redo"
        />
      </div>

      <div className="nl-tabs" role="tablist" aria-label={t('toolbar.workspaceTabs')}>
        {WORKSPACES.map((id, index) => {
          const available = hasCapability(modules, WORKSPACE_CAPABILITY[id]);
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={workspace === id}
              className={`nl-tabs__tab${workspace === id ? ' is-active' : ''}`}
              data-testid={`tab-${id}`}
              data-available={available}
              data-tip={`${t(`workspaces.${id}`)} (Ctrl+${index + 1})`}
              onClick={() => setWorkspace(id)}
            >
              {WORKSPACE_ICONS[id]}
              <span>{t(`workspaces.${id}`)}</span>
            </button>
          );
        })}
      </div>

      <div className="nl-toolbar__group nl-toolbar__group--end" role="group" aria-label={t('toolbar.simulationControls')} data-testid="simulation-controls">
        <ToolsButton />
        <span className="nl-toolbar__divider" />
        {/* The simple view shows only the commands that can be given now; the detailed view keeps all three in place. */}
        {(!simple || !running) && (
          <ToolButton
            label={paused ? t('toolbar.resume') : t('toolbar.start')}
            icon={<Play {...ICON} fill="currentColor" />}
            onClick={actions.startSimulation}
            disabled={!simulationAvailable || running}
            tip={simulationAvailable ? (paused ? t('toolbar.resume') : t('toolbar.runTip')) : unavailableTip}
            testId="toolbar-sim-start"
            className={`nl-toolbutton--run${runIsNext ? ' is-next' : ''}`}
          />
        )}
        {(!simple || running) && (
          <ToolButton
            label={t('toolbar.pause')}
            icon={<Pause {...ICON} />}
            onClick={actions.pauseSimulation}
            disabled={!running}
            tip={simulationAvailable ? t('toolbar.pause') : unavailableTip}
            testId="toolbar-sim-pause"
          />
        )}
        {(!simple || running || paused) && (
          <ToolButton
            label={t('toolbar.stop')}
            icon={<Square {...ICON} fill="currentColor" />}
            onClick={actions.stopSimulation}
            disabled={!running && !paused}
            tip={simulationAvailable ? t('toolbar.stop') : unavailableTip}
            testId="toolbar-sim-stop"
            className="nl-toolbutton--stop"
          />
        )}
      </div>
    </div>
  );
}
