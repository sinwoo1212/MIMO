import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { router, useGlobalSearchParams, usePathname, useRootNavigationState } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, DeviceEventEmitter, Linking } from 'react-native';
import SQLiteStorage from 'expo-sqlite/kv-store';
import { androidShare, discardPhoto, importSharedPhoto, inspectPhoto, stageIncomingPhoto } from './sharePhoto';
import { copiedLink } from './copiedLink';
import { isNaverFallbackTitle, isNaverPreviewPage } from './linkMetadata';
import { createShareInbox, type PendingShare } from './pendingShare';
import { classifySharedContent, isCopiedLinkPath, isSharingPath, parseSharedLink } from './sharedLink';

const inbox = createShareInbox({
  read: () => SQLiteStorage.getItem('mimo-pending-shares-v1'),
  write: value => SQLiteStorage.setItem('mimo-pending-shares-v1', value),
});

export function IncomingLink({ signedIn }: { signedIn: boolean }) {
  const navigationReady = !!useRootNavigationState()?.key;
  const pathname = usePathname();
  const { shareRequest } = useGlobalSearchParams<{ shareRequest?: string }>();
  const authPaths = ['/', '/login', '/signup', '/verify-email', '/welcome', '/introduction', '/help'];
  const canOpen = signedIn && navigationReady && !authPaths.includes(pathname) && pathname !== '/save' && pathname !== '/screenshot';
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
      if (androidShare) {
        for (let item = await androidShare.peek(); item; item = await androidShare.peek()) {
          const { id, texts = [], title, imageUri, photoError } = item;
          let pending: PendingShare;
          if (imageUri) {
            try { pending = { id, photo: await inspectPhoto(imageUri) }; }
            catch { discardPhoto(imageUri); pending = { id, error: 'photo-read' }; }
          } else if (photoError) pending = { id, error: 'photo-read' };
          else {
            const link = parseSharedLink(texts.map(value => ({ shareType: 'text', value })));
            if (link) {
              const subject = title?.trim();
              const isFallback = subject && isNaverPreviewPage(link.url) && isNaverFallbackTitle(link.url, subject);
              pending = { id, ...link, title: link.title || (isFallback ? undefined : subject) };
            } else pending = { id, error: 'no-link' };
          }
          await inbox.add(pending);
          await androidShare.acknowledge(id);
        }
      } else {
        // Expo Sharing receives iOS shares and supports older Android binaries.
        const sharing = await import('expo-sharing');
        const payloads = sharing.getSharedPayloads();
        if (payloads.length) {
          const snapshot = JSON.stringify(payloads);
          const id = await digestStringAsync(CryptoDigestAlgorithm.SHA256, snapshot);
          const content = classifySharedContent(payloads);
          let pending: PendingShare;
          if (content?.kind === 'photo') {
            try {
              if (!content.uri?.startsWith('file:') && !content.uri?.startsWith('content:')) throw new Error();
              pending = { id, photo: await importSharedPhoto(content.uri, id) };
            } catch { pending = { id, error: 'photo-read' }; }
          } else if (content?.kind === 'link') {
            pending = { id, url: content.url, title: content.title };
          } else pending = { id, error: 'no-link' };
          await inbox.add(pending);
          if (JSON.stringify(sharing.getSharedPayloads()) === snapshot) sharing.clearSharedPayloads();
          else checkShares();
        }
      }
      await publish();
    }
    function checkCopies() { copies = copies.then(collectCopies).catch(() => undefined); }
    function checkShares() { shares = shares.then(collectShares).catch(() => undefined); }
    function check() { checkCopies(); checkShares(); }
    const copied = DeviceEventEmitter.addListener('mimoCopiedLinkReady', checkCopies);
    const media = DeviceEventEmitter.addListener('mimoShareReady', checkShares);
    const links = Linking.addEventListener('url', ({ url }) => {
      if (isCopiedLinkPath(url)) checkCopies();
      if (isSharingPath(url)) checkShares();
    });
    const appState = AppState.addEventListener('change', state => { if (state === 'active') check(); });
    const focus = AppState.addEventListener('focus', check);
    check();
    return () => { active = false; copied.remove(); media.remove(); links.remove(); appState.remove(); focus.remove(); };
  }, []);

  useEffect(() => {
    if (!pending) return;
    if (pathname === '/save' && shareRequest === pending.id) {
      void inbox.acknowledge(pending.id).then(() => inbox.peek()).then(setPending).catch(() => undefined);
      return;
    }
    if (!canOpen || opening.current === pending.id) return;
    opening.current = pending.id;
    if (pending.photo) stageIncomingPhoto(pending.id, pending.photo);
    router.push({ pathname: '/save', params: {
      shareRequest: pending.id,
      ...(pending.url ? { sharedUrl: pending.url } : pending.error ? { shareError: pending.error } : {}),
      ...(pending.title ? { sharedTitle: pending.title } : {}),
      ...(pending.intent ? { intent: pending.intent } : {}),
    } });
  }, [canOpen, pathname, pending, shareRequest]);

  return null;
}
