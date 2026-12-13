import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { animated, loadComponent, native } from './componentBoundary.ts';

const require = createRequire(import.meta.url);
const react: typeof import('react') = require('react');
const rendererPath = require.resolve('react-test-renderer');
const { act, create, version } = require(rendererPath) as typeof import('react-test-renderer') & { version: string };

// The renderer declarations only list web host tags; this fixture uses native host tags.
const isHost = (node: import('react-test-renderer').ReactTestInstance, name: string) =>
  (node.type as typeof node.type | string) === name;

test('Rules opens the modal and dismisses it on the native close request', () => {
  assert.equal(version, react.version);
  assert.equal(createRequire(rendererPath)('react'), react, 'the renderer must share the app React instance');

  const { RulesButton } = loadComponent(new URL('../src/rules/RulesButton.tsx', import.meta.url).pathname, {
    'react-native': { ...native, Modal: 'Modal' },
    'react-native-reanimated': animated,
    'expo-secure-store': { getItem: () => null },
    'expo-localization': { getLocales: () => [] },
  });
  const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT = true;
  let tree: ReturnType<typeof create> | undefined;
  try {
    act(() => { tree = create(react.createElement(RulesButton)); });
    assert.ok(tree);
    const root = tree.root;
    const modals = () => root.findAll((node) => isHost(node, 'Modal'));
    assert.equal(modals().length, 0);

    const button = root.find((node) => isHost(node, 'Pressable') && node.props.accessibilityRole === 'button');
    assert.deepEqual(button.find((node) => isHost(node, 'Text')).children, ['Rules']);
    act(() => button.props.onPress());

    const [modal] = modals();
    assert.ok(modal, 'opening Rules must mount the native modal');
    assert.equal(modal.props.visible, true);
    assert.deepEqual(modal.findAll((node) => node.props.accessibilityRole === 'header')[0]?.children, ['Rules']);
    act(() => modal.props.onRequestClose());
    assert.equal(modals().length, 0, 'a native close request must unmount the Rules modal');
  } finally {
    try {
      act(() => tree?.unmount());
    } finally {
      if (previous === undefined) delete env.IS_REACT_ACT_ENVIRONMENT;
      else env.IS_REACT_ACT_ENVIRONMENT = previous;
    }
  }
});
