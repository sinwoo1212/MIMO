import { router, usePathname, useRootNavigationState } from 'expo-router';
import { useEffect } from 'react';
import { AppState, Linking } from 'react-native';
import { isSharingPath, parseSharedLink } from './sharedLink';

let requestId = 0;

export function IncomingLink({ signedIn }: { signedIn: boolean }) {
  const navigationReady = !!useRootNavigationState()?.key;
  const pathname = usePathname();
  const canOpen = signedIn && navigationReady && pathname !== '/';

  useEffect(() => {
    if (!canOpen) return;
    let active = true;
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
    });
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') void readShare();
    });
    void readShare();
    return () => {
      active = false;
      links.remove();
      appState.remove();
    };
  }, [canOpen]);

  return null;
}
