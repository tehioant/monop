import { randomInt } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import websocket from '@fastify/websocket';
import { createBot, type Bot, type Difficulty } from '@atlas/bots';
import { createGame, type GameOptions, type GameState } from '@atlas/engine';
import type { WebSocket } from 'ws';
import type { ProviderAdapters } from './account/flows.ts';
import { accountRoutes } from './account/routes.ts';
import {
  createAccount,
  discardSnapshot,
  eraseAccount,
  findAccount,
  finishGame,
  identityStore,
  loadSnapshots,
  openDatabase,
  renameAccount,
  saveSnapshot,
  type Sql,
} from './db.ts';
import { createServerApp, info, warn } from './diagnostics.ts';
import { HEARTBEAT_MS, MAX_NAME_LENGTH, PROTOCOL_VERSION, type ServerMessage } from './protocol.ts';
import { registerReadiness } from './readiness.ts';
import { redactPlayers, Rejection, Rooms, type Member, type Player, type RoomStore, type RoomTiming } from './rooms.ts';

export interface ServerOptions {
  databaseUrl: string;
  /** 0 picks a free port. */
  port: number;
  host: string;
  /** How a room's game is created. Defaults to a randomly seeded game; scripted games pass their own. */
  newGame?: (options: GameOptions) => GameState;
  /** Who plays the bot seats. Defaults to bots of level `BOT_LEVEL`, seeded at random; scripted games pass their own. */
  bot?: Bot;
  timing?: RoomTiming;
  providers?: ProviderAdapters;
}

export interface Server {
  port: number;
  close(): Promise<void>;
}

/** The level of the bots a host seats: the middle one, as a solo game starts with. */
const BOT_LEVEL: Difficulty = 'normal';
const MAX_MESSAGE_BYTES = 16 * 1024;
const SERVICE_RESTART = 1012;

/** Serializes snapshot writes, finalization and deletion on the same queue. */
export function roomWrites(sql: Sql) {
  let queued = Promise.resolve();
  const write = <T>(query: () => Promise<T>, reportFailure = true): Promise<T> => {
    const result = queued.then(query);
    queued = result.then(() => {}, () => {
      if (reportFailure) warn('room_write_failed');
    });
    return result;
  };
  const erasures = new Set<{ erased?: string }>();
  // Any write captured during erasure is queued behind it and rechecks that exact outcome.
  const sanitizeAfterPendingErasures = () => {
    const pending = [...erasures];
    return (players: Player[]) => pending.reduce((current, { erased }) => erased ? redactPlayers(current, erased) : current, players);
  };
  return {
    save(snapshot: Parameters<RoomStore['save']>[0]) {
      const sanitize = sanitizeAfterPendingErasures();
      return write(() => saveSnapshot(sql, { ...snapshot, players: sanitize(snapshot.players) }));
    },
    finish(code: string, summary: Parameters<RoomStore['finish']>[1]) {
      const sanitize = sanitizeAfterPendingErasures();
      void write(() => finishGame(sql, code, { ...summary, players: sanitize(summary.players) }));
    },
    discard: (code: string) => write(() => discardSnapshot(sql, code), false),
    async erase(purge: () => Promise<string | undefined>, committed: (id: string) => void): Promise<boolean> {
      const outcome: { erased?: string } = {};
      erasures.add(outcome);
      try {
        return await write(async () => {
          outcome.erased = await purge();
          if (!outcome.erased) return false;
          committed(outcome.erased);
          return true;
        }, false);
      } finally { erasures.delete(outcome); }
    },
    drain: () => queued,
  };
}

/** Tracks all authenticated sockets, even ones that aren't currently in a room. */
export function accountConnections() {
  let revision = 0;
  const connected = new Map<string, Set<() => void>>();
  return {
    revision: () => revision,
    track(id: string, revoke: () => void) {
      const sockets = connected.get(id) ?? new Set();
      sockets.add(revoke);
      connected.set(id, sockets);
      return () => { sockets.delete(revoke); if (!sockets.size && connected.get(id) === sockets) connected.delete(id); };
    },
    erase(id: string) {
      revision++;
      for (const revoke of connected.get(id) ?? []) revoke();
      connected.delete(id);
    },
  };
}

