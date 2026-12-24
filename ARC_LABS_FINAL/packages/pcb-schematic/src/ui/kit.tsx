/**
 * Small UI kit of the NOTREDA EDA workspaces: icons, tool buttons, fields,
 * collapsible panels. Original line icons (24 x 24, stroke based).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createTranslator, type Translator } from '../locales';

const ICON_PATHS: Record<string, string> = {
  probeVoltage: 'M4 20l6-6M8.5 12.5l3 3M10 11l7-7 3 3-7 7zM4 4l2.5 6L9 4',
  probeCurrent: 'M4 20l6-6M8.5 12.5l3 3M10 11l7-7 3 3-7 7zM3.5 10L6 4l2.5 6M4.4 8h3.2',
  pause: 'M8 5v14M16 5v14',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  moon: 'M20 14.5A8.5 8.5 0 119.5 4a7 7 0 0010.5 10.5z',
  select: 'M5 3l13 7.5-5.6 1.4L9.6 18z',
  wire: 'M3 17h6V7h12',
  junction: 'M3 12h18M12 3v18M12 9.6a2.4 2.4 0 100 4.8 2.4 2.4 0 000-4.8z',
  label: 'M3 8h11l5 4-5 4H3z',
  ground: 'M12 3v9M5 12h14M8 16h8M10.5 20h3',
  supply: 'M12 21V8M6 8h12M12 3v2',
  text: 'M5 5h14M12 5v14M9 19h6',
  noConnect: 'M6 6l12 12M18 6L6 18',
  rotate: 'M19 12a7 7 0 11-2.1-5M19 4v4h-4',
  mirror: 'M12 3v18M8 7L3 12l5 5zM16 7l5 5-5 5z',
  delete: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  undo: 'M9 7L4 12l5 5M4 12h10a5 5 0 010 10h-2',
  redo: 'M15 7l5 5-5 5M20 12H10a5 5 0 000 10h2',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  route: 'M4 19l6-6h5l5-5M4 19a1.6 1.6 0 100-.1M20 8a1.6 1.6 0 100-.1',
  via: 'M12 5a7 7 0 100 14 7 7 0 000-14zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z',
  outline: 'M4 5h16v14H4z',
  polygon: 'M5 9l7-5 7 5-2.5 10h-9z',
  zone: 'M4 5h16v14H4zM4 11l6-6M4 17l12-12M9 19l11-11M15 19l5-5',
  cutout: 'M4 5h16v14H4zM9 9h6v6H9z',
  measure: 'M3 16l13-13 5 5-13 13zM8 11l2 2M11 8l2 2M14 5l2 2',
  hole: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 9v6M9 12h6',
  layers: 'M12 4l9 5-9 5-9-5zM3 14l9 5 9-5',
  check: 'M4 12.5l5 5L20 6.5',
  export: 'M12 3v12M7 10l5 5 5-5M4 19h16',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  play: 'M7 4l12 8-12 8z',
  stop: 'M6 6h12v12H6z',
  refresh: 'M20 12a8 8 0 11-2.4-5.7M20 4v4.5h-4.5',
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  open: 'M3 7h6l2 2h10v10H3z',
  plus: 'M12 5v14M5 12h14',
  eye: 'M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z',
  eyeOff: 'M3 3l18 18M10 6a9 9 0 012-.5c6 0 10 6.5 10 6.5a15 15 0 01-3 3.6M6.2 7.6A15 15 0 002 12s4 6.5 10 6.5a9 9 0 003.4-.7',
  flip: 'M4 12h16M7 8l-3 4 3 4M17 8l3 4-3 4',
  schematic: 'M3 12h4l2-4 3 8 3-8 2 4h4',
  board: 'M4 5h16v14H4zM8 9h3v3H8zM14 13h3M14 16h3',
  sync: 'M4 8h13l-3-3M20 16H7l3 3',
  warning: 'M12 4l9 16H3zM12 10v5M12 17.5v.5',
  chevron: 'M8 10l4 4 4-4',
  grid: 'M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16',
  align: 'M4 4v16M8 7h10v4H8zM8 14h6v4H8z',
  duplicate: 'M8 8h11v11H8zM5 16V5h11',
  target: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 100 8 4 4 0 000-8z',
  place: 'M4 10h16v10H4zM12 3v11M8.5 10.5L12 14l3.5-3.5',
  file: 'M6 3h9l4 4v14H6zM15 3v4h4',
};

export function Icon({ name, size = 18 }: { name: string; size?: number }): ReactNode {
  return (
    <svg className="nl-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON_PATHS[name] ?? ICON_PATHS.file} />
    </svg>
  );
}

export function useTranslator(locale: string | undefined): Translator {
  return useMemo(() => createTranslator(locale ?? 'tr'), [locale]);
}

export interface ToolButtonProps {
  icon: string;
  /** Turkish tooltip (also the accessible name). */
  title: string;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  label?: string;
  testId?: string;
  onClick(): void;
}

