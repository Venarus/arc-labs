import type { CommandBatch } from './commands';
import type { HistoryPort, HostChange, LocalProjectHost } from './LocalProjectHost';
import type { Project } from '../shared/contract';

/** The part of the engine that a project host talks to. */
export interface HostedEngine {
  on(event: 'command', listener: (batch: CommandBatch) => void): () => void;
  setProject(project: Project): unknown;
  setHistoryPort(history: HistoryPort | null): void;
  reportError(error: unknown): void;
}

/**
 * Wires an engine to a {@link LocalProjectHost}:
 *
 *   engine --command batch--> host.apply() --new snapshot--> engine.setProject()
 *
 * This is the complete integration loop in miniature. The core application implements the
 * same loop with its own store: apply (or reject) the batch, then hand the resulting
 * snapshot back to the engine.
 *
 * @returns a function that disconnects engine and host.
 */
export function connectLocalHost(engine: HostedEngine, host: LocalProjectHost): () => void {
  engine.setHistoryPort(host);
  const offCommand = engine.on('command', (batch) => {
    const result = host.apply(batch);
    if (!result.ok) {
      engine.reportError(result.error);
    }
  });
  const offHost = host.subscribe((change: HostChange) => {
    engine.setProject(change.project);
  });
  engine.setProject(host.project);
  return () => {
    offCommand();
    offHost();
    engine.setHistoryPort(null);
  };
}
