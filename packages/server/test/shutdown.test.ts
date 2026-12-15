import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { registerShutdown } from '../src/shutdown.ts';

test('termination signals share a single shutdown and exit only after cleanup', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signals = new EventEmitter();
  const gate = Promise.withResolvers<void>();
  const exits: number[] = [];
  let calls = 0;
  registerShutdown(signals, () => { calls++; return gate.promise; }, code => exits.push(code));
  signals.emit('SIGTERM');
  signals.emit('SIGINT');
  signals.emit('SIGTERM');
  assert.equal(calls, 1);
  assert.deepEqual(exits, []);
  gate.resolve();
  await new Promise(setImmediate);
  t.mock.timers.tick(10_000);
  assert.deepEqual(exits, [0]);
});

test('a stalled or failed shutdown exits nonzero within ten seconds without leaking details', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const warnings = t.mock.method(console, 'warn', () => {});
  for (const stalled of [true, false]) {
    const signals = new EventEmitter();
    const exits: number[] = [];
    const gate = Promise.withResolvers<void>();
    registerShutdown(signals, () => gate.promise, code => exits.push(code));
    signals.emit('SIGINT');
    if (stalled) {
      t.mock.timers.tick(9999);
      assert.deepEqual(exits, []);
      t.mock.timers.tick(1);
    } else gate.reject(Error('private database details'));
    await new Promise(setImmediate);
    assert.deepEqual(exits, [1]);
    gate.resolve();
    await new Promise(setImmediate);
    t.mock.timers.tick(10_000);
    assert.deepEqual(exits, [1]);
  }
  assert.deepEqual(warnings.mock.calls.map(call => call.arguments),
    ['shutdown_timeout', 'shutdown_failed'].map(event => [JSON.stringify({ level: 'warn', event })]));
});
