import { LoaderCircle, MessageCircleQuestionMark, Sparkles, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isPython } from '@notreda/simulation';
import { explainLines, LEVELS, overview, type ExplainContext, type Level } from '../../../integration/assistant/explain';
import { explainPrompt } from '../../../integration/assistant/model';
import { readSimulationSettings } from '../../../integration/simulation/settings';
import { boardsOf, wiringOf } from '../../../integration/simulation/workbench/boards';
import { definitionOf } from '../../../integration/simulation/workbench/environment';
import { commentStates, highlightLine } from '../../../integration/simulation/workbench/highlight';
import { useSession, useStore, useT } from '../../app/hooks';
import { libraryStore } from '../../app/stores';
import { Button, Select } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { askModel, assistantStore, loadModel, modelReady, stopModel } from './assistantLive';
import { ModelSettings, problemText } from './ModelSettings';
import '../../../integration/simulation/workbench/code.css';

const TEXT = {
  title: ['Kod açıklayıcı', 'Code explainer'],
  note: ['Satırlar biçimlerinden tanınır ve bağlı parçalarla adlandırılır; internet gerekmez.', 'Lines are recognised by their form and named with the parts that are wired; no internet needed.'],
  none: ['Bu devrede kodu olan bir kart yok. Kod panelinde bir program yazın ya da örneklerden birini seçin.', 'No board of this circuit has a program. Write one in the code panel or choose an example.'],
  board: ['Kart', 'Board'],
  level: ['Anlatım', 'Level'],
  simple: ['Basit', 'Simple'],
  normal: ['Normal', 'Normal'],
  deep: ['Ayrıntılı', 'In depth'],
  pick: ['Bir satıra tıklayın; Shift ile birkaç satır seçin.', 'Click a line; hold Shift to choose several.'],
  all: ['Hepsini göster', 'Show all'],
  ask: ['Seçimi dil modeline sor', 'Ask the language model about it'],
  askAll: ['Dil modeline sor', 'Ask the language model'],
  stop: ['Durdur', 'Stop'],
  thinking: ['Model okuyor…', 'The model is reading…'],
  answer: ['Dil modelinin yanıtı', 'Answer of the language model'],
} as const;

