import { ArrowLeftRight, Bot, Play, RotateCcw, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { assembleCircuit } from '../../../integration/build/assemble';
import { robotPlan, TRACK_FOR, type RobotKind } from '../../../integration/robot/robotCircuits';
import { TRACKS, trackById } from '../../../integration/robot/track';
import { actions } from '../../app/actions';
import { useSession, useStore, useT } from '../../app/hooks';
import { projectController } from '../../app/projectController';
import { resolveDefinition } from '../../app/services';
import { appInfoStore, simulationStore } from '../../app/stores';
import { Button, Select } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { joinTrack, resetCar, robotStore, setRobot } from './robotLive';
import { RobotScene, type RobotView } from './RobotScene';

const TEXT = {
  title: ['Robot pisti', 'Robot track'],
  need: ['Pistte iki DC motorlu bir araç gider: motorların hızı devrenizden gelir, çizgi ve mesafe algılayıcıları pistte gördüğünü devreye bildirir.', 'A car with two DC motors drives here: the speed of the motors comes from your circuit, and its line and distance sensors tell the circuit what they see on the track.'],
  build: ['Bu devrede iki motor yok. Hazır bir robotla başlayın:', 'This circuit has no two motors. Begin with a ready robot:'],
  line: ['Çizgi izleyen robot', 'Line follower'],
  avoid: ['Engelden kaçan robot', 'Obstacle avoider'],
  track: ['Pist', 'Track'],
  view: ['Bakış', 'View'],
  overview: ['Genel', 'Overview'],
  chase: ['Peşinden', 'Chase'],
  top: ['Üstten', 'Top'],
  run: ['Çalıştır', 'Run'],
  stop: ['Durdur', 'Stop'],
  back: ['Başa al', 'Back to start'],
  swap: ['Tekerlekleri değiştir', 'Swap wheels'],
  swapHint: ['Sol: {left}, sağ: {right}', 'Left: {left}, right: {right}'],
  speed: ['Hız', 'Speed'],
  lap: ['Tur', 'Lap'],
  best: ['En iyi', 'Best'],
  hits: ['Çarpma', 'Hits'],
  time: ['Süre', 'Time'],
  way: ['Yol', 'Way'],
  lost: ['Robot çizgiyi kaybetti. Hızı azaltın ya da dönüşü sertleştirin, sonra başa alın.', 'The robot lost the line. Slow down or turn harder, then go back to the start.'],
  done: ['Hedefe {time} s’de ulaştı!', 'It reached the goal in {time} s!'],
  parts: ['Tekerlekler {left} ve {right} · çizgi: {line} · mesafe: {eye}', 'Wheels {left} and {right} · line: {line} · distance: {eye}'],
  none: ['yok', 'none'],
  note: ['Kütle, kayma ve yokuş hesaplanmaz; tekerlek hızı motorun hızının dişli oranına bölünmesidir. Devre gerçek zamana yetişemezse robot ağır çekimde gider.', 'Mass, slip and slopes are not computed; the wheel turns with the motor divided by the gear. If the circuit cannot keep up with real time the robot drives in slow motion.'],
} as const;

const VIEWS: readonly RobotView[] = ['overview', 'chase', 'top'];

export function RobotCard() {
  const { language, locale } = useT();
  const say = useTexts(TEXT);
  const { track, car, parts, swap } = useStore(robotStore, (state) => state);
  const running = useStore(simulationStore, (state) => state.status === 'running');
  const version = useStore(appInfoStore, (state) => state.info?.version ?? '');
  const opened = useSession((state) => state.document?.id ?? null);
  const [view, setView] = useState<RobotView>('overview');
  useEffect(() => joinTrack(), []);
  useEffect(() => resetCar(), [opened]);

  const number = (value: number, digits: number): string => value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const build = async (kind: RobotKind): Promise<void> => {
    const { project } = assembleCircuit(robotPlan(kind, language), { appVersion: version, resolve: resolveDefinition });
    if (!(await projectController.openDocument(project))) return;
    setRobot({ track: trackById(TRACK_FOR[kind]), swap: false });
  };
  const icon = <Bot size={18} strokeWidth={1.6} />;
  if (!parts) {
    return (
      <BenchCard id="robot" icon={icon} title={say('title')} note={say('note')}>
        <div className="nl-robot__empty" data-testid="robot-empty">
          <p>{say('need')}</p>
          <p>{say('build')}</p>
          <Button variant="primary" data-testid="robot-build-line" onClick={() => void build('line')}>
            {say('line')}
          </Button>
          <Button variant="secondary" data-testid="robot-build-avoid" onClick={() => void build('avoid')}>
            {say('avoid')}
          </Button>
        </div>
      </BenchCard>
    );
  }
  const best = car.laps.length > 0 ? Math.min(...car.laps) : null;
  const figures: readonly [string, string][] = [
    [say('speed'), `${number(Math.abs(car.left + car.right) / 2 / 1000, 2)} m/s`],
    [say('way'), `${number(car.distance / 1000, 1)} m`],
    [say('time'), `${number(car.time, 1)} s`],
    ...(track.line ? ([[say('lap'), String(car.laps.length)], [say('best'), best === null ? '—' : `${number(best, 2)} s`]] as [string, string][]) : ([[say('hits'), String(car.hits)]] as [string, string][])),
  ];
  return (
    <BenchCard id="robot" icon={icon} title={say('title')} note={say('note')} stage>
      <div className="nl-robot" data-testid="robot" data-track={track.id} data-laps={car.laps.length} data-hits={car.hits} data-distance={Math.round(car.distance)} data-lost={car.lost} data-swap={swap}>
        <div className="nl-robot__bar">
          {running ? (
            <Button variant="secondary" icon={<Square {...ICON_SMALL} fill="currentColor" />} data-testid="robot-stop" onClick={actions.stopSimulation}>
              {say('stop')}
            </Button>
          ) : (
            <Button variant="primary" icon={<Play {...ICON_SMALL} fill="currentColor" />} data-testid="robot-run" onClick={actions.startSimulation}>
              {say('run')}
            </Button>
          )}
          <Button variant="ghost" icon={<RotateCcw {...ICON_SMALL} />} data-testid="robot-reset" onClick={() => setRobot({})}>
            {say('back')}
          </Button>
          <Select value={track.id} ariaLabel={say('track')} testId="robot-track" options={TRACKS.map((entry) => ({ value: entry.id, label: entry.name[language === 'en' ? 1 : 0] }))} onChange={(id) => setRobot({ track: trackById(id) })} />
          <div className="nl-segmented" role="radiogroup" aria-label={say('view')}>
            {VIEWS.map((id) => (
              <button key={id} type="button" role="radio" aria-checked={view === id} className={view === id ? 'is-active' : ''} data-testid={`robot-view-${id}`} onClick={() => setView(id)}>
                {say(id)}
              </button>
            ))}
          </div>
        </div>
        <RobotScene track={track} lineSensors={parts.line.length} eye={parts.eye !== null} view={view} label={`${say('title')}: ${track.name[language === 'en' ? 1 : 0]}`} />
        {(car.lost || (track.goal && car.laps.length > 0)) && (
          <p className={`nl-robot__news${car.lost ? ' is-lost' : ''}`} role="status" data-testid="robot-news">
            {car.lost ? say('lost') : say('done', { time: number(car.laps[0] ?? 0, 1) })}
          </p>
        )}
        <dl className="nl-robot__figures">
          {figures.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p className="nl-task__note">
          <strong>{track.task[language === 'en' ? 1 : 0]}</strong> {say('parts', { left: parts.left.reference, right: parts.right.reference, line: parts.line.map((sensor) => sensor.reference).join(', ') || say('none'), eye: parts.eye?.reference ?? say('none') })}
        </p>
        <Button variant="ghost" icon={<ArrowLeftRight {...ICON_SMALL} />} tip={say('swapHint', { left: parts.left.reference, right: parts.right.reference })} data-testid="robot-swap" onClick={() => setRobot({ swap: !swap })}>
          {say('swap')}
        </Button>
      </div>
    </BenchCard>
  );
}
