/**
 * Debugger of a board: stops the program at a line, goes on step by step and shows the variables as they are,
 * with their course as curves. Like a hardware debugger it halts the processor, not the circuit.
 */
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, ChartLine, CirclePause, CirclePlay, Trash2 } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useStore } from '../../../renderer/app/hooks';
import { useTexts as useWords } from '../../../renderer/tools/texts';
import { Button, IconButton } from '../../../renderer/ui/controls';
import { ICON_SMALL } from '../../../renderer/ui/icons';
import { debugOf, debugStore, EMPTY_DEBUG, updateDebug } from '../debugging';
import { useService, useTexts } from './environment';
import { Plot, seriesColor } from './Plot';

const TEXT = {
  offline: ['Devre çalışırken değişkenler burada canlı görünür. Durma noktası için satır numarasına tıklayın.', 'Variables appear here while the circuit runs. Click a line number to set a breakpoint.'],
  starting: ['Program bekleniyor…', 'Waiting for the program…'],
  running: ['Çalışıyor', 'Running'],
  waiting: ['Satır {line}: bekliyor', 'Line {line}: waiting'],
  halted: ['Satır {line}: durdu', 'Line {line}: halted'],
  inside: ['{name}() içinde', 'in {name}()'],
  go: ['Devam et', 'Continue'],
  pause: ['Duraklat', 'Pause'],
  step: ['Adım at (işlevin içine gir)', 'Step (into a function)'],
  over: ['Sonraki satır (işlevin üstünden geç)', 'Next line (over a function)'],
  out: ['İşlevden çık', 'Step out of the function'],
  clear: ['Durma noktalarını kaldır', 'Remove all breakpoints'],
  locals: ['Bu işlevde', 'In this function'],
  globals: ['Genel', 'Global'],
  draw: ['Grafiğe çiz', 'Draw in the graph'],
  none: ['Programda değişken yok.', 'The program has no variables.'],
  time: ['Program durunca millis() de durur; devrenin geri kalanı çalışmayı sürdürür.', 'While the program is halted millis() stands still; the rest of the circuit goes on.'],
} as const;

const DRAWN_LIMIT = 6;

/** Sets or removes a breakpoint and tells the running board. */
export function toggleBreakpoint(boardId: string, line: number, hand: (boardId: string) => void): void {
  const board = debugOf(boardId);
  const breakpoints = board.breakpoints.includes(line) ? board.breakpoints.filter((entry) => entry !== line) : [...board.breakpoints, line].sort((a, b) => a - b);
  updateDebug(boardId, { breakpoints, watching: true });
  hand(boardId);
}

