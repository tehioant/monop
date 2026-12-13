import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import { createServerApp } from '../src/diagnostics.ts';

test('Fastify emits only fixed diagnostic records without request or child data', async (t) => {
  let output = '';
  const stream = new Writable({ write(chunk, _encoding, done) { output += chunk.toString(); done(); } });
  const app = createServerApp(stream);
  t.after(() => app.close());

  app.get('/quiet', () => { throw Error('fake-quiet-error'); });
  app.post('/probe', async (req, reply) => {
    const child = req.log.child({ account: 'fake-child-account' }).child(
      { reqId: 'fake-child-id', event: 'fake-event' }, { level: 'info', msgPrefix: 'fake-prefix' },
    );
    child.info('fake-suppressed-info');
    child.warn(
      { req, res: reply, body: req.body, headers: req.headers, url: req.url, err: Error('fake-log-error') },
      'fake-message %s', 'fake-format-argument',
    );
    reply.send({ status: 'ok' });
    reply.send({ status: 'ignored' }); // Fastify warns about the duplicate send with the request URL in its error.
    throw Error('fake-late-error'); // Fastify logs this rejected handler after the reply is sent.
  });

  assert.equal((await app.inject('/quiet')).statusCode, 500);
  assert.equal(output, '');
  const response = await app.inject({
    method: 'POST', url: '/probe?code=fake-url-code',
    headers: { authorization: 'Bearer fake-auth', cookie: 'token=fake-cookie', 'request-id': 'fake-request-id' },
    payload: { account: 'fake-body-account' },
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ok' });
  assert.doesNotMatch(output, /fake-/);
  assert.ok(output.endsWith('\n'));
  assert.deepEqual(output.trimEnd().split('\n').map(line => JSON.parse(line)), [
    { level: 40, event: 'fastify_internal' },
    { level: 40, event: 'fastify_internal' },
    { level: 50, event: 'fastify_internal' },
  ]);
});