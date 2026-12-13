# 0001: Keep one game authority per mode

**Recorded 2026-12-13 · Existing implementation**

Use the [shared engine](../../packages/engine/src/engine.ts) for legal actions, state transitions and player views. In [solo play](../../packages/app/src/solo/solo.ts) the device runs the game; online, the [room server](../../packages/server/src/rooms.ts) owns the full state and applies only a current, legal action for the requesting seat. The app renders a seat-specific view and sends intents; even the room host does not decide game state. [Bots](../../packages/bots/src/bot.ts) choose from the view and legal actions given to them, not from hidden state.

This keeps rules consistent across modes without putting hidden information or online legality in the app. A rule change belongs in the engine; online checks such as membership, versions and deadlines belong in the room server. The server persists [PostgreSQL snapshots](../../packages/server/src/db.ts) at game start and turn boundaries. In an active game it also persists a permanent seat release, even mid-turn, before acknowledging the departure. There is no action-by-action journal; an online reconnect after a restart may see an earlier state.
