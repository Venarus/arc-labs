import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, Circle, GraduationCap, List, Play, RotateCcw, Star } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { CircuitEntry, CircuitLibraryIndex } from '@notreda/core/src/core/library/circuitLibrary';
import { circuitText } from '../../../integration/circuitTexts';
import { actions } from '../../app/actions';
import { useSession, useStore, useT } from '../../app/hooks';
import { loadCircuitLibrary, setSelection } from '../../app/services';
import { catalogStore, settingsStore, simulationStore } from '../../app/stores';
import { Button, IconButton } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { answerFits, lessonOrder, lessonStars, tasksOf, wasTried, type LessonTask, type LogicTask, type MeasureTask } from './lessons';
import { learnStore, openLesson, recordStars } from './learnStore';

const TEXT = {
  title: ['Dersler', 'Lessons'],
  resume: ['Kaldığın yerden sürdür', 'Go on where you left off'],
  begin: ['İlk dersi aç', 'Open the first lesson'],
  progress: ['{done} / {total} ders', '{done} of {total} lessons'],
  loading: ['Dersler yükleniyor…', 'Loading the lessons…'],
  position: ['Ders {at} / {total}', 'Lesson {at} of {total}'],
  all: ['Bütün dersler', 'All lessons'],
  previous: ['Önceki', 'Previous'],
  next: ['Sonraki ders', 'Next lesson'],
  again: ['Baştan başlat', 'Start again'],
  more: ['Açıklamanın devamı', 'More explanation'],
  less: ['Kısa göster', 'Show less'],
  run: ['Devreyi çalıştır', 'Run the circuit'],
  runButton: ['Çalıştır', 'Run'],
  measure: ['Ölç: {label}', 'Measure: {label}'],
  measureHint: ['Parçaya tıklayın: akımı ve gerilimi kartında yazar. Cevabınızı {unit} olarak yazın.', 'Click a part: its card shows current and voltage. Write your answer in {unit}.'],
  answer: ['Cevap', 'Answer'],
  check: ['Kontrol et', 'Check'],
  right: ['Doğru: {value}', 'Right: {value}'],
  wrong: ['Yaklaşmadı. Doğru parçaya mı baktınız?', 'Not close. Did you look at the right part?'],
  logic: ['{label}: yüksek mi, düşük mü?', '{label}: high or low?'],
  high: ['Yüksek (1)', 'High (1)'],
  low: ['Düşük (0)', 'Low (0)'],
  tryIt: ['Şimdi şunu dene', 'Now try this'],
  tried: ['Yaptım', 'Done'],
  watched: ['Değişikliği görünce kendiliğinden işaretlenir', 'It is ticked by itself when the change is made'],
  finished: ['Ders tamam', 'Lesson complete'],
} as const;

const STARS = [1, 2, 3] as const;

export function Stars({ count }: { count: number }) {
  return (
    <span className="nl-stars" role="img" aria-label={`${count} / 3`}>
      {STARS.map((star) => (
        <Star key={star} size={13} strokeWidth={1.6} data-on={star <= count || undefined} />
      ))}
    </span>
  );
}

