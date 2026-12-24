/**
 * Serial ports of this computer for the page: the browser engine opens them, and only one the user has chosen from
 * the list in the application. Without a request of the page no port is touched.
 */
import type { Session, SerialPort } from 'electron';
import type { SerialChoice } from '@notreda/core/src/shared/ipc';

const choiceOf = (port: SerialPort): SerialChoice => ({
  id: port.portId,
  name: port.portName,
  ...(port.displayName ? { label: port.displayName } : {}),
  ...(port.vendorId ? { vendor: Number(port.vendorId).toString(16).padStart(4, '0') } : {}),
  ...(port.productId ? { product: Number(port.productId).toString(16).padStart(4, '0') } : {}),
});

export class SerialPorts {
  private ports: SerialPort[] = [];
  private answer: ((portId: string) => void) | null = null;

  constructor(private readonly tell: (ports: SerialChoice[]) => void) {}

  attach(session: Session): void {
    session.on('select-serial-port', (event, ports, _contents, callback) => {
      event.preventDefault();
      this.answer?.('');
      this.answer = callback;
      this.ports = [...ports];
      this.tell(this.ports.map(choiceOf));
    });
    session.on('serial-port-added', (_event, port) => {
      if (!this.answer) return;
      this.ports = [...this.ports.filter((entry) => entry.portId !== port.portId), port];
      this.tell(this.ports.map(choiceOf));
    });
    session.on('serial-port-removed', (_event, port) => {
      if (!this.answer) return;
      this.ports = this.ports.filter((entry) => entry.portId !== port.portId);
      this.tell(this.ports.map(choiceOf));
    });
  }

  /** The choice of the user; null ends the request without one. */
  choose(id: unknown): void {
    const answer = this.answer;
    this.answer = null;
    answer?.(typeof id === 'string' && this.ports.some((port) => port.portId === id) ? id : '');
  }
}
