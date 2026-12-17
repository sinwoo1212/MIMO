// Expo Router SDK 57: initial native URL resolution can run before the
// NavigationContainer commits (expo/expo#49378). Keep the fix reproducible
// across installs without editing app routes or suppressing React warnings.
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

function patchNativeLinking(source) {
  const marker = '// MIMO: defer initial link notification until commit.';
  if (source.includes(marker)) return { source, status: 'already-patched' };
  const anchor = '    const getInitialState = (0, react_1.useCallback)(() => {';
  const notification = 'onUnhandledLinking((0, extractPathFromURL_1.extractExpoPathFromURL)(prefixes, url));';
  const boundary = '    (0, react_1.useEffect)(() => {\n        const listener = (url) => {';
  // Match only the initial-state block, leaving the live URL listener intact.
  const normalized = source.replace(/\r\n/g, '\n');
  const start = normalized.indexOf(anchor);
  const end = normalized.indexOf(boundary, start);
  if (start < 0 || end < 0) return { source, status: 'unrecognized' };
  const initial = normalized.slice(start, end);
  if (initial.split(notification).length !== 3 || !initial.includes('[getStateFromURL, onUnhandledLinking, prefixes]')) {
    return { source, status: 'unrecognized' };
  }
  const gate = `    ${marker}
    const initialLinkPhase = (0, react_1.useRef)('pending');
    const pendingInitialLink = (0, react_1.useRef)(null);
    const deliverInitialLink = (0, react_1.useCallback)((path) => {
        // A route already handled by the navigator must not become unhandled.
        if (path === undefined || ref.current?.getCurrentRoute()?.path !== path) {
            onUnhandledLinking(path);
        }
    }, [onUnhandledLinking, ref]);
    const notifyInitialLink = (0, react_1.useCallback)((path) => {
        if (initialLinkPhase.current === 'mounted') {
            deliverInitialLink(path);
        } else if (initialLinkPhase.current === 'pending') {
            pendingInitialLink.current = { path };
        }
    }, [deliverInitialLink]);
    (0, react_1.useEffect)(() => {
        initialLinkPhase.current = 'mounted';
        const pending = pendingInitialLink.current;
        pendingInitialLink.current = null;
        if (pending !== null) deliverInitialLink(pending.path);
        return () => {
            initialLinkPhase.current = 'unmounted';
            pendingInitialLink.current = null;
        };
    }, [deliverInitialLink]);
`;
  const changed = initial.replaceAll(notification, notification.replace('onUnhandledLinking(', 'notifyInitialLink('))
    .replace('[getStateFromURL, onUnhandledLinking, prefixes]', '[getStateFromURL, notifyInitialLink, prefixes]');
  const patched = normalized.slice(0, start) + gate + changed + normalized.slice(end);
  return { source: source.includes('\r\n') ? patched.replace(/\n/g, '\r\n') : patched, status: 'patched' };
}

function installPatch() {
  const manifest = require.resolve('expo-router/package.json', { paths: [join(__dirname, '..')] });
  const version = JSON.parse(readFileSync(manifest, 'utf8')).version;
  if (!version.startsWith('57.')) return console.log(`[mimo] Expo Router ${version}: SDK 57 patch not needed.`);
  const path = join(dirname(manifest), 'build', 'fork', 'useLinking.native.js');
  let input;
  try { input = readFileSync(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return console.warn('[mimo] Expo Router native linking moved; review the SDK 57 patch.'); throw error; }
  const result = patchNativeLinking(input);
  if (result.status === 'unrecognized') return console.warn('[mimo] Expo Router linking changed; review the SDK 57 patch before relying on it.');
  if (result.status === 'patched') writeFileSync(path, result.source);
  console.log(`[mimo] Expo Router ${version}: initial-link fix ${result.status}.`);
}

if (require.main === module) installPatch();
module.exports = { patchNativeLinking };