/**
 * Starts the game server: one WebSocket endpoint, `/ws`, speaking the protocol of `protocol.ts`.
 * The games that were in progress when the previous server stopped are restored from their last snapshot.
 */
export async function startServer(options: ServerOptions): Promise<Server> {
  const { port, host } = options;
  const sql = await openDatabase(options.databaseUrl);

  const store = roomWrites(sql);
  const connections = accountConnections();
  const rooms = new Rooms(
    options.newGame ?? ((gameOptions) => createGame(gameOptions, randomInt(2 ** 32))),
    // A bot keeps nothing from one decision to the next, so one is made for each, with its own seed.
    options.bot ?? ((view, legal) => createBot(BOT_LEVEL, randomInt(2 ** 32))(view, legal)),
    store,
    await loadSnapshots(sql),
    options.timing,
  );

  const app = createServerApp();
  await app.register(websocket, { options: { maxPayload: MAX_MESSAGE_BYTES } });
  registerReadiness(app, async () => { await sql`select 1`; });
  await app.register(async (account) => {
    account.setErrorHandler((error, _req, reply) => {
      const clientError = typeof error === 'object' && error && 'statusCode' in error &&
        typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500;
      reply.header('cache-control', 'no-store').code(clientError ? 400 : 503).send({ error: 'account_unavailable' });
    });
    const apple = options.providers?.apple;
    accountRoutes(account, options.providers ?? {}, identityStore(sql), (token, cancelFlows) => store.erase(
      () => eraseAccount(sql, token, apple?.revoke?.bind(apple)),
      id => { cancelFlows(id); connections.erase(id); rooms.eraseAccount(id); },
    ));
  });
  // The connections heard from since the last sweep. One that is not among them at the next sweep is taken for
  // dead and closed, which is how the server learns of a connection lost without a goodbye.
  const heard = new Set<WebSocket>();
  app.get('/ws', { websocket: true }, (socket) => serve(socket, sql, rooms, () => heard.add(socket), connections));
  const sweep = setInterval(() => {
    for (const socket of app.websocketServer.clients) if (!heard.has(socket)) socket.terminate();
    heard.clear();
  }, 2 * HEARTBEAT_MS);
  await app.listen({ port, host });
  return {
    port: (app.server.address() as AddressInfo).port,
    async close() {
      clearInterval(sweep);
      await closeRoomResources(rooms, store, async () => {
        // Send the restart code before the websocket plugin sends its default close.
        for (const socket of app.websocketServer.clients) {
          try { socket.close(SERVICE_RESTART); }
          catch { warn('socket_operation_failed'); socket.terminate(); }
        }
        await app.close();
      }, () => sql.end());
    },
  };
}

export async function closeRoomResources(
  rooms: Rooms,
  store: ReturnType<typeof roomWrites>,
  closeConnections: () => Promise<void>,
  closeStore: () => Promise<void>,
): Promise<void> {
  rooms.stop();
  // A slow closing handshake must not consume the time available for checkpoints.
  const results = await Promise.allSettled([Promise.try(closeConnections), rooms.snapshotActive(), rooms.finishExpiry()]);
  await store.drain();
  await closeStore();
  for (const result of results) if (result.status === 'rejected') throw result.reason;
}

