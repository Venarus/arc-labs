import { BatteryMedium } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatEngineering } from '@notreda/simulation';
import { alternatives, cellsOf, DISCHARGE_STEPS, dischargedState, lifeOf, type BatteryLife } from '../../../integration/simulation/batteryLife';
import type { HeadlessRun } from '../../../integration/simulation/headless';
import { boardsOf } from '../../../integration/simulation/workbench/boards';
import { Plot } from '../../../integration/simulation/workbench/Plot';
import { useSession, useT } from '../../app/hooks';
import { resolveDefinition } from '../../app/services';
import { BenchCard } from '../BenchCard';
import { computeHidden } from '../headlessEngine';
import { useTexts } from '../texts';

const TEXT = {
  title: ['Pil ömrü', 'Battery life'],
  computing: ['Hesaplanıyor…', 'Computing…'],
  none: ['Devrede pil yok. Kütüphaneden bir pil ekleyin.', 'The circuit has no battery. Add one from the library.'],
  failed: ['Devre hesaplanamadı. Önce “Devremde ne yanlış?” ile bakın.', 'The circuit cannot be computed. Look at it with “What is wrong with my circuit?” first.'],
  lasts: ['{battery} yaklaşık {time} dayanır', '{battery} lasts about {time}'],
  shelf: ['Devre pilden neredeyse akım çekmiyor: pil beklerken de birkaç yılda biter', 'The circuit draws next to nothing: the battery ages in a few years anyway'],
  detail: ['Pilden {current} akım çekiliyor; kapasitesi {capacity} mAh.', 'It delivers {current}; its capacity is {capacity} mAh.'],
  present: ['Düğmelerin ve ayarların şimdiki konumuyla.', 'With switches and knobs as they are now.'],
  users: ['En çok harcayanlar', 'What uses the most'],
  other: ['Başka pillerle', 'With other batteries'],
  hour: ['sa', 'h'],
  day: ['g', 'd'],
  minutes: ['{value} dakika', '{value} minutes'],
  hours: ['{value} saat', '{value} hours'],
  days: ['{value} gün', '{value} days'],
  months: ['{value} ay', '{value} months'],
  years: ['{value} yıl', '{value} years'],
  note: ['Tahmindir: oda sıcaklığı ve sürekli çalışma varsayılır. Gerçek pilde ±%30 sapma olağandır.', 'An estimate at room temperature and continuous use. ±30% is usual with real batteries.'],
} as const;

export function BatteryCard() {
  const { language, locale } = useT();
  const say = useTexts(TEXT);
  const project = useSession((state) => state.document);
  const [life, setLife] = useState<BatteryLife | null>(null);
  const [state, setState] = useState<'computing' | 'ready' | 'none' | 'failed'>('computing');

  useEffect(() => {
    if (!project) return;
    let current = true;
    const cells = cellsOf(project, resolveDefinition);
    if (cells.length === 0) {
      setState('none');
      return;
    }
    setState('computing');
    // A program changes what the circuit draws: its mean over a second counts, not one moment.
    const after = boardsOf(project).length > 0 ? 1 : undefined;
    void (async () => {
      try {
        const runs: { used: number; run: HeadlessRun }[] = [];
        for (const used of DISCHARGE_STEPS) {
          runs.push({ used, run: await computeHidden(project, { state: dischargedState(cells, used), ...(after === undefined ? {} : { after, timeStep: 1e-3 }) }) });
          if (!current) return;
        }
        if (runs.some(({ run }) => run.result.status !== 'completed')) throw new Error('not computed');
        setLife(lifeOf(cells, runs));
        setState('ready');
      } catch {
        if (current) setState('failed');
      }
    })();
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a moved part changes nothing here
  }, [project?.components, project?.nets, project?.extensions]);

  const number = (value: number, digits = 2): string => value.toLocaleString(locale, { maximumSignificantDigits: digits });
  const duration = (hours: number): string => {
    if (hours < 2) return say('minutes', { value: number(hours * 60) });
    if (hours < 72) return say('hours', { value: number(hours) });
    if (hours < 24 * 60) return say('days', { value: number(hours / 24) });
    if (hours < 24 * 730) return say('months', { value: number(hours / 24 / 30.4) });
    return say('years', { value: number(hours / 24 / 365) });
  };
  const cell = project && life ? cellsOf(project, resolveDefinition).find((entry) => entry.component.reference === life.reference) : undefined;
  const unit = life && life.hours > 72 ? { factor: 1 / 24, key: 'days' as const } : { factor: 1, key: 'hours' as const };
  return (
    <BenchCard id="battery" icon={<BatteryMedium size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')}>
      <div data-testid="battery-life" data-state={state} data-hours={state === 'ready' ? (life?.hours ?? '') : ''} data-battery={life?.reference ?? ''}>
        {state === 'none' || state === 'failed' ? (
          <p className="nl-task__note">{say(state)}</p>
        ) : !life ? (
          <p>{say('computing')}</p>
        ) : (
          <>
            <p className="nl-battery__answer">{life.shelf ? say('shelf') : say('lasts', { battery: life.reference, time: duration(life.hours) })}</p>
            <p>
              {say('detail', { current: formatEngineering(life.current, 'A', { locale: language, digits: 3 }), capacity: number(life.capacity * 1000, 4) })} {say('present')}
            </p>
            {life.course.length > 0 && (
              <div className="nl-battery__course">
                <Plot series={[{ id: 'v', label: life.reference, color: '#c79a6b', x: life.course.map((point) => point.hours * unit.factor), y: life.course.map((point) => point.voltage) }]} formatX={(value) => `${number(value)} ${say(unit.key === 'days' ? 'day' : 'hour')}`} formatY={(value) => `${number(value, 3)} V`} testId="battery-course" />
              </div>
            )}
            {life.consumers.length > 0 && (
              <>
                <h4>{say('users')}</h4>
                <ul className="nl-battery__list">
                  {life.consumers.map((consumer) => (
                    <li key={consumer.reference}>
                      <span>{consumer.reference}</span>
                      <b>{formatEngineering(consumer.power, 'W', { locale: language, digits: 3 })}</b>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!life.shelf && cell && alternatives(cell.voltage).length > 0 && (
              <>
                <h4>{say('other')}</h4>
                <ul className="nl-battery__list">
                  {alternatives(cell.voltage).map((option) => (
                    <li key={option.name[0]}>
                      <span>{option.name[language === 'en' ? 1 : 0]}</span>
                      <b>≈ {duration((life.hours * option.capacity) / life.capacity)}</b>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </BenchCard>
  );
}
