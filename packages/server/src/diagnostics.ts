import Fastify, { type FastifyLoggerOptions } from 'fastify';

export function createServerApp(stream?: FastifyLoggerOptions['stream']) {
  return Fastify({
    logController: new Fastify.LogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    // Fastify would otherwise bind its generated request ID to the request logger.
    childLoggerFactory: logger => logger,
    logger: {
      level: 'warn',
      base: null,
      timestamp: false,
      stream,
      hooks: {
        // Discard all call arguments before Pino can serialize requests, errors or raw messages.
        logMethod(_args, method, level) {
          if (level >= 40) method.call(this, {});
        },
        // Child bindings are serialized separately; only these fixed fields may reach the stream.
        streamWrite(line) {
          const { level } = JSON.parse(line) as { level?: unknown };
          if (level !== 40 && level !== 50 && level !== 60) return '';
          return JSON.stringify({ level, event: 'fastify_internal' }) + '\n';
        },
      },
    },
  });
}

const warningEvents = [
  'room_write_failed',
  'room_expiry_retry',
  'room_bot_fallback',
  'room_progress_paused',
  'socket_operation_failed',
] as const;

/** Only fixed event names cross the log boundary. Do not pass an error, identifier, or context object. */
export function warn(event: (typeof warningEvents)[number]): void {
  if (warningEvents.includes(event)) console.warn(JSON.stringify({ level: 'warn', event }));
}