export function ToolButton(props: ToolButtonProps): ReactNode {
  const title = props.shortcut ? `${props.title} (${props.shortcut})` : props.title;
  return (
    <button
      type="button"
      className={`nl-tool${props.active ? ' nl-tool--active' : ''}${props.label ? ' nl-tool--labelled' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={props.active ?? undefined}
      disabled={props.disabled}
      data-testid={props.testId}
      onClick={props.onClick}
    >
      <Icon name={props.icon} />
      {props.label ? <span>{props.label}</span> : null}
    </button>
  );
}

export function ToolSeparator(): ReactNode {
  return <span className="nl-tool-separator" aria-hidden="true" />;
}

export function Panel(props: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  /** The panel opens whenever this value changes: a list that just got an entry must not stay folded away. */
  openOn?: string | number;
  actions?: ReactNode;
  testId?: string;
}): ReactNode {
  const [open, setOpen] = useState(props.defaultOpen ?? true);
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) {
      setOpen(true);
    }
    mounted.current = true;
  }, [props.openOn]);
  return (
    <section className={`nl-panel${open ? '' : ' nl-panel--closed'}`} data-testid={props.testId} data-open={open}>
      <header className="nl-panel__header">
        <button type="button" className="nl-panel__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="chevron" size={14} />
          <span>{props.title}</span>
        </button>
        {props.actions}
      </header>
      {open ? <div className="nl-panel__body">{props.children}</div> : null}
    </section>
  );
}

/** Text / number input that commits on Enter or blur and reverts on Escape. */
export function Field(props: {
  label: string;
  value: string | number;
  type?: 'text' | 'number';
  step?: number;
  suffix?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  testId?: string;
  onCommit(value: string): void;
}): ReactNode {
  const [draft, setDraft] = useState(String(props.value));
  useEffect(() => {
    setDraft(String(props.value));
  }, [props.value]);
  const commit = (): void => {
    if (draft !== String(props.value)) {
      props.onCommit(draft);
    }
  };
  return (
    <label className="nl-field">
      <span className="nl-field__label">{props.label}</span>
      <span className="nl-field__control">
        <input
          type={props.type ?? 'text'}
          step={props.step}
          value={draft}
          disabled={props.disabled}
          autoFocus={props.autoFocus}
          data-testid={props.testId}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commit();
              (event.target as HTMLInputElement).blur();
            } else if (event.key === 'Escape') {
              setDraft(String(props.value));
            }
            event.stopPropagation();
          }}
        />
        {props.suffix ? <span className="nl-field__suffix">{props.suffix}</span> : null}
      </span>
    </label>
  );
}

export function SelectField(props: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  testId?: string;
  onChange(value: string): void;
}): ReactNode {
  return (
    <label className="nl-field">
      <span className="nl-field__label">{props.label}</span>
      <span className="nl-field__control">
        <select value={props.value} disabled={props.disabled} data-testid={props.testId} onChange={(event) => props.onChange(event.target.value)}>
          {props.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}

export function CheckField(props: { label: string; checked: boolean; disabled?: boolean; testId?: string; onChange(checked: boolean): void }): ReactNode {
  return (
    <label className="nl-check">
      <input type="checkbox" checked={props.checked} disabled={props.disabled} data-testid={props.testId} onChange={(event) => props.onChange(event.target.checked)} />
      <span>{props.label}</span>
    </label>
  );
}

export function Badge(props: { tone: 'ok' | 'warn' | 'error' | 'info'; children: ReactNode }): ReactNode {
  return <span className={`nl-badge nl-badge--${props.tone}`}>{props.children}</span>;
}
