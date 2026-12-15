import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyAction,
  createGame,
  legalActions,
  viewFor,
  type CardId,
  type LogEntry,
} from "@atlas/engine";
import { createBot, DIFFICULTIES, type Difficulty } from "../src/index.ts";

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

/**
 * Plays a game to its end, seat `i` by a bot of level `levels[i]`, checking every choice: it is legal, and a
 * wild city just moved is not moved again.
 */
function playGame(
  levels: Difficulty[],
  countriesToWin: number,
  seed: number,
  cards?: CardId[],
): { winner: number | null; log: LogEntry[] } {
  const bots = levels.map((level) => createBot(level, seed));
  let state = createGame({ players: levels.length, countriesToWin }, seed, {
    deck: cards,
  });
  let moved: CardId | undefined;
  for (let step = 0; step < 2000; step++) {
    const { phase, log } = viewFor(state, 0);
    if (phase.kind === "over") return { winner: phase.winner, log };
    const legal = legalActions(state, phase.player);
    const action = bots[phase.player]!(viewFor(state, phase.player), legal);
    assert.ok(
      legal.includes(action),
      `not a legal action: ${JSON.stringify(action)}`,
    );
    if (action.type === "reassign")
      assert.notEqual(
        action.card,
        moved,
        `${action.card} moved twice in a row`,
      );
    moved = action.type === "reassign" ? action.card : undefined;
    state = applyAction(state, phase.player, action);
  }
  throw new Error("The game did not end");
}

test("at every level a bot returns one of the legal actions, in every phase, until the game is over", () => {
  for (const level of DIFFICULTIES) {
    const seen = new Set<string>();
    // As many seeds as it takes for every kind of choice to come up with the current card data.
    for (let seed = 1; seed <= 8; seed++) {
      const { log } = playGame(
        Array.from({ length: 2 + (seed % 4) }, () => level),
        seed % 2 ? 3 : 5,
        seed,
      );
      for (const entry of log) seen.add(entry.type);
    }
    // Draw source, plays, payment, veto responses, wild city moves and discard all came up.
    for (const type of [
      "draw",
      "drawMarket",
      "lay",
      "bank",
      "play",
      "pay",
      "decline",
      "reassign",
      "discard",
    ]) {
      assert.ok(seen.has(type), `${level}: no ${type}`);
    }
  }
});

test("a bot is deterministic for a given seed", () => {
  const levels = [...DIFFICULTIES];
  const first = playGame(levels, 3, 7);
  assert.deepEqual(first, playGame(levels, 3, 7));
  assert.notDeepEqual(first.log, playGame(levels, 3, 8).log);
});

test("over a fixed set of seeds, hard wins more often than normal, and normal more often than easy", () => {
  const wins = { easy: 0, normal: 0, hard: 0 };
  // Three-player games with one bot of each level; every deal is played with each level in each seat.
  for (const seed of SEEDS) {
    for (let shift = 0; shift < 3; shift++) {
      const levels = DIFFICULTIES.map(
        (_, seat) => DIFFICULTIES[(seat + shift) % 3]!,
      );
      const { winner } = playGame(levels, 5, seed);
      if (winner !== null) wins[levels[winner]!]++;
    }
  }
  assert.ok(
    wins.hard > wins.normal && wins.normal > wins.easy,
    JSON.stringify(wins),
  );
});

test("with no card left to draw, bots play out the cards they would otherwise keep, and the game ends", () => {
  const cards = [
    "veto-1",
    "veto-2",
    "seizure-1",
    "raid-1",
    "wild-any-1",
    "veto-3",
    "seizure-2",
    "raid-2",
    "toll-1",
    "paris",
  ];
  for (const level of DIFFICULTIES)
    assert.equal(playGame([level, level], 3, 1, cards).winner, null);
});
