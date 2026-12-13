type SessionWarning =
  | 'audio_unavailable'
  | 'card_animation_unavailable'
  | 'haptics_unavailable'
  | 'invite_share_failed'
  | 'locale_unavailable'
  | 'settings_save_failed'
  | 'solo_save_unavailable'
  | 'tutorial_preference_unavailable'
  | 'tutorial_unavailable';

export type SocketWarning = 'socket_open_failed' | 'socket_send_failed' | 'socket_close_failed' | 'socket_message_invalid';
type OperationalWarning = SessionWarning | SocketWarning | 'online_storage_unavailable';
const warned = new Set<SessionWarning>();

/** Local only: warnings accept fixed events, not messages, exceptions or contextual fields. */
export function warnOperational(event: OperationalWarning): void {
  try { console.warn({ source: 'atlas', event }); } catch { /* Diagnostics are nonfatal too. */ }
}

/** One local warning per capability per app session. */
export function warnOnce(event: SessionWarning): void {
  if (warned.has(event)) return;
  warned.add(event);
  warnOperational(event);
}
