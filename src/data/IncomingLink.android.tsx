import { router, usePathname, useRootNavigationState } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import SQLiteStorage from 'expo-sqlite/kv-store';
import { copiedLink } from './copiedLink';
import { createShareInbox, type PendingShare } from './pendingShare';
import { isCopiedLinkPath, isSharingPath, parseSharedLink } from './sharedLink';

const inbox = createShareInbox({
  read: () => SQLiteStorage.getItem('mimo-pending-shares-v1'),
  write: value => SQLiteStorage.setItem('mimo-pending-shares-v1', value),
});
let requestId = 0;
const identity = () => `${Date.now()}-${++requestId}`;

export function IncomingLink({ signedIn }: { signedIn: boolean }) {
  const navigationReady = !!useRootNavigationState()?.key;
  const pathname = usePathname();
  const authPaths = ['/', '/login', '/signup', '/verify-email', '/welcome', '/introduction', '/help'];
  const canOpen = signedIn && navigationReady && !authPaths.includes(pathname) && pathname !== '/save';
  const [pending, setPending] = useState<PendingShare>();
  const opening = useRef(false);

  useEffect(() => {
    let active = true;
    let chain: Promise<unknown> = Promise.resolve();
    async function collect() {
      // Each collection runs serially: native payloads are cleared only after a durable write.
      try {
        const sharing = await import('expo-sharing');
        const payloads = sharing.getSharedPayloads();
        if (payloads.length) {
          const url = parseSharedLink(payloads);
          await inbox.add({ id: identity(), ...(url ? { url } : { error: 'no-link' as const }) });
          sharing.clearSharedPayloads();
        }
      } catch { /* A native build without expo-sharing still supports manual paste. */ }
      try {
        const text = await copiedLink?.takeCopiedText();
        if (text != null) {
          const url = parseSharedLink([{ shareType: 'text', value: text }]);
          await inbox.add({ id: identity(), ...(url ? { url } : { error: 'no-copied-link' as const }) });
        }
      } catch { /* A focus event can retry reading the copied link. */ }
      const next = await inbox.peek();
      if (active) setPending(next);
    }
    function check() { chain = chain.then(collect).catch(() => undefined); }
    const links = Linking.addEventListener('url', ({ url }) => { if (isSharingPath(url) || isCopiedLinkPath(url)) check(); });
    const appState = AppState.addEventListener('change', state => { if (state === 'active') check(); });
    const focus = AppState.addEventListener('focus', check);
    check();
    return () => { active = false; links.remove(); appState.remove(); focus.remove(); };
  }, []);

  useEffect(() => {
    if (!canOpen || !pending || opening.current) return;
    opening.current = true;
    router.push({ pathname: '/save', params: {
      shareRequest: pending.id,
      ...(pending.url ? { sharedUrl: pending.url } : { shareError: pending.error }),
    } });
    void inbox.acknowledge(pending.id).then(() => inbox.peek()).then(setPending)
      .catch(() => undefined).finally(() => { opening.current = false; });
  }, [canOpen, pending]);

  return null;
}
