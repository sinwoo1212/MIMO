import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '../auth/supabaseClient';
import type { Chat } from '../chat/types';
import { parseMapLink } from './mapLinks';
import { resolvePendingMapPlaces, syncSavedMapMemories } from './mapPlaceService';
import type { SavedLink } from './model';
import { logNearbyIssue, nearbyIssue, type NearbyIssue } from './nearbyDiagnostics';

export function useMapPlaceSync(userId: string | undefined, ready: boolean, links: SavedLink[], chats: Chat[]) {
  const latest = useRef(links);
  latest.current = links;
  const refresh = useRef<() => void>(undefined);
  const [result, setResult] = useState<{ account: string; revision: number; issue?: NearbyIssue; syncing: boolean }>();
  const retry = useCallback(() => refresh.current?.(), []);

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
      setResult(old => ({ account, revision: old?.account === account ? old.revision : 0, syncing: true, issue: old?.account === account ? old.issue : undefined }));
      let changed = false;
      try {
        const dirty = latest.current.filter(link => link.savedBy === account && !link.screenshot &&
          synced.get(link.id) !== link && parseMapLink(link.url));
        for (let start = 0; start < dirty.length && active; start += 100) {
          const batch = dirty.slice(start, start + 100);
          await syncSavedMapMemories(account, batch);
          changed = true;
          for (const link of batch) synced.set(link.id, link);
        }
        if (active) {
          const processed = await resolvePendingMapPlaces(account);
          changed = processed > 0 || changed;
          if (active && __DEV__ && changed) console.info('[mimo:nearby]', { stage: 'sync', saved: dirty.length, processed });
        }
        if (active) setResult(old => ({ account, revision: (old?.account === account ? old.revision : 0) + Number(changed), syncing: false }));
      } catch (error) {
        // Local saves and chat delivery finish independently. Retry while the app is active.
        if (active) {
          const issue = nearbyIssue(error, 'sync');
          logNearbyIssue('sync', issue);
          setResult(old => ({ account, revision: (old?.account === account ? old.revision : 0) + Number(changed), issue, syncing: false }));
        }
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
  return useMemo(() => ({ revision: result?.account === userId ? result?.revision ?? 0 : 0,
    issue: result?.account === userId ? result?.issue : undefined,
    syncing: result?.account === userId ? result?.syncing ?? false : false, retry }), [result, retry, userId]);
}
