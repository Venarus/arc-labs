import { ArrowLeft, Lightbulb, Puzzle as PuzzleIcon, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { GoalOutcome } from '../../../integration/simulation/goals';
import { useSession, useStore, useT } from '../../app/hooks';
import { settingsStore } from '../../app/stores';
import { Button, IconButton } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { GoalList } from '../GoalList';
import { checkProject } from '../headlessEngine';
import { useTexts } from '../texts';
import { Stars } from './LessonCard';
import { addedParts, learnStore, openPuzzle, recordStars } from './learnStore';
import { PUZZLES, starsFor, type Puzzle } from './puzzles';

const TEXT = {
  title: ['Bulmacalar', 'Puzzles'],
  intro: ['Eksik devreyi en az parçayla tamamlayın. Çalışan her çözüm sayılır.', 'Complete the circuit with as few parts as possible. Every solution that works counts.'],
  all: ['Bütün bulmacalar', 'All puzzles'],
  used: ['Eklenen parça: {count}', 'Parts added: {count}'],
  par: ['üç yıldız: {count}', 'three stars: {count}'],
  check: ['Kontrol et', 'Check'],
  checking: ['Deneniyor…', 'Trying…'],
  hint: ['İpucu', 'Hint'],
  again: ['Baştan başlat', 'Start again'],
  solved: ['Çözüldü!', 'Solved!'],
  next: ['Sonraki bulmaca', 'Next puzzle'],
  best: ['Daha az parçayla da olur mu?', 'Would fewer parts do?'],
} as const;

function PlayPuzzle({ puzzle }: { puzzle: Puzzle }) {
  const { language } = useT();
  const say = useTexts(TEXT);
  const word = (pair: readonly [string, string]): string => pair[language === 'en' ? 1 : 0];
  const project = useSession((state) => state.document);
  const start = useStore(learnStore, (state) => state.start);
  const [outcomes, setOutcomes] = useState<GoalOutcome[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState(false);
  const added = start && project ? addedParts(start, project) : 0;
  // A verdict belongs to the circuit it was given for.
  useEffect(() => setOutcomes(null), [project?.components, project?.nets]);
  if (!project || !start) return null;

  const solved = outcomes !== null && outcomes.every((outcome) => outcome.met);
  const next = PUZZLES[PUZZLES.indexOf(puzzle) + 1];
  const check = async (): Promise<void> => {
    setBusy(true);
    try {
      const found = await checkProject(project, puzzle.goals);
      setOutcomes(found);
      if (found.every((outcome) => outcome.met)) recordStars('puzzles', puzzle.id, starsFor(puzzle, added));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="nl-lesson" data-testid="puzzle" data-puzzle={puzzle.id} data-solved={solved}>
      <div className="nl-lesson__where">
        <button type="button" className="nl-link" data-testid="puzzle-all" onClick={() => learnStore.setState({ kind: null, id: null })}>
          <ArrowLeft {...ICON_SMALL} />
          {say('all')}
        </button>
        <span>{say('par', { count: puzzle.par })}</span>
      </div>
      <h3>{word(puzzle.title)}</h3>
      <p>{word(puzzle.task)}</p>
      <GoalList goals={puzzle.goals} outcomes={outcomes} />
      {hint && <p className="nl-task__hint">{word(puzzle.hint)}</p>}
      {solved && (
        <p className="nl-lesson__solved" data-testid="puzzle-solved">
          <strong>{say('solved')}</strong> <Stars count={starsFor(puzzle, added)} />
          {added > puzzle.par && <small>{say('best')}</small>}
        </p>
      )}
      <div className="nl-lesson__foot">
        <IconButton label={say('again')} icon={<RotateCcw {...ICON_SMALL} />} data-testid="puzzle-again" onClick={() => void openPuzzle(puzzle)} />
        <IconButton label={say('hint')} icon={<Lightbulb {...ICON_SMALL} />} active={hint} data-testid="puzzle-hint" onClick={() => setHint(!hint)} />
        <span data-testid="puzzle-added">{say('used', { count: added })}</span>
        {solved && next ? (
          <Button variant="primary" data-testid="puzzle-next" onClick={() => void openPuzzle(next)}>
            {say('next')}
          </Button>
        ) : (
          <Button variant="primary" disabled={busy} data-testid="puzzle-check" onClick={() => void check()}>
            {say(busy ? 'checking' : 'check')}
          </Button>
        )}
      </div>
    </div>
  );
}

export function PuzzleCard() {
  const { language } = useT();
  const say = useTexts(TEXT);
  const active = useStore(learnStore, (state) => (state.kind === 'puzzle' ? state.id : null));
  const stars = useStore(settingsStore, (state) => state.settings.learning.puzzles);
  const puzzle = PUZZLES.find((entry) => entry.id === active);
  return (
    <BenchCard id="puzzles" icon={<PuzzleIcon size={18} strokeWidth={1.6} />} title={say('title')} badge={`${PUZZLES.filter((entry) => stars[entry.id]).length}/${PUZZLES.length}`}>
      {puzzle ? (
        <PlayPuzzle key={puzzle.id} puzzle={puzzle} />
      ) : (
        <div className="nl-lessons" data-testid="puzzle-list">
          <p>{say('intro')}</p>
          <ol>
            {PUZZLES.map((entry) => (
              <li key={entry.id}>
                <button type="button" data-testid={`puzzle-${entry.id}`} onClick={() => void openPuzzle(entry)}>
                  <span>{entry.title[language === 'en' ? 1 : 0]}</span>
                  <Stars count={stars[entry.id] ?? 0} />
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </BenchCard>
  );
}
