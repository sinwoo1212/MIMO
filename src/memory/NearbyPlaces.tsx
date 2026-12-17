import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText, EmptyState, Loading, Touch } from '../components/ui';
import { useApp } from '../data/AppProvider';
import { previewThumbnail } from '../data/linkMetadata';
import { distanceLabel, inMapProviderArea, nearbyTarget, wishTag, type NearbyMemory } from '../data/nearby';
import { nearbyIssueMessage } from '../data/nearbyDiagnostics';
import { parseMapLink } from '../data/mapLinks';
import { colors, radii } from '../theme';
import { MemoryPhoto } from './components';
import type { useNearbyWishes } from './useNearbyWishes';

export function NearbyCards({ rows }: { rows: NearbyMemory[] }) {
  const { data } = useApp();
  return <View style={s.grid}>{rows.map(row => {
    const local = row.kind !== 'shared' ? data.links.find(link => link.id === row.memory_id) : undefined;
    const title = row.place.name || row.title;
    const category = row.place.category || (row.place.provider === 'naver' ? '네이버 지도' : '카카오맵');
    return <View key={`${row.kind}:${row.memory_id}`} style={s.column}>
      <Touch accessibilityLabel={`${title}, ${distanceLabel(row.distance_meters)}, 기억 상세 열기`} style={s.card}
        onPress={() => router.push({ pathname: '/memory', params: nearbyTarget(row, data.links) })}>
        <AppText weight="medium" numberOfLines={1} style={s.caption}>{category}</AppText>
        <AppText weight="bold" numberOfLines={2} style={s.title}>{title}</AppText>
        <MemoryPhoto url={local?.thumbnailUrl || (row.thumbnail_url?.startsWith('mimo-image:') ? row.thumbnail_url : previewThumbnail(row.thumbnail_url ?? undefined))} style={s.photo} />
        <AppText weight="medium" style={s.caption}>{distanceLabel(row.distance_meters)}</AppText>
      </Touch>
    </View>;
  })}{rows.length % 2 === 1 && <View style={s.column} />}</View>;
}

export function NearbyContent({ nearby, widen }: { nearby: ReturnType<typeof useNearbyWishes>; widen?: () => void }) {
  const { data, mapSync } = useApp();
  const { status, page } = nearby;
  const action = (label: string, onPress: () => void) => <Touch onPress={onPress}><AppText weight="semibold">{label}</AppText></Touch>;
  if (status === 'locating' || status === 'loading') return <View style={s.loading}><Loading /><AppText style={s.caption}>{status === 'locating' ? '현재 위치를 확인하고 있어요.' : '가까운 장소를 찾고 있어요.'}</AppText></View>;
  if (status === 'permission') return <EmptyState title="가까운 곳을 발견해 볼까요?" description="가고 싶은 장소를 추천하려면 현재 위치를 허용해 주세요.">{action('위치 설정하기', nearby.enable)}</EmptyState>;
  if (status === 'disabled') return <EmptyState title="위치 서비스가 꺼져 있어요." description="기기의 위치 서비스를 켠 뒤 다시 시도해 주세요.">{action('위치 설정하기', nearby.enable)}{action('다시 시도', nearby.retry)}</EmptyState>;
  if (status === 'error') return <EmptyState title="주변 장소를 불러오지 못했어요." description={nearbyIssueMessage(nearby.issue)}>
    {(nearby.issue === 'location_timeout' || nearby.issue === 'location_unavailable') && action('위치 설정하기', nearby.enable)}
    {action('다시 시도', nearby.retry)}
  </EmptyState>;
  if (!page?.rows.length) {
    if (nearby.coords && !inMapProviderArea(nearby.coords)) return <EmptyState title="현재 위치가 국내 지도 검색 범위를 벗어났어요." description="에뮬레이터를 사용 중이라면 테스트 위치를 한국으로 설정해 주세요.">{action('다시 시도', nearby.retry)}</EmptyState>;
    const hasWish = data.links.some(link => link.tags?.includes(wishTag)) || !!page?.unlocated;
    if (hasWish && !page?.located) {
      if (mapSync.syncing) return <View style={s.loading}><Loading /><AppText style={s.caption}>저장한 장소의 위치를 확인하고 있어요.</AppText></View>;
      if (mapSync.issue) return <EmptyState title="저장한 장소의 위치를 확인하지 못했어요." description={nearbyIssueMessage(mapSync.issue)}>{action('다시 시도', nearby.retry)}</EmptyState>;
      const older = data.links.some(link => !link.savedBy && link.tags?.includes(wishTag) && parseMapLink(link.url));
      return <EmptyState title="아직 위치가 확인된 장소가 없어요." description={older ? '이전에 저장한 지도 기억은 상세 화면에서 장소 정보를 연결해 주세요.' : '네이버·카카오 지도에서 장소의 상세 링크를 공유해 주세요.'}>
        {older && action('저장한 기억 보기', () => router.push('/saved'))}{action('다시 시도', nearby.retry)}
      </EmptyState>;
    }
    return <EmptyState title={page?.located ? '이 반경 안에 가고 싶은 장소가 없어요.' : '아직 가고 싶은 장소가 없어요.'} description={page?.located ? undefined : '가고 싶어 태그로 장소를 저장해 보세요.'}>
      {page?.located && widen ? action('반경 넓히기', widen) : null}
    </EmptyState>;
  }
  return <NearbyCards rows={page.rows} />;
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  column: { width: '47%', flexGrow: 1, minWidth: 0 },
  card: { flex: 1, alignItems: 'stretch', justifyContent: 'flex-start', gap: 10, padding: 14, borderRadius: radii.card,
    backgroundColor: colors.surface, boxShadow: '0px 3px 6px rgba(0, 0, 0, 0.05)' },
  title: { minHeight: 50.4, fontSize: 18, lineHeight: 25.2 },
  photo: { aspectRatio: 136 / 106, borderRadius: radii.small },
  caption: { fontSize: 10, lineHeight: 14, color: '#73777E' },
  loading: { minHeight: 100, alignItems: 'center', justifyContent: 'center', gap: 8 },
});
