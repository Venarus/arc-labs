import { Puzzle, TriangleAlert } from 'lucide-react';
import { CAPABILITIES } from '@notreda/core/src/integration/capabilities';
import type { MountedView } from '@notreda/core/src/integration/moduleApis';
import type { ModuleId } from '@notreda/shared';
import { actions } from '../app/actions';
import { useModules, useT } from '../app/hooks';
import type { TranslationKey } from '@notreda/core/src/locales/index';
import type { WorkspaceId } from '../app/stores';
import { Button, EmptyState } from '../ui/controls';
import { hasCapability } from './Toolbar';
import { useMountedView } from './useMountedView';
import { registry } from '../app/services';

type SurfaceWorkspace = Exclude<WorkspaceId, 'design3d'>;

interface SurfaceSpec {
  module: ModuleId;
  capability: string;
  operation: string;
  title: TranslationKey;
  mount(container: HTMLElement): MountedView | Promise<MountedView> | undefined;
}

/** Which module view fills each workspace. */
const SURFACES: Record<SurfaceWorkspace, SurfaceSpec> = {
  schematic: {
    module: '@notreda/pcb-schematic',
    capability: CAPABILITIES.schematicEditor,
    operation: 'createSchematicEditor',
    title: 'surface.schematicTitle',
    mount: (container) => registry.getApi('@notreda/pcb-schematic')?.createSchematicEditor?.(container),
  },
  simulation: {
    module: '@notreda/simulation',
    capability: CAPABILITIES.simulationWorkbench,
    operation: 'createWorkbench',
    title: 'surface.simulationTitle',
    mount: (container) => registry.getApi('@notreda/simulation')?.createWorkbench?.(container),
  },
  pcb: {
    module: '@notreda/pcb-schematic',
    capability: CAPABILITIES.pcbEditor,
    operation: 'createPcbEditor',
    title: 'surface.pcbTitle',
    mount: (container) => registry.getApi('@notreda/pcb-schematic')?.createPcbEditor?.(container),
  },
  pcb3d: {
    module: '@notreda/pcb-schematic',
    capability: CAPABILITIES.pcbView3d,
    operation: 'createPcb3DView',
    title: 'surface.pcb3dTitle',
    mount: (container) => registry.getApi('@notreda/pcb-schematic')?.createPcb3DView?.(container),
  },
};

/**
 * Workspace area owned by an external module. Shows the module's view when
 * it is available and an explicit "unavailable" state otherwise — the core
 * never substitutes an implementation of its own.
 */
export function ModuleSurface({ workspace }: { workspace: SurfaceWorkspace }) {
  const { t, tx } = useT();
  const modules = useModules();
  const spec = SURFACES[workspace];
  const moduleActive = modules.some((record) => record.id === spec.module && record.status === 'active');
  const available = hasCapability(modules, spec.capability);
  const mounted = useMountedView(spec.module, spec.operation, available, (_api, container) => spec.mount(container));
  const moduleLabel = `${tx(`modules.${spec.module}`)} (${spec.module})`;

  let overlay = null;
  if (!available) {
    const simulationOnly = workspace === 'simulation' && moduleActive;
    overlay = (
      <EmptyState
        icon={<Puzzle size={26} strokeWidth={1.3} />}
        title={simulationOnly ? tx(`workspaces.${workspace}`) : t(spec.title)}
        text={
          simulationOnly
            ? t('surface.simulationNoWorkbench')
            : moduleActive
              ? t('surface.capabilityMissing', { module: moduleLabel, capability: spec.capability })
              : t('surface.requiresModule', { module: moduleLabel })
        }
        action={
          <Button variant="secondary" onClick={actions.moduleManager} data-testid="surface-open-modules">
            {t('surface.openModuleManager')}
          </Button>
        }
      />
    );
  } else if (mounted.status === 'failed') {
    overlay = (
      <EmptyState
        icon={<TriangleAlert size={26} strokeWidth={1.3} />}
        title={t('surface.failedTitle')}
        text={`${t('surface.failedText', { module: moduleLabel })} ${mounted.error ?? ''}`}
        action={
          <Button variant="secondary" onClick={mounted.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }

  return (
    <div className="nl-surface" data-testid={`surface-${workspace}`} data-available={available} data-status={mounted.status}>
      <div className="nl-surface__host" ref={mounted.containerRef} />
      {overlay && <div className="nl-surface__overlay">{overlay}</div>}
    </div>
  );
}
