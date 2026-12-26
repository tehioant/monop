// The table, for solo and online play alike. It is driven only by one player's view and that player's
// legal actions, and holds no rules: a control exists exactly when the engine listed an action for it.

import type { Action, CardId, PlayerView } from '@atlas/engine';
import { Fragment, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from '../i18n/locale.tsx';
import type { Translate } from '../i18n/strings.ts';
import { RulesButton } from '../rules/RulesButton.tsx';
import { signal } from '../settings/feedback.ts';
import { warnOnce } from '../warnOnce.ts';
import { actionLabel, bankTotal, completeCount, groupActions, logLine, promptText, shownCards } from './actions.ts';
import { FLIGHT_MS, Flights, STAGGER_MS, type Flight, type Point } from './Flights.tsx';
import { sinceLastTurn } from './log.ts';
import { LogSheet } from './LogSheet.tsx';
import { cueBetween, movesBetween, type Cue, type Move, type Zone } from './moves.ts';
import { Button, CARD_HEIGHT, CARD_WIDTH, CardView, Chip, CountryView, DeckBack, Panel, shared, type Tappable } from './parts.tsx';
import { CardPanel, CardText, PayPanel, VetoPanel } from './Prompt.tsx';
import { cardPrompt, payPrompt, togglePay, vetoPrompt, type PayPrompt, type Picks } from './prompts.ts';
import { BackFan, Stacks } from './Stacks.tsx';
import { countryColor } from './theme.ts';

export interface TableProps {
  view: PlayerView;
  /** The viewer's legal actions in `view`; empty while the game waits on someone else. */
  legal: readonly Action[];
  /** Display names by seat. */
  names: readonly string[];
  /** Called with one of the elements of `legal`; explicit false refuses the action. */
  onAction: (action: Action) => boolean | void;
}

/** What the player has picked but not sent: all of it is dropped by a cancel, and nothing reaches the game. */
interface Selection {
  /** The view the picks were made in: authoritative corrections also invalidate them. */
  at: PlayerView;
  /** The card tapped last. Its text stays up for as long as the card is on the table, whatever happens in the game. */
  card: CardId | null;
  /** The targets picked for `card`. */
  picks: Picks;
  /** The cards picked to pay with, in order. */
  paying: readonly CardId[];
}

const NOTHING: Omit<Selection, 'at'> = { card: null, picks: {}, paying: [] };

/** What led to the view on screen from the one shown before it. */
interface Step {
  before: PlayerView;
  /** The cards to show moving. */
  moves: Move[];
  /** The event to play a sound and a haptic for. */
  cue: Cue | null;
}

/** The most log entries one action writes. A view further ahead of the last one is shown as it is, with no movement. */
const STEP_ENTRIES = 4;

function stepBetween(before: PlayerView, after: PlayerView): Step {
  const entries = after.log.length - before.log.length;
  if (entries < 1 || entries > STEP_ENTRIES) return { before: after, moves: [], cue: null };
  return { before, moves: movesBetween(before, after), cue: cueBetween(before, after) };
}

/** After the player has scrolled the board themselves, it is left where they put it for this long. */
const HANDS_OFF_MS = 4000;
/** Between two cards of the hand, and before the first. */
const HAND_GAP = -14;
const HAND_PADDING = 12;

interface Rect extends Point {
  width: number;
  height: number;
}

type Node = ComponentRef<typeof View>;

function measure(node: Node | null | undefined): Promise<Rect | undefined> {
  return new Promise((resolve) => {
    if (node) node.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
    else resolve(undefined);
  });
}

/** Where a place is drawn: the view that holds it, and how far across and down that view its cards are. */
function spot(zone: Zone, viewer: number): { anchor: string; across: number; down: number } {
  const [place, seat] = zone.split(':');
  if (seat === undefined) return { anchor: zone, across: 0.5, down: 0.5 };
  if (place !== 'hand') return { anchor: `seat:${seat}`, across: 0.25, down: 1 };
  // An opponent's hand is the fan above their name.
  return Number(seat) === viewer ? { anchor: 'hand', across: 0.5, down: 0.5 } : { anchor: `seat:${seat}`, across: 0.5, down: 0 };
}

// oxlint-disable-next-line max-lines-per-function -- Existing function; remove when split.
export function Table({ view, legal, names, onAction }: TableProps) {
  const t = useTranslation();
  const [selection, setSelection] = useState<Selection>({ ...NOTHING, at: view });
  const [logOpen, setLogOpen] = useState(false);
  const [seen, setSeen] = useState({ view, step: stepBetween(view, view) });
  const { step } = seen;
  const [flights, setFlights] = useState<Flight[]>([]);
  /** The views that cards fly between, measured when a card moves. */
  const anchors = useRef<Record<string, Node | null>>({});
  const anchor = (key: string) => (node: Node | null) => {
    anchors.current[key] = node;
  };
  const board = useRef<ComponentRef<typeof ScrollView>>(null);
  const hand = useRef<ComponentRef<typeof ScrollView>>(null);
  /** Where the board and the hand are scrolled to, and where each opponent is on the board. */
  const scrolled = useRef({ board: 0, height: 0, touched: 0, hand: 0, rows: {} as Record<number, { y: number; height: number }> });
  /** Confirmed payments still to send. */
  const [queue, setQueue] = useState<CardId[]>([]);
  // Corrections and resets invalidate confirmed intent before a later view can advance it.
  if (seen.view !== view) {
    setSeen({ view, step: stepBetween(seen.view, view) });
    if (view.log.length <= seen.view.log.length || view.viewer !== seen.view.viewer) setQueue([]);
  }
  /** One player at a time can show their exact holdings. */
  const [expanded, setExpanded] = useState<number | null>(null);
  const now = view.log.length;
  const fresh = selection.at === view;
  const { picks, paying } = fresh ? selection : NOTHING;
  const visibleCards = shownCards(view);
  const selected = selection.card !== null && visibleCards.has(selection.card) ? selection.card : null;
  const select = (change: Partial<Selection>) => setSelection({ card: selected, picks, paying, ...change, at: view });
  /** Sends an action; what was picked for it has served. */
  const send = (action: Action) => {
    select(NOTHING);
    return onAction(action);
  };

  const { byCard, general } = groupActions(view, legal);
  const pay = payPrompt(view, legal, paying, names, t);
  // The selected card is offered to play only if it was tapped in this very state of the game, and nothing is owed.
  const selectedActions = selected !== null && fresh && !pay ? byCard.get(selected) : undefined;
  const veto = vetoPrompt(view, legal, names, t);
  const opponents = view.players.map((_, i) => (view.viewer + i) % view.players.length).slice(1);
  const waitingOn = view.phase.kind === 'over' ? null : view.phase.player;

  // A payment of several cards goes out one card per view: the next once the game has answered the last.
  // A card the game no longer asks for (the debt is settled, the game is over) ends it.
  useEffect(() => {
    if (queue.length === 0) return;
    const next = legal.find((action) => action.type === 'pay' && action.card === queue[0]);
    setQueue(next ? queue.slice(1) : []);
    if (next && onAction(next) === false) setQueue([]);
  }, [now]);
  const confirmPayment = ([first, ...rest]: PayPrompt['actions']) => {
    setQueue(rest.map((action) => action.card));
    if (first && send(first) === false) setQueue([]);
  };

  /** Brings into view the opponent whose cards move and the card that reaches the viewer's hand. */
  const follow = (moves: readonly Move[]) => {
    const { rows, height, touched } = scrolled.current;
    const seats = moves.flatMap(({ from, to }) => [from, to]).map((zone) => Number(zone.split(':')[1]));
    const row = rows[seats.find((seat) => seat !== view.viewer && rows[seat]) ?? -1];
    if (row && Date.now() - touched > HANDS_OFF_MS) {
      const top = scrolled.current.board;
      if (row.y < top) board.current?.scrollTo({ y: row.y - 8, animated: false });
      else if (row.y + row.height > top + height) board.current?.scrollTo({ y: row.y + row.height + 8 - height, animated: false });
    }
    if (moves.some(({ to }) => to === `hand:${view.viewer}`)) hand.current?.scrollToEnd({ animated: false });
  };

  // The sound of the step, and its cards in flight from where they were to where they are now.
  useEffect(() => {
    if (step.cue) signal(step.cue);
    if (step.moves.length === 0) return;
    let stale = false;
    const fly = async () => {
      follow(step.moves);
      await new Promise(requestAnimationFrame);
      const keys = Object.keys(anchors.current);
      const rects = new Map(await Promise.all(keys.map(async (key) => [key, await measure(anchors.current[key])] as const)));
      const table = rects.get('table');
      const visible = rects.get('board');
      if (stale || !table || !visible) return;
      const point = (zone: Zone, card: CardId | null, cards: readonly CardId[]): Point | undefined => {
        const { anchor, across, down } = spot(zone, view.viewer);
        const rect = rects.get(anchor);
        if (!rect) return undefined;
        const inset = Math.min(18, rect.height / 2);
        let x = rect.x + rect.width * across;
        let y = rect.y + inset + (rect.height - 2 * inset) * down;
        if (anchor === 'hand' && card !== null && cards.includes(card)) {
          // The card's own place in the hand, as far as it is in sight.
          const stride = CARD_WIDTH + HAND_GAP;
          const start = Math.max(HAND_PADDING, (rect.width - CARD_WIDTH - (cards.length - 1) * stride) / 2);
          const offset = start + cards.indexOf(card) * stride + CARD_WIDTH / 2 - scrolled.current.hand;
          x = rect.x + Math.max(0, Math.min(rect.width, offset));
        } else if (anchor !== 'hand' && anchor !== `seat:${view.viewer}`) {
          // A place the board has scrolled out of sight is at the edge it went out by.
          y = Math.max(visible.y, Math.min(visible.y + visible.height, y));
        }
        return { x: x - table.x, y: y - table.y };
      };
      const taking = step.moves.flatMap(({ card, from, to }, i): Flight[] => {
        const start = point(from, card, step.before.hand);
        const end = point(to, card, view.hand);
        return start && end ? [{ key: `${now}:${i}`, card, from: start, to: end, delay: i * STAGGER_MS }] : [];
      });
      // The cards of the step before may still be in the air.
      setFlights((flying) => [...flying.slice(-6), ...taking]);
    };
    void fly().catch(() => warnOnce('card_animation_unavailable'));
    return () => {
      stale = true;
    };
  }, [step]);
  const landing = new Map(step.moves.map(({ card }, i) => [card, FLIGHT_MS + i * STAGGER_MS]));

  /** Any card on the table: a tap shows its text, a second tap puts it away. */
  const readable = (id: CardId): Tappable => ({
    id,
    selected: id === selected,
    landing: landing.get(id),
    // A card whose text stayed up while the game moved on is selected anew by a tap, to be played.
    onPress: () => select({ card: id === selected && (selectedActions || !byCard.has(id)) ? null : id, picks: {} }),
  });
  /** A card of the viewer: dimmed unless it has a legal action, which a tap then offers. */
  const tappable = (id: CardId): Tappable => {
    // While the viewer owes, a tap on a card they can pay with picks it too; not once the payment is on its way.
    const payable = queue.length === 0 ? pay?.cards.find((card) => card.key === id) : undefined;
    if (pay && payable) {
      const onPress = () => select({ card: id, paying: togglePay(pay, paying, id) });
      return { id, selected: payable.picked, dimmed: payable.disabled, onPress, landing: landing.get(id) };
    }
    return { ...readable(id), dimmed: pay !== null || !byCard.has(id) };
  };
  const perkActive = (seat: number, country: string) =>
    view.perks.some((perk) => perk.country === country && perk.activeFor.includes(seat));

  /** What a player has on the table, card by card: each country with its cities and upgrades, then the bank. */
  const holdings = (seat: number, card: (id: CardId) => Tappable) => {
    const { table, bank } = view.players[seat]!;
    return (
      <>
        {table.length > 0 && (
          <View style={shared.wrap}>
            {/* Each country, then its cards, in one flat row that wraps: a country never splits oddly. */}
            {table.map((stack) => (
              <Fragment key={stack.country}>
                <CountryView stack={stack} active={perkActive(seat, stack.country)} />
                {[...stack.cities, ...stack.upgrades].map((id) => (
                  <Chip key={id} {...card(id)} color={countryColor(stack.country)} />
                ))}
              </Fragment>
            ))}
          </View>
        )}
        {bank.length > 0 && (
          <View style={shared.wrap}>
            {bank.map((id) => (
              <Chip key={id} {...card(id)} />
            ))}
          </View>
        )}
      </>
    );
  };

  /** What is asked of the viewer under their hand: a payment, the targets of the selected card, a Veto, or buttons. */
  const prompt = () => {
    if (queue.length > 0) return null;
    if (pay) {
      return (
        <PayPanel
          prompt={pay}
          onToggle={(card) => select({ paying: togglePay(pay, paying, card) })}
          onClear={() => select({ paying: [] })}
          onConfirm={() => confirmPayment(pay.actions)}
        />
      );
    }
    if (selectedActions) {
      return (
        <CardPanel
          prompt={cardPrompt(view, selectedActions, picks, names, t)}
          names={names}
          onPick={(slot, key) => select({ picks: { ...picks, [slot]: key } })}
          onAction={send}
          onCancel={() => select(NOTHING)}
        />
      );
    }
    if (veto) return <VetoPanel prompt={veto} general={general} names={names} onAction={send} />;
    return (
      <View style={[shared.wrap, styles.buttons]}>
        {general.map((action, i) => (
          <Button key={i} label={actionLabel(action, names, t)} onPress={() => send(action)} />
        ))}
      </View>
    );
  };

  const sides = opponents.length >= 3;
  const north = sides ? opponents.slice(1, -1) : opponents;
  const toggle = (seat: number) => setExpanded(expanded === seat ? null : seat);
  const seatView = (seat: number, position: 'north' | 'west' | 'east') => {
    const player = view.players[seat]!;
    const open = expanded === seat;
    return (
      <Pressable key={seat} testID={`seat-${position}-${seat}`} ref={anchor(`seat:${seat}`)}
        style={[styles.seat, seat === waitingOn && styles.active]}
        accessibilityRole="button" accessibilityState={{ expanded: open }}
        accessibilityLabel={[t(open ? 'board.hideHoldings' : 'board.showHoldings', { name: names[seat] ?? seat }),
          t('board.hand', { count: player.handSize }), t('board.bank', { amount: bankTotal(player.bank) }), countries(view, seat, t)].join('. ')}
        onPress={() => toggle(seat)}>
        <BackFan count={player.handSize} />
        <Text style={styles.name} numberOfLines={1}>{seat === waitingOn ? '● ' : ''}{names[seat]}  {completeCount(player.table)}/{view.options.countriesToWin}</Text>
        <Text style={styles.stat}>{t('board.hand', { count: player.handSize })} · {t('board.bank', { amount: bankTotal(player.bank) })}</Text>
        <Stacks table={player.table} />
      </Pressable>
    );
  };
  const detail = (seats: number[]) => {
    if (expanded === null || !seats.includes(expanded)) return null;
    const player = view.players[expanded]!;
    return (
      <Panel>
        <Pressable onPress={() => setExpanded(null)} accessibilityRole="button">
          <Text style={shared.name}>{t('board.hideHoldings', { name: names[expanded] ?? expanded })} ▴</Text>
        </Pressable>
        {holdings(expanded, readable)}
        {!player.table.length && !player.bank.length && <Text style={shared.small}>{t('board.emptyHoldings')}</Text>}
      </Panel>
    );
  };
  const west = opponents[0]!;
  const east = opponents[opponents.length - 1]!;
  const me = view.players[view.viewer]!;
  const ownOpen = expanded === view.viewer || !!pay;
  const ownSeat = () => (
    <View ref={anchor(`seat:${view.viewer}`)} style={styles.mine}>
      <Pressable style={styles.ownToggle} disabled={!!pay} onPress={() => toggle(view.viewer)} accessibilityRole="button"
        accessibilityState={{ expanded: ownOpen }}>
        <Text style={styles.name}>{ownOpen ? '▾' : '▸'} {names[view.viewer]} · {t('board.bank', { amount: bankTotal(me.bank) })} · {countries(view, view.viewer, t)}</Text>
        {!ownOpen && <Stacks table={me.table} />}
      </Pressable>
      {ownOpen && (
        <Panel>
          {holdings(view.viewer, tappable)}
          {!me.table.length && !me.bank.length && <Text style={shared.small}>{t('board.emptyHoldings')}</Text>}
        </Panel>
      )}
    </View>
  );
  const recent = sinceLastTurn(view.log, view.viewer);
  const latest = recent.at(-1);

  return (
    <View ref={anchor('table')} style={styles.table}>
      <View testID="table-rim" pointerEvents="none" accessible={false} style={styles.rim} />
      <ScrollView
        ref={(node) => { board.current = node; anchor('board')(node); }}
        style={styles.scroll}
        contentContainerStyle={styles.board}
        scrollEventThrottle={16}
        onLayout={(event) => (scrolled.current.height = event.nativeEvent.layout.height)}
        onScroll={(event) => (scrolled.current.board = event.nativeEvent.contentOffset.y)}
        onScrollBeginDrag={() => (scrolled.current.touched = Date.now())}
        onScrollEndDrag={() => (scrolled.current.touched = Date.now())}
      >
        <View style={styles.header}>
          <Text style={styles.target}>{t('board.goal', { count: view.options.countriesToWin })}</Text>
          <View style={styles.help}><RulesButton /></View>
        </View>
        <View style={styles.row} onLayout={({ nativeEvent }) => {
          for (const seat of north) scrolled.current.rows[seat] = nativeEvent.layout;
        }}>
          {north.map(seat => seatView(seat, 'north'))}
        </View>
        {detail(north)}
        <View style={styles.row} onLayout={({ nativeEvent }) => {
          if (!sides) return;
          scrolled.current.rows[west] = nativeEvent.layout;
          scrolled.current.rows[east] = nativeEvent.layout;
        }}>
          {sides && seatView(west, 'west')}
          <View ref={anchor('deck')} style={styles.deck}>
            {view.deckSize > 0 && <DeckBack full />}
            <Text style={styles.stat}>{t('board.deck', { count: view.deckSize })}</Text>
          </View>
          {sides && seatView(east, 'east')}
        </View>
        {sides && detail([west, east])}
        <Pressable style={styles.log} onPress={() => setLogOpen(true)} accessibilityLabel={t('board.openLog')}>
          {latest && <Text style={styles.latest} numberOfLines={2}>{logLine(latest, names, t)}</Text>}
          <Text style={styles.more}>{t('board.since', { count: recent.length })} ▸</Text>
        </Pressable>
      </ScrollView>

      {/* The player's own side of the table, with an edge of its own: the board scrolls behind it. */}
      <ScrollView style={styles.own} contentContainerStyle={styles.ownContent} nestedScrollEnabled>
        {ownSeat()}
        <Text style={styles.prompt}>{pay?.text ?? veto?.text ?? promptText(view, names, t)}</Text>
        <View ref={anchor('hand')}>
          <ScrollView
            ref={hand}
            horizontal
            style={styles.hand}
            contentContainerStyle={styles.cards}
            scrollEventThrottle={16}
            onScroll={(event) => (scrolled.current.hand = event.nativeEvent.contentOffset.x)}
          >
            {view.hand.map((id, i) => {
              const offset = i - (view.hand.length - 1) / 2;
              return (
                <View key={id} style={{ marginLeft: i ? HAND_GAP : 0, zIndex: id === selected ? 1 : 0,
                  transform: [{ translateY: id === selected ? -10 : Math.min(7, offset * offset) }, { rotate: `${Math.max(-10, Math.min(10, offset * 3))}deg` }] }}>
                  <CardView {...tappable(id)} />
                </View>
              );
            })}
          </ScrollView>
        </View>
        <View style={styles.actions}>
          {selected !== null && <CardText card={selected} onClose={selectedActions ? undefined : () => select({ card: null })} />}
          {prompt()}
        </View>
      </ScrollView>
      <Flights flights={flights.filter(({ card }) => card === null || visibleCards.has(card))} />
      {logOpen && <LogSheet log={view.log} viewer={view.viewer} names={names} onClose={() => setLogOpen(false)} />}
    </View>
  );
}

function countries(view: PlayerView, seat: number, t: Translate): string {
  return t('board.countries', { done: completeCount(view.players[seat]!.table), goal: view.options.countriesToWin });
}

const styles = StyleSheet.create({
  table: { flex: 1, backgroundColor: '#10554f' },
  rim: {
    position: 'absolute', top: '14%', bottom: '27%', left: '3%', right: '3%',
    borderRadius: '50%', borderWidth: 1, borderColor: 'rgba(255, 243, 182, 0.29)',
    boxShadow: '0 0 0 5px rgba(255, 226, 172, 0.07)',
  },
  scroll: { flex: 1, minHeight: '36%' },
  board: { paddingHorizontal: 4, paddingBottom: 2, gap: 2, flexGrow: 1, justifyContent: 'space-evenly' },
  help: { backgroundColor: '#fff5db', borderRadius: 8 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 4 },
  seat: { flex: 1, alignItems: 'center', paddingVertical: 0, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
  active: { backgroundColor: '#22665b', borderColor: '#ffcd69' },
  name: { color: '#fff5db', textAlign: 'center', fontWeight: '700', fontSize: 14 },
  stat: { color: '#e0eee2', textAlign: 'center', fontSize: 12 },
  deck: { alignSelf: 'center', alignItems: 'center', gap: 5, width: 72 },
  log: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  latest: { color: '#fff5db', fontSize: 13, textAlign: 'center' },
  more: { color: '#ffcd69', fontSize: 12, fontWeight: '600' },
  own: { flexGrow: 0, flexShrink: 1, borderTopWidth: 1, borderTopColor: '#629286', backgroundColor: 'rgba(12, 70, 69, 0.45)' },
  ownContent: { paddingTop: 6 },
  ownToggle: { minHeight: 44, justifyContent: 'center' },
  mine: { marginHorizontal: 10 },
  target: { color: '#fff5db', fontSize: 16, fontWeight: '700', flexShrink: 1 },
  prompt: { color: '#ffda80', fontSize: 14, fontWeight: '600', textAlign: 'center', paddingHorizontal: 12, paddingTop: 6 },
  hand: { flexGrow: 0, flexShrink: 0, height: CARD_HEIGHT + 32 },
  cards: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: HAND_PADDING },
  actions: { backgroundColor: '#f3efe6', paddingVertical: 6 },
  buttons: { paddingHorizontal: 12, justifyContent: 'center' },
});
