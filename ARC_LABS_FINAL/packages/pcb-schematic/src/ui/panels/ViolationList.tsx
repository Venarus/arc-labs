import { type ReactNode } from 'react';
import type { DrcViolation } from '../../drc/drc';
import type { ErcViolation } from '../../erc/erc';
import { formatDecimal, formatPoint } from '../format';
import { Badge, useTranslator } from '../kit';

export type AnyViolation = ErcViolation | DrcViolation;

export interface ViolationListProps {
  violations: readonly AnyViolation[];
  locale?: string;
  /** Text shown when the list is empty. */
  emptyText: string;
  selectedId?: string | null;
  testId?: string;
  onNavigate(violation: AnyViolation): void;
}

function measured(violation: AnyViolation): { actual?: number; required?: number } {
  return 'actual' in violation || 'required' in violation ? { actual: (violation as DrcViolation).actual, required: (violation as DrcViolation).required } : {};
}

/** Findings of the electrical / design rule check. Clicking an entry navigates to it. */
export function ViolationList(props: ViolationListProps): ReactNode {
  const t = useTranslator(props.locale);
  if (props.violations.length === 0) {
    return (
      <p className="nl-hint" data-testid={props.testId ? `${props.testId}-empty` : undefined}>
        {props.emptyText}
      </p>
    );
  }
  return (
    <ul className="nl-list nl-violations" data-testid={props.testId}>
      {props.violations.map((violation) => {
        const { actual, required } = measured(violation);
        return (
          <li key={violation.id}>
            <button
              type="button"
              className={`nl-list__item nl-violations__item${props.selectedId === violation.id ? ' nl-list__item--active' : ''}`}
              title={t('ui.check.navigate')}
              onClick={() => props.onNavigate(violation)}
            >
              <Badge tone={violation.severity === 'error' ? 'error' : 'warn'}>{t(`ui.check.${violation.severity}`)}</Badge>
              <span className="nl-violations__text">
                <span className="nl-list__primary">{violation.message}</span>
                <span className="nl-list__secondary">
                  {violation.ruleId}
                  {actual !== undefined ? ` · ${t('ui.check.actual')} ${formatDecimal(actual, props.locale)} mm` : ''}
                  {required !== undefined ? ` · ${t('ui.check.required')} ${formatDecimal(required, props.locale)} mm` : ''}
                  {violation.location ? ` · ${formatPoint(violation.location.x, violation.location.y, props.locale)}` : ''}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
