import { Check, Circle, X } from 'lucide-react';
import type { Goal, GoalOutcome } from '../../integration/simulation/goals';
import { useT } from '../app/hooks';
import { useTexts } from './texts';

const TEXT = { found: ['ölçülen {value}', 'found {value}'], missing: ['parça ya da bağlantı yok', 'no such part or connection'] } as const;

/** Goals with their state: open, met, or not met with what was found instead. */
export function GoalList({ goals, outcomes }: { goals: readonly Goal[]; outcomes: readonly GoalOutcome[] | null }) {
  const { language } = useT();
  const say = useTexts(TEXT);
  return (
    <ol className="nl-tasks" data-testid="goals" data-met={outcomes?.filter((outcome) => outcome.met).length ?? ''}>
      {goals.map((goal, index) => {
        const outcome = outcomes?.[index];
        return (
          <li key={index} data-done={outcome?.met || undefined} data-failed={(outcome && !outcome.met) || undefined}>
            {!outcome ? <Circle size={17} strokeWidth={1.4} /> : outcome.met ? <Check size={17} strokeWidth={2} /> : <X size={17} strokeWidth={2} />}
            <div>
              <strong>{goal.text[language === 'en' ? 1 : 0]}</strong>
              {outcome && !outcome.met && <p className="nl-task__note">{outcome.found === null ? say('missing') : outcome.found === '' ? '' : say('found', { value: outcome.found })}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
