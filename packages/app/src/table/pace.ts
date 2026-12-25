// Pacing: the states of a game shown one at a time, each long enough to be followed, however fast they come in
// (bots answer at once, and online a bot's whole turn arrives as a burst). Pure: the clock is always passed in.

import type { LogEntry, PlayerId } from '@atlas/engine';

export interface Pace<T> {
  /** The state on screen. */
  shown: T;
  /** When it has had its time on screen and the next one may replace it. */
  until: number;
  /** The states that came in since, oldest first. */
  waiting: readonly Step<T>[];
}

export interface Timing {
  /** How long the state stays on screen before the next one, in ms. */
  hold: number;
  /** It does not wait for the state on screen to have had its time: the result of the viewer's own move. */
  urgent: boolean;
}

interface Step<T> extends Timing {
  state: T;
}

export function start<T>(state: T): Pace<T> {
  return { shown: state, until: 0, waiting: [] };
}

/** A state comes in at `now`: shown at once if nothing is in its way, after the ones before it otherwise. */
export function push<T>(pace: Pace<T>, state: T, timing: Timing, now: number): Pace<T> {
  // Only a newly received own response may interrupt an already shown step, never queued steps.
  const until = timing.urgent && pace.waiting.length === 0 ? now : pace.until;
  const queued = [...pace.waiting, { state, ...timing }];
  // Keep every state. Large bursts share a six-second catch-up budget; final results keep their dwell.
  const perStep = Math.max(1, 6000 - Math.max(0, until - now)) / queued.length;
  const waiting = queued.map((step) => ({
    ...step, hold: step.hold === OVER_MS ? step.hold : Math.min(step.hold, perStep),
  }));
  return advance({ ...pace, until, waiting }, now);
}

/** The pace at `now`: the next state is on screen if its time has come. To call again at `until`. */
export function advance<T>(pace: Pace<T>, now: number): Pace<T> {
  const [next, ...waiting] = pace.waiting;
  if (!next || now < pace.until) return pace;
  return { shown: next.state, until: now + next.hold, waiting };
}

/** True once the latest state is on screen and has had its time there. */
export function settled<T>(pace: Pace<T>, now: number): boolean {
  return pace.waiting.length === 0 && now >= pace.until;
}

/** Steps with nothing to look at: a card drawn face down, a turn ended, an answer declined. */
const QUICK: readonly LogEntry['type'][] = ['draw', 'endTurn', 'decline'];
export const QUICK_MS = 350;
export const STEP_MS = 700;
/** The last state of a game stays up before the results. */
export const OVER_MS = 1500;

export type Seats = readonly { bot: boolean; status?: string }[];

/** How to pace the state that `entries` led to, for the player at seat `viewer`: the log entries added since the state before. */
export function timing(entries: readonly LogEntry[], viewer: PlayerId, seats?: Seats): Timing {
  const urgent = entries.some((entry) => 'player' in entry && entry.player === viewer);
  if (entries.some((entry) => entry.type === 'gameOver')) return { hold: OVER_MS, urgent };
  const hold = entries.every((entry) => QUICK.includes(entry.type)) ? QUICK_MS : STEP_MS;
  // Without a room (solo or tutorial), every opponent is a bot.
  const bot = entries.some((entry) => {
    if (!('player' in entry)) return false;
    const seat = seats?.[entry.player];
    return !seats || seat?.bot || seat?.status === 'bot-replaced';
  });
  return { hold: bot && !urgent ? hold * 2 : hold, urgent };
}
