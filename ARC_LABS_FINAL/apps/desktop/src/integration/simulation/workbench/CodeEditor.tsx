/**
 * The code editor of the workbench: a text area over its own coloured copy. The browser does the editing
 * - selection, undo, clipboard, input methods, screen readers - and this file adds what a programmer
 * expects: line numbers, colours, indentation, closing brackets, comment toggling, suggestions and marks
 * for errors. It is small on purpose: the content security policy of the application forbids style
 * elements created at run time, which the usual editor packages depend on.
 */
import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { isPython } from '@notreda/simulation';
import { suggestionsFor, type Completion } from './completions';
import { commentStates, highlightLine, insideTextOrComment } from './highlight';

/** Height of a line in pixels; the style sheet uses the same number (`--nl-code-line`). */
const LINE_HEIGHT = 19;
const TOP_PADDING = 8;
const CHANGE_DELAY_MS = 200;

const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
const CLOSERS = new Set([')', ']', '}', '"', "'"]);

export interface CodeMark {
  line: number;
  column: number;
  message: string;
  tone: 'error' | 'warning';
}

export interface CodeEditorHandle {
  goTo(line: number, column?: number): void;
  /** Scrolls to a line without taking the caret there. */
  reveal(line: number): void;
  focus(): void;
  /** First and last line of the selection; the line of the caret when nothing is selected. */
  selected(): { from: number; to: number };
  /** Hands over text that is still waiting to be reported; returns the text shown. */
  flush(): string;
}

export interface CodeEditorProps {
  value: string;
  onChange(text: string): void;
  /** Ctrl+Enter: the user wants to run what is written. */
  onRun?(): void;
  marks?: readonly CodeMark[];
  /** Lines the program shall stop at; clicking a line number sets or removes one. */
  breakpoints?: readonly number[];
  onToggleBreakpoint?(line: number): void;
  /** Line the program stands at. */
  activeLine?: number | null;
  breakpointLabel?: string;
  completions?: readonly Completion[];
  locale: 'tr' | 'en';
  ariaLabel: string;
  testId?: string;
  ref?: Ref<CodeEditorHandle>;
}

const CodeLine = memo(function CodeLine({ text, inComment, python }: { text: string; inComment: boolean; python: boolean }) {
  return (
    <div className="nl-code__line">
      {text === '' ? '\u200b' : highlightLine(text, inComment, python).tokens.map((token, index) => (token.kind === 'plain' ? token.text : <span key={index} data-token={token.kind}>{token.text}</span>))}
    </div>
  );
});

interface Caret {
  line: number;
  column: number;
}

function caretOf(text: string, position: number): Caret {
  let line = 0;
  let start = 0;
  for (;;) {
    const end = text.indexOf('\n', start);
    if (end < 0 || end >= position) return { line, column: position - start };
    line += 1;
    start = end + 1;
  }
}

function positionOf(text: string, line: number, column: number): number {
  let start = 0;
  for (let index = 1; index < line; index += 1) {
    const end = text.indexOf('\n', start);
    if (end < 0) break;
    start = end + 1;
  }
  const end = text.indexOf('\n', start);
  return Math.min(start + Math.max(0, column - 1), end < 0 ? text.length : end);
}

