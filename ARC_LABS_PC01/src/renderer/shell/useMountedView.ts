import { useEffect, useRef, useState, type RefObject } from 'react';
import type { ModuleApiMap, MountedView } from '../../integration/moduleApis';
import type { ModuleId } from '../../shared/contract/version';
import { registry } from '../app/services';
import { metricsStore } from '../app/stores';

export type MountStatus = 'idle' | 'mounting' | 'ready' | 'failed';

export interface MountedViewState<View> {
  containerRef: RefObject<HTMLDivElement | null>;
  view: View | null;
  status: MountStatus;
  error: string | null;
  retry: () => void;
}

const STATS_INTERVAL_MS = 1000;

/**
 * Mounts a view provided by a module into a host-owned container and
 * disposes it when the surface disappears. Every call into module code is
 * error-isolated by the registry; a failing view never breaks the shell.
 */
export function useMountedView<Module extends ModuleId, View extends MountedView>(
  moduleId: Module,
  operation: string,
  enabled: boolean,
  create: (api: ModuleApiMap[Module], container: HTMLElement) => View | Promise<View> | undefined,
): MountedViewState<View> {
  const containerRef = useRef<HTMLDivElement>(null);
  const createRef = useRef(create);
  createRef.current = create;
  const [view, setView] = useState<View | null>(null);
  const [status, setStatus] = useState<MountStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!enabled || !container) {
      setStatus('idle');
      setError(null);
      return;
    }
    let disposed = false;
    let current: View | null = null;
    let statsTimer: ReturnType<typeof setInterval> | undefined;
    const host = document.createElement('div');
    host.className = 'nl-module-host';
    container.appendChild(host);
    setStatus('mounting');
    setError(null);

    const dispose = (target: View): void => {
      try {
        target.dispose();
      } catch (failure) {
        registry.reportFault(moduleId, `${operation}.dispose`, failure);
      }
    };

    void registry
      .callAsync(moduleId, operation, (api) => createRef.current(api, host))
      .then((result) => {
        if (!result.ok || !result.value) {
          if (!disposed) {
            setStatus('failed');
            setError(result.ok ? 'The module did not return a view' : result.error);
          }
          return;
        }
        if (disposed) {
          dispose(result.value);
          return;
        }
        current = result.value;
        setView(current);
        setStatus('ready');
        if (typeof current.getStats === 'function') {
          statsTimer = setInterval(() => {
            if (document.hidden || !current?.getStats) return;
            try {
              metricsStore.setState({ view: current.getStats() });
            } catch (failure) {
              clearInterval(statsTimer);
              registry.reportFault(moduleId, `${operation}.getStats`, failure);
            }
          }, STATS_INTERVAL_MS);
        }
      });

    return () => {
      disposed = true;
      clearInterval(statsTimer);
      metricsStore.setState({ view: null });
      if (current) dispose(current);
      host.remove();
      setView(null);
    };
  }, [moduleId, operation, enabled, attempt]);

  return { containerRef, view, status, error, retry: () => setAttempt((value) => value + 1) };
}