export function DebugPanel({ boardId, live, onShowLine }: { boardId: string; live: boolean; onShowLine(line: number): void }) {
  const { locale } = useTexts();
  const say = useWords(TEXT);
  const service = useService();
  const board = useStore(debugStore, (state) => state.boards[boardId] ?? EMPTY_DEBUG);
  const { report } = board;

  // The board reports its variables while this panel is open or a breakpoint is set.
  useEffect(() => {
    updateDebug(boardId, { watching: true });
    service.debug(boardId);
    return () => {
      if (debugOf(boardId).breakpoints.length > 0) return;
      updateDebug(boardId, { watching: false, report: null });
      service.debug(boardId);
    };
  }, [boardId, service]);

  const number = (value: number): string => value.toLocaleString(locale === 'en' ? 'en-US' : 'tr-TR', { maximumSignificantDigits: 5 });
  const series = useMemo(
    () =>
      board.drawn.flatMap((name, index) => {
        const course = board.courses[name];
        return course ? [{ id: name, label: name, color: seriesColor(index), x: course.time, y: course.value }] : [];
      }),
    [board.drawn, board.courses],
  );
  const draw = (name: string): void => {
    const drawn = board.drawn.includes(name) ? board.drawn.filter((entry) => entry !== name) : [...board.drawn, name].slice(-DRAWN_LIMIT);
    updateDebug(boardId, { drawn });
  };

  const halted = report?.halted === true;
  const state = !live ? null : !report ? say('starting') : halted ? say('halted', { line: report.line }) : report.waiting && report.line > 0 ? say('waiting', { line: report.line }) : say('running');
  const groups = report ? (['local', 'global'] as const).map((scope) => ({ scope, list: report.variables.filter((variable) => variable.scope === scope) })).filter((group) => group.list.length > 0) : [];

  return (
    <div className="nl-debug" data-testid="sim-debug" data-halted={halted} data-line={report?.line ?? ''}>
      <div className="nl-debug__bar">
        <Button
          variant={halted ? 'primary' : 'secondary'}
          icon={halted ? <CirclePlay {...ICON_SMALL} /> : <CirclePause {...ICON_SMALL} />}
          disabled={!live || !report}
          data-testid={halted ? 'debug-continue' : 'debug-pause'}
          onClick={() => service.debug(boardId, halted ? 'continue' : 'pause')}
        >
          {say(halted ? 'go' : 'pause')}
        </Button>
        <IconButton label={say('over')} icon={<ArrowRight {...ICON_SMALL} />} disabled={!halted} data-testid="debug-over" onClick={() => service.debug(boardId, 'over')} />
        <IconButton label={say('step')} icon={<ArrowDownToLine {...ICON_SMALL} />} disabled={!halted} data-testid="debug-step" onClick={() => service.debug(boardId, 'step')} />
        <IconButton label={say('out')} icon={<ArrowUpFromLine {...ICON_SMALL} />} disabled={!halted || (report?.calls.length ?? 0) < 2} data-testid="debug-out" onClick={() => service.debug(boardId, 'out')} />
        <span className="nl-debug__space" />
        {board.breakpoints.length > 0 && (
          <IconButton
            label={say('clear')}
            icon={<Trash2 {...ICON_SMALL} />}
            data-testid="debug-clear"
            onClick={() => {
              updateDebug(boardId, { breakpoints: [] });
              service.debug(boardId);
            }}
          />
        )}
      </div>

      {state === null ? (
        <p className="nl-sim-note nl-debug__note">{say('offline')}</p>
      ) : (
        <button type="button" className="nl-debug__state" data-halted={halted} data-testid="debug-state" disabled={!report || report.line === 0} onClick={() => report && onShowLine(report.line)}>
          <i />
          {state}
          {report && report.calls[0] && <small>{say('inside', { name: report.calls[0] })}</small>}
        </button>
      )}

      {series.length > 0 && (
        <div className="nl-debug__graph" data-testid="debug-graph">
          <Plot series={series} formatX={(value) => `${number(value)} s`} formatY={number} testId="debug-graph-screen" />
        </div>
      )}

      {report && groups.length === 0 && <p className="nl-sim-note nl-debug__note">{say('none')}</p>}
      {groups.map((group) => (
        <table key={group.scope} className="nl-debug__values">
          <caption>{say(group.scope === 'local' ? 'locals' : 'globals')}</caption>
          <tbody>
            {group.list.map((variable) => {
              const drawn = board.drawn.indexOf(variable.name);
              return (
                <tr key={variable.name} data-testid={`debug-value-${variable.name}`}>
                  <th scope="row">
                    {variable.name}
                    <small>{variable.type}</small>
                  </th>
                  <td>{variable.text}</td>
                  <td>
                    {variable.number !== undefined && (
                      <button type="button" aria-pressed={drawn >= 0} aria-label={`${variable.name}: ${say('draw')}`} title={say('draw')} style={drawn >= 0 ? { color: seriesColor(drawn) } : undefined} data-testid={`debug-draw-${variable.name}`} onClick={() => draw(variable.name)}>
                        <ChartLine {...ICON_SMALL} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ))}
      {halted && <p className="nl-sim-note nl-debug__note">{say('time')}</p>}
    </div>
  );
}
