# Room server restart and recovery

## Diagnose

- Check [readiness](readiness.md): `GET /readyz` returns `200` after a successful database probe, `503` on failure or a one-second timeout. If unreachable, check the process and listener first. For `startup_failed`, check configuration (positive millisecond timers and `RESPONSE_MS` shorter than `TURN_MS`), port availability and PostgreSQL access. A successful probe does not establish that writes work.
- Compare event counts around the incident: `socket_opened` / `socket_closed`, `room_started` / `room_finished`, `room_restored` / `room_resumed`. `room_write_failed` means a write failed; `room_expiry_retry` means an abandoned room needs another deletion attempt. Check database availability and write permissions before restarting. Record revision, time window, status, exit code and fixed event names only. Never copy raw logs, credentials, player data, room codes or snapshots into a ticket.

## Restart

1. With operational approval, withdraw traffic and send `SIGTERM` (or `SIGINT`) to the **Node process**. Allow more than ten seconds before forced termination. `shutdown_started` means commands and clocks stop, sockets close with `1012` (service restart), and active games including mid-turn and disconnected games are checkpointed while connections close. Lobbies are not persisted.
2. Wait for exit before starting another writer. Expect `shutdown_complete` and exit 0. `shutdown_failed` or `shutdown_timeout` means exit 1. After an interrupted or failed write, only the last committed snapshot is available; recent moves can be lost. Do not clear the database or replay player actions.
3. Start one instance against the **same database**; restore traffic after `server_listening` and a successful probe. The app retries a lost game connection using the saved token and receives its seat’s current view. Clocks restart; an empty restored game expires after `ABANDONED_ROOM_MS` (default five minutes). `npm run dev:room` deletes its temporary database on exit, so it cannot demonstrate restart persistence.

## Reproduce without a service

From the [configured checkout](../README.md#1-set-up-the-checkout), run in Bash:

```sh
node --test --test-reporter=tap --test-name-pattern="shutdown|lifecycle records|prepared current snapshot|actual serve hello|readiness|Fastify emits" packages/server/test/{shutdown,lifecycle-component,reconnect-component,readiness,fastify-logging}.test.ts
```

Expect passing signal, checkpoint, failure, reconnect, diagnostics and readiness cases. They use prepared state, fake timers, mocked transports and database calls or in-process HTTP injection, not a live restart.
