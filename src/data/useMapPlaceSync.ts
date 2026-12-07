import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { supabase } from '../auth/supabaseClient';
import type { Chat } from '../chat/types';
import { parseMapLink } from './mapLinks';
import { resolvePendingMapPlaces, syncSavedMapMemories } from './mapPlaceService';
import type { SavedLink } from './model';

export function useMapPlaceSync(userId: string | undefined, ready: boolean, links: SavedLink[], chats: Chat[]) {
  const latest = useRef(links);
  latest.current = links;
  const refresh = useRef<() => void>(undefined);

  useEffect(() => {
    if (!supabase || !userId || !ready) return;
    const synced = new Map<string, SavedLink>();
    let active = true;
    let running = false;
    let rerun = false;

    async function run(account: string) {
      if (!active || AppState.currentState === 'background') return;
      if (running) { rerun = true; return; }
      running = true;
      try {
        const dirty = latest.current.filter(link => link.savedBy === account && !link.screenshot &&
          synced.get(link.id) !== link && parseMapLink(link.url));
        for (let start = 0; start < dirty.length && active; start += 100) {
          const batch = dirty.slice(start, start + 100);
          await syncSavedMapMemories(account, batch);
          for (const link of batch) synced.set(link.id, link);
        }
        if (active) await resolvePendingMapPlaces(account);
      } catch {
        // Local saves and chat delivery finish independently. Retry while the app is active.
      } finally {
        running = false;
        if (rerun && active) { rerun = false; void run(account); }
      }
    }

    const sync = () => { void run(userId); };
    refresh.current = sync;
    const timer = setInterval(sync, 60000);
    const appState = AppState.addEventListener('change', state => { if (state === 'active') sync(); });
    return () => { active = false; refresh.current = undefined; clearInterval(timer); appState.remove(); };
  }, [userId, ready]);

  useEffect(() => { refresh.current?.(); }, [userId, ready, links, chats]);
}
