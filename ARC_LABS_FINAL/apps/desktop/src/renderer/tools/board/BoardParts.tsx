import { CircleCheck, CircleX, Download, Plug, RefreshCw, Usb } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { HEADER_LIBRARIES } from '../../../integration/board/libraries';
import { KNOWN_CORES, TARGETS, usbName } from '../../../integration/board/targets';
import type { BoardPart } from '../../../integration/simulation/workbench/boards';
import { boardsOf } from '../../../integration/simulation/workbench/boards';
import { useBrowser, useSession, useStore, useT } from '../../app/hooks';
import { libraryStore } from '../../app/stores';
import { Button, Select } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { useTexts } from '../texts';
import { boardStore, choosePort, installMissing, programOf, refreshTools, requestPort, watchBoard, type BoardProblem, type BoardProgram } from './boardLive';

const TEXT = {
  port: ['Bağlantı', 'Connection'],
  choose: ['Kartı seç', 'Choose the board'],
  change: ['Değiştir', 'Change'],
  plug: ['Kartı USB kablosuyla takın, sonra seçin.', 'Plug the board in with a USB cable, then choose it.'],
  looking: ['Takılı kart aranıyor. Listede yoksa kabloyu çıkarıp takın; bazı kablolar yalnızca şarj eder.', 'Looking for boards. If yours is missing, plug it in again; some cables only charge.'],
  cancel: ['Vazgeç', 'Cancel'],
  board: ['Kart', 'Board'],
  other: ['Önyükleyici', 'Boot loader'],
  usual: ['Standart', 'Standard'],
  'no-serial': ['Bu bilgisayarda seri bağlantı kullanılamıyor.', 'Serial connections cannot be used on this computer.'],
  'web-serial': ['Bu tarayıcı USB’deki kartlara bağlanamaz. Chrome ya da Edge ile açın.', 'This browser cannot reach boards at the USB. Use Chrome or Edge.'],
  'web-tools': ['Arduino kodunu gerçek kart için derlemek kurulu uygulama ister. MicroPython programları ve hazır HEX dosyaları tarayıcıdan da yüklenir.', 'Compiling Arduino code for the real board needs the desktop application. MicroPython programs and ready HEX files are uploaded from the browser as well.'],
  'no-port': ['Önce kartı seçin.', 'Choose the board first.'],
  'no-tools': ['Arduino kodunu gerçek kart için derlemek üzere Arduino IDE gerekir (ücretsiz, arduino.cc). Kurduktan sonra yeniden deneyin. MicroPython programları ve hazır HEX dosyaları onsuz da yüklenir.', 'Arduino code is compiled for the real board with the Arduino IDE (free, arduino.cc). Install it and try again. MicroPython programs and ready HEX files are uploaded without it.'],
  'no-target': ['Bu kart modeli için yükleme desteklenmiyor.', 'Uploading to this kind of board is not supported.'],
  'no-program': ['Dijital ikiz için kartın kaynak kodu gerekir; derlenmiş HEX dosyası yetmez.', 'The digital twin needs the source of the program; a compiled HEX file is not enough.'],
  'old-hex': ['HEX dosyası yalnızca Uno ve Nano’ya doğrudan yüklenebilir.', 'HEX files are uploaded to the Uno and the Nano only.'],
  problemPort: ['Bağlantı noktası açılamadı. Arduino IDE’nin seri monitörü ya da başka bir program kullanıyor olabilir; kapatıp yeniden deneyin.', 'The port cannot be opened. The serial monitor of the Arduino IDE or another program may use it; close it and try again.'],
  silent: ['Kart yanıt vermedi. Doğru kart ve bağlantı seçili mi? Nano’da eski önyükleyiciyi, ESP32’de yükleme sırasında BOOT düğmesini deneyin.', 'The board does not answer. Is it the right board and port? Try the old boot loader on a Nano, or hold BOOT on an ESP32 while uploading.'],
  refused: ['Kart isteği geri çevirdi.', 'The board refused the request.'],
  verify: ['Yazılan program geri okununca farklı çıktı. Kabloyu değiştirip yeniden deneyin.', 'The program read back differs from the one written. Try another cable.'],
  'too-large': ['Program bu kartın belleğine sığmıyor.', 'The program does not fit into the memory of this board.'],
  'not-python': ['Kartta MicroPython yok ya da yanıt vermiyor. Önce kartın MicroPython yazılımını (micropython.org) yükleyin.', 'The board does not run MicroPython, or does not answer. Install its MicroPython firmware first (micropython.org).'],
  compile: ['Program gerçek kart için derlenemedi:', 'The program does not compile for the real board:'],
  header: ['Bu bilgisayarda {header} için kitaplık kurulu değil.', 'No library for {header} is installed on this computer.'],
  headerUnknown: ['Arduino IDE’de Kitaplık Yöneticisi’nden {header} dosyasını getiren kitaplığı kurun.', 'Install the library that brings {header} with the library manager of the Arduino IDE.'],
  core: ['Bu kartın paketi kurulu değil: {name}.', 'The package of this board is not installed: {name}.'],
  install: ['{name} kur (internetten iner)', 'Install {name} (downloads it)'],
  failed: ['İşlem tamamlanamadı.', 'This did not work.'],
  lost: ['Kartla bağlantı koptu.', 'The connection to the board is lost.'],
  line: ['Satır {line}', 'Line {line}'],
  again: ['Araçları yeniden ara', 'Look for the tools again'],
} as const;