/** One client connection. Commands run in order; transport heartbeats are independent. */
export function serve(socket: WebSocket, sql: Sql, rooms: Rooms, alive: () => void,
  connections = accountConnections()): void {
  if (rooms.stopped) return socket.close(SERVICE_RESTART);
  info('socket_opened');
  let member: Member | undefined;
  let untrack: (() => void) | undefined;
  let revoked = false;
  let queue = Promise.resolve();
  alive();

  let warned = false;
  const warnOnce = () => {
    if (warned) return;
    warned = true;
    warn('socket_operation_failed');
  };
  const close = () => { try { socket.close(); } catch { warnOnce(); } };
  const send = (message: ServerMessage): void => {
    try {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ v: PROTOCOL_VERSION, ...message }));
    } catch { warnOnce(); close(); }
  };

  const accepting = () => !rooms.stopped && socket.readyState === socket.OPEN;
  const hello = async (token: unknown, name: unknown): Promise<void> => {
    if (member) throw new Rejection('bad_message', 'Already said hello');
    const wanted = typeof name === 'string' ? name.trim().slice(0, MAX_NAME_LENGTH) : '';
    if (token !== undefined && (typeof token !== 'string' || !token.length || token.length > 128)) {
      throw new Rejection('invalid_token', 'Unknown token');
    }
    let revision = connections.revision();
    let account: { id: string; token: string; name: string };
    if (typeof token === 'string') {
      const known = await findAccount(sql, token);
      if (!known) throw new Rejection('invalid_token', 'Unknown token');
      if (wanted && wanted !== known.name && accepting()) await renameAccount(sql, known.id, wanted);
      account = { token, id: known.id, name: wanted || known.name };
    } else {
      const guest = wanted || 'Guest';
      account = { name: guest, ...(await createAccount(sql, guest)) };
    }
    while (accepting()) {
      const pending = rooms.pendingDeparture(account.id);
      if (pending) { await pending; continue; }
      if (revision === connections.revision()) break;
      // Deletion could have committed while hello was waiting for SQL or a seat change.
      revision = connections.revision();
      const known = await findAccount(sql, account.token);
      if (!known) throw new Rejection('invalid_token', 'Unknown token');
    }
    if (!accepting()) return;
    untrack = connections.track(account.id, () => { revoked = true; close(); });
    member = { account: account.id, name: account.name, send, close };
    send({ type: 'welcome', token: account.token, name: account.name, resumed: rooms.playing(account.id) });
    rooms.resume(member);
  };

  const handle = async (message: Record<string, unknown>): Promise<void> => {
    if (revoked || rooms.stopped) return;
    if (message.type === 'hello') return hello(message.token, message.name);
    if (!member) throw new Rejection('bad_message', 'Say hello first');
    switch (message.type) {
      case 'createRoom':
        return rooms.create(member, message.countriesToWin);
      case 'joinRoom':
        return rooms.join(member, message.code);
      case 'addBot':
        return rooms.addBot(member);
      case 'removePlayer':
        return rooms.remove(member, message.seat);
      case 'startGame':
        return rooms.start(member);
      case 'leaveRoom':
        try { await rooms.depart(member); }
        catch { send({ type: 'error', code: 'leave_failed', message: 'Could not leave the room. Try again.' }); }
        return;
      case 'intent':
        return rooms.intent(member, message.stateVersion, message.action);
      case 'resync':
        return rooms.resync(member);
      default:
        throw new Rejection('bad_message', 'Unknown message type');
    }
  };

  const report = (error: unknown): void => {
    if (error instanceof Rejection) return send({ type: 'error', code: error.code, message: error.message });
    warnOnce();
    send({ type: 'error', code: 'internal', message: 'Internal error' });
  };
  socket.on('message', (data) => {
    if (rooms.stopped) return;
    alive();
    let message: Record<string, unknown>;
    try { message = parse(data.toString()); }
    catch (error) {
      queue = queue.then(() => report(error));
      return;
    }
    if (message.type === 'ping') return send({ type: 'pong' });
    queue = queue.then(() => handle(message)).catch(report);
  });
  socket.on('close', () => {
    untrack?.();
    info('socket_closed');
    queue = queue.then(() => {
      if (member) rooms.leave(member);
    }).catch(() => { warnOnce(); });
  });
}

function parse(text: string): Record<string, unknown> {
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    throw new Rejection('bad_message', 'Not JSON');
  }
  if (typeof message !== 'object' || message === null) throw new Rejection('bad_message', 'Not a JSON object');
  if ((message as Record<string, unknown>).v !== PROTOCOL_VERSION) {
    throw new Rejection('unsupported_version', `This server speaks protocol version ${PROTOCOL_VERSION}`);
  }
  return message as Record<string, unknown>;
}
