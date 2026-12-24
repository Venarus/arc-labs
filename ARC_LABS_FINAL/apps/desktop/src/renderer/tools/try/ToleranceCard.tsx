import { Dices } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatEngineering } from '@notreda/simulation';
import type { HeadlessRun } from '../../../integration/simulation/headless';
import { drawValues, histogram, judge, randomFrom, varyingValues, watchable, type ToleranceOutcome, type Watched } from '../../../integration/simulation/tolerance';
import { boardsOf } from '../../../integration/simulation/workbench/boards';
import { useSession, useT } from '../../app/hooks';
import { resolveDefinition } from '../../app/services';
import { Button, Select } from '../../ui/controls';
import { BenchCard } from '../BenchCard';
import { computeHidden } from '../headlessEngine';
import { useTexts } from '../texts';

const TEXT = {
  title: ['Tolerans denemesi', 'Tolerance test'],
  intro: ['Hiçbir direnç tam yazdığı değerde değildir. Devre, parçaların gerçekte alabileceği rastgele değerlerle {count} kez çalıştırılır.', 'No resistor has exactly the value printed on it. The circuit is run {count} times with values its parts may really have.'],
  watch: ['İzlenen değer', 'Watched value'],
  current: ['{part} akımı', 'Current of {part}'],
  speed: ['{part} hızı', 'Speed of {part}'],
  allow: ['İzin verilen sapma', 'Allowed deviation'],
  start: ['Dene', 'Test'],
  again: ['Yeniden dene', 'Test again'],
  stop: ['Durdur', 'Stop'],
  progress: ['{done} / {count}', '{done} of {count}'],
  verdictAll: ['Güvenilir: {count} denemenin hepsi çalıştı', 'Reliable: all {count} runs worked'],
  verdictMost: ['{count} denemenin {good} tanesi çalıştı', '{good} of {count} runs worked'],
  different: ['{count} denemede bir lamba ya da motor farklı davrandı', 'In {count} runs a lamp or motor behaved differently'],
  strayed: ['{count} denemede değer izin verilenden çok saptı', 'In {count} runs the value strayed too far'],
  overloaded: ['{count} denemede bir parça sınırını aştı', 'In {count} runs a part went beyond its limit'],
  range: ['{from} ile {to} arası; çizilen devrede {nominal}', 'Between {from} and {to}; {nominal} as drawn'],
  none: ['Bu devrede değişen değer yok: direnç, kondansatör ya da LED ekleyin.', 'Nothing varies in this circuit: add a resistor, a capacitor or an LED.'],
  failed: ['Devre hesaplanamadı. Önce “Devremde ne yanlış?” ile bakın.', 'The circuit cannot be computed. Look at it with “What is wrong with my circuit?” first.'],
  note: ['Dirençler yazan toleransıyla, kondansatör ±%20, LED gerilimi ±%5, transistör kazancı ±%40 değişir.', 'Resistors vary by their tolerance, capacitors ±20%, LED voltage ±5%, transistor gain ±40%.'],
} as const;

const RUNS = 200;
const BARS = 21;