const PROBLEM: Readonly<Record<BoardProblem, keyof typeof TEXT>> = {
  'no-serial': 'no-serial',
  'no-port': 'no-port',
  'no-tools': 'no-tools',
  'no-target': 'no-target',
  'no-program': 'no-program',
  'old-hex': 'old-hex',
  port: 'problemPort',
  silent: 'silent',
  refused: 'refused',
  verify: 'verify',
  'too-large': 'too-large',
  'not-python': 'not-python',
  compile: 'compile',
  header: 'header',
  core: 'core',
  failed: 'failed',
  lost: 'lost',
};

export interface ChosenBoard {
  boards: readonly BoardPart[];
  board: BoardPart | null;
  program: BoardProgram | null;
  choose(id: string): void;
  other: boolean;
  setOther(other: boolean): void;
}

/** The board of the circuit a card works with. */
export function useBoard(): ChosenBoard {
  const project = useSession((state) => state.document);
  const definitions = useStore(libraryStore, (state) => state.byId);
  const [id, choose] = useState<string | null>(null);
  const [other, setOther] = useState(false);
  const boards = useMemo(() => (project ? boardsOf(project) : []), [project, definitions]);
  const board = boards.find((entry) => entry.id === id) ?? boards[0] ?? null;
  const program = useMemo(() => (project && board ? programOf(project, board) : null), [project, board]);
  useEffect(watchBoard, []);
  return { boards, board, program, choose, other, setOther };
}

