import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useT } from '../app/hooks';
import { uiStore } from '../app/stores';
import { IconButton } from '../ui/controls';
import { ICON_SMALL } from '../ui/icons';

export interface BenchCardProps {
  id: string;
  icon: ReactNode;
  title: string;
  /** Small text at the right of the title, e.g. a count. */
  badge?: string;
  /** One line below everything: what the tool does not promise. */
  note?: string;
  wide?: boolean;
  /** Takes most of the place: a scene of its own. */
  stage?: boolean;
  onClose?: () => void;
  children: ReactNode;
}

/** Frame of a tool that works next to the bench: one is open at a time, at the left over the 3D view. */
export function BenchCard({ id, icon, title, badge, note, wide, stage, onClose, children }: BenchCardProps) {
  const { t } = useT();
  const close = (): void => {
    onClose?.();
    uiStore.setState({ benchCard: null });
  };
  return (
    <section className={`nl-card${wide ? ' nl-card--wide' : ''}${stage ? ' nl-card--stage' : ''}`} aria-label={title} data-testid={`card-${id}`}>
      <header className="nl-card__head">
        {icon}
        <strong>{title}</strong>
        {badge && <small>{badge}</small>}
        <IconButton label={t('common.close')} icon={<X {...ICON_SMALL} />} data-testid={`card-${id}-close`} onClick={close} />
      </header>
      <div className="nl-card__body">{children}</div>
      {note && <footer className="nl-card__note">{note}</footer>}
    </section>
  );
}
