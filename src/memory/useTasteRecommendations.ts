import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { supabase } from '../auth/supabaseClient';
import { inMapProviderArea, type Coordinates } from '../data/nearby';
import { loadLinkPreview } from '../data/linkPreview';
import { useApp } from '../data/AppProvider';
import { logNearbyIssue, nearbyIssue, type NearbyIssue } from '../data/nearbyDiagnostics';

export type TasteRecommendation = { id: string; name: string; category: string; region: string; address: string; url: string; distance: number; reason: string; thumbnailUrl?: string };
type Result = { kind: 'insufficient' | 'results'; rows: TasteRecommendation[] };
const cacheAge = 15 * 60 * 1000;
const sameArea = (a: Coordinates, b: Coordinates) => Math.abs(a.latitude-b.latitude) < 0.005 && Math.abs(a.longitude-b.longitude) < 0.005;

export function useTasteRecommendations(account: string, coords?: Coordinates) {
  const { mapSync } = useApp();
  const cache = useRef<{ account: string; coords: Coordinates; time: number; result: Result; revision: number } | undefined>(undefined);
  const [state, setState] = useState<{ status: 'waiting' | 'outside' | 'loading' | 'ready' | 'error'; result?: Result; issue?: NearbyIssue }>({ status: 'waiting' });
  const [attempt, setAttempt] = useState(0);
  const lat = coords?.latitude, lng = coords?.longitude;
  useFocusEffect(useCallback(() => {
    if (lat === undefined || lng === undefined) { setState({ status: 'waiting' }); return; }
    const location = { latitude: lat, longitude: lng };
    if (!inMapProviderArea(location)) { setState({ status: 'outside' }); return; }
    const existing = cache.current;
    if (existing?.account === account && sameArea(existing.coords, location) && Date.now()-existing.time < cacheAge && (existing.result.kind !== 'insufficient' || existing.revision === mapSync.revision)) {
      setState({ status: 'ready', result: existing.result }); return;
    }
    const controller = new AbortController();
    setState({ status: 'loading' });
    async function request() {
      if (!supabase) throw Error('Not ready');
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user.id !== account || controller.signal.aborted) throw Error('Account changed');
      const { data, error } = await supabase.functions.invoke<Result>('recommend-places', { body: location, headers: { Authorization: `Bearer ${session.access_token}` }, signal: controller.signal });
      if (error) throw error;
      if (!data || !Array.isArray(data.rows) || !['insufficient','results'].includes(data.kind)) throw Error('Recommendations unavailable');
      // Only links with a verified provider identity can be opened by the cards.
      const rows = data.rows.filter(row => /^\d{1,20}$/.test(row.id) && row.url === `https://place.map.kakao.com/${row.id}` && !!row.name && Number.isFinite(row.distance)).slice(0,2);
      // The Local API has no photo field. Reuse the existing safe link preview
      // only if the page title identifies the actual place; otherwise show a placeholder.
      const result = { ...data, rows: await Promise.all(rows.map(async row => {
        const preview = await loadLinkPreview(row.url, fetch);
        return { ...row, thumbnailUrl: preview?.title?.includes(row.name) ? preview.thumbnailUrl : undefined };
      })) };
      if (!controller.signal.aborted) {
        cache.current = { account, coords: location, time: Date.now(), result, revision: mapSync.revision };
        setState({ status: 'ready', result });
      }
    }
    void request().catch(error => { if (!controller.signal.aborted) { const issue = nearbyIssue(error, 'taste'); logNearbyIssue('taste', issue); setState({ status: 'error', issue }); } });
    return () => controller.abort();
  }, [account, lat, lng, attempt, mapSync.revision]));
  return { ...state, retry: () => { cache.current = undefined; setAttempt(value => value + 1); } };
}
