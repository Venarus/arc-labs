/**
 * Between the page of a board, which is a frame of its own, and the running simulation: takes the requests of the
 * frame to the board and its replies back. Also keeps the board told of the state of the air.
 */
import type { BoardWebAnswer, BoardWebRequest } from '@notreda/core/src/shared/ipc';
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { Id } from '@notreda/shared';
import { airwavesOf, networkPort, networkStore, NETWORK_EXTENSION, readAnswers, type OwnAnswer } from '../../../integration/network/network';
import { dispatchSafely } from '../../app/actions';
import { bridge, session } from '../../app/services';
import { simulationStore } from '../../app/stores';

/** The board whose page is shown; null follows the first board that serves one. */
export const networkView = createStore<{ board: Id | null }>({ board: null });

const waiting = new Map<number, Id>();

/** The board that is looked at: the chosen one, or the first with a server, or the first on the network. */
export function shownBoard(): Id | null {
  const { boards } = networkStore.getState();
  const { board } = networkView.getState();
  if (board && boards[board]) return board;
  const ids = Object.keys(boards);
  return ids.find((id) => (boards[id]?.ports.length ?? 0) > 0) ?? ids[0] ?? null;
}

const refuse = (id: number, reason: string): void => bridge.app.answerBoardWeb({ id, status: 0, type: 'text/plain', body: reason });

function ask(request: BoardWebRequest): void {
  const board = shownBoard();
  if (!board || simulationStore.getState().status !== 'running' || !networkPort.transmit(board, { webRequest: `${JSON.stringify(request)}\n` })) {
    refuse(request.id, 'no-network');
    return;
  }
  waiting.set(request.id, board);
}

function passReplies(): void {
  if (waiting.size === 0) return;
  const { boards } = networkStore.getState();
  for (const [id, board] of waiting) {
    const reply = boards[board]?.replies.find((entry) => entry.id === id);
    if (!reply) continue;
    waiting.delete(id);
    bridge.app.answerBoardWeb(reply as BoardWebAnswer);
  }
}

/** Every board on the network hears of changed conditions; the others are told when they start. */
function tellBoards(publish?: { topic: string; text: string }): void {
  const state = networkStore.getState();
  const air = airwavesOf(state, publish);
  for (const board of Object.keys(state.boards)) networkPort.transmit(board, { airwaves: air });
}

export function setOnline(online: boolean): void {
  networkStore.setState({ online });
  tellBoards();
}

export function publishMessage(topic: string, text: string): void {
  if (topic.trim() !== '') tellBoards({ topic: topic.trim(), text });
}

/** The own sites belong to the project: they are saved with it and can be undone. */
export function setAnswers(answers: readonly OwnAnswer[], coalesceKey?: string): void {
  const value = answers.length > 0 ? { answers: answers.map(({ url, body }) => ({ url, body })) } : undefined;
  dispatchSafely(() => session.dispatch({ type: 'extensions/set', key: NETWORK_EXTENSION, value }, { label: 'network/answers', ...(coalesceKey ? { coalesceKey: `network:${coalesceKey}` } : {}) }));
}

export function startNetwork(): void {
  bridge.app.onBoardWebRequest(ask);
  networkStore.subscribe(passReplies);
  let stored: unknown;
  session.subscribe(() => {
    const document = session.getDocument();
    const extension = document?.extensions?.[NETWORK_EXTENSION];
    if (extension === stored) return;
    stored = extension;
    networkStore.setState({ answers: readAnswers(document) });
    tellBoards();
  });
  simulationStore.subscribe(() => {
    const { status } = simulationStore.getState();
    if (waiting.size === 0 || status === 'running' || status === 'paused') return;
    for (const id of waiting.keys()) refuse(id, 'no-network');
    waiting.clear();
  });
}
