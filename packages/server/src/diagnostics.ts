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
