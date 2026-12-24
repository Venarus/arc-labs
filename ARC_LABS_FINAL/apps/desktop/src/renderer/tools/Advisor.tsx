import { CircleAlert, CircleCheck, Crosshair, Info, Stethoscope, TriangleAlert, Wand2 } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import type { Finding } from '../../integration/simulation/advisor';
import { damageStore } from '../../integration/simulation/damage';
import { diagnose } from '../../integration/simulation/diagnosis';
import { useSession, useStore, useT } from '../app/hooks';
import { resolveDefinition, session, setSelection, viewportBus } from '../app/services';
import { dispatchSafely } from '../app/actions';
import { libraryStore, simulationStore, uiStore } from '../app/stores';
import { Button } from '../ui/controls';
import { ICON_SMALL } from '../ui/icons';
import { BenchCard } from './BenchCard';
import { useTexts } from './texts';

const TEXT = {
  title: ['Devremde ne yanlış?', 'What is wrong with my circuit?'],
  show: ['Göster', 'Show'],
  emptyTitle: ['Tezgâh boş', 'The bench is empty'],
  emptyText: ['Önce birkaç parça koyup kabloyla bağlayın.', 'Place a few parts and connect them with wires first.'],
  clearTitle: ['Bilinen bir hata bulunamadı', 'No known mistake was found'],
  clearText: ['Devreyi çalıştırıp deneyin.', 'Run the circuit and try it.'],
  note: ['Sık yapılan hataları arar; her hatayı göremez.', 'It looks for common mistakes; it cannot see every one.'],
} as const;

const ICONS: Record<Finding['severity'], ReactNode> = {
  error: <CircleAlert size={18} strokeWidth={1.7} />,
  warning: <TriangleAlert size={18} strokeWidth={1.7} />,
  hint: <Info size={18} strokeWidth={1.7} />,
};

/** What the advisor finds in the circuit as it is now; empty while its card is closed. */
export function useFindings(): readonly Finding[] {
  const { language } = useT();
  const open = useStore(uiStore, (state) => state.benchCard === 'advisor');
  const project = useSession((state) => state.document);
  const result = useStore(simulationStore, (state) => (state.outdated ? null : (state.results[state.results.length - 1] ?? null)));
  const burnt = useStore(damageStore, (state) => state.burnt);
  const definitions = useStore(libraryStore, (state) => state.byId);
  return useMemo(
    () => (open && project ? diagnose({ project, resolve: resolveDefinition, result, burnt, locale: language }) : []),
    // `definitions` is a dependency on purpose: the parts are known once the library is there.
    [open, project, result, burnt, language, definitions],
  );
}

/** Carries out what a finding proposes: one step that can be undone. */
export function applyFix(finding: Finding): void {
  const fix = finding.fix;
  if (!fix) return;
  if (fix.kind === 'connect') viewportBus.emit({ type: 'connect', connections: [{ from: fix.from, to: fix.to }] });
  else dispatchSafely(() => session.dispatch({ type: 'batch', label: 'advisor/fix', commands: fix.commands }, { label: 'advisor/fix' }));
}

/** "What is wrong with my circuit?": the findings over the bench, each with its part and, where there is one, its remedy. */
export function AdvisorCard() {
  const say = useTexts(TEXT);
  const selection = useStore(uiStore, (state) => state.selection);
  const empty = useSession((state) => (state.document?.components.length ?? 0) === 0);
  const findings = useFindings();
  return (
    <BenchCard id="advisor" icon={<Stethoscope size={18} strokeWidth={1.6} />} title={say('title')} badge={findings.length > 0 ? String(findings.length) : undefined} note={say('note')}>
      {findings.length === 0 ? (
        <p className="nl-findings__clear" data-testid="advisor-clear">
          <CircleCheck size={22} strokeWidth={1.6} />
          <span>
            <strong>{say(empty ? 'emptyTitle' : 'clearTitle')}</strong>
            {say(empty ? 'emptyText' : 'clearText')}
          </span>
        </p>
      ) : (
        <ol className="nl-findings">
          {findings.map((finding, index) => {
            const first = finding.componentIds[0];
            const shown = first !== undefined && selection?.kind === 'component' && selection.id === first;
            return (
              <li key={`${finding.code}:${finding.componentIds.join(':')}:${index}`} data-severity={finding.severity} data-code={finding.code} data-testid="advisor-finding" className={shown ? 'is-shown' : undefined}>
                {ICONS[finding.severity]}
                <div>
                  <strong>
                    {index + 1}. {finding.title}
                  </strong>
                  <p>{finding.text}</p>
                  <div className="nl-card__actions">
                    {first !== undefined && (
                      <Button variant="secondary" icon={<Crosshair {...ICON_SMALL} />} data-testid="advisor-show" onClick={() => setSelection({ kind: 'component', id: first })}>
                        {say('show')}
                      </Button>
                    )}
                    {finding.fix && (
                      <Button variant="primary" icon={<Wand2 {...ICON_SMALL} />} data-testid="advisor-fix" onClick={() => applyFix(finding)}>
                        {finding.fix.label}
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </BenchCard>
  );
}
