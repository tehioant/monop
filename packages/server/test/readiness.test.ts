import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { registerReadiness } from '../src/readiness.ts';

test('readiness returns a bland 200 after the database check succeeds', async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  let checks = 0;
  registerReadiness(app, async () => { checks++; });

  const response = await app.inject('/readyz');
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(response.json(), { status: 'ready' });
  assert.equal(checks, 1);
});

test('readiness returns a bland 503 after the database check rejects', async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  registerReadiness(app, async () => { throw Error('private database connection details'); });

  const response = await app.inject('/readyz');
  assert.equal(response.statusCode, 503);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(response.json(), { status: 'unavailable' });
});

test('readiness fails closed on a stalled check and does not enqueue another probe', async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  const check = Promise.withResolvers<void>();
  let checks = 0;
  registerReadiness(app, () => { checks++; return check.promise; }, 10);

  for (let i = 0; i < 2; i++) {
    const response = await app.inject('/readyz');
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), { status: 'unavailable' });
  }
  assert.equal(checks, 1);
});
