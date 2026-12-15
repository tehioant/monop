import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyAction,
  IllegalActionError,
  viewFor,
  type GameState,
} from "../src/index.ts";

test("a city received as payment can complete a country and win the game", () => {
  // One play left. The receiver needs both opposing cities to win.
  const game: GameState = {
    options: { players: 2, countriesToWin: 3 },
    rng: 1,
    deck: ["coin-2-1"],
    market: ["coin-3-1", "coin-3-2", "coin-3-3"],
    discard: [],
    log: [],
    phase: { kind: "play", player: 1 },
    turn: { player: 1, played: 2 },
    players: [
      {
        hand: ["coin-1-1"],
        bank: [],
        table: [
          { country: "egypt", cities: ["cairo"], upgrades: [] },
          { country: "australia", cities: ["sydney"], upgrades: [] },
        ],
      },
      {
        hand: ["debt-1"],
        bank: [],
        table: [
          {
            country: "france",
            cities: ["paris", "lyon", "marseille"],
            upgrades: [],
          },
          { country: "egypt", cities: ["alexandria"], upgrades: [] },
          { country: "australia", cities: ["melbourne"], upgrades: [] },
        ],
      },
    ],
  };
  assert.equal(viewFor(game, 0).phase.kind, "play");
  assert.throws(
    () => applyAction(game, 0, { type: "endTurn" }),
    IllegalActionError,
  );
  const next = applyAction(game, 1, {
    type: "play",
    card: "debt-1",
    target: 0,
  });
  const view = viewFor(next, 0);
  assert.equal(view.players[1]!.table.filter((s) => s.complete).length, 3);
  assert.deepEqual(view.phase, { kind: "over", winner: 1 });
  assert.deepEqual(view.players[0]!.table, []);
  assert.deepEqual(view.log.slice(-3), [
    { type: "pay", card: "cairo", player: 0 },
    { type: "pay", card: "sydney", player: 0 },
    { type: "gameOver", winner: 1 },
  ]);
});