export function ExplainCard() {
  const { language } = useT();
  const say = useTexts(TEXT);
  const lingo = language === 'en' ? 'en' : 'tr';
  const project = useSession((state) => state.document);
  const definitions = useStore(libraryStore, (state) => state.byId);
  const { level, lines: chosen, model } = useStore(assistantStore, (state) => state);
  const [answer, setAnswer] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => void loadModel(), []);

  const programs = useMemo(() => {
    if (!project) return [];
    const { sketches } = readSimulationSettings(project);
    return boardsOf(project).flatMap((board) => (sketches[board.id]?.source.trim() ? [{ board, source: sketches[board.id]?.source as string }] : []));
  }, [project, definitions]);
  const program = programs.find((entry) => entry.board.id === chosen?.board) ?? programs[0];
  const range = chosen && program && chosen.board === program.board.id ? chosen : null;

  const context = useMemo<ExplainContext>(() => {
    const names = new Map<string, string>();
    if (project && program) {
      const wiring = wiringOf(project, program.board.id);
      for (const pin of program.board.info.pins) {
        const parts = (wiring.pins.get(pin.id)?.parts ?? []).map(({ component }) => `${component.reference} ${(definitionOf(component)?.name[lingo] ?? '').replace(/\s*\(.*$/, '')}`.trim());
        if (parts.length > 0) for (const name of [pin.id, pin.code]) names.set(name.toUpperCase(), [...new Set(parts)].join(', '));
      }
    }
    return { language: lingo, partsAt: (pin) => names.get(pin.toUpperCase()) ?? names.get(`D${pin}`) ?? names.get(pin.replace(/^GP/i, '').toUpperCase()) ?? '' };
  }, [project, program, lingo, definitions]);

  const lines = useMemo(() => program?.source.replace(/\n$/, '').split('\n') ?? [], [program]);
  const said = useMemo(() => new Map(program ? explainLines(program.source, 1, lines.length, level, context).map((entry) => [entry.line, entry.text]) : []), [program, lines, level, context]);
  const python = program ? isPython(program.source) : false;
  const comments = useMemo(() => commentStates(lines, python), [lines, python]);

  useEffect(() => setAnswer(null), [program, range, level]);
  useEffect(() => {
    if (range) list.current?.querySelector(`[data-line="${range.from}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [range]);

  if (!program) {
    return (
      <BenchCard id="explain" icon={<MessageCircleQuestionMark size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')}>
        <p data-testid="explain-none">{say('none')}</p>
      </BenchCard>
    );
  }

  const pick = (line: number, extend: boolean): void => {
    const next = extend && range ? { from: Math.min(range.from, line), to: Math.max(range.to, line) } : { from: line, to: line };
    assistantStore.setState({ lines: { board: program.board.id, ...next } });
  };
  const ask = async (): Promise<void> => {
    setBusy(true);
    setAnswer(null);
    const wired = program.board.info.pins.flatMap((pin) => (context.partsAt(pin.code) ? [`${pin.code}: ${context.partsAt(pin.code)}`] : []));
    const question = [`Board: ${program.board.name}.`, wired.length > 0 ? `Wired to its pins: ${wired.join('; ')}.` : '', '-----', program.source.slice(0, 40_000), '-----', range ? `Explain the lines ${range.from} to ${range.to}:\n${lines.slice(range.from - 1, range.to).join('\n')}` : 'Explain the whole program: what it does and how.'].filter((part) => part !== '').join('\n');
    try {
      setAnswer((await askModel({ system: explainPrompt(lingo, level), text: question })).trim());
    } catch (error) {
      setAnswer(problemText(error, lingo === 'en'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <BenchCard id="explain" icon={<MessageCircleQuestionMark size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')} wide>
      <div className="nl-explain" data-testid="explain" data-level={level} data-from={range?.from ?? ''} data-to={range?.to ?? ''}>
        {programs.length > 1 && <Select value={program.board.id} ariaLabel={say('board')} testId="explain-board" options={programs.map(({ board }) => ({ value: board.id, label: `${board.reference} · ${board.name}` }))} onChange={(board) => assistantStore.setState({ lines: { board, from: 1, to: 1 } })} />}
        <div className="nl-segmented" role="group" aria-label={say('level')}>
          {LEVELS.map((entry: Level) => (
            <button key={entry} type="button" className={entry === level ? 'is-active' : ''} aria-pressed={entry === level} data-testid={`explain-${entry}`} onClick={() => assistantStore.setState({ level: entry })}>
              {say(entry)}
            </button>
          ))}
        </div>
        <p data-testid="explain-overview">{overview(program.source, context)}</p>
        <div className="nl-explain__pick">
          <small>{say('pick')}</small>
          {range && (
            <button type="button" className="nl-link" data-testid="explain-all" onClick={() => assistantStore.setState({ lines: null })}>
              {say('all')}
            </button>
          )}
        </div>
        <ol ref={list} className="nl-explain__lines">
          {lines.map((line, index) => {
            const number = index + 1;
            const inside = range !== null && number >= range.from && number <= range.to;
            const told = range === null || inside ? said.get(number) : undefined;
            return (
              <li key={number} data-line={number} data-chosen={inside}>
                <button type="button" data-testid={`explain-line-${number}`} onClick={(event) => pick(number, event.shiftKey)}>
                  <i>{number}</i>
                  <span className="nl-code">
                    <code>{line === '' ? '\u200b' : highlightLine(line, comments[index] ?? false, python).tokens.map((token, at) => (token.kind === 'plain' ? token.text : <span key={at} data-token={token.kind}>{token.text}</span>))}</code>
                  </span>
                </button>
                {told && <p>{told}</p>}
              </li>
            );
          })}
        </ol>
        {modelReady(model) && (
          <div className="nl-card__actions">
            {busy ? (
              <Button variant="secondary" icon={<Square {...ICON_SMALL} />} onClick={stopModel}>
                {say('stop')}
              </Button>
            ) : (
              <Button variant="secondary" icon={<Sparkles {...ICON_SMALL} />} data-testid="explain-ask" onClick={() => void ask()}>
                {say(range ? 'ask' : 'askAll')}
              </Button>
            )}
          </div>
        )}
        {busy && (
          <p className="nl-describe__busy" role="status">
            <LoaderCircle {...ICON_SMALL} />
            {say('thinking')}
          </p>
        )}
        {answer !== null && (
          <section className="nl-task__hint nl-explain__answer" data-testid="explain-answer">
            <strong>{say('answer')}</strong>
            <p>{answer}</p>
          </section>
        )}
        <ModelSettings />
      </div>
    </BenchCard>
  );
}
