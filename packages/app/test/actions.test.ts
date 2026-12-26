import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame, viewFor, type Action, type PlayerView } from '@atlas/engine';
import { actionLabel, groupActions, logLine, promptText, shownCards } from '../src/table/actions.ts';

const names = ['You', 'Bot 1', 'Bot 2'];

/** An action or a phase the table has no wording or control of its own for. */
const unknown = <T>(value: object) => value as T;

test('actions are labelled from their type and card', () => {
  const label = (action: Action) => actionLabel(action, names);
  assert.equal(label({ type: 'draw' }), 'Draw from the deck');
  assert.equal(label({ type: 'discard', card: 'rio-de-janeiro' }), 'Discard Rio de Janeiro');
  assert.equal(label({ type: 'lay', card: 'paris' }), 'Lay Paris');
  assert.equal(label({ type: 'bank', card: 'coin-2-1' }), 'Bank Coin 2');
  assert.equal(label({ type: 'play', card: 'windfall-1' }), 'Play Windfall');
  assert.equal(label({ type: 'play', card: 'debt-1', target: 2 }), 'Play Debt (target: Bot 2)');
  assert.equal(label({ type: 'lay', card: 'wild-egypt-italy', country: 'italy' }), 'Lay Wild Egypt/Italy (country: Italy)');
  assert.equal(label({ type: 'reassign', card: 'wild-any-1', country: 'uk' }), 'Reassign Wild Any (country: Thailand)');
  assert.equal(label({ type: 'play', card: 'raid-1', target: 1, city: 'lyon' }), 'Play Raid (target: Bot 1, city: Lyon)');
  assert.equal(label({ type: 'decline' }), 'Decline');
  assert.equal(label({ type: 'endTurn' }), 'End turn');
});

test('an action type the table does not know is still labelled with everything it carries', () => {
  const embargo = unknown<Action>({ type: 'tradeEmbargo', card: 'windfall-1', target: 2, city: 'lyon' });
  assert.equal(actionLabel(embargo, names), 'Trade embargo Windfall (target: Bot 2, city: Lyon)');
  const blockade = unknown<Action>({ type: 'blockade', target: 1, country: 'uk', cost: { coins: 2 } });
  assert.equal(actionLabel(blockade, names), 'Blockade (target: Bot 1, country: Thailand, cost: coins: 2)');
});

test('log entries name the player, when there is one', () => {
  assert.equal(logLine({ type: 'lay', card: 'paris', player: 1 }, names), 'Bot 1: Lay Paris');
  assert.equal(logLine({ type: 'reshuffle' }, names), 'Reshuffle');
  assert.equal(logLine({ type: 'gameOver', winner: 0 }, names), 'Game over (winner: You)');
  assert.equal(logLine({ type: 'gameOver', winner: null }, names), 'Game over (winner: none)');
  assert.equal(logLine({ type: 'pay', card: 'coin-5-1', player: 2 }, names), 'Bot 2: Pay Coin 5');
});

test('the prompt says who the game waits on, and for what', () => {
  const view = viewFor(createGame({ players: 3, countriesToWin: 3 }, 1), 0);
  const during = (phase: object) => promptText({ ...view, phase: unknown<PlayerView['phase']>(phase) }, names);
  assert.equal(promptText(view, names), 'Your turn (plays left: 3)');
  assert.equal(during({ kind: 'draw', player: 0, remaining: 2 }), 'Your turn: draw 2 from the deck');
  assert.equal(during({ kind: 'play', player: 0 }), 'Your turn (plays left: 3)');
  assert.equal(during({ kind: 'play', player: 2 }), 'Bot 2 is playing…');
  assert.equal(during({ kind: 'pay', player: 0, receiver: 1, owed: 3 }), 'Your move: pay (receiver: Bot 1, owed: 3)');
  assert.equal(
    during({ kind: 'veto', player: 0, effect: { take: { type: 'play', card: 'raid-1', target: 0, city: 'lyon' } }, queue: [] }),
    'Your move: veto (effect: take: Play Raid (target: You, city: Lyon), queue: none)',
  );
  assert.equal(during({ kind: 'over', winner: null }), 'Game over');
});

test('every legal action is offered once: on its card if the viewer can tap it, else as a button', () => {
  const state = createGame({ players: 2, countriesToWin: 3 }, 1);
  state.players[0] = { hand: ['paris', 'coin-1-2', 'coin-1-3'], bank: ['coin-1-1'],
    table: [{ country: 'egypt', cities: ['cairo'], upgrades: [] }] };
  state.players[1]!.hand = ['coin-2-1'];
  // One action per place a card of the viewer's can be, one on a card the table does not draw, one with no card.
  const legal: Action[] = [
    { type: 'lay', card: 'paris' },
    { type: 'bank', card: 'paris' },
    { type: 'discard', card: 'coin-1-2' },
    { type: 'pay', card: 'coin-1-1' },
    { type: 'pay', card: 'cairo' },
    { type: 'pay', card: 'coin-2-1' },
    { type: 'endTurn' },
  ];

  const { byCard, general } = groupActions(viewFor(state, 0), legal);
  assert.deepEqual([...byCard], [
    ['paris', [legal[0], legal[1]]],
    ['coin-1-2', [legal[2]]],
    ['coin-1-1', [legal[3]]],
    ['cairo', [legal[4]]],
  ]);
  assert.deepEqual(general, [legal[5], legal[6]]);
});

test('only the viewer’s hand and public holdings are shown, never spent cards, other hands or the deck', () => {
  const state = createGame({ players: 2, countriesToWin: 3 }, 1);
  state.players[0] = { hand: ['coin-1-2', 'coin-1-3'], bank: [],
    table: [{ country: 'egypt', cities: ['cairo', 'alexandria'], upgrades: ['upgrade-1'] }] };
  state.players[1] = { hand: ['tokyo'], bank: ['coin-2-1'], table: [] };
  state.discard = ['windfall-1'];
  const view = viewFor(state, 0);
  assert.equal(view.discardTop, 'windfall-1');
  const expected = ['cairo', 'alexandria', 'upgrade-1', 'coin-2-1', ...view.hand];
  assert.deepEqual([...shownCards(view)].sort(), expected.sort());
  assert.equal(view.hand.length, 2);
});
