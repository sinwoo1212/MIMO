import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { AppText, Button } from '../components/ui';
import { useApp } from '../data/AppProvider';
import { parseMapLink, type MapPlace } from '../data/mapLinks';
import { mapPlaceForMemory, resolvePendingMapPlaces } from '../data/mapPlaceService';
import type { Memory } from '../data/memorySearch';

export function MapMemoryPlace({ memory }: { memory: Memory }) {
  const { session } = useAuth();
  const { data, importSavedMapMemory } = useApp();
  const userId = session?.userId;
  const { url, id, sharedMemoryId } = memory;
  const stored = sharedMemoryId ? undefined : data.links.find(link => link.id === id);
  const isMap = !memory.screenshot && !!parseMapLink(url);
  const published = isMap && !!(sharedMemoryId || (stored?.savedBy ?? memory.savedBy) === userId && userId);
  const [place, setPlace] = useState<MapPlace | null>();
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!published || !userId) return;
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    async function load(account: string) {
      try {
        const result = await mapPlaceForMemory({ id, sharedMemoryId }, request.signal);
        if (request.signal.aborted) return;
        setPlace(result);
        if (result?.name && result.address && result.latitude !== null) return;
        if (attempts === 0) void resolvePendingMapPlaces(account, url).catch(() => undefined);
      } catch {
        // Keep this optional panel separate from the rest of the memory detail.
      }
      if (!request.signal.aborted && ++attempts < 5) timer = setTimeout(() => { void load(account); }, 3000);
    }
    void load(userId);
    return () => { request.abort(); clearTimeout(timer); };
  }, [id, published, sharedMemoryId, url, userId]));

  if (!isMap) return null;
  if (userId && stored && !stored.savedBy) {
    return <View style={{ gap: 6 }}>
      <Button secondary title="내 계정에 장소 정보 가져오기" disabled={importing} onPress={() => {
        setImporting(true);
        setImportError(false);
        void importSavedMapMemory(id).catch(() => setImportError(true)).finally(() => setImporting(false));
      }} />
      {importError && <AppText accessibilityRole="alert">장소를 가져오지 못했어요. 다시 시도해 주세요.</AppText>}
    </View>;
  }
  if (!published || !place) return null;
  return <View style={{ gap: 6 }}>
    <AppText weight="semibold">장소 정보</AppText>
    <AppText>{[place.name || (place.provider === 'naver' ? '네이버 지도' : '카카오맵'), place.category].filter(Boolean).join(' · ')}</AppText>
    {!!place.region && <AppText>{place.region}</AppText>}
    {!!place.address && place.address !== place.region && <AppText>{place.address}</AppText>}
  </View>;
}
