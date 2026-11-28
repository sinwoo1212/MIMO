import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../auth/supabaseClient';
import { useApp } from './AppProvider';
import { overlayShare } from './overlayShare';
import { parseOverlayReceipts } from './overlayReceipts';

/** Only native encrypted storage receives the short-lived access token. */
export function OverlayConnection() {
  const { session } = useAuth();
  const app = useApp();
  const latest = useRef({ session, app });
  latest.current = { session, app };
  useEffect(() => {
    const native = overlayShare;
    if (!native || !supabase) return;
    let active = true;
    let running = false;
    async function sync() {
      if (running) return;
      running = true;
      try {
        if (!session) { await native!.configure(null); return; }
        const { data, error } = await supabase!.auth.getSession();
        const raw = data.session;
        if (!active || error || !raw || raw.user.id !== session.userId) return;
        await native!.configure(JSON.stringify({
          url: process.env.EXPO_PUBLIC_SUPABASE_URL,
          key: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
          userId: raw.user.id, token: raw.access_token, expiresAt: (raw.expires_at ?? 0) * 1000,
        }));
        if (!active || !latest.current.app.ready) return;
        const receipts = parseOverlayReceipts(await native!.receipts(session.userId));
        for (const receipt of receipts) {
          if (!active || latest.current.session?.userId !== session.userId) return;
          await latest.current.app.saveSharedLink(receipt);
          await native!.acknowledge(session.userId, receipt.id);
        }
      } catch {
        // Leave unacknowledged receipts encrypted for the next foreground retry.
      } finally { running = false; }
    }
    void sync();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void sync(); });
    return () => { active = false; listener.remove(); };
  }, [session?.userId, session?.expiresAt, app.ready]);
  return null;
}