function LessonList({ index, order }: { index: CircuitLibraryIndex; order: readonly CircuitEntry[] }) {
  const { language } = useT();
  const say = useTexts(TEXT);
  const learning = useStore(settingsStore, (state) => state.settings.learning);
  const [open, setOpen] = useState<string | null>(() => order.find((circuit) => circuit.id === learning.lastLesson)?.category ?? index.categories[0]?.id ?? null);
  const done = order.filter((circuit) => (learning.lessons[circuit.id] ?? 0) > 0).length;
  const last = order.findIndex((circuit) => circuit.id === learning.lastLesson);
  // A lesson that is finished leads to the next one.
  const target = last < 0 ? 0 : (learning.lessons[order[last]?.id ?? ''] ?? 0) >= 3 ? Math.min(order.length - 1, last + 1) : last;
  return (
    <div className="nl-lessons" data-testid="lesson-list">
      <div className="nl-lessons__resume">
        <Button variant="primary" icon={<Play {...ICON_SMALL} fill="currentColor" />} data-testid="lesson-resume" onClick={() => void openLesson(order[target]?.id ?? '')}>
          {say(last < 0 ? 'begin' : 'resume')}
        </Button>
        <span>
          {say('progress', { done, total: order.length })}
          <progress max={order.length} value={done} />
        </span>
      </div>
      {index.categories.map((category) => {
        const circuits = order.filter((circuit) => circuit.category === category.id);
        const finished = circuits.filter((circuit) => (learning.lessons[circuit.id] ?? 0) > 0).length;
        return (
          <section key={category.id}>
            <button type="button" aria-expanded={open === category.id} data-testid={`lesson-unit-${category.id}`} onClick={() => setOpen(open === category.id ? null : category.id)}>
              {open === category.id ? <ChevronDown {...ICON_SMALL} /> : <ChevronRight {...ICON_SMALL} />}
              {circuitText.category(category, language)}
              <small>
                {finished}/{circuits.length}
              </small>
            </button>
            {open === category.id && (
              <ol>
                {circuits.map((circuit) => (
                  <li key={circuit.id}>
                    <button type="button" data-testid={`lesson-${circuit.id}`} onClick={() => void openLesson(circuit.id)}>
                      <span>{circuitText.title(circuit, language)}</span>
                      <Stars count={learning.lessons[circuit.id] ?? 0} />
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </section>
        );
      })}
    </div>
  );
}

function MeasureRow({ task, done, onDone }: { task: MeasureTask; done: boolean; onDone(): void }) {
  const say = useTexts(TEXT);
  const { locale } = useT();
  const [input, setInput] = useState('');
  const [wrong, setWrong] = useState(false);
  if (done) return <p className="nl-task__note">{say('right', { value: `${(task.expected / task.factor).toLocaleString(locale, { maximumSignificantDigits: 4 })} ${task.unit}` })}</p>;
  return (
    <form
      className="nl-task__answer"
      onSubmit={(event) => {
        event.preventDefault();
        if (answerFits(input, task)) onDone();
        else setWrong(true);
      }}
    >
      <p className="nl-task__note">{say('measureHint', { unit: task.unit })}</p>
      <span>
        <input
          className="nl-input"
          inputMode="decimal"
          value={input}
          aria-label={say('answer')}
          aria-invalid={wrong}
          placeholder={say('answer')}
          data-testid="lesson-answer"
          onChange={(event) => {
            setInput(event.currentTarget.value);
            setWrong(false);
          }}
        />
        {task.unit}
        <Button type="submit" variant="secondary" disabled={input.trim() === ''} data-testid="lesson-check">
          {say('check')}
        </Button>
      </span>
      {wrong && (
        <p className="nl-task__wrong" role="alert" data-testid="lesson-wrong">
          {say('wrong')}
        </p>
      )}
    </form>
  );
}

function LogicRow({ task, onDone }: { task: LogicTask; onDone(): void }) {
  const say = useTexts(TEXT);
  const [wrong, setWrong] = useState(false);
  return (
    <div className="nl-task__answer">
      <span>
        {([1, 0] as const).map((level) => (
          <Button key={level} variant="secondary" data-testid={`lesson-level-${level}`} onClick={() => (level === task.expected ? onDone() : setWrong(true))}>
            {say(level === 1 ? 'high' : 'low')}
          </Button>
        ))}
      </span>
      {wrong && (
        <p className="nl-task__wrong" role="alert">
          {say('wrong')}
        </p>
      )}
    </div>
  );
}

function Lesson({ circuit, order, onList }: { circuit: CircuitEntry; order: readonly CircuitEntry[]; onList(): void }) {
  const { language } = useT();
  const say = useTexts(TEXT);
  const tasks = useMemo(() => tasksOf(circuit), [circuit]);
  const { start, done } = useStore(learnStore, (state) => state);
  const project = useSession((state) => state.document);
  const ran = useStore(simulationStore, (state) => !state.outdated && state.results.some((result) => result.status === 'completed'));
  const [long, setLong] = useState(false);
  const at = order.findIndex((entry) => entry.id === circuit.id);

  const finish = (position: number): void => {
    const state = learnStore.getState();
    if (state.done.includes(position)) return;
    const next = [...state.done, position];
    learnStore.setState({ done: next });
    recordStars('lessons', circuit.id, lessonStars(next.length, tasks.length));
  };
  // What the application can see by itself needs no button: the circuit ran, the named part was changed.
  useEffect(() => {
    if (!start || !project || !ran) return;
    tasks.forEach((task, position) => {
      if (task.kind === 'run' || (task.kind === 'try' && task.references.length > 0 && wasTried(task, start, project))) finish(position);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `finish` reads the store
  }, [start, project, ran, tasks]);

  const explanation = circuitText.explanation(circuit, language);
  const titleOf = (task: LessonTask): string => {
    if (task.kind === 'run') return say('run');
    if (task.kind === 'try') return circuitText.sentence(task.text, language);
    const label = `${circuitText.label(task.label, language)}${task.when ? ` (${circuitText.label(task.when, language)})` : ''}`;
    return say(task.kind === 'measure' ? 'measure' : 'logic', { label });
  };
  const complete = done.length >= tasks.length;
  return (
    <div className="nl-lesson" data-testid="lesson" data-circuit={circuit.id} data-done={done.length} data-tasks={tasks.length}>
      <div className="nl-lesson__where">
        <button type="button" className="nl-link" data-testid="lesson-all" onClick={onList}>
          <List {...ICON_SMALL} />
          {say('all')}
        </button>
        <span>{say('position', { at: at + 1, total: order.length })}</span>
      </div>
      <h3>{circuitText.title(circuit, language)}</h3>
      {(long ? explanation : [circuitText.summary(circuit, language)]).map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      <button type="button" className="nl-link" aria-expanded={long} onClick={() => setLong(!long)}>
        {say(long ? 'less' : 'more')}
      </button>
      <ol className="nl-tasks">
        {tasks.map((task, position) => {
          const finished = done.includes(position);
          return (
            <li key={position} data-done={finished || undefined} data-kind={task.kind} data-testid={`lesson-task-${position}`}>
              {finished ? <Check size={17} strokeWidth={2} /> : <Circle size={17} strokeWidth={1.4} />}
              <div>
                {task.kind === 'try' && <small>{say('tryIt')}</small>}
                <strong>{titleOf(task)}</strong>
                {task.kind === 'run' && !finished && (
                  <Button variant="primary" icon={<Play {...ICON_SMALL} fill="currentColor" />} data-testid="lesson-run" onClick={actions.startSimulation}>
                    {say('runButton')}
                  </Button>
                )}
                {task.kind === 'measure' && <MeasureRow task={task} done={finished} onDone={() => finish(position)} />}
                {task.kind === 'logic' && !finished && <LogicRow task={task} onDone={() => finish(position)} />}
                {task.kind === 'try' && !finished && (
                  <span className="nl-task__answer">
                    {task.references.length > 0 ? (
                      <button
                        type="button"
                        className="nl-task__note nl-link"
                        onClick={() => {
                          const part = project?.components.find((component) => component.reference === task.references[0]);
                          if (part) setSelection({ kind: 'component', id: part.id });
                        }}
                      >
                        {say('watched')}
                      </button>
                    ) : (
                      <Button variant="secondary" data-testid={`lesson-tried-${position}`} onClick={() => finish(position)}>
                        {say('tried')}
                      </Button>
                    )}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="nl-lesson__foot">
        <IconButton label={say('previous')} icon={<ArrowLeft {...ICON_SMALL} />} disabled={at <= 0} data-testid="lesson-previous" onClick={() => void openLesson(order[at - 1]?.id ?? '')} />
        <IconButton label={say('again')} icon={<RotateCcw {...ICON_SMALL} />} data-testid="lesson-again" onClick={() => void openLesson(circuit.id)} />
        <span>
          {complete && say('finished')} <Stars count={lessonStars(done.length, tasks.length)} />
        </span>
        <Button variant={complete ? 'primary' : 'secondary'} disabled={at >= order.length - 1} data-testid="lesson-next" onClick={() => void openLesson(order[at + 1]?.id ?? '')}>
          {say('next')}
          <ArrowRight {...ICON_SMALL} />
        </Button>
      </div>
    </div>
  );
}

export function LessonCard() {
  const say = useTexts(TEXT);
  const index = useStore(catalogStore, (state) => state.circuits);
  const active = useStore(learnStore, (state) => (state.kind === 'lesson' ? state.id : null));
  const [listed, setListed] = useState(false);
  useEffect(() => void loadCircuitLibrary(), []);
  useEffect(() => setListed(false), [active]);
  const order = useMemo(() => (index ? lessonOrder(index) : []), [index]);
  const circuit = order.find((entry) => entry.id === active);
  return (
    <BenchCard id="lessons" icon={<GraduationCap size={18} strokeWidth={1.6} />} title={say('title')}>
      {!index ? <p>{say('loading')}</p> : circuit && !listed ? <Lesson key={circuit.id} circuit={circuit} order={order} onList={() => setListed(true)} /> : <LessonList index={index} order={order} />}
    </BenchCard>
  );
}