export function ToleranceCard() {
  const { language } = useT();
  const say = useTexts(TEXT);
  const project = useSession((state) => state.document);
  const [nominal, setNominal] = useState<HeadlessRun | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState('');
  const [allowed, setAllowed] = useState('0.2');
  const [done, setDone] = useState<number | null>(null);
  const [runs, setRuns] = useState<HeadlessRun[]>([]);
  const turn = useRef(0);

  const after = project && boardsOf(project).length > 0 ? 0.05 : undefined;
  // The drawn circuit is computed once, so that the values worth watching are known.
  useEffect(() => {
    turn.current += 1;
    setRuns([]);
    setDone(null);
    setFailed(false);
    if (!project) return;
    let current = true;
    void computeHidden(project, after === undefined ? {} : { after }).then(
      (run) => current && setNominal(run.result.status === 'completed' ? run : null),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a moved part changes nothing here
  }, [project?.components, project?.nets, project?.extensions, after]);
  useEffect(() => () => void (turn.current += 1), []);

  if (!project) return null;
  const varying = varyingValues(project, resolveDefinition);
  const list = nominal ? watchable(nominal) : [];
  const keyOf = (watched: Watched): string => `${watched.kind}:${watched.reference}`;
  const watched = list.find((entry) => keyOf(entry) === chosen) ?? list[0];
  const outcome: ToleranceOutcome | null = nominal && watched && runs.length > 0 ? judge(nominal, runs, watched, Number(allowed)) : null;
  const format = (value: number): string => (watched?.kind === 'speed' ? formatEngineering(value, 'rad/s', { locale: language, digits: 3 }) : formatEngineering(value, 'A', { locale: language, digits: 3 }));
  const bars = outcome && outcome.values.length > 0 ? histogram(outcome.values, BARS) : null;
  const highest = Math.max(1, ...(bars?.counts ?? []));

  const start = async (): Promise<void> => {
    turn.current += 1;
    const own = turn.current;
    const random = randomFrom(20260101);
    const found: HeadlessRun[] = [];
    setRuns([]);
    for (let index = 0; index < RUNS; index += 1) {
      setDone(index);
      try {
        found.push(await computeHidden(project, { state: drawValues(varying, random), ...(after === undefined ? {} : { after }) }));
      } catch {
        // A set of values the engine cannot solve is left out; the verdict counts the runs it has.
      }
      if (turn.current !== own) return;
      if (index % 20 === 19) setRuns([...found]);
    }
    setRuns(found);
    setDone(null);
  };

  return (
    <BenchCard id="tolerance" icon={<Dices size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')}>
      <p>{say('intro', { count: RUNS })}</p>
      {failed ? (
        <p className="nl-task__wrong">{say('failed')}</p>
      ) : varying.length === 0 || (nominal && list.length === 0) ? (
        <p className="nl-task__note">{say('none')}</p>
      ) : (
        <div className="nl-homework" data-testid="tolerance" data-runs={runs.length} data-good={outcome?.good ?? ''}>
          <label>
            {say('watch')}
            <Select value={watched ? keyOf(watched) : ''} ariaLabel={say('watch')} testId="tolerance-watch" options={list.map((entry) => ({ value: keyOf(entry), label: say(entry.kind === 'speed' ? 'speed' : 'current', { part: entry.reference }) }))} onChange={setChosen} />
          </label>
          <label>
            {say('allow')}
            <Select value={allowed} ariaLabel={say('allow')} testId="tolerance-allow" options={['0.05', '0.1', '0.2', '0.3'].map((value) => ({ value, label: language === 'en' ? `±${Number(value) * 100}%` : `±%${Number(value) * 100}` }))} onChange={setAllowed} />
          </label>
          <div className="nl-card__actions">
            {done === null ? (
              <Button variant="primary" disabled={!nominal} data-testid="tolerance-start" onClick={() => void start()}>
                {say(runs.length > 0 ? 'again' : 'start')}
              </Button>
            ) : (
              <Button
                variant="secondary"
                data-testid="tolerance-stop"
                onClick={() => {
                  turn.current += 1;
                  setDone(null);
                }}
              >
                {say('stop')} ({say('progress', { done, count: RUNS })})
              </Button>
            )}
          </div>
          {outcome && bars && (
            <div className="nl-tolerance" data-testid="tolerance-result">
              <strong data-tone={outcome.good === outcome.runs ? 'ok' : outcome.good > outcome.runs * 0.9 ? 'warn' : 'err'}>{outcome.good === outcome.runs ? say('verdictAll', { count: outcome.runs }) : say('verdictMost', { count: outcome.runs, good: outcome.good })}</strong>
              <div className="nl-histogram" aria-hidden="true">
                {bars.counts.map((count, index) => {
                  const value = bars.from + ((bars.to - bars.from) * (index + 0.5)) / BARS;
                  const near = Math.abs(value - outcome.nominal) <= Math.abs(outcome.nominal) * Number(allowed);
                  return <i key={index} data-near={near || undefined} style={{ height: `${Math.max(count > 0 ? 4 : 0, (count / highest) * 100)}%` }} />;
                })}
              </div>
              <p className="nl-task__note">{say('range', { from: format(bars.from), to: format(bars.to), nominal: format(outcome.nominal) })}</p>
              {outcome.different > 0 && <p>{say('different', { count: outcome.different })}</p>}
              {outcome.strayed > 0 && <p>{say('strayed', { count: outcome.strayed })}</p>}
              {outcome.overloaded > 0 && <p>{say('overloaded', { count: outcome.overloaded })}</p>}
            </div>
          )}
        </div>
      )}
    </BenchCard>
  );
}