const wordBefore = (text: string, position: number): string => /[#A-Za-z_]\w*$/.exec(text.slice(Math.max(0, position - 64), position))?.[0] ?? '';

/** Replaces the selection of the focused text area; the browser records it as an undo step. */
function insert(text: string): void {
  document.execCommand(text === '' ? 'delete' : 'insertText', false, text);
}

export function CodeEditor({ value, onChange, onRun, marks = [], breakpoints = [], onToggleBreakpoint, activeLine = null, breakpointLabel, completions = [], locale, ariaLabel, testId, ref }: CodeEditorProps) {
  const [text, setText] = useState(value);
  const [caret, setCaret] = useState<Caret>({ line: 0, column: 0 });
  const [focused, setFocused] = useState(false);
  const [popup, setPopup] = useState<{ prefix: string; items: Completion[]; active: number; at: Caret } | null>(null);
  const area = useRef<HTMLTextAreaElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const reported = useRef(value);
  const current = useRef(value);
  const timer = useRef<number | null>(null);
  const report = useRef(onChange);
  report.current = onChange;

  const flush = useCallback((): string => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (current.current !== reported.current) {
      reported.current = current.current;
      report.current(current.current);
    }
    return current.current;
  }, []);

  // Text that arrives from outside (another board, an example, an undo of the project) replaces what is shown.
  useEffect(() => {
    if (value === reported.current) return;
    reported.current = value;
    current.current = value;
    setText(value);
    setPopup(null);
  }, [value]);

  useEffect(() => () => void flush(), [flush]);

  const reveal = useCallback((line: number): void => {
    const element = scroller.current;
    if (!element) return;
    const top = TOP_PADDING + line * LINE_HEIGHT;
    if (top < element.scrollTop + LINE_HEIGHT) element.scrollTop = Math.max(0, top - 3 * LINE_HEIGHT);
    else if (top + 2 * LINE_HEIGHT > element.scrollTop + element.clientHeight) element.scrollTop = top - element.clientHeight + 4 * LINE_HEIGHT;
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      goTo(line, column = 1) {
        const element = area.current;
        if (!element) return;
        const position = positionOf(current.current, line, column);
        element.focus({ preventScroll: true });
        element.setSelectionRange(position, position);
        setCaret(caretOf(current.current, position));
        reveal(line - 1);
      },
      reveal: (line) => reveal(line - 1),
      focus: () => area.current?.focus({ preventScroll: true }),
      selected: () => {
        const { selectionStart: start, selectionEnd: end } = area.current ?? { selectionStart: 0, selectionEnd: 0 };
        const from = caretOf(current.current, start).line + 1;
        // A selection that ends at the very beginning of a line does not reach into it.
        const last = caretOf(current.current, end);
        return { from, to: Math.max(from, last.column === 0 && end > start ? last.line : last.line + 1) };
      },
      flush,
    }),
    [flush, reveal],
  );

  const lines = useMemo(() => text.split('\n'), [text]);
  const python = useMemo(() => isPython(text), [text]);
  const comments = useMemo(() => commentStates(lines, python), [lines, python]);
  /** One step of indentation and the mark of a comment. */
  const [step, remark] = python ? ['    ', '#'] : ['  ', '//'];
  const markedLines = useMemo(() => new Map(marks.map((mark) => [mark.line, mark])), [marks]);

  const updateSuggestions = (source: string, position: number): void => {
    const at = caretOf(source, position);
    const prefix = wordBefore(source, position);
    const line = source.split('\n', at.line + 1)[at.line] ?? '';
    const follows = /^\w/.test(line.slice(at.column));
    const items = follows || insideTextOrComment(line, at.column, comments[at.line] ?? false, python) ? [] : suggestionsFor(prefix, source, completions, undefined, python);
    setPopup(items.length > 0 ? { prefix, items, active: 0, at: { line: at.line, column: at.column - prefix.length } } : null);
  };

  const change = (element: HTMLTextAreaElement): void => {
    current.current = element.value;
    setText(element.value);
    setCaret(caretOf(element.value, element.selectionStart));
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, CHANGE_DELAY_MS);
  };

  const accept = (completion: Completion, prefix: string): void => {
    const element = area.current;
    if (!element) return;
    const end = element.selectionStart;
    element.setSelectionRange(end - prefix.length, end);
    const call = completion.signature !== undefined && element.value.charAt(end) !== '(';
    insert(call ? `${completion.label}()` : completion.label);
    if (call && completion.signature !== '') element.setSelectionRange(element.selectionStart - 1, element.selectionStart - 1);
    setPopup(null);
  };

  /** Runs an edit over all lines the selection touches and keeps those lines selected. */
  const editLines = (element: HTMLTextAreaElement, edit: (lines: string[]) => string[]): void => {
    const source = element.value;
    const { selectionStart, selectionEnd } = element;
    const start = source.lastIndexOf('\n', selectionStart - 1) + 1;
    const lastTouched = selectionEnd > selectionStart && source.charAt(selectionEnd - 1) === '\n' ? selectionEnd - 1 : selectionEnd;
    const nextBreak = source.indexOf('\n', lastTouched);
    const end = nextBreak < 0 ? source.length : nextBreak;
    const before = source.slice(start, end).split('\n');
    const after = edit(before);
    const replacement = after.join('\n');
    if (replacement === before.join('\n')) return;
    element.setSelectionRange(start, end);
    insert(replacement);
    if (selectionStart === selectionEnd) {
      const shift = (after[0]?.length ?? 0) - (before[0]?.length ?? 0);
      const position = Math.max(start, selectionStart + shift);
      element.setSelectionRange(position, position);
    } else {
      element.setSelectionRange(start, start + replacement.length);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    const element = event.currentTarget;
    const { selectionStart: from, selectionEnd: to, value: source } = element;
    const command = event.ctrlKey || event.metaKey;

    if (command && event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      flush();
      onRun?.();
      return;
    }
    // The shortcut itself belongs to the application (save); the text must be in the project before.
    if (command && event.key.toLowerCase() === 's') {
      flush();
      return;
    }
    if (command && (event.key === '/' || event.code === 'NumpadDivide' || (event.shiftKey && event.code === 'Digit7'))) {
      event.preventDefault();
      event.stopPropagation();
      editLines(element, (selected) => {
        const written = selected.filter((line) => line.trim() !== '');
        const off = written.length > 0 && written.every((line) => line.trimStart().startsWith(remark));
        return selected.map((line) => (line.trim() === '' ? line : off ? line.replace(python ? /^(\s*)# ?/ : /^(\s*)\/\/ ?/, '$1') : line.replace(/^(\s*)/, `$1${remark} `)));
      });
      return;
    }
    if (command && event.key === ' ') {
      event.preventDefault();
      updateSuggestions(source, from);
      return;
    }
    if (command || event.altKey) return;

    if (popup) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : popup.items.length - 1;
        setPopup({ ...popup, active: (popup.active + step) % popup.items.length });
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const chosen = popup.items[popup.active];
        if (chosen) {
          event.preventDefault();
          accept(chosen, popup.prefix);
          return;
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setPopup(null);
        return;
      }
    }

    if (event.key === 'Tab') {
      event.preventDefault();
      const several = source.slice(from, to).includes('\n');
      if (event.shiftKey) editLines(element, (selected) => selected.map((line) => line.replace(python ? /^(?: {1,4}|\t)/ : /^(?: {1,2}|\t)/, '')));
      else if (several) editLines(element, (selected) => selected.map((line) => (line === '' ? line : step + line)));
      else insert(' '.repeat(step.length - (caretOf(source, from).column % step.length)));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const start = source.lastIndexOf('\n', from - 1) + 1;
      const line = source.slice(start, from);
      const indent = /^[ \t]*/.exec(line)?.[0] ?? '';
      const opens = python ? /[:{([]\s*(?:#.*)?$/.test(line) : /[{(]\s*(?:\/\/.*)?$/.test(line);
      const closes = /^[ \t]*[})]/.test(source.slice(to));
      insert(`\n${indent}${opens ? step : ''}`);
      if (opens && closes) {
        const position = element.selectionStart;
        insert(`\n${indent}`);
        element.setSelectionRange(position, position);
      }
      return;
    }
    if (event.key === 'Backspace' && from === to && from > 0) {
      const before = source.charAt(from - 1);
      if (PAIRS[before] !== undefined && source.charAt(from) === PAIRS[before]) {
        event.preventDefault();
        element.setSelectionRange(from - 1, from + 1);
        insert('');
        return;
      }
      const start = source.lastIndexOf('\n', from - 1) + 1;
      const lead = source.slice(start, from);
      if (lead.length >= 2 && lead.length % 2 === 0 && lead.trim() === '' && !lead.includes('\t')) {
        event.preventDefault();
        element.setSelectionRange(from - 2, from);
        insert('');
      }
      return;
    }
    if (event.key.length !== 1) return;

    if (from === to && CLOSERS.has(event.key) && source.charAt(from) === event.key) {
      // The bracket the editor closed itself is typed over.
      event.preventDefault();
      element.setSelectionRange(from + 1, from + 1);
      setCaret(caretOf(source, from + 1));
      return;
    }
    if (event.key === '}' && from === to) {
      const start = source.lastIndexOf('\n', from - 1) + 1;
      const lead = source.slice(start, from);
      if (lead.length >= 2 && lead.trim() === '') {
        event.preventDefault();
        element.setSelectionRange(from - Math.min(2, lead.length), from);
        insert('}');
        return;
      }
    }
    const closer = PAIRS[event.key];
    if (closer !== undefined) {
      if (from !== to) {
        event.preventDefault();
        const selected = source.slice(from, to);
        insert(`${event.key}${selected}${closer}`);
        element.setSelectionRange(from + 1, from + 1 + selected.length);
        return;
      }
      const quote = event.key === '"' || event.key === "'";
      const next = source.charAt(from);
      const free = next === '' || /[\s)\]};,]/.test(next);
      if (free && !(quote && /[\w"'\\]/.test(source.charAt(from - 1)))) {
        event.preventDefault();
        insert(`${event.key}${closer}`);
        element.setSelectionRange(from + 1, from + 1);
      }
    }
  };

  const digits = Math.max(2, String(lines.length).length);
  return (
    <div className="nl-code" ref={scroller} data-focused={focused}>
      <div className="nl-code__gutter" aria-hidden="true" style={{ width: `calc(${digits}ch + 26px)` }}>
        {lines.map((_, index) => {
          const mark = markedLines.get(index + 1);
          return (
            <div
              key={index}
              className="nl-code__number"
              data-mark={mark?.tone}
              data-current={focused && caret.line === index ? 'true' : undefined}
              data-breakpoint={breakpoints.includes(index + 1) ? 'true' : undefined}
              data-active={activeLine === index + 1 ? 'true' : undefined}
              data-line={index + 1}
              title={mark?.message ?? breakpointLabel}
              onMouseDown={
                onToggleBreakpoint &&
                ((event) => {
                  event.preventDefault();
                  onToggleBreakpoint(index + 1);
                })
              }
            >
              {index + 1}
            </div>
          );
        })}
      </div>
      <div className="nl-code__body">
        {focused && <i className="nl-code__current" style={{ top: TOP_PADDING + caret.line * LINE_HEIGHT }} />}
        {activeLine !== null && activeLine > 0 && <i className="nl-code__active" style={{ top: TOP_PADDING + (activeLine - 1) * LINE_HEIGHT }} />}
        {marks.map((mark) => (
          <i key={`${mark.line}:${mark.column}:${mark.message}`} className="nl-code__mark" data-tone={mark.tone} style={{ top: TOP_PADDING + (mark.line - 1) * LINE_HEIGHT }} />
        ))}
        <pre className="nl-code__text" aria-hidden="true">
          {lines.map((line, index) => (
            <CodeLine key={index} text={line} inComment={comments[index] ?? false} python={python} />
          ))}
        </pre>
        <textarea
          ref={area}
          className="nl-code__input"
          value={text}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          aria-label={ariaLabel}
          data-testid={testId}
          onChange={(event) => {
            const typed = event.nativeEvent instanceof InputEvent && event.nativeEvent.inputType === 'insertText';
            change(event.currentTarget);
            if (typed || popup) updateSuggestions(event.currentTarget.value, event.currentTarget.selectionStart);
          }}
          onKeyDown={onKeyDown}
          onSelect={(event) => {
            const next = caretOf(event.currentTarget.value, event.currentTarget.selectionStart);
            setCaret((previous) => (previous.line === next.line && previous.column === next.column ? previous : next));
            if (popup && (next.line !== popup.at.line || next.column < popup.at.column)) setPopup(null);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setPopup(null);
            flush();
          }}
        />
        {popup && focused && (
          <ul className="nl-code__popup" role="listbox" style={{ top: TOP_PADDING + (popup.at.line + 1) * LINE_HEIGHT + 2, left: `calc(${popup.at.column}ch + 4px)` }}>
            {popup.items.map((item, index) => (
              <li
                key={item.label}
                role="option"
                aria-selected={index === popup.active}
                onMouseDown={(event) => {
                  event.preventDefault();
                  accept(item, popup.prefix);
                }}
              >
                <span>
                  {item.label}
                  {item.signature !== undefined && <em>({item.signature})</em>}
                </span>
                <small>{item.detail[locale]}</small>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
