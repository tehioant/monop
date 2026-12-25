import assert from 'node:assert/strict';
import { test } from 'node:test';
import { englishLocale, hooks, loadComponent, native } from './componentBoundary.ts';

test('solo waits for the displayed bot play before requesting another action', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  const runtime = hooks();
  const stepBot = t.mock.fn();
  const solo = { stepBot, game: { viewer: 0, phase: { kind: 'play' }, log: [] as object[] } };
  const { default: SoloTable } = loadComponent(new URL('../src/app/solo/table.tsx', import.meta.url).pathname, {
    react: { ...runtime.react, useMemo: (read: () => unknown) => read() },
    'react-native': native,
    'expo-router': {},
    '../../i18n/locale.tsx': englishLocale,
    '../../solo/store.ts': { useSolo: (select?: (state: typeof solo) => unknown) => select ? select(solo) : solo },
    '../../solo/solo.ts': { soloView: () => solo.game, soloLegal: () => [], soloNames: () => [], botToMove: () => true },
    '../../solo/SaveStatus.tsx': { SaveStatus: 'SaveStatus' },
    '../../table/parts.tsx': { Button: 'Button' },
    '../../table/Table.tsx': { Table: 'Table' },
  });
  function render() {
    const screen = SoloTable();
    runtime.render(() => screen.type(screen.props));
    runtime.flush();
  }
  render();
  solo.game = { ...solo.game, log: [{ type: 'bank', player: 1, card: 'sydney' }] };
  render();
  render();
  t.mock.timers.tick(1399);
  render();
  assert.equal(stepBot.mock.callCount(), 0);
  t.mock.timers.tick(1);
  render();
  t.mock.timers.tick(0);
  assert.equal(stepBot.mock.callCount(), 1);
  runtime.unmount();
});
