import Fastify, { type FastifyLoggerOptions } from "fastify";

export function localMetricsHook(
  env: NodeJS.ProcessEnv,
  write: (line: string) => void = console.log,
) {
  if (env.NODE_ENV !== "development" || env.LOCAL_METRICS !== "1")
    return undefined;

  let requests = 0;
  let totalMs = 0;
  return async (
    _request: unknown,
    { elapsedTime }: { elapsedTime: number },
  ) => {
    requests++;
    totalMs += elapsedTime;
    const meanMs = Number((totalMs / requests).toFixed(2));
    write(JSON.stringify({ event: "local_http", requests, meanMs }));
  };
}

export function createServerApp(stream?: FastifyLoggerOptions["stream"]) {
  const app = Fastify({
    logController: new Fastify.LogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    // Fastify would otherwise bind its generated request ID to the request logger.
    childLoggerFactory: (logger) => logger,
    logger: {
      level: "warn",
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
          if (level !== 40 && level !== 50 && level !== 60) return "";
          return JSON.stringify({ level, event: "fastify_internal" }) + "\n";
        },
      },
    },
  });
  const metrics = localMetricsHook(process.env);
  if (metrics) app.addHook("onResponse", metrics);
  return app;
}

const warningEvents = [
  "room_write_failed",
  "room_expiry_retry",
  "room_bot_fallback",
  "room_progress_paused",
  "socket_operation_failed",
  "startup_failed",
  "shutdown_timeout",
  "shutdown_failed",
] as const;

/** Only fixed event names cross the log boundary. Do not pass an error, identifier, or context object. */
export function warn(event: (typeof warningEvents)[number]): void {
  if (warningEvents.includes(event))
    console.warn(JSON.stringify({ level: "warn", event }));
}

const lifecycleEvents = [
  "server_listening",
  "shutdown_started",
  "shutdown_complete",
  "socket_opened",
  "socket_closed",
  "room_created",
  "room_started",
  "room_finished",
  "room_expired",
  "room_restored",
  "room_resumed",
] as const;

export function info(event: (typeof lifecycleEvents)[number]): void {
  if (lifecycleEvents.includes(event))
    console.info(JSON.stringify({ level: "info", event }));
}
