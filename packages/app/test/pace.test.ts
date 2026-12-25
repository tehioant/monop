import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogEntry } from '@atlas/engine';
import { advance, OVER_MS, push, QUICK_MS, settled, start, STEP_MS, timing, type Pace } from '../src/table/pace.ts';

const step = { hold: 700, urgent: false };
const quick = { hold: 350, urgent: false };
const own = { hold: 700, urgent: true };

/** What is on screen at each of `times`, the clock moved by hand. */
function watch(pace: Pace<string>, times: number[]): string[] {
  return times.map((now) => (pace = advance(pace, now)).shown);
}

test('a burst of states is shown one at a time, each for its own time, none skipped', () => {
  let pace = start('dealt');
  assert.equal(settled(pace, 0), true);

  // A bot's whole turn comes in at once, long after the first state was shown.
  pace = push(pace, 'drew', quick, 1000);
  pace = push(pace, 'laid', step, 1000);
  pace = push(pace, 'ended', quick, 1000);
  assert.equal(pace.shown, 'drew', 'the first is shown at once: the state before it had its time');

  assert.deepEqual(watch(pace, [1349, 1350, 2049, 2050, 2399]), ['drew', 'laid', 'laid', 'ended', 'ended']);
  pace = advance(advance(pace, 1350), 2050);
  assert.equal(settled(pace, 2399), false, 'the last state still has to be seen');
  assert.equal(settled(pace, 2400), true);
});

test('a clock read late shows the next state, not the one after it', () => {
  const pace = push(push(push(start('a'), 'b', step, 0), 'c', step, 0), 'd', step, 0);
  assert.equal(advance(pace, 60_000).shown, 'c');
  assert.equal(advance(advance(pace, 60_000), 60_699).shown, 'c');
  assert.equal(advance(advance(pace, 60_000), 60_700).shown, 'd');
});

test("the viewer's own move is shown at once, but never ahead of the states before it", () => {
  // A bot's move has just been shown; the viewer answers before its time is up.
  const answered = push(push(start('a'), 'bot played', step, 0), 'I paid', own, 100);
  assert.equal(answered.shown, 'I paid');
  assert.equal(answered.until, 800);

  const behind = push(push(push(start('a'), 'b', step, 0), 'c', step, 0), 'mine', own, 100);
  assert.deepEqual(watch(behind, [100, 700, 701, 1400]), ['b', 'c', 'c', 'mine'], 'queued c must actually remain on screen before mine');
});

for (const count of [12, 100]) {
  test(`all ${count} substantive burst states remain ordered with bounded catch-up and final dwell`, () => {
    let pace = start('initial');
    for (let i = 0; i < count; i++) pace = push(pace, String(i), step, 0);
    pace = push(pace, 'over', { hold: OVER_MS, urgent: false }, 0);
    const shown = [pace.shown]; let now = 0;
    while (pace.waiting.length) {
      assert.ok(pace.until > now, 'every state has a positive display interval');
      now = pace.until;
      pace = advance(pace, now);
      shown.push(pace.shown);
    }
    assert.deepEqual(shown, [...Array.from({ length: count }, (_, i) => String(i)), 'over']);
    assert.ok(now <= 6000, 'a prepared burst catches up within six seconds without deleting steps');
    assert.equal(pace.until, now + OVER_MS);
    assert.equal(settled(pace, pace.until - 1), false);
    assert.equal(settled(pace, pace.until), true);
  });
}

test('one advance never consumes a substantive state before an urgent follower', () => {
  const pace = { shown: 'a', until: 700, waiting: [{ state: 'bank', ...step }, { state: 'own pay', ...own }] };
  const next = advance(pace, 700);
  assert.equal(next.shown, 'bank');
  assert.deepEqual(next.waiting.map(({ state }) => state), ['own pay']);
  assert.equal(advance(next, 701).shown, 'bank', 'queued urgency must not erase the newly shown step');
  assert.equal(advance(next, 1400).shown, 'own pay');
});

test('a step is timed by what happened in it', () => {
  const entry = (type: string, player?: number) => ({ type, player }) as LogEntry;
  assert.deepEqual(timing([entry('draw', 1)], 0), { hold: 700, urgent: false });
  assert.deepEqual(timing([entry('endTurn', 1)], 0), { hold: 700, urgent: false });
  assert.deepEqual(timing([entry('lay', 1)], 0), { hold: 1400, urgent: false });
  assert.deepEqual(timing([{ type: 'reshuffle' }, entry('draw', 1)], 0), { hold: 1400, urgent: false });
  const room = [{ bot: false }, { bot: false }, { bot: true }, { bot: false, status: 'bot-replaced' }];
  assert.equal(timing([entry('draw', 1)], 0, room).hold, QUICK_MS);
  assert.equal(timing([entry('lay', 1)], 0, room).hold, STEP_MS);
  assert.equal(timing([entry('lay', 2)], 0, room).hold, 1400);
  assert.equal(timing([entry('lay', 3)], 0, room).hold, 1400);
  assert.deepEqual(timing([entry('lay', 1)], 1), { hold: STEP_MS, urgent: true });
  assert.deepEqual(timing([entry('lay', 1), { type: 'gameOver', winner: 1 }], 0), { hold: OVER_MS, urgent: false });
});
