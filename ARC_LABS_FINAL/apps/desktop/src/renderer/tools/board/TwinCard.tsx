import { Copy, Link, Square, Unlink } from 'lucide-react';
import { useMemo } from 'react';
import { twinPins } from '../../../integration/board/twinCircuit';
import type { PinReport } from '../../../integration/board/twin';
import { useSession, useStore } from '../../app/hooks';
import { Button } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { boardStore, disconnect, startTwin, stopBuild, stopTwin, wiresOf } from './boardLive';
import { BoardProblemView, BoardProgress, BoardRows, useBoard } from './BoardParts';

const TEXT = {
  title: ['Dijital ikiz', 'Digital twin'],
  note: ['LED, motor, buzzer, röle ve servolar gerçek kartı izler; potansiyometre, düğme, LDR ve sıcaklık algılayıcıları gerçek değerleriyle durur. Ekranlar ve I²C/SPI parçaları yansıtılmaz.', 'LEDs, motors, buzzers, relays and servos follow the real board; potentiometers, buttons, LDRs and temperature sensors stand at their real values. Displays and I²C/SPI parts are not mirrored.'],
  noBoard: ['Bu devrede programlanabilir bir kart yok.', 'This circuit has no board that takes a program.'],
  noProgram: ['{board} için henüz bir program yok. Kod panelinde ya da bloklarla yazın.', '{board} has no program yet. Write one in the code panel or with blocks.'],
  intro: ['Masadaki gerçek devreniz çalışırken buradaki 3D model de aynısını yapar. Gerçek devre, tezgâhtakiyle aynı bacaklara bağlı olmalıdır.', 'While your real circuit runs on the desk, the 3D model here does the same. The real circuit has to be wired to the same pins as the one on the bench.'],
  how: ['Programınız, bacakları USB’den bildiren küçük bir ekle birlikte karta yüklenir; kodunuz değişmez.', 'Your program is uploaded with a small addition that tells the pins over USB; your code stays as it is.'],
  start: ['Yükle ve bağlan', 'Upload and connect'],
  again: ['Yalnızca bağlan', 'Connect only'],
  againTip: ['İkiz programı karta daha önce yüklendiyse', 'When the program of the twin is on the board already'],
  stopWork: ['Durdur', 'Stop'],
  part: ['Bağlı parça', 'Part'],
  pin: ['Bacak', 'Pin'],
  value: ['Gerçek değer', 'Real value'],
  waiting: ['Kart henüz bir şey bildirmedi…', 'The board has told nothing yet…'],
  live: ['Canlı: model gerçek kartı izliyor.', 'Live: the model follows the real board.'],
  end: ['Bağlantıyı kes', 'Disconnect'],
  on: ['açık', 'on'],
  off: ['kapalı', 'off'],
  none: ['Kartın hiçbir bacağına yansıtılacak bir parça bağlı değil.', 'No part that can be mirrored is wired to the board.'],
} as const;

export function TwinCard() {
  const say = useTexts(TEXT);
  const chosen = useBoard();
  const { board, program, other } = chosen;
  const project = useSession((state) => state.document);
  const { busy, port, twin } = useStore(boardStore, (state) => state);
  const wires = useMemo(() => (project && board ? wiresOf(project, board) : []), [project, board]);
  const pins = useMemo(() => (board && program ? twinPins(wires, board.info, program.source) : []), [wires, board, program]);
  const icon = <Copy size={18} strokeWidth={1.6} />;
  if (!board) {
    return (
      <BenchCard id="twin" icon={icon} title={say('title')} note={say('note')}>
        <p data-testid="twin-empty">{say('noBoard')}</p>
      </BenchCard>
    );
  }
  const live = twin?.board === board.id ? twin : null;
  const start = (upload: boolean): void => void (program && startTwin(program, board, other, upload));
  const shown = (report: PinReport | undefined, maximum: number): { text: string; share: number } => {
    if (!report) return { text: '…', share: 0 };
    if (report.kind === 'level' || report.kind === 'input') return { text: say(report.value ? 'on' : 'off'), share: report.value ? 1 : 0 };
    if (report.kind === 'pwm') return { text: `%${Math.round(report.value / 2.55)}`, share: report.value / 255 };
    if (report.kind === 'servo') return { text: `${report.value}°`, share: report.value / 180 };
    if (report.kind === 'tone') return { text: `${report.value} Hz`, share: report.value > 0 ? 1 : 0 };
    return { text: String(report.value), share: report.value / maximum };
  };
  const maximum = program?.kind === 'python' ? 1023 : board.info.analogMaximum;
  return (
    <BenchCard id="twin" icon={icon} title={say('title')} note={say('note')} wide>
      <div className="nl-board" data-testid="twin" data-live={live !== null} data-heard={live?.heard ?? 0} data-busy={busy ?? ''}>
        {!live && (
          <>
            <p>{say('intro')}</p>
            <p className="nl-task__note">{say('how')}</p>
          </>
        )}
        <BoardRows chosen={chosen} />
        {!program ? (
          <p className="nl-task__hint">{say('noProgram', { board: board.reference })}</p>
        ) : pins.length === 0 ? (
          <p className="nl-task__hint">{say('none')}</p>
        ) : (
          <div className="nl-card__actions">
            {live ? (
              <Button
                variant="secondary"
                icon={<Unlink {...ICON_SMALL} />}
                data-testid="twin-stop"
                onClick={() => {
                  stopTwin();
                  void disconnect();
                }}
              >
                {say('end')}
              </Button>
            ) : busy ? (
              busy === 'build' && (
                <Button variant="secondary" icon={<Square {...ICON_SMALL} />} onClick={stopBuild}>
                  {say('stopWork')}
                </Button>
              )
            ) : (
              <>
                <Button variant="primary" icon={<Link {...ICON_SMALL} />} disabled={!port} data-testid="twin-start" onClick={() => start(true)}>
                  {say('start')}
                </Button>
                <Button variant="ghost" disabled={!port} tip={say('againTip')} data-testid="twin-connect" onClick={() => start(false)}>
                  {say('again')}
                </Button>
              </>
            )}
          </div>
        )}
        <BoardProgress />
        <BoardProblemView onRetry={() => start(true)} />
        {live && <p className="nl-task__note">{say(live.heard > 0 ? 'live' : 'waiting')}</p>}
        {pins.length > 0 && (
          <table className="nl-board__pins" data-testid="twin-pins">
            <thead>
              <tr>
                <th>{say('pin')}</th>
                <th>{say('part')}</th>
                <th>{say('value')}</th>
              </tr>
            </thead>
            <tbody>
              {pins.map((pin) => {
                const value = shown(live?.reports.get(pin.number), maximum);
                const parts = wires.find((wire) => wire.pin.number === pin.number)?.parts ?? [];
                return (
                  <tr key={pin.number} data-testid={`twin-pin-${pin.code}`}>
                    <td>{pin.code}</td>
                    <td>{parts.map((part) => part.reference).join(', ')}</td>
                    <td>
                      <meter max={1} value={value.share} />
                      <b>{value.text}</b>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </BenchCard>
  );
}
