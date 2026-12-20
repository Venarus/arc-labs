import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  icon?: ReactNode;
  /** Tooltip text (also used when the label is hidden on narrow windows). */
  tip?: string;
}

export function Button({ variant = 'secondary', icon, tip, children, className, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={`nl-button nl-button--${variant}${className ? ` ${className}` : ''}`} data-tip={tip} {...rest}>
      {icon}
      {children !== undefined && children !== null && <span className="nl-button__label">{children}</span>}
    </button>
  );
}

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string;
  icon: ReactNode;
  active?: boolean;
  /** Extra tooltip text, for example a keyboard shortcut or the reason the control is disabled. */
  hint?: string;
}

export function IconButton({ label, icon, active, hint, className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      className={`nl-iconbutton${active ? ' is-active' : ''}${className ? ` ${className}` : ''}`}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      data-tip={hint ? `${label} — ${hint}` : label}
      {...rest}
    >
      {icon}
    </button>
  );
}

interface CommitFieldProps {
  /** The committed value as text. */
  value: string;
  /** Text shown while editing (defaults to `value`), e.g. a number without unit. */
  editValue?: string;
  /** Returns false when the input is rejected; the field then stays in the invalid state. */
  onCommit: (text: string) => boolean | void;
  ariaLabel: string;
  suffix?: string;
  mono?: boolean;
  disabled?: boolean;
  placeholder?: string;
  testId?: string;
}

/**
 * Text input that commits on Enter or blur and reverts on Escape, so one
 * edit becomes exactly one undo step. Focusing the field selects its content;
 * the selection is applied synchronously so that immediate typing is never lost.
 */
export function CommitField({ value, editValue, onCommit, ariaLabel, suffix, mono, disabled, placeholder, testId }: CommitFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  const pointerDown = useRef(false);
  const selectPending = useRef(false);

  useEffect(() => {
    setDraft(null);
    setInvalid(false);
  }, [value]);

  // Keyboard focus: select after the render that swapped the display text for the editable text.
  useLayoutEffect(() => {
    if (selectPending.current && !pointerDown.current && document.activeElement === input.current) {
      selectPending.current = false;
      input.current?.select();
    }
  });

  const commit = (): void => {
    selectPending.current = false;
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (draft === null || draft === (editValue ?? value)) {
      setDraft(null);
      setInvalid(false);
      return;
    }
    if (onCommit(draft) === false) setInvalid(true);
    else {
      setDraft(null);
      setInvalid(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      cancelled.current = true;
      setDraft(null);
      setInvalid(false);
      event.currentTarget.blur();
      event.stopPropagation();
    }
  };

  return (
    <span className={`nl-input${invalid ? ' is-invalid' : ''}${mono ? ' nl-input--mono' : ''}${disabled ? ' is-disabled' : ''}`}>
      <input
        ref={input}
        value={draft ?? value}
        aria-label={ariaLabel}
        aria-invalid={invalid}
        disabled={disabled}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        data-testid={testId}
        onPointerDown={() => {
          pointerDown.current = true;
        }}
        onPointerUp={(event) => {
          pointerDown.current = false;
          // Pointer focus: select everything once the click is complete, unless the user dragged a selection.
          if (selectPending.current) {
            selectPending.current = false;
            const element = event.currentTarget;
            if (element.selectionStart === element.selectionEnd) element.select();
          }
        }}
        onFocus={(event) => {
          cancelled.current = false;
          selectPending.current = true;
          // A rejected entry stays in the field so it can be corrected instead of retyped.
          setDraft((current) => current ?? editValue ?? value);
          if (!pointerDown.current) event.currentTarget.select();
        }}
        onChange={(event) => {
          setDraft(event.target.value);
          setInvalid(false);
        }}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
      {suffix && draft === null && <span className="nl-input__suffix">{suffix}</span>}
    </span>
  );
}

interface SelectProps<Value extends string> {
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
  ariaLabel: string;
  disabled?: boolean;
  testId?: string;
}

export function Select<Value extends string>({ value, options, onChange, ariaLabel, disabled, testId }: SelectProps<Value>) {
  return (
    <span className="nl-select">
      <select value={value} aria-label={ariaLabel} disabled={disabled} data-testid={testId} onChange={(event) => onChange(event.target.value as Value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </span>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
  testId?: string;
}

export function Switch({ checked, onChange, label, hint, disabled, testId }: SwitchProps) {
  const id = useId();
  return (
    <div className="nl-switchrow">
      <div className="nl-switchrow__text">
        <label htmlFor={id}>{label}</label>
        {hint && <p>{hint}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        data-testid={testId}
        className={`nl-switch${checked ? ' is-on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </div>
  );
}

/** Label/value row used in the properties panel and dialogs. */
export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`nl-field${wide ? ' nl-field--wide' : ''}`}>
      <span className="nl-field__label" title={label}>
        {label}
      </span>
      <span className="nl-field__value">{children}</span>
    </div>
  );
}

export function Section({ title, count, actions, children }: { title: string; count?: number; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="nl-section">
      <header className="nl-section__header">
        <h3>{title}</h3>
        {count !== undefined && <span className="nl-section__count">{count}</span>}
        <span className="nl-section__spacer" />
        {actions}
      </header>
      <div className="nl-section__body">{children}</div>
    </section>
  );
}

export function EmptyState({ icon, title, text, action }: { icon?: ReactNode; title?: string; text?: string; action?: ReactNode }) {
  return (
    <div className="nl-empty">
      {icon && <div className="nl-empty__icon">{icon}</div>}
      {title && <p className="nl-empty__title">{title}</p>}
      {text && <p className="nl-empty__text">{text}</p>}
      {action}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="nl-kbd">{children}</kbd>;
}
