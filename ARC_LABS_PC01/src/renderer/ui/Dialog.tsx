import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useT } from '../app/hooks';
import { ICON } from './icons';

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  testId?: string;
  /** When false the dialog can only be left through its buttons. */
  dismissible?: boolean;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Modal dialog with focus trapping; Escape and the backdrop dismiss it. */
export function Dialog({ title, onClose, children, footer, width = 480, testId, dismissible = true }: DialogProps) {
  const { t } = useT();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = panel.current;
    const initial = node?.querySelector<HTMLElement>('[data-autofocus]') ?? node?.querySelector<HTMLElement>(FOCUSABLE);
    (initial ?? node)?.focus();
    return () => previous?.focus();
  }, []);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape' && dismissible) {
      event.stopPropagation();
      close.current();
      return;
    }
    if (event.key !== 'Tab' || !panel.current) return;
    const focusable = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => node.offsetParent !== null);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="nl-dialog-backdrop"
      onPointerDown={(event) => {
        if (dismissible && event.target === event.currentTarget) close.current();
      }}
    >
      <div
        ref={panel}
        className="nl-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
        style={{ width }}
        onKeyDown={onKeyDown}
      >
        <header className="nl-dialog__header">
          <h2 id={titleId}>{title}</h2>
          {dismissible && (
            <button type="button" className="nl-iconbutton" aria-label={t('common.close')} onClick={() => close.current()}>
              <X {...ICON} />
            </button>
          )}
        </header>
        <div className="nl-dialog__body">{children}</div>
        {footer && <footer className="nl-dialog__footer">{footer}</footer>}
      </div>
    </div>
  );
}
