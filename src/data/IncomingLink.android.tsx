import { router, usePathname, useRootNavigationState } from 'expo-router';
import { useEffect } from 'react';
import { AppState, Linking } from 'react-native';
import { copiedLink } from './copiedLink';
import { isCopiedLinkPath, isSharingPath, parseSharedLink } from './sharedLink';

let requestId = 0;

export function IncomingLink({ signedIn }: { signedIn: boolean }) {
  const navigationReady = !!useRootNavigationState()?.key;
  const pathname = usePathname();
  const canOpen = signedIn && navigationReady && pathname !== '/';

  useEffect(() => {
    if (!canOpen) return;
    let active = true;
    async function readCopiedLink() {
      try {
        const text = await copiedLink?.takeCopiedText();
        if (!active || text == null) return;
        const url = parseSharedLink([{ shareType: 'text', value: text }]);
        const shareRequest = String(++requestId);
        router.push({
          pathname: '/save',
          params: url ? { shareRequest, sharedUrl: url } : { shareRequest, shareError: 'no-copied-link' },
        });
      } catch {
        // The manual paste action is still available.
      }
    }
    async function readShare() {
      try {
        const sharing = await import('expo-sharing');
        if (!active) return;
        const payloads = sharing.getSharedPayloads();
        if (!payloads.length) return;
        const url = parseSharedLink(payloads);
        sharing.clearSharedPayloads();
        const shareRequest = String(++requestId);
        router.push({
          pathname: '/save',
          params: url ? { shareRequest, sharedUrl: url } : { shareRequest, shareError: 'no-link' },
        });
      } catch {
        // A development build without the receiving module can still open the normal save screen.
      }
    }
    const links = Linking.addEventListener('url', ({ url }) => {
      if (isSharingPath(url)) void readShare();
      if (isCopiedLinkPath(url)) void readCopiedLink();
    });
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void readShare();
        void readCopiedLink();
      }
    });
    const focus = AppState.addEventListener('focus', () => { void readCopiedLink(); });
    void readShare();
    void readCopiedLink();
    return () => {
      active = false;
      links.remove();
      appState.remove();
      focus.remove();
    };
  }, [canOpen]);

  return null;
}
