import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, Client, newGame, nextStates, person, startTestServer, type Players, type TestServer } from './helpers.ts';
import { DEFAULT_ROOM_TIMING } from '../src/rooms.ts';

let server: TestServer;
const clients: Client[] = [];

before(async () => {
  // This fixture jumps ahead by 754 seconds to check the persisted game duration, not timer expiry.
  server = await startTestServer({ newGame, timing: { ...DEFAULT_ROOM_TIMING, turnMs: 900_000, responseMs: 800_000 } });
});

after(async () => {
  for (const client of clients) client.close();
  await server.close();
});

/** A new connection that has said hello, as a new guest or with the token of an earlier one. */
async function hello(who: { name: string } | { token: string }) {
  const client = await Client.connect(server.url);
  clients.push(client);
  client.send({ type: 'hello', ...who });
  const { token } = await client.next('welcome');
  return { client, token };
}

test('a game survives a server restart in mid-turn, is finished by its players, and leaves only a summary', async (t) => {
  // Only the clock is scripted, for the duration of the game.
  const startedAt = Date.UTC(2026, 0, 1);
  t.mock.timers.enable({ apis: ['Date'], now: startedAt });

  const ada = await hello({ name: 'Ada' });
  const bo = await hello({ name: 'Bo' });
  ada.client.send({ type: 'createRoom', countriesToWin: 3 });
  const { code } = await ada.client.next('room');
  bo.client.send({ type: 'joinRoom', code });
  await ada.client.next('room');
  const lobby = await bo.client.next('room');
  ada.client.send({ type: 'startGame' });

  // Seat 0 plays its first turn; seat 1 starts its own, then acts once more: shutdown also saves that last action.
  let players: Players = [ada.client, bo.client];
  let states = await nextStates(players);
  while (states[0].view.turn.player === 0) states = await act(players, states);
  states = await act(players, states);
  const beforeShutdown = states;
  assert.equal(states[0].view.turn.player, 1);

  await server.restart();

  // Each player is back in their seat, whoever connects first, with the game as it was at shutdown.
  // Nobody is connected to a restored game: the first one back sees the other disconnected until they come.
  const boAgain = await hello({ token: bo.token });
  const alone = await boAgain.client.next('room');
  assert.deepEqual(alone.players, [{ ...person('Ada'), status: 'disconnected' }, person('Bo')]);
  const boState = await boAgain.client.next('state');
  const adaAgain = await hello({ token: ada.token });
  players = [adaAgain.client, boAgain.client];
  assert.deepEqual(await players[0].next('room'), { ...lobby, you: 0 });
  assert.deepEqual(await players[1].next('room'), lobby);
  states = [await players[0].next('state'), boState];
  const withoutClock = ({ deadline: _deadline, serverTime: _serverTime, ...state }: (typeof states)[number]) => state;
  assert.deepEqual(states.map(withoutClock), beforeShutdown.map(withoutClock));

  t.mock.timers.setTime(startedAt + 754_000);
  for (let step = 0; states[0].view.phase.kind !== 'over'; step++) {
    assert.ok(step < 100, 'the scripted game is short');
    states = await act(players, states);
  }
  assert.deepEqual(states[0].view.phase, { kind: 'over', winner: 0 });

  // A finished game is not restored: after another restart its players are in no room.
  await server.restart();
  const later = await hello({ token: ada.token });
  later.client.send({ type: 'createRoom', countriesToWin: 5 });
  assert.equal((await later.client.next('room')).countriesToWin, 5);

  assert.equal((await server.db`select from room_snapshots`).length, 0);
  const accounts = await server.db<{ id: string; name: string }[]>`select id, name from accounts`;
  const player = (name: string) => ({ account: accounts.find((account) => account.name === name)!.id, name });
  const summaries = await server.db`select players, countries_to_win, winner, duration_seconds from game_summaries`;
  assert.deepEqual(
    [...summaries],
    [{ players: [player('Ada'), player('Bo')], countries_to_win: 3, winner: 0, duration_seconds: 754 }],
  );
});
