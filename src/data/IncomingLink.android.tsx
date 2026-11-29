import { router, useGlobalSearchParams, usePathname, useRootNavigationState } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, DeviceEventEmitter, Linking } from 'react-native';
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
  const { shareRequest } = useGlobalSearchParams<{ shareRequest?: string }>();
  const authPaths = ['/', '/login', '/signup', '/verify-email', '/welcome', '/introduction', '/help'];
  const canOpen = signedIn && navigationReady && !authPaths.includes(pathname) && pathname !== '/save';
  const [pending, setPending] = useState<PendingShare>();
  const opening = useRef<string>(undefined);

  useEffect(() => {
    let active = true;
    let copies: Promise<unknown> = Promise.resolve();
    let shares: Promise<unknown> = Promise.resolve();
    async function publish() {
      const next = await inbox.peek();
      if (active) setPending(next);
    }
    async function collectCopies() {
      // Read the captured copy independently of loading Expo's share module.
      const native = copiedLink;
      if (native?.peekCopiedLink && native.acknowledgeCopiedLink) {
        let item = await native.peekCopiedLink();
        while (item) {
          const { id, url, title } = item;
          const link = url && parseSharedLink([{ shareType: 'url', value: url }]);
          await inbox.add({ id, intent: 'save', ...(link ? { url: link.url, title } : { error: 'no-copied-link' }) });
          if (!await native.acknowledgeCopiedLink(id)) break;
          item = await native.peekCopiedLink();
        }
      }
      await publish();
    }
    async function collectShares() {
      try {
        const sharing = await import('expo-sharing');
        const payloads = sharing.getSharedPayloads();
        if (payloads.length) {
          const link = parseSharedLink(payloads);
          await inbox.add({ id: identity(), ...(link ?? { error: 'no-link' as const }) });
          sharing.clearSharedPayloads();
          await publish();
        }
      } catch { /* A native build without expo-sharing still supports manual paste. */ }
    }
    function checkCopies() { copies = copies.then(collectCopies).catch(() => undefined); }
    function checkShares() { shares = shares.then(collectShares).catch(() => undefined); }
    function check() { checkCopies(); checkShares(); }
    const copied = DeviceEventEmitter.addListener('mimoCopiedLinkReady', checkCopies);
    const links = Linking.addEventListener('url', ({ url }) => {
      if (isCopiedLinkPath(url)) checkCopies();
      if (isSharingPath(url)) checkShares();
    });
    const appState = AppState.addEventListener('change', state => { if (state === 'active') check(); });
    const focus = AppState.addEventListener('focus', check);
    check();
    return () => { active = false; copied.remove(); links.remove(); appState.remove(); focus.remove(); };
  }, []);

  useEffect(() => {
    if (!pending) return;
    if (pathname === '/save' && shareRequest === pending.id) {
      void inbox.acknowledge(pending.id).then(() => inbox.peek()).then(setPending).catch(() => undefined);
      return;
    }
    if (!canOpen || opening.current === pending.id) return;
    opening.current = pending.id;
    router.push({ pathname: '/save', params: {
      shareRequest: pending.id,
      ...(pending.url ? { sharedUrl: pending.url } : { shareError: pending.error }),
      ...(pending.title ? { sharedTitle: pending.title } : {}),
      ...(pending.intent ? { intent: pending.intent } : {}),
    } });
  }, [canOpen, pathname, pending, shareRequest]);

  return null;
}