export function BoardRows({ chosen }: { chosen: ChosenBoard }) {
  const { language } = useT();
  const say = useTexts(TEXT);
  const { port, choices, busy } = useStore(boardStore, (state) => state);
  const { board, boards, program } = chosen;
  // A browser shows its own list of ports.
  const browser = useBrowser();
  if (!board) return null;
  return (
    <div className="nl-board__rows">
      <div>
        <span>{say('board')}</span>
        {boards.length > 1 ? <Select value={board.id} ariaLabel={say('board')} testId="board-part" options={boards.map((entry) => ({ value: entry.id, label: `${entry.reference} · ${entry.name}` }))} onChange={chosen.choose} /> : <b data-testid="board-name">{`${board.reference} · ${board.name}`}</b>}
      </div>
      {program?.target?.other && program.kind !== 'python' && (
        <div>
          <span>{say('other')}</span>
          <Select value={chosen.other ? 'other' : 'usual'} ariaLabel={say('other')} testId="board-other" options={[{ value: 'usual', label: say('usual') }, { value: 'other', label: program.target.other.name[language === 'en' ? 1 : 0] }]} onChange={(value) => chosen.setOther(value === 'other')} />
        </div>
      )}
      <div>
        <span>{say('port')}</span>
        {port ? (
          <b data-testid="board-port">
            <Usb {...ICON_SMALL} />
            {port.name}
            {port.what && <small>{port.what}</small>}
          </b>
        ) : (
          <em>{say('plug')}</em>
        )}
        <Button variant={port ? 'ghost' : 'secondary'} icon={port ? undefined : <Plug {...ICON_SMALL} />} disabled={busy !== null || choices !== null} data-testid="board-choose" onClick={() => void requestPort()}>
          {say(port ? 'change' : 'choose')}
        </Button>
      </div>
      {choices && !browser && (
        <div className="nl-board__ports" data-testid="board-ports">
          {choices.map((choice) => (
            <button key={choice.id} type="button" onClick={() => choosePort(choice)}>
              <Usb {...ICON_SMALL} />
              <b>{choice.name}</b>
              <small>{usbName(choice.vendor, choice.product) ?? choice.label ?? ''}</small>
            </button>
          ))}
          <p className="nl-task__note">{say('looking')}</p>
          <Button variant="ghost" onClick={() => choosePort(null)}>
            {say('cancel')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** What went wrong and what helps. */
export function BoardProblemView({ onRetry }: { onRetry(): void }) {
  const say = useTexts(TEXT);
  const { problem, result, output, busy } = useStore(boardStore, (state) => state);
  const browser = useBrowser();
  if (!problem || busy) return null;
  const { code, detail } = problem;
  const library = code === 'header' ? HEADER_LIBRARIES[detail.split('/').at(-1) ?? ''] : undefined;
  const core = code === 'core' ? Object.values(TARGETS).find((target) => target.core === detail) : undefined;
  const repair = async (kind: 'library' | 'core', name: string): Promise<void> => {
    if (await installMissing(kind, name)) onRetry();
  };
  return (
    <section className="nl-board__problem" role="alert" data-problem={code} data-testid="board-problem">
      <CircleX {...ICON_SMALL} />
      <div>
        <p>{say(browser && code === 'no-tools' ? 'web-tools' : browser && code === 'no-serial' ? 'web-serial' : PROBLEM[code], { header: detail, name: core?.coreName ?? detail })}</p>
        {code === 'compile' && (
          <ul>
            {result?.errors.slice(0, 6).map((error) => (
              <li key={`${error.line}:${error.message}`}>
                <b>{say('line', { line: error.line })}</b> {error.message}
              </li>
            ))}
          </ul>
        )}
        {code === 'header' && !library && <p>{say('headerUnknown', { header: detail })}</p>}
        {(code === 'failed' || code === 'refused' || code === 'verify') && detail !== '' && <pre>{detail}</pre>}
        <div className="nl-card__actions">
          {library && (
            <Button variant="secondary" icon={<Download {...ICON_SMALL} />} data-testid="board-install" onClick={() => void repair('library', library)}>
              {say('install', { name: library })}
            </Button>
          )}
          {code === 'core' && KNOWN_CORES.has(detail) && (
            <Button variant="secondary" icon={<Download {...ICON_SMALL} />} data-testid="board-install" onClick={() => void repair('core', detail)}>
              {say('install', { name: core?.coreName ?? detail })}
            </Button>
          )}
          {code === 'no-tools' && !browser && (
            <Button variant="secondary" icon={<RefreshCw {...ICON_SMALL} />} onClick={() => void refreshTools().then(onRetry)}>
              {say('again')}
            </Button>
          )}
        </div>
        {code === 'failed' && output !== '' && <Output />}
      </div>
    </section>
  );
}

const OUTPUT_TEXT = { output: ['Araçların çıktısı', 'Output of the tools'] } as const;

export function Output() {
  const say = useTexts(OUTPUT_TEXT);
  const output = useStore(boardStore, (state) => state.output);
  if (output === '') return null;
  return (
    <details className="nl-board__output">
      <summary>{say('output')}</summary>
      <pre>{output}</pre>
    </details>
  );
}

const STEPS = {
  build: ['Derleniyor… İlk derleme bir iki dakika sürebilir.', 'Compiling… The first time can take a minute or two.'],
  install: ['İndiriliyor ve kuruluyor…', 'Downloading and installing…'],
  upload: ['Karta bağlanılıyor…', 'Connecting to the board…'],
  reset: ['Kart uyandırılıyor…', 'Waking the board…'],
  write: ['Karta yazılıyor…', 'Writing to the board…'],
  verify: ['Yazılan denetleniyor…', 'Checking what was written…'],
  done: ['Bitti.', 'Done.'],
} as const;

export function BoardProgress() {
  const say = useTexts(STEPS);
  const { busy, progress } = useStore(boardStore, (state) => state);
  if (!busy) return null;
  return (
    <div className="nl-board__progress" role="status" data-testid="board-progress">
      <span>{say(progress?.step ?? busy)}</span>
      <progress max={1} value={progress ? progress.part : undefined} />
    </div>
  );
}

export function BoardDone({ children }: { children: string }) {
  return (
    <p className="nl-board__done" data-testid="board-done">
      <CircleCheck {...ICON_SMALL} />
      {children}
    </p>
  );
}
