# 0002: Version the room contract and resend full player views

**Recorded 2026-12-13 · Existing implementation**

Use the shared [room protocol](../../packages/server/src/protocol.ts) for JSON messages on [`/ws`](../../packages/server/src/server.ts). Its `v` field versions the message contract (currently `3`); incompatible changes bump it, and `unsupported_version` keeps a stable shape so the receiving app can signal an update. The [app decoder](../../packages/app/src/online/session.ts) and its [wire validators](../../packages/app/src/online/wire.ts) check incoming shapes, not game legality. Update both peers for incompatible changes.

`stateVersion` is separate: an intent carries the revision it was chosen from, and the [room server](../../packages/server/src/rooms.ts) rejects a stale intent. While synced, the app accepts a repeat or the next state; a gap prompts `resync`. The first state after a new connection or resync replaces the app's copy, even if its version is lower. Sending a full **player view** rather than patches costs more per update, but lets the app recover without replaying missed actions or receiving the full game state.
