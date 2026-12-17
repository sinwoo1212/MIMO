import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { useApp } from '../data/AppProvider';
import { inMapProviderArea, locationMaxAge, type Coordinates, type NearbyPage, type NearbyRadius } from '../data/nearby';
import { nearbyWishes } from '../data/nearbyService';
import { logNearbyIssue, nearbyIssue, type NearbyIssue } from '../data/nearbyDiagnostics';
import { readCurrentPosition, type PositionApi } from '../data/currentLocation';

type Permission = { granted: boolean; canAskAgain: boolean };
// Keep the adapter narrow so the rest of the feature is independent of native APIs.
type LocationApi = PositionApi & {
  getForegroundPermissionsAsync(): Promise<Permission>;
  requestForegroundPermissionsAsync(): Promise<Permission>;
  hasServicesEnabledAsync(): Promise<boolean>;
};
function locationApi(): LocationApi { return require('expo-location') as LocationApi; }

export type NearbyStatus = 'locating' | 'permission' | 'disabled' | 'loading' | 'ready' | 'error';

export function useNearbyWishes(account: string, radius: NearbyRadius, limit: number) {
  const { data, mapSync } = useApp();
  const links = useRef(data.links); links.current = data.links;
  const cache = useRef<{ account: string; coords: Coordinates; time: number } | undefined>(undefined);
  const request = useRef<AbortController | undefined>(undefined);
  const busy = useRef(false);
  const [status, setStatus] = useState<NearbyStatus>('locating');
  const [coords, setCoords] = useState<Coordinates>();
  const [page, setPage] = useState<NearbyPage>();
  const [issue, setIssue] = useState<NearbyIssue>();
  const [canAsk, setCanAsk] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState(false);

  const refresh = useCallback(async (ask = false, force = false) => {
    if (busy.current) return;
    busy.current = true;
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    const active = () => !controller.signal.aborted;
    let locationReady = false;
    setMoreLoading(false); setMoreError(false); setIssue(undefined);
    try {
      const api = locationApi();
      let permission = await api.getForegroundPermissionsAsync();
      if (!permission.granted && ask && permission.canAskAgain) permission = await api.requestForegroundPermissionsAsync();
      if (!active()) return;
      setCanAsk(permission.canAskAgain);
      if (!permission.granted) { cache.current = undefined; setCoords(undefined); setPage(undefined); setStatus('permission'); return; }
      if (!await api.hasServicesEnabledAsync()) { if (active()) { cache.current = undefined; setCoords(undefined); setPage(undefined); setStatus('disabled'); } return; }
      if (!active()) return;
      let position = cache.current;
      if (force || position?.account !== account || Date.now() - position.time >= locationMaxAge) {
        setStatus('locating');
        const { coords, timestamp } = await readCurrentPosition(api, controller.signal, Platform.OS === 'android');
        if (!active()) return;
        position = { account, coords: { latitude: coords.latitude, longitude: coords.longitude }, time: timestamp };
        cache.current = position;
      }
      if (!active()) return;
      setCoords(position.coords);
      locationReady = true;
      setStatus('loading');
      const result = await nearbyWishes(account, position.coords, radius, limit, 0, links.current, controller.signal);
      if (active()) {
        if (__DEV__) console.info('[mimo:nearby]', { stage: 'query', total: result.total, located: result.located, unlocated: result.unlocated, inProviderArea: inMapProviderArea(position.coords) });
        setPage(result); setStatus('ready');
      }
    } catch (error) {
      if (active()) {
        const stage = locationReady ? 'query' : 'location';
        const problem = nearbyIssue(error, stage);
        logNearbyIssue(stage, problem);
        if (!locationReady) setCoords(undefined);
        setIssue(problem); setPage(undefined); setStatus('error');
      }
    }
    finally { if (request.current === controller) busy.current = false; }
  }, [account, radius, limit]);

  useFocusEffect(useCallback(() => {
    setPage(undefined); setStatus('locating');
    void refresh();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 60000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { clearInterval(timer); subscription.remove(); request.current?.abort(); busy.current = false; };
  }, [refresh, mapSync.revision]));

  const loadMore = useCallback(async () => {
    const position = cache.current;
    if (busy.current || !page || page.rows.length >= page.total || position?.account !== account) return;
    busy.current = true; setMoreLoading(true); setMoreError(false);
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    try {
      const next = await nearbyWishes(account, position.coords, radius, limit, page.rows.length, links.current, controller.signal);
      if (!controller.signal.aborted) {
        const known = new Set(page.rows.map(row => `${row.place.provider}:${row.place.provider_place_id}`));
        setPage({ ...next, rows: [...page.rows, ...next.rows.filter(row => !known.has(`${row.place.provider}:${row.place.provider_place_id}`))] });
      }
    } catch { if (!controller.signal.aborted) setMoreError(true); }
    finally { if (request.current === controller) { busy.current = false; setMoreLoading(false); } }
  }, [account, radius, limit, page]);

  return { status, page, coords, issue, moreLoading, moreError, loadMore,
    retry: () => { mapSync.retry(); void refresh(false, true); },
    enable: () => {
      if (status === 'permission' && canAsk) void refresh(true, true);
      else if ((status === 'disabled' || issue === 'location_timeout' || issue === 'location_unavailable') && Platform.OS === 'android') void Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS').catch(() => Linking.openSettings().catch(() => undefined));
      else void Linking.openSettings().catch(() => undefined);
    },
  };
}
