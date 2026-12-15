# Room server

`src/rooms.ts` owns online seats, timers and game state. The engine defines legal moves. Keep client-facing messages in `src/protocol.ts`; send each player their own view, never the full state.

For HTTP metrics, run from `packages/server`:

```sh
node --test --test-reporter=tap test/local-metrics.test.ts
```

Expect one passing case for development-only counters. It calls the response hook with prepared inputs, without a listener or database. It cannot prove live readiness. For a separately approved live check, follow the [disposable room setup](../../README.md#4-optional-run-an-online-room-locally).