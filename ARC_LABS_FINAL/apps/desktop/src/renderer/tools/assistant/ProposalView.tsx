import { CircleCheck, Play, TriangleAlert, WandSparkles } from 'lucide-react';
import { useMemo } from 'react';
import { highlightLine } from '../../../integration/simulation/workbench/highlight';
import { actions } from '../../app/actions';
import { useSession, useStore, useT } from '../../app/hooks';
import { resolveDefinition } from '../../app/services';
import { simulationStore } from '../../app/stores';
import { Button } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { useTexts } from '../texts';
import { buildMade, type Made } from './assistantLive';
import '../../../integration/simulation/workbench/code.css';

const TEXT = {
  offline: ['İnternet kullanılmadan, hazır kurallarla çıkarıldı.', 'Worked out with built-in rules, without the internet.'],
  model: ['Dil modeli önerdi; parçalar, bacaklar ve kod denetlendi. Güvenmeden önce çalıştırıp bakın.', 'Suggested by the language model; parts, pins and code were checked. Run it before you rely on it.'],
  parts: ['Parçalar', 'Parts'],
  code: ['Program', 'Program'],
  build: ['Tezgâha kur', 'Build it on the bench'],
  built: ['Tezgâha kuruldu.', 'It is on the bench.'],
  run: ['Çalıştır', 'Run'],
} as const;

/** A circuit that is offered: what it does, what to know, its parts and program. Nothing changes until it is built. */
export function ProposalView({ made }: { made: Made }) {
  const { language } = useT();
  const say = useTexts(TEXT);
  const running = useStore(simulationStore, (state) => state.status === 'running' || state.status === 'paused');
  const open = useSession((state) => state.document?.id ?? null);
  const { proposal } = made;
  const parts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const part of proposal.plan.parts) counts.set(part.definitionId, (counts.get(part.definitionId) ?? 0) + 1);
    return [...counts].map(([id, count]) => ({ id, count, name: resolveDefinition(id)?.name[language === 'en' ? 'en' : 'tr'] ?? id }));
  }, [proposal, language]);
  const code = Object.values(proposal.plan.sketches ?? {})[0];
  const built = made.projectId !== null && made.projectId === open;

  return (
    <section className="nl-proposal" data-testid="proposal" data-offline={made.offline} data-built={built}>
      <p className="nl-proposal__summary" data-testid="proposal-summary">
        {proposal.summary}
      </p>
      {proposal.notes.length > 0 && (
        <ul className="nl-proposal__notes" data-testid="proposal-notes">
          {proposal.notes.map((note) => (
            <li key={note}>
              <TriangleAlert {...ICON_SMALL} />
              <span>{note}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="nl-card__actions">
        {built ? (
          <>
            <span className="nl-proposal__built">
              <CircleCheck {...ICON_SMALL} />
              {say('built')}
            </span>
            {!running && (
              <Button variant="primary" icon={<Play {...ICON_SMALL} fill="currentColor" />} data-testid="proposal-run" onClick={actions.startSimulation}>
                {say('run')}
              </Button>
            )}
          </>
        ) : (
          <Button variant="primary" icon={<WandSparkles {...ICON_SMALL} />} data-testid="proposal-build" onClick={() => void buildMade()}>
            {say('build')}
          </Button>
        )}
      </div>
      <details>
        <summary>{say('parts')}</summary>
        <ul className="nl-proposal__parts" data-testid="proposal-parts">
          {parts.map((part) => (
            <li key={part.id}>
              <b>{part.count}×</b> {part.name}
            </li>
          ))}
        </ul>
      </details>
      {code && (
        <details>
          <summary>{say('code')}</summary>
          <pre className="nl-code nl-proposal__code" data-testid="proposal-code">
            {code.split('\n').map((line, index) => (
              <div key={index}>{line === '' ? '\u200b' : highlightLine(line).tokens.map((token, at) => (token.kind === 'plain' ? token.text : <span key={at} data-token={token.kind}>{token.text}</span>))}</div>
            ))}
          </pre>
        </details>
      )}
      <p className="nl-task__note">{say(made.offline ? 'offline' : 'model')}</p>
    </section>
  );
}
