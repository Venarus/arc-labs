import { ClipboardList, Download, FileUp, FolderOpen, ListPlus, Table2, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { ParameterValue } from '@notreda/shared';
import type { Goal, GoalOutcome } from '../../../integration/simulation/goals';
import { saveTextFile } from '../../../integration/simulation/workbench/environment';
import { useSession, useStore, useT } from '../../app/hooks';
import { projectController } from '../../app/projectController';
import { resolveDefinition, session } from '../../app/services';
import { Button, IconButton } from '../../ui/controls';
import { FileButton } from '../../ui/FileButton';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { GoalList } from '../GoalList';
import { checkProject, computeHidden } from '../headlessEngine';
import { useTexts } from '../texts';
import { gradesCsv, HANDED_IN_FORMAT, HOMEWORK_FORMAT, pointsOf, readHandedIn, readHomework, suggestGoals, type HandedIn, type Homework } from './homework';
import { beginLearning, learnStore } from './learnStore';

const TEXT = {
  title: ['Ödev', 'Homework'],
  student: ['Ödev yap', 'Do homework'],
  teacher: ['Ödev hazırla', 'Set homework'],
  grade: ['Değerlendir', 'Grade'],
  open: ['Ödev dosyası aç', 'Open a homework file'],
  openText: ['Öğretmeninizin verdiği .arcodev dosyasını açın. Devreyi kurun, kontrol edin, sonra teslim dosyasını kaydedip öğretmeninize gönderin.', 'Open the .arcodev file from your teacher. Build the circuit, check it, then save the file to hand in and send it back.'],
  bad: ['Bu dosya okunamadı: {name}', 'This file cannot be read: {name}'],
  check: ['Kontrol et', 'Check'],
  checking: ['Deneniyor…', 'Trying…'],
  points: ['{points} puan', '{points} points'],
  name: ['Adınız', 'Your name'],
  handIn: ['Teslim dosyasını kaydet', 'Save the file to hand in'],
  saved: ['Kaydedildi: {path}', 'Saved: {path}'],
  failed: ['Kaydedilemedi: {reason}', 'Not saved: {reason}'],
  how: ['1. Bitmiş devreyi kurun ve hedefleri ondan çıkarın. 2. Öğrencinin tamamlayacağı parçaları silin. 3. Ödevi kaydedin.', '1. Build the finished circuit and take the goals from it. 2. Delete what the learners shall add. 3. Save the homework.'],
  homeworkTitle: ['Ödevin adı', 'Title'],
  instructions: ['Açıklama', 'Instructions'],
  take: ['Bu devreden hedef çıkar', 'Take goals from this circuit'],
  takeHint: ['Düğme ve ayarların şimdiki konumu hedefe yazılır; başka bir konum için değiştirip yeniden basın.', 'The present position of switches and knobs belongs to the goals; change it and press again for another one.'],
  goals: ['Hedefler', 'Goals'],
  noGoals: ['Henüz hedef yok.', 'No goals yet.'],
  remove: ['Hedefi kaldır', 'Remove the goal'],
  save: ['Ödevi kaydet', 'Save the homework'],
  collect: ['Teslim dosyalarını aç', 'Open the files handed in'],
  collectText: ['Öğrencilerin .arcteslim dosyalarını birlikte seçin. Puan her devre yeniden çalıştırılarak hesaplanır.', 'Select the .arcteslim files of the class together. Every circuit is run again to find the points.'],
  look: ['Devreyi aç', 'Open the circuit'],
  csv: ['Tabloyu kaydet (CSV)', 'Save the table (CSV)'],
  learner: ['Öğrenci', 'Learner'],
  met: ['Tutan', 'Met'],
  of: ['Toplam', 'Of'],
  score: ['Puan', 'Points'],
  when: ['Teslim', 'Handed in'],
  anonymous: ['Adsız', 'No name'],
  yes: ['✓', '✓'],
  no: ['✗', '✗'],
} as const;

type Tab = 'student' | 'teacher' | 'grade';

interface Graded {
  work: HandedIn;
  outcomes: GoalOutcome[] | null;
}

/** Kept while the application runs: a teacher changes to the bench and back while preparing. */
const homeworkStore = createStore<{ tab: Tab; homework: Homework | null; title: string; instructions: string; goals: readonly Goal[]; graded: readonly Graded[] }>({
  tab: 'student',
  homework: null,
  title: '',
  instructions: '',
  goals: [],
  graded: [],
});

type Note = { text: string; tone: 'info' | 'error' } | null;

function Student() {
  const say = useTexts(TEXT);
  const homework = useStore(homeworkStore, (state) => state.homework);
  const active = useStore(learnStore, (state) => state.kind === 'homework');
  const project = useSession((state) => state.document);
  const [outcomes, setOutcomes] = useState<GoalOutcome[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState<Note>(null);
  useEffect(() => setOutcomes(null), [project?.components, project?.nets, project?.extensions]);

  const open = async (files: { name: string; text: string }[]): Promise<void> => {
    const found = readHomework(files[0]?.text ?? '');
    if (!found) {
      setNote({ text: say('bad', { name: files[0]?.name ?? '' }), tone: 'error' });
      return;
    }
    if (!(await projectController.openDocument(found.project))) return;
    homeworkStore.setState({ homework: found });
    beginLearning('homework', found.id);
    setNote(null);
  };
  const picker = (
    <FileButton icon={<FolderOpen {...ICON_SMALL} />} accept=".arcodev,.json" testId="homework-open" primary={!homework || !active} onText={(files) => void open(files)}>
      {say('open')}
    </FileButton>
  );
  if (!homework || !active || !project) {
    return (
      <>
        <p>{say('openText')}</p>
        {note && <p className="nl-task__wrong">{note.text}</p>}
        <div className="nl-card__actions">{picker}</div>
      </>
    );
  }
  const met = outcomes?.filter((outcome) => outcome.met).length ?? 0;
  return (
    <div className="nl-lesson" data-testid="homework" data-points={outcomes ? pointsOf(met, homework.goals.length) : ''}>
      <h3>{homework.title}</h3>
      {homework.instructions.split(/\n+/).map((line, index) => (
        <p key={index}>{line}</p>
      ))}
      <GoalList goals={homework.goals} outcomes={outcomes} />
      {outcomes && (
        <p className="nl-lesson__solved">
          <strong>{say('points', { points: pointsOf(met, homework.goals.length) })}</strong>
        </p>
      )}
      <div className="nl-card__actions">
        <Button
          variant="primary"
          disabled={busy}
          data-testid="homework-check"
          onClick={() => {
            setBusy(true);
            void checkProject(project, homework.goals)
              .then(setOutcomes)
              .finally(() => setBusy(false));
          }}
        >
          {say(busy ? 'checking' : 'check')}
        </Button>
      </div>
      <form
        className="nl-homework__handin"
        onSubmit={(event) => {
          event.preventDefault();
          const file: HandedIn = { format: HANDED_IN_FORMAT, version: 1, homeworkId: homework.id, title: homework.title, student: name.trim(), handedInAt: new Date().toISOString(), goals: homework.goals, project };
          void saveTextFile(`${homework.title} ${name}`, 'arcteslim', say('handIn'), JSON.stringify(file)).then((outcome) => outcome && setNote(outcome.ok ? { text: say('saved', { path: outcome.path }), tone: 'info' } : { text: say('failed', { reason: outcome.message }), tone: 'error' }));
        }}
      >
        <input className="nl-input" value={name} aria-label={say('name')} placeholder={say('name')} data-testid="homework-name" onChange={(event) => setName(event.currentTarget.value)} />
        <Button type="submit" icon={<Download {...ICON_SMALL} />} disabled={name.trim() === ''} data-testid="homework-hand-in">
          {say('handIn')}
        </Button>
      </form>
      {note && <p className={note.tone === 'error' ? 'nl-task__wrong' : 'nl-task__note'}>{note.text}</p>}
    </div>
  );
}

/** "SW1: Basılı – hayır": the position a goal is checked in, in the words of the part. */
function describeState(reference: string, values: Readonly<Record<string, ParameterValue>>, language: 'tr' | 'en', yes: string, no: string): string {
  const component = session.getDocument()?.components.find((entry) => entry.reference === reference);
  const parameters = (component && resolveDefinition(component.definitionId)?.parameters) ?? [];
  const named = Object.entries(values).map(([id, value]) => {
    const label = parameters.find((parameter) => parameter.id === id)?.name[language] ?? id;
    return `${label.toLocaleLowerCase(language)} ${typeof value === 'boolean' ? (value ? yes : no) : value}`;
  });
  return `${reference} ${named.join(', ')}`;
}

function Teacher() {
  const { language } = useT();
  const say = useTexts(TEXT);
  const stateText = (reference: string, values: Readonly<Record<string, ParameterValue>>): string => describeState(reference, values, language, say('yes'), say('no'));
  const { title, instructions, goals } = useStore(homeworkStore, (state) => state);
  const project = useSession((state) => state.document);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  if (!project) return null;
  const take = async (): Promise<void> => {
    setBusy(true);
    try {
      const run = await computeHidden(project);
      const known = new Set(goals.map((goal) => JSON.stringify(goal)));
      homeworkStore.setState({ goals: [...goals, ...suggestGoals(run, resolveDefinition).filter((goal) => !known.has(JSON.stringify(goal)))] });
      setNote(null);
    } catch (error) {
      setNote({ text: error instanceof Error ? error.message : String(error), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const save = async (): Promise<void> => {
    const document = session.getDocument();
    if (!document) return;
    const file: Homework = { format: HOMEWORK_FORMAT, version: 1, id: crypto.randomUUID(), title: title.trim(), instructions: instructions.trim(), goals: [...goals], project: { ...document, name: title.trim() } };
    const outcome = await saveTextFile(title, 'arcodev', say('save'), JSON.stringify(file));
    if (outcome) setNote(outcome.ok ? { text: say('saved', { path: outcome.path }), tone: 'info' } : { text: say('failed', { reason: outcome.message }), tone: 'error' });
  };
  return (
    <div className="nl-homework" data-testid="teacher" data-goals={goals.length}>
      <p className="nl-task__note">{say('how')}</p>
      <label>
        {say('homeworkTitle')}
        <input className="nl-input" value={title} maxLength={200} data-testid="teacher-title" onChange={(event) => homeworkStore.setState({ title: event.currentTarget.value })} />
      </label>
      <label>
        {say('instructions')}
        <textarea className="nl-input" rows={3} value={instructions} maxLength={4000} data-testid="teacher-instructions" onChange={(event) => homeworkStore.setState({ instructions: event.currentTarget.value })} />
      </label>
      <h4>{say('goals')}</h4>
      {goals.length === 0 ? (
        <p className="nl-task__note">{say('noGoals')}</p>
      ) : (
        <ul className="nl-homework__goals">
          {goals.map((goal, index) => (
            <li key={index}>
              <span>
                {goal.text[language === 'en' ? 1 : 0]}
                {goal.state && <small>{Object.entries(goal.state).map(([reference, values]) => stateText(reference, values)).join(' · ')}</small>}
              </span>
              <IconButton label={say('remove')} icon={<Trash2 {...ICON_SMALL} />} onClick={() => homeworkStore.setState({ goals: goals.filter((_, position) => position !== index) })} />
            </li>
          ))}
        </ul>
      )}
      <div className="nl-card__actions">
        <Button variant="secondary" icon={<ListPlus {...ICON_SMALL} />} disabled={busy} data-testid="teacher-take" onClick={() => void take()}>
          {say('take')}
        </Button>
        <Button variant="primary" icon={<Download {...ICON_SMALL} />} disabled={title.trim() === '' || goals.length === 0} data-testid="teacher-save" onClick={() => void save()}>
          {say('save')}
        </Button>
      </div>
      <p className="nl-task__note">{say('takeHint')}</p>
      {note && <p className={note.tone === 'error' ? 'nl-task__wrong' : 'nl-task__note'}>{note.text}</p>}
    </div>
  );
}

function Grade() {
  const { locale } = useT();
  const say = useTexts(TEXT);
  const graded = useStore(homeworkStore, (state) => state.graded);
  const [note, setNote] = useState<Note>(null);
  const collect = async (files: { name: string; text: string }[]): Promise<void> => {
    const works = files.map((file) => ({ file, work: readHandedIn(file.text) }));
    const bad = works.filter((entry) => !entry.work).map((entry) => entry.file.name);
    setNote(bad.length > 0 ? { text: say('bad', { name: bad.join(', ') }), tone: 'error' } : null);
    for (const { work } of works) {
      if (!work) continue;
      const entry: Graded = { work, outcomes: null };
      homeworkStore.setState((state) => ({ graded: [...state.graded, entry] }));
      const outcomes = await checkProject(work.project, work.goals);
      homeworkStore.setState((state) => ({ graded: state.graded.map((other) => (other.work === work ? { work, outcomes } : other)) }));
    }
  };
  const rows = graded.map(({ work, outcomes }) => ({ student: work.student || say('anonymous'), title: work.title, met: outcomes?.filter((outcome) => outcome.met).length ?? 0, total: work.goals.length, handedInAt: work.handedInAt }));
  return (
    <div className="nl-homework" data-testid="grades" data-count={graded.length}>
      <p>{say('collectText')}</p>
      {rows.length > 0 && (
        <table className="nl-table nl-homework__grades">
          <thead>
            <tr>
              <th>{say('learner')}</th>
              <th>{say('score')}</th>
              <th>{say('when')}</th>
              <th aria-hidden="true" />
            </tr>
          </thead>
          <tbody>
            {graded.map(({ work, outcomes }, index) => (
              <tr key={index} title={outcomes?.filter((outcome) => !outcome.met).map((outcome) => outcome.goal.text[locale.startsWith('en') ? 1 : 0]).join('\n')}>
                <td>{rows[index]?.student}</td>
                <td data-testid="grade-points">{outcomes ? pointsOf(rows[index]?.met ?? 0, rows[index]?.total ?? 0) : '…'}</td>
                <td>{Number.isNaN(Date.parse(work.handedInAt)) ? '—' : new Date(work.handedInAt).toLocaleDateString(locale)}</td>
                <td>
                  <IconButton label={say('look')} icon={<FolderOpen {...ICON_SMALL} />} onClick={() => void projectController.openDocument(work.project)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="nl-card__actions">
        <FileButton icon={<FileUp {...ICON_SMALL} />} accept=".arcteslim,.json" testId="grade-open" multiple primary={rows.length === 0} onText={(files) => void collect(files)}>
          {say('collect')}
        </FileButton>
        {rows.length > 0 && (
          <Button
            icon={<Table2 {...ICON_SMALL} />}
            data-testid="grade-csv"
            onClick={() =>
              // The byte order mark lets a spreadsheet see that the text is UTF-8.
              void saveTextFile(rows[0]?.title ?? say('title'), 'csv', say('csv'), `\ufeff${gradesCsv(rows, [say('learner'), say('title'), say('met'), say('of'), say('score'), say('when')])}`)
            }
          >
            {say('csv')}
          </Button>
        )}
      </div>
      {note && <p className="nl-task__wrong">{note.text}</p>}
    </div>
  );
}

const TABS: readonly Tab[] = ['student', 'teacher', 'grade'];

export function HomeworkCard() {
  const say = useTexts(TEXT);
  const tab = useStore(homeworkStore, (state) => state.tab);
  return (
    <BenchCard id="homework" icon={<ClipboardList size={18} strokeWidth={1.6} />} title={say('title')}>
      <div className="nl-segmented nl-segmented--compact nl-card__tabs" role="tablist">
        {TABS.map((entry) => (
          <button key={entry} type="button" role="tab" aria-selected={tab === entry} className={tab === entry ? 'is-active' : ''} data-testid={`homework-tab-${entry}`} onClick={() => homeworkStore.setState({ tab: entry })}>
            {say(entry)}
          </button>
        ))}
      </div>
      {tab === 'student' ? <Student /> : tab === 'teacher' ? <Teacher /> : <Grade />}
    </BenchCard>
  );
}
