import type { EventEmitter } from 'node:events';
import { info, warn } from './diagnostics.ts';

export function registerShutdown(signals: EventEmitter, close: () => Promise<void>, exit: (code: number) => void): void {
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    info('shutdown_started');
    const timeout = Promise.withResolvers<'shutdown_timeout'>();
    const timer = setTimeout(() => timeout.resolve('shutdown_timeout'), 10_000);
    try {
      const failure = await Promise.race([close(), timeout.promise]);
      if (failure) warn(failure);
      else info('shutdown_complete');
      exit(failure ? 1 : 0);
    } catch {
      warn('shutdown_failed');
      exit(1);
    } finally {
      clearTimeout(timer);
    }
  };
  signals.on('SIGINT', shutdown);
  signals.on('SIGTERM', shutdown);
}
