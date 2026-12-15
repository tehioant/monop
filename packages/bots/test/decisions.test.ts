import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyAction,
  CARDS,
  RULES,
  createGame,
  legalActions,
  viewFor,
  type Action,
  type GameState,
  type PlayerState,
} from "@atlas/engine";
import { createBot, DIFFICULTIES, type Difficulty } from "../src/index.ts";

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

// Supply the decision point, not the preceding turns. Keep every card in one zone.
function position(players: PlayerState[], player = 0): GameState {
  const used = new Set(
    players.flatMap((p) => [
      ...p.hand,
      ...p.bank,
      ...p.table.flatMap((s) => s.cities),
    ]),
  );
  const deck = CARDS.map((c) => c.id).filter((id) => !used.has(id));
  return {
    options: { players: players.length, countriesToWin: 3 },
    rng: 1,
    players,
    market: deck.splice(0, RULES.marketSize),
    deck,
    discard: [],
    log: [],
    phase: { kind: "play", player },
    turn: { player, played: 0 },
  };
}

/** What a bot of that level, made with each of the seeds, chooses for the player the game is waiting on. */
function choices(
  state: GameState,
  level: Difficulty,
  among = (_: Action) => true,
): Action[] {
  if (state.phase.kind === "over") throw new Error("No decision");
  const view = viewFor(state, state.phase.player);
  const legal = legalActions(state, view.viewer).filter(among);
  return SEEDS.map((seed) => createBot(level, seed)(view, legal));
}

const all = (action: Action) => SEEDS.map(() => action);
const END: Action = { type: "endTurn" };

test("the difficulty levels are listed, easiest first, and each gives a bot", () => {
  assert.deepEqual(DIFFICULTIES, ["easy", "normal", "hard"]);
  for (const difficulty of DIFFICULTIES)
    assert.equal(typeof createBot(difficulty, 1), "function");
  assert.throws(() => createBot("grandmaster" as never, 1), RangeError);
});

test("a bot moves a wild city only where it completes more; an easy bot is sometimes careless, a hard one never", () => {
  const state = position([
    {
      hand: ["coin-1-2", "coin-1-3"],
      bank: ["coin-1-1"],
      table: [
        { country: "france", cities: ["wild-any-1"], upgrades: [] },
        { country: "egypt", cities: ["cairo"], upgrades: [] },
      ],
    },
    { hand: ["coin-2-1"], bank: [], table: [] },
  ]);
  state.turn.played = 3;
  // No play left: the wild city can move to any country, or the turn can end.
  const toEgypt: Action = {
    type: "reassign",
    card: "wild-any-1",
    country: "egypt",
  };
  assert.deepEqual(choices(state, "hard"), all(toEgypt));
  const easy = choices(state, "easy");
  const careless = easy.filter((action) => action.type === "endTurn").length;
  assert.ok(
    0 < careless && careless < SEEDS.length / 2,
    `${careless} careless choices`,
  );
  assert.deepEqual(
    easy.filter((action) => action.type !== "endTurn"),
    all(toEgypt).slice(careless),
  );

  // Egypt is complete: moving the wild city again would gain nothing.
  assert.deepEqual(choices(applyAction(state, 0, toEgypt), "hard"), all(END));
});

test("a hard bot looks after its bank, keeps its Veto for a Seizure and pays in coin", () => {
  const opening = position(
    [
      { hand: ["levy-1", "seizure-1"], bank: [], table: [] },
      {
        hand: [
          "cairo",
          "alexandria",
          "veto-1",
          "coin-2-1",
          "coin-5-1",
          "coin-1-1",
        ],
        bank: [],
        table: [],
      },
    ],
    1,
  );
  // With nothing banked, coin comes before cities for a hard bot. A normal bot lays first.
  assert.deepEqual(
    choices(opening, "hard"),
    all({ type: "bank", card: "coin-5-1" }),
  );
  assert.ok(
    choices(opening, "normal").filter((action) => action.type === "lay")
      .length >
      SEEDS.length / 2,
  );
  const state = position([
    { hand: ["seizure-1"], bank: [], table: [] },
    {
      hand: ["veto-1", "coin-5-1", "coin-1-1"],
      bank: ["coin-2-1"],
      table: [
        { country: "egypt", cities: ["cairo", "alexandria"], upgrades: [] },
      ],
    },
  ]);
  state.turn.played = 1;
  const amount = RULES.levyAmount;
  state.phase = {
    kind: "veto",
    player: 1,
    target: 1,
    vetoes: 0,
    queue: [],
    effect: { amount },
  };
  // A Levy is not worth the Veto. An easy bot spends it on whatever comes first.
  assert.deepEqual(choices(state, "hard"), all({ type: "decline" }));
  assert.ok(
    choices(state, "easy").filter((action) => action.type === "play").length >
      SEEDS.length / 2,
  );
  state.phase = {
    kind: "pay",
    player: 1,
    receiver: 0,
    owed: amount,
    amount,
    queue: [],
  };
  // The Levy can be paid with the coin or with a city of the complete country.
  assert.deepEqual(
    choices(state, "hard"),
    all({ type: "pay", card: "coin-2-1" }),
  );
  const seizure = position([
    { hand: ["coin-2-2"], bank: ["coin-2-1"], table: [] },
    {
      hand: ["veto-1", "coin-5-1", "coin-1-1"],
      bank: [],
      table: [
        { country: "egypt", cities: ["cairo", "alexandria"], upgrades: [] },
      ],
    },
  ]);
  seizure.turn.played = 2;
  seizure.phase = {
    kind: "veto",
    player: 1,
    target: 1,
    vetoes: 0,
    queue: [],
    effect: {
      take: { type: "play", card: "seizure-1", target: 1, country: "egypt" },
    },
  };
  assert.deepEqual(
    choices(seizure, "hard"),
    all({ type: "play", card: "veto-1" }),
  );
});

test("a hard bot aims at the leader; a normal bot does not tell two opponents who can pay apart", () => {
  const state = position([
    { hand: ["debt-1"], bank: [], table: [] },
    { hand: ["coin-1-1"], bank: ["coin-5-1"], table: [] },
    {
      hand: ["coin-1-2"],
      bank: ["coin-5-2"],
      table: [
        { country: "egypt", cities: ["cairo", "alexandria"], upgrades: [] },
      ],
    },
  ]);
  const debt = (action: Action) =>
    action.type === "play" && action.card === "debt-1";
  assert.deepEqual(
    choices(state, "hard", debt),
    all({ type: "play", card: "debt-1", target: 2 }),
  );
  const targets = new Set(
    choices(state, "normal", debt).map(
      (action) => action.type === "play" && action.target,
    ),
  );
  assert.deepEqual(targets, new Set([1, 2]));
});

test("a bot chooses among actions it does not know, and fails when asked out of turn", () => {
  const state = createGame({ players: 2, countriesToWin: 3 }, 1);
  const unknown = [
    { type: "someLaterRule", target: 1 },
    { type: "another" },
  ] as unknown as Action[];
  const chosen = SEEDS.map((seed) =>
    createBot("hard", seed)(viewFor(state, 0), unknown),
  );
  assert.deepEqual(new Set(chosen), new Set(unknown));
  assert.throws(() =>
    createBot("hard", 1)(viewFor(state, 1), legalActions(state, 1)),
  );
});
