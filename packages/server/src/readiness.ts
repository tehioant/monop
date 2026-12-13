import type { FastifyInstance } from 'fastify';

export function registerReadiness(app: FastifyInstance, checkDatabase: () => Promise<void>, timeoutMs = 1000): void {
  let pending: Promise<boolean> | undefined;
  const probe = () => pending ??= new Promise<boolean>((resolve) => {
    // A timed-out check retains its slot until the query settles, so probes cannot pile up in the pool.
    const timer = setTimeout(() => resolve(false), timeoutMs);
    const finish = (ready: boolean) => {
      clearTimeout(timer);
      pending = undefined;
      resolve(ready);
    };
    void Promise.resolve().then(checkDatabase).then(() => finish(true), () => finish(false));
  });

  app.get('/readyz', async (_request, reply) => {
    const ready = await probe();
    return reply.header('cache-control', 'no-store').code(ready ? 200 : 503)
      .send({ status: ready ? 'ready' : 'unavailable' });
  });
}
