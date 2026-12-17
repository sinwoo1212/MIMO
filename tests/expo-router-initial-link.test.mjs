import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const { patchNativeLinking } = require('../scripts/patch-expo-router.cjs');
const manifest = require.resolve('expo-router/package.json');
const version = JSON.parse(readFileSync(manifest, 'utf8')).version;

function setup(initialURL, currentPath) {
  const installed = readFileSync(join(dirname(manifest), 'build/fork/useLinking.native.js'), 'utf8');
  const patched = patchNativeLinking(installed);
  assert.notEqual(patched.status, 'unrecognized');
  assert.equal(patchNativeLinking(patched.source).status, 'already-patched');
  const effects = [], notifications = [], actions = [];
  let listener;
  const react = { useEffect: effect => effects.push(effect), useRef: current => ({ current }), useCallback: callback => callback };
  const ref = { current: { getCurrentRoute: () => ({ path: currentPath }), getRootState: () => ({ routeNames: ['home'] }), dispatch: action => actions.push(action) } };
  const exports = {};
  const modules = {
    'react': react, 'react-native': {}, 'expo-linking': {},
    './extractPathFromURL': { extractExpoPathFromURL: (_prefixes, value) => value.replace('mimo://', '') },
    '../react-navigation/native': { useNavigationIndependentTree: () => false },
  };
  runInNewContext(patched.source, { exports, require: key => { assert(key in modules, key); return modules[key]; }, process, console, Promise, setTimeout });
  const { getInitialState } = exports.useLinking(ref, {
    enabled: true, prefixes: ['mimo://'], getInitialURL: () => initialURL,
    getStateFromPath: path => ({ routes: [{ name: 'home', path }] }),
    getActionFromState: state => ({ type: 'NAVIGATE', state }),
    subscribe: callback => { listener = callback; return () => { listener = undefined; }; },
  }, value => notifications.push(value));
  let cleanups = [];
  return { getInitialState, notifications, actions,
    mount() { cleanups = effects.map(effect => effect()); },
    unmount() { for (const cleanup of cleanups) cleanup?.(); },
    emit(url) { listener(url); },
  };
}

test('SDK 57 native initial URL resolved before commit preserves state and defers notification', { skip: !version.startsWith('57.') }, async () => {
  const app = setup(Promise.resolve('mimo://save'));
  const state = await app.getInitialState();
  assert.equal(state.routes[0].path, 'save');
  assert.deepEqual(app.notifications, []);
  app.mount();
  assert.deepEqual(app.notifications, ['save']);
  app.unmount();
});

test('synchronous initial link is deferred and already-handled route is not re-marked unhandled', { skip: !version.startsWith('57.') }, async () => {
  const app = setup('mimo://home', 'home');
  assert.equal((await app.getInitialState()).routes[0].path, 'home');
  assert.deepEqual(app.notifications, []);
  app.mount();
  assert.deepEqual(app.notifications, []);
  app.unmount();
});

test('late initial links are delivered after mount, normal live links still dispatch, unmounted links do not notify', { skip: !version.startsWith('57.') }, async () => {
  let resolve;
  const app = setup(new Promise(done => { resolve = done; }));
  const pending = app.getInitialState();
  app.mount(); resolve('mimo://save'); await pending;
  assert.deepEqual(app.notifications, ['save']);
  app.emit('mimo://friends');
  assert.deepEqual(app.notifications, ['save', 'friends']);
  assert.equal(app.actions[0].state.routes[0].path, 'friends');
  app.unmount();
  let resolveLate;
  const old = setup(new Promise(done => { resolveLate = done; }));
  const late = old.getInitialState(); old.mount(); old.unmount(); resolveLate('mimo://save'); await late;
  assert.deepEqual(old.notifications, []);
});
