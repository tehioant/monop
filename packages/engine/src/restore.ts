import { getCard, type CardId } from './cards.ts';
import type { GameState, LogEntry, PlayerId } from './types.ts';

type PreviousState = Omit<GameState, 'log'> & {
  market: CardId[];
  log: (LogEntry | { type: 'drawMarket'; player: PlayerId; card: CardId })[];
};

/** Keep pending draws and deck order intact when resuming a pre-deck-only checkpoint. */
export function restoreGame(state: GameState | PreviousState): GameState {
  if (!('market' in state)) return state;
  const { market, deck, log, ...rest } = state;
  market.forEach(getCard);
  return {
    ...rest,
    deck: [...deck, ...market],
    log: log.map(entry => entry.type === 'drawMarket' ? { type: 'draw', player: entry.player } : entry),
  };
}
