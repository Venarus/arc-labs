/**
 * Serial port: the computer's end of the serial line of a board.
 *
 * What the board writes comes from the run snapshot of the simulation service (serialLog.ts):
 * it is shown after every analysis, live or bounded. Text is sent to the board while a live
 * simulation runs. The bit rate of the monitor and the line ending are stored in the project;
 * how the log is viewed is remembered while the application runs.
 */
import { ChartLine, Eraser, Save, Send } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button, EmptyState, IconButton, Select, Switch } from '../../../renderer/ui/controls';
import { ICON } from '../../../renderer/ui/icons';
import {
  compareBaud,
  EMPTY_SERIAL_LOG,
  encodeSerialInput,
  SERIAL_BAUD_RATES,
  SERIAL_INPUT_LIMIT,
  SERIAL_LINE_ENDINGS,
  serialHexRows,
  serialLines,
  serialLogText,
  type SerialLineEnding,
} from '../serialLog';
import type { SimulationSettings } from '../settings';
import { boardsOf } from './boards';
import { saveTextFile, updateSettings, useProject, useRun, useService, useSettings, useTexts } from './environment';
import { Field } from './fields';
import { SerialPlot } from './SerialPlot';
import type { StringKey } from './strings';

/** Lines (or hexadecimal rows) drawn at most; the saved log holds everything the run kept. */
const SHOWN_LIMIT = 1000;
const HISTORY_LIMIT = 50;

type ViewMode = 'text' | 'hex' | 'plot';
/** How the log is viewed: kept while the user visits other tabs, not stored in the project. */
const remembered: { view: ViewMode; timestamps: boolean; autoscroll: boolean } = { view: 'text', timestamps: false, autoscroll: true };
/** Lines sent before, for the arrow keys. */
const history: string[] = [];

type Monitor = SimulationSettings['instruments']['serialMonitor'];

function updateMonitor(patch: Partial<Monitor>): void {
  updateSettings((settings) => ({ ...settings, instruments: { ...settings.instruments, serialMonitor: { ...settings.instruments.serialMonitor, ...patch } } }));
}

