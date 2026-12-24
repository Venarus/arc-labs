import { Send, SquareTerminal, Square, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../app/hooks';
import { Button, Select } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { boardStore, checkProgram, disconnect, sendText, startListening, stopBuild, uploadProgram } from './boardLive';
import { BoardDone, BoardProblemView, BoardProgress, BoardRows, Output, useBoard } from './BoardParts';

const TEXT = {
  title: ['Karta yükle', 'Upload to a board'],
  note: ['Arduino kodu, bilgisayarınızdaki Arduino IDE’nin araçlarıyla derlenir. MicroPython ve hazır HEX dosyaları doğrudan yüklenir. Yükleme karttaki programın yerine geçer.', 'Arduino code is compiled with the tools of the Arduino IDE on your computer. MicroPython and ready HEX files are uploaded directly. The program on the board is replaced.'],
  noBoard: ['Bu devrede programlanabilir bir kart yok.', 'This circuit has no board that takes a program.'],
  noProgram: ['{board} için henüz bir program yok. Kod panelinde ya da bloklarla yazın.', '{board} has no program yet. Write one in the code panel or with blocks.'],
  arduino: ['Arduino programı', 'Arduino program'],
  python: ['MicroPython programı', 'MicroPython program'],
  hex: ['Derlenmiş HEX dosyası', 'Compiled HEX file'],
  program: ['Program', 'Program'],
  upload: ['Karta yükle', 'Upload to the board'],
  check: ['Yalnızca derle', 'Compile only'],
  stop: ['Durdur', 'Stop'],
  done: ['Program karta yazıldı ve çalışıyor.', 'The program is on the board and running.'],
  compiled: ['Derlendi: {bytes} bayt, belleğin %{share}’i.', 'Compiled: {bytes} bytes, {share}% of the memory.'],
  serial: ['Kartın seri ekranı', 'Serial monitor of the board'],
  listen: ['Dinle', 'Listen'],
  close: ['Kapat', 'Close'],
  rate: ['Hız', 'Rate'],
  silent: ['Kart henüz bir şey yazmadı.', 'The board has written nothing yet.'],
  message: ['Karta gönderilecek metin', 'Text for the board'],
  send: ['Gönder', 'Send'],
} as const;

const RATES = ['300', '1200', '2400', '4800', '9600', '19200', '38400', '57600', '74880', '115200', '230400', '250000'] as const;

export function UploadCard() {
  const say = useTexts(TEXT);
  const chosen = useBoard();
  const { board, program, other } = chosen;
  const { busy, done, port, result } = useStore(boardStore, (state) => state);
  /** What was tried last: after a missing library was fetched the same is tried again. */
  const uploading = useRef(true);
  const icon = <Upload size={18} strokeWidth={1.6} />;
  if (!board) {
    return (
      <BenchCard id="upload" icon={icon} title={say('title')} note={say('note')}>
        <p data-testid="upload-empty">{say('noBoard')}</p>
      </BenchCard>
    );
  }
  const start = (upload: boolean): void => {
    if (!program) return;
    uploading.current = upload;
    void (upload ? uploadProgram(program, board, other) : checkProgram(program, other));
  };
  return (
    <BenchCard id="upload" icon={icon} title={say('title')} note={say('note')} wide>
      <div className="nl-board" data-testid="upload" data-busy={busy ?? ''} data-done={done ?? ''}>
        <BoardRows chosen={chosen} />
        {program ? (
          <>
            <div className="nl-board__rows">
              <div>
                <span>{say('program')}</span>
                <b data-testid="upload-program" data-kind={program.kind}>
                  {program.name}
                  <small>{say(program.kind)}</small>
                </b>
              </div>
            </div>
            <div className="nl-card__actions">
              {busy ? (
                (busy === 'build' || busy === 'install') && (
                  <Button variant="secondary" icon={<Square {...ICON_SMALL} />} onClick={stopBuild}>
                    {say('stop')}
                  </Button>
                )
              ) : (
                <>
                  <Button variant="primary" icon={<Upload {...ICON_SMALL} />} disabled={!port} data-testid="upload-start" onClick={() => start(true)}>
                    {say('upload')}
                  </Button>
                  {program.kind === 'arduino' && (
                    <Button variant="secondary" data-testid="upload-check" onClick={() => start(false)}>
                      {say('check')}
                    </Button>
                  )}
                </>
              )}
            </div>
          </>
        ) : (
          <p className="nl-task__hint" data-testid="upload-no-program">
            {say('noProgram', { board: board.reference })}
          </p>
        )}
        <BoardProgress />
        <BoardProblemView onRetry={() => start(uploading.current)} />
        {!busy && done === 'upload' && <BoardDone>{say('done')}</BoardDone>}
        {!busy && result?.ok && result.bytes !== undefined && (
          <p className="nl-task__note" data-testid="upload-size">
            {say('compiled', { bytes: result.bytes, share: Math.round((result.share ?? 0) * 100) })}
          </p>
        )}
        {!busy && result?.ok && <Output />}
        {port && <Serial />}
      </div>
    </BenchCard>
  );
}

/** What the real board writes, and a line to answer it. */
function Serial() {
  const say = useTexts(TEXT);
  const { listening, text, rate, busy } = useStore(boardStore, (state) => state);
  const [typed, setTyped] = useState('');
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  return (
    <section className="nl-board__serial">
      <header>
        <SquareTerminal {...ICON_SMALL} />
        <h4>{say('serial')}</h4>
        <Select value={String(rate) as (typeof RATES)[number]} ariaLabel={say('rate')} disabled={busy !== null} testId="board-rate" options={RATES.map((value) => ({ value, label: value }))} onChange={(value) => void startListening(Number(value))} />
        <Button variant="ghost" disabled={busy !== null} data-testid="board-listen" onClick={() => void (listening ? disconnect() : startListening(rate))}>
          {say(listening ? 'close' : 'listen')}
        </Button>
      </header>
      {listening && (
        <>
          <pre ref={box} data-testid="board-serial">
            {text === '' ? <em>{say('silent')}</em> : text}
          </pre>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void sendText(typed);
              setTyped('');
            }}
          >
            <input className="nl-input" value={typed} aria-label={say('message')} placeholder={say('message')} data-testid="board-message" onChange={(event) => setTyped(event.target.value)} />
            <Button variant="secondary" type="submit" icon={<Send {...ICON_SMALL} />} data-testid="board-send">
              {say('send')}
            </Button>
          </form>
        </>
      )}
    </section>
  );
}
