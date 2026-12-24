/** Draws blocks: steps, values and tests with their gaps. What a press or a change does is up to the card. */
import { createContext, use, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import type { SketchBoardInfo } from '@notreda/simulation';
import type { Block, Place } from '../../../integration/blocks/program';
import { specOf, type Slot, type StepSpec } from '../../../integration/blocks/spec';
import { pinChoices, type WiredUse } from '../../../integration/blocks/start';

export interface BlockActions {
  language: 'tr' | 'en';
  info: SketchBoardInfo;
  uses: readonly WiredUse[];
  selected: string | null;
  /** The block the pointer is over in the code. */
  marked: string | null;
  /** Where the block that is dragged would go. */
  place: Place | null;
  dragged: string | null;
  problems: ReadonlyMap<string, string>;
  emptyTest: string;
  emptyList: string;
  onPress(event: PointerEvent, block: Block): void;
  onSlot(block: string, slot: string, value: string): void;
}

export const BlockContext = createContext<BlockActions | null>(null);
function useBlocks(): BlockActions {
  const actions = use(BlockContext);
  if (!actions) throw new Error('Blocks are drawn inside of a BlockContext');
  return actions;
}

const stop = (event: PointerEvent): void => event.stopPropagation();

function Gap({ block, name, slot }: { block: Block; name: string; slot: Slot }) {
  const { language, info, uses, place, onSlot, emptyTest } = useBlocks();
  const content = block.slots[name] ?? '';
  const target = place?.kind === 'slot' && place.block === block.id && place.slot === name;
  const takes = slot.kind === 'test' ? 'test' : slot.kind === 'number' || slot.kind === 'text' ? 'value' : null;
  const change = (value: string): void => onSlot(block.id, name, value);
  let inner: ReactNode;
  if (typeof content !== 'string') inner = <BlockView block={content} />;
  else if (slot.kind === 'test') inner = <span className="nl-block__hole">{emptyTest}</span>;
  else if (slot.kind === 'choice' || slot.kind === 'pin') {
    const options = slot.kind === 'choice' ? slot.options.map(([value, turkish, english]) => ({ value, label: language === 'en' ? english : turkish })) : pinChoices(slot, info, uses).map(({ code, label }) => ({ value: code, label: label ? `${code} · ${label}` : code }));
    inner = (
      <select value={content} data-testid={`gap-${block.type}-${name}`} onPointerDown={stop} onChange={(event) => change(event.target.value)}>
        {!options.some((option) => option.value === content) && <option value={content}>{content || '—'}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  } else {
    inner = <input value={content} spellCheck={false} inputMode={slot.kind === 'number' ? 'decimal' : 'text'} list={slot.kind === 'name' ? 'nl-block-names' : undefined} data-testid={`gap-${block.type}-${name}`} data-kind={slot.kind} onPointerDown={stop} onChange={(event) => change(event.target.value)} />;
  }
  return (
    <span className={`nl-block__gap${target ? ' is-target' : ''}`} {...(takes ? { 'data-gap': `${block.id} ${name}`, 'data-takes': takes } : {})}>
      {inner}
    </span>
  );
}

/** The words of a block with its gaps between them. */
function Sentence({ block }: { block: Block }) {
  const { language } = useBlocks();
  const spec = specOf(block.type);
  const pieces = spec.text[language === 'en' ? 1 : 0].split(/(\{\w+\})/).filter((piece) => piece !== '');
  return (
    <>
      {pieces.map((piece, index) => {
        const name = /^\{(\w+)\}$/.exec(piece)?.[1];
        const slot = name ? (spec.slots as Record<string, Slot>)[name] : undefined;
        return name && slot ? <Gap key={name} block={block} name={name} slot={slot} /> : <span key={index}>{piece.trim()}</span>;
      })}
    </>
  );
}

export function StepList({ list, steps }: { list: string; steps: readonly Block[] }) {
  const { place, emptyList } = useBlocks();
  const here = place?.kind === 'list' && place.list === list;
  return (
    <div className="nl-steps" data-list={list}>
      {steps.map((step) => (
        <div key={step.id} className="nl-steps__item" data-step={step.id}>
          {here && place.before === step.id && <i className="nl-steps__mark" />}
          <BlockView block={step} />
        </div>
      ))}
      {here && place.before === null && <i className="nl-steps__mark" />}
      {steps.length === 0 && !here && <p className="nl-steps__empty">{emptyList}</p>}
    </div>
  );
}

export function BlockView({ block }: { block: Block }) {
  const { language, selected, marked, dragged, problems, onPress } = useBlocks();
  const spec = specOf(block.type);
  const problem = problems.get(block.id);
  const step = spec.shape === 'step' ? (spec as StepSpec) : null;
  const state = `${selected === block.id ? ' is-selected' : ''}${marked === block.id ? ' is-marked' : ''}${dragged === block.id ? ' is-dragged' : ''}${problem ? ' is-wrong' : ''}`;
  const Tag = step ? 'div' : 'span';
  return (
    <Tag className={`nl-block nl-block--${spec.shape}${state}`} data-category={spec.category} data-block={block.id} data-type={block.type} data-testid={`block-${block.type}`} title={problem} onPointerDown={(event) => onPress(event, block)}>
      <span className="nl-block__line">
        <Sentence block={block} />
      </span>
      {problem && step && <em className="nl-block__problem">{problem}</em>}
      {step?.body && <StepList list={`${block.id}.body`} steps={block.body ?? []} />}
      {step?.other && (
        <>
          <span className="nl-block__line">{step.other[language === 'en' ? 1 : 0]}</span>
          <StepList list={`${block.id}.other`} steps={block.other ?? []} />
        </>
      )}
    </Tag>
  );
}

/** A block under the pointer. */
export function Ghost({ block, style }: { block: Block; style: CSSProperties }) {
  return (
    <div className="nl-blocks__ghost" style={style}>
      <BlockView block={block} />
    </div>
  );
}