/** `boardId` fixes the board: beside its code there is nothing to choose, and the monitor shows its short form - speed, text, input. */
export function SerialPanel({ boardId }: { boardId?: string } = {}) {
  const { s, locale } = useTexts();
  const service = useService();
  const project = useProject();
  const settings = useSettings();
  const status = useRun((snapshot) => snapshot.status);
  const analysisType = useRun((snapshot) => snapshot.analysisType);
  const serial = useRun((snapshot) => snapshot.serial);
  const compact = boardId !== undefined;
  const [chosenView, setView] = useState<ViewMode>(remembered.view);
  // The short form beside the code has no hexadecimal view.
  const view = compact && chosenView === 'hex' ? 'text' : chosenView;
  const [timestamps, setTimestamps] = useState(remembered.timestamps);
  const [autoscroll, setAutoscroll] = useState(remembered.autoscroll);
  const [input, setInput] = useState('');
  const [message, setMessage] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const historyIndex = useRef(-1);
  const output = useRef<HTMLDivElement | null>(null);

  const boards = useMemo(() => (project ? boardsOf(project).filter((candidate) => candidate.info.serialPorts.length > 0 && (boardId === undefined || candidate.id === boardId)) : []), [project, boardId]);
  const monitor = settings.instruments.serialMonitor;
  const board = boards.find((candidate) => candidate.id === monitor.componentId) ?? boards[0];
  const log = (board ? serial[board.id] : undefined) ?? EMPTY_SERIAL_LOG;
  const lines = useMemo(() => (view !== 'hex' ? serialLines(log.entries) : []), [log.entries, view]);
  const rows = useMemo(() => (view === 'hex' ? serialHexRows(log.entries) : []), [log.entries, view]);

  useEffect(() => {
    const element = output.current;
    if (element && autoscroll) element.scrollTop = element.scrollHeight;
  }, [log, autoscroll, view, timestamps]);

  if (!project) return <EmptyState title={s('noProject')} />;
  if (!board) return <EmptyState title={s(boardId === undefined ? 'noSerialBoard' : 'noSerialPort')} text={s('serialHint')} />;

  const live = analysisType === 'interactive' && (status === 'running' || status === 'paused');
  const port = log.port;
  // A serial line that goes over USB alone (Pico) has no rate: whatever is set, the text arrives.
  const verdict = port?.baud && board.info.serialPorts[0]?.tx !== null ? compareBaud(port.baud, monitor.baud) : null;
  const number = (value: number, digits: number): string => value.toLocaleString(locale === 'en' ? 'en-US' : 'tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const timeText = (time: number): string => `${number(time, 3)} s`;
  const noteText = (code: string): string => (code === 'restart' ? s('serialNoteRestart') : code.startsWith('lost:') ? `${code.slice(5)} ${s('serialNoteLost')}` : code);

  const remember = (patch: Partial<typeof remembered>): void => {
    Object.assign(remembered, patch);
  };

  const send = (): void => {
    if (input.length === 0 && monitor.lineEnding === 'none') return;
    if (!service.sendSerial(board.id, encodeSerialInput(input, monitor.lineEnding))) {
      setMessage({ text: s('serialNotSent'), tone: 'error' });
      return;
    }
    if (input.length > 0 && history[history.length - 1] !== input) {
      history.push(input);
      if (history.length > HISTORY_LIMIT) history.shift();
    }
    historyIndex.current = -1;
    setInput('');
    setMessage(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      send();
    } else if (event.key === 'ArrowUp' && history.length > 0) {
      event.preventDefault();
      historyIndex.current = historyIndex.current < 0 ? history.length - 1 : Math.max(0, historyIndex.current - 1);
      setInput(history[historyIndex.current] ?? '');
    } else if (event.key === 'ArrowDown' && historyIndex.current >= 0) {
      event.preventDefault();
      historyIndex.current += 1;
      if (historyIndex.current >= history.length) {
        historyIndex.current = -1;
        setInput('');
      } else setInput(history[historyIndex.current] ?? '');
    }
  };

  const save = async (): Promise<void> => {
    const content = serialLogText(log, { received: 'RX', sent: 'TX', note: noteText });
    const outcome = await saveTextFile(`${project.name} ${board.reference} seri port`, 'txt', s('serialSaveLabel'), `${content}\n`);
    if (outcome) setMessage(outcome.ok ? { text: `${s('saved')}: ${outcome.path}`, tone: 'info' } : { text: `${s('saveFailed')}: ${outcome.message}`, tone: 'error' });
  };

  const baudOptions = (SERIAL_BAUD_RATES.includes(monitor.baud) ? SERIAL_BAUD_RATES : [...SERIAL_BAUD_RATES, monitor.baud].sort((a, b) => a - b)).map((rate) => ({ value: String(rate), label: `${rate}` }));
  const shownLines = lines.slice(-SHOWN_LIMIT);
  const shownRows = rows.slice(-SHOWN_LIMIT);
  const cut = view === 'text' ? lines.length > shownLines.length : rows.length > shownRows.length;
  const empty = log.entries.length === 0;
  const tone = verdict?.verdict === 'match' ? 'completed' : verdict?.verdict === 'marginal' ? 'cancelled' : 'failed';

  const lineEndingSelect = (
    <Select<SerialLineEnding>
      value={monitor.lineEnding}
      ariaLabel={s('serialLineEnding')}
      testId="sim-serial-ending"
      options={SERIAL_LINE_ENDINGS.map((ending) => ({ value: ending, label: s(`lineEnding.${ending}` as StringKey) }))}
      onChange={(lineEnding) => updateMonitor({ lineEnding })}
    />
  );
  const badge = verdict && (
    <span className="nl-badge" data-status={tone} data-testid="sim-serial-verdict" data-verdict={verdict.verdict}>
      {s(`serialVerdict.${verdict.verdict}` as StringKey)} ({verdict.error >= 0 ? '+' : '−'}
      {number(Math.abs(verdict.error) * 100, 2)} %)
    </span>
  );
  const matchSpeed =
    port?.baud && verdict && verdict.verdict !== 'match' ? (
      <button type="button" className="nl-link" data-testid="sim-serial-match" onClick={() => updateMonitor({ baud: port.baud ?? monitor.baud })}>
        {s('serialMatch').replace('{baud}', String(port.baud))}
      </button>
    ) : null;

  return (
    <div
      className="nl-sim-serial"
      data-compact={compact}
      data-testid="sim-serial"
      data-board={board.reference}
      data-received={log.received}
      data-sent={log.sent}
      data-lost={log.lost}
      data-live={String(live)}
      data-verdict={verdict?.verdict ?? ''}
    >
      <div className="nl-sim-serial__bar">
        {boards.length > 1 && (
          <Field label={s('serialBoard')}>
            <Select
              value={board.id}
              ariaLabel={s('serialBoard')}
              testId="sim-serial-board"
              options={boards.map((candidate) => ({ value: candidate.id, label: `${candidate.reference} — ${candidate.name}` }))}
              onChange={(componentId) => updateMonitor({ componentId })}
            />
          </Field>
        )}
        {compact ? (
          <>
            <Select
              value={String(monitor.baud)}
              ariaLabel={s('serialBaud')}
              testId="sim-serial-baud"
              options={baudOptions.map((option) => ({ ...option, label: `${option.label} baud` }))}
              onChange={(value) => updateMonitor({ baud: Number(value) })}
            />
            {lineEndingSelect}
          </>
        ) : (
          <Field label={s('serialBaud')}>
            <Select value={String(monitor.baud)} ariaLabel={s('serialBaud')} testId="sim-serial-baud" options={baudOptions} onChange={(value) => updateMonitor({ baud: Number(value) })} />
          </Field>
        )}
        {!compact && (
          <Field label={s('serialView')}>
            <Select
              value={view}
              ariaLabel={s('serialView')}
              testId="sim-serial-view"
              options={[
                { value: 'text', label: s('serialViewText') },
                { value: 'hex', label: s('serialViewHex') },
                { value: 'plot', label: s('serialViewPlot') },
              ]}
              onChange={(next) => {
                remember({ view: next });
                setView(next);
              }}
            />
          </Field>
        )}
        {!compact && (
          <Switch
            checked={timestamps}
            label={s('serialTimestamps')}
            testId="sim-serial-timestamps"
            onChange={(next) => {
              remember({ timestamps: next });
              setTimestamps(next);
            }}
          />
        )}
        {!compact && (
          <Switch
            checked={autoscroll}
            label={s('serialAutoscroll')}
            testId="sim-serial-autoscroll"
            onChange={(next) => {
              remember({ autoscroll: next });
              setAutoscroll(next);
            }}
          />
        )}
        {compact ? (
          <span className="nl-sim-serial__actions">
            <IconButton
              label={s('serialViewPlot')}
              icon={<ChartLine {...ICON} />}
              active={view === 'plot'}
              data-testid="sim-serial-plot-toggle"
              onClick={() => {
                const next = view === 'plot' ? 'text' : 'plot';
                remember({ view: next });
                setView(next);
              }}
            />
            <IconButton label={s('serialClear')} icon={<Eraser {...ICON} />} disabled={empty} data-testid="sim-serial-clear" onClick={() => service.clearSerial(board.id)} />
            <IconButton label={s('serialSave')} icon={<Save {...ICON} />} disabled={empty} data-testid="sim-serial-save" onClick={() => void save()} />
          </span>
        ) : (
          <span className="nl-sim-serial__actions">
            <Button icon={<Eraser {...ICON} />} disabled={empty} data-testid="sim-serial-clear" onClick={() => service.clearSerial(board.id)}>
              {s('serialClear')}
            </Button>
            <Button icon={<Save {...ICON} />} disabled={empty} data-testid="sim-serial-save" onClick={() => void save()}>
              {s('serialSave')}
            </Button>
          </span>
        )}
      </div>

      {view === 'plot' && <SerialPlot lines={lines} locale={locale} />}
      {compact && matchSpeed && (
        <div className="nl-sim-serial__status">
          {badge}
          {matchSpeed}
        </div>
      )}
      {!compact && (
        <div className="nl-sim-serial__status" data-testid="sim-serial-status">
          {port?.baud ? (
            <span data-testid="sim-serial-firmware-rate" data-baud={port.baud}>
              {s('serialFirmwareRate')}: <strong>{number(port.baud, 0)} bit/s</strong>
              {port.format ? ` · ${port.format}` : ''}
            </span>
          ) : (
            <span className="nl-sim-dim">{s('serialPortOff')}</span>
          )}
          {badge}
          {matchSpeed}
          <span>
            {s('serialReceived')}: {log.received} {s('bytes')}
          </span>
          <span>
            {s('serialSent')}: {log.sent} {s('bytes')}
          </span>
          {log.lost > 0 && (
            <span className="nl-sim-serial__warn">
              {s('serialLost')}: {log.lost} {s('bytes')}
            </span>
          )}
          {port && port.pending > 0 && (
            <span>
              {s('serialPending')}: {port.pending} {s('bytes')}
            </span>
          )}
          {port && port.inputDropped > 0 && (
            <span className="nl-sim-serial__warn">
              {s('serialInputDropped')}: {port.inputDropped}
            </span>
          )}
        </div>
      )}

      <div className="nl-sim-serial__output" ref={output} role="log" aria-live="polite" data-testid="sim-serial-output" data-view={view}>
        {(log.trimmed > 0 || cut) && <div className="nl-sim-serial__note">{log.trimmed > 0 ? s('serialTrimmed') : s('serialShowingLast')}</div>}
        {empty && <p className="nl-sim-dim">{s('serialEmpty')}</p>}
        {view !== 'hex'
          ? shownLines.map((line, index) => (
              <div key={index} className="nl-sim-serial__line" data-kind={line.kind}>
                {timestamps && <span className="nl-sim-serial__time">{timeText(line.time)}</span>}
                {line.kind === 'tx' && <span className="nl-sim-serial__arrow">→ </span>}
                <span className="nl-sim-serial__text">{line.kind === 'note' ? `— ${noteText(line.text)} —` : line.text}</span>
              </div>
            ))
          : shownRows.map((row, index) => (
              <div key={index} className="nl-sim-serial__line nl-sim-serial__line--hex" data-kind={row.kind}>
                {timestamps && <span className="nl-sim-serial__time">{timeText(row.time)}</span>}
                <span className="nl-sim-serial__arrow">{row.kind === 'rx' ? 'RX' : 'TX'}</span>
                <span className="nl-sim-serial__offset">{row.offset.toString(16).toUpperCase().padStart(6, '0')}</span>
                <span className="nl-sim-serial__hex">{row.hex}</span>
                <span className="nl-sim-serial__ascii">{row.ascii}</span>
              </div>
            ))}
      </div>

      <div className="nl-sim-serial__send">
        <div className={`nl-input nl-input--mono${live ? '' : ' is-disabled'}`}>
          <input
            type="text"
            value={input}
            maxLength={SERIAL_INPUT_LIMIT}
            disabled={!live}
            spellCheck={false}
            aria-label={s('serialInputPlaceholder')}
            placeholder={live ? s('serialInputPlaceholder') : s('serialSendNeedsLive')}
            data-testid="sim-serial-input"
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
        {!compact && lineEndingSelect}
        {compact ? (
          <IconButton label={s('serialSend')} icon={<Send {...ICON} />} disabled={!live} data-testid="sim-serial-send" onClick={send} />
        ) : (
          <Button variant="primary" icon={<Send {...ICON} />} disabled={!live} data-testid="sim-serial-send" onClick={send}>
            {s('serialSend')}
          </Button>
        )}
      </div>
      {live && port && !port.receiver && <p className="nl-sim-note nl-sim-serial__warn">{s('serialReceiverOff')}</p>}
      {message && (
        <p className="nl-sim-note" data-tone={message.tone} data-testid="sim-serial-message">
          {message.text}
        </p>
      )}
      {!compact && <p className="nl-sim-note">{s('serialHint')}</p>}
    </div>
  );
}
