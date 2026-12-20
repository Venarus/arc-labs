import type { SelectionState } from '../interaction/types';
import { ENGINE3D_MODULE_ID } from './commands';

/**
 * Cross-probing between the 3D workspace and the 2D schematic editor.
 *
 * Electrical connectivity is NOT synchronised here: both editors read and edit the single
 * authoritative project owned by the core application. This channel only carries view state
 * (what is selected or highlighted), keyed by the stable IDs shared by all modules, so that
 * selecting a part in one editor can reveal it in the other.
 */

export type CrossProbeMessage =
  | {
      type: 'select';
      /** Module that originated the message. */
      origin: string;
      componentIds: string[];
      wireIds: string[];
    }
  | { type: 'highlightNet'; origin: string; netId: string | null }
  | { type: 'focusComponent'; origin: string; componentId: string };

/** Message transport supplied by the core application (event bus, IPC, ...). */
export interface CrossProbeTransport {
  send(message: CrossProbeMessage): void;
  /** Registers a receiver. Returns a function that removes it. */
  subscribe(receiver: (message: CrossProbeMessage) => void): () => void;
}

/** The part of the engine that cross-probing needs. */
export interface CrossProbeTarget {
  on(event: 'selectionChange', listener: (selection: SelectionState) => void): () => void;
  setSelection(selection: SelectionState): void;
  highlightNet(netId: string | null): void;
  focusComponents(componentIds: string[]): void;
}

/**
 * Connects an engine to a cross-probe transport in both directions.
 * Messages that originate from the engine itself are ignored to avoid echo loops.
 * @returns a function that disconnects both directions.
 */
export function attachCrossProbe(target: CrossProbeTarget, transport: CrossProbeTransport): () => void {
  let applyingRemote = false;
  const offSelection = target.on('selectionChange', (selection) => {
    if (applyingRemote) {
      return;
    }
    transport.send({
      type: 'select',
      origin: ENGINE3D_MODULE_ID,
      componentIds: [...selection.components],
      wireIds: [...selection.wires],
    });
  });
  const offTransport = transport.subscribe((message) => {
    if (!message || message.origin === ENGINE3D_MODULE_ID) {
      return;
    }
    applyingRemote = true;
    try {
      if (message.type === 'select') {
        target.setSelection({ components: [...message.componentIds], wires: [...message.wireIds] });
      } else if (message.type === 'highlightNet') {
        target.highlightNet(message.netId);
      } else if (message.type === 'focusComponent') {
        target.focusComponents([message.componentId]);
      }
    } finally {
      applyingRemote = false;
    }
  });
  return () => {
    offSelection();
    offTransport();
  };
}
