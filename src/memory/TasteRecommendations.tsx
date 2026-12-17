import { StyleSheet, View } from 'react-native';
import { AppText, EmptyState, Loading, Touch } from '../components/ui';
import { openExternalLink } from '../components/openExternalLink';
import { useApp } from '../data/AppProvider';
import { distanceLabel } from '../data/nearby';
import { nearbyIssueMessage } from '../data/nearbyDiagnostics';
import { colors, radii } from '../theme';
import { Chevron, MemoryPhoto } from './components';
import type { useTasteRecommendations, TasteRecommendation } from './useTasteRecommendations';

export function TasteRecommendationCard({ item, onPress }: { item: TasteRecommendation; onPress(): void }) {
  return <Touch style={s.card} onPress={onPress} accessibilityLabel={`${item.name}, ${item.reason}, 카카오맵에서 보기`}>
    <MemoryPhoto url={item.thumbnailUrl} style={s.photo} />
    <View style={s.info}>
      <AppText weight="medium" style={s.caption} numberOfLines={1}>장소 추천 · {item.region || item.category} · {distanceLabel(item.distance)}</AppText>
      <AppText weight="semibold" style={s.name} numberOfLines={2}>{item.name}</AppText>
      <AppText style={s.caption} numberOfLines={2}>{item.reason}</AppText>
    </View>
    <Chevron next />
  </Touch>;
}

export function TasteRecommendations({ recommendation, enableLocation }: { recommendation: ReturnType<typeof useTasteRecommendations>; enableLocation?: () => void }) {
  const { data } = useApp();
  return <View style={s.section}>
    <View style={s.heading}>
      <AppText weight="bold" style={s.title}>내 취향에 맞는 추천</AppText>
      <AppText style={s.subtitle}>저장하고 공유한 장소를 바탕으로 골랐어요.</AppText>
    </View>
    {recommendation.status === 'loading' ? <View style={s.loading}><Loading /></View>
      : recommendation.status === 'waiting' ? <EmptyState title="현재 위치가 필요해요." description="위치를 확인하면 취향에 맞는 주변 장소를 추천해 드려요.">
        {enableLocation && <Touch onPress={enableLocation}><AppText weight="semibold">위치 설정하기</AppText></Touch>}
      </EmptyState>
      : recommendation.status === 'outside' ? <EmptyState title="국내 장소를 추천하고 있어요." description="현재 위치를 확인한 뒤 다시 시도해 주세요." />
      : recommendation.status === 'error' ? <EmptyState title="추천을 불러오지 못했어요." description={nearbyIssueMessage(recommendation.issue)}><Touch onPress={recommendation.retry}><AppText weight="semibold">다시 시도</AppText></Touch></EmptyState>
      : recommendation.result?.rows.length ? <View style={s.list}>{recommendation.result.rows.map(item => <TasteRecommendationCard key={item.id} item={item}
        onPress={() => openExternalLink(item.url, data.settings.confirmExternalLinks)} />)}</View>
      : <EmptyState title={recommendation.result?.kind === 'insufficient' ? '취향에 맞는 장소를 찾아볼까요?' : '새롭게 추천할 장소가 아직 없어요.'}
        description={recommendation.result?.kind === 'insufficient' ? '가고 싶은 장소를 저장하면 비슷한 곳을 추천해 드려요.' : '장소를 더 저장하고 다시 확인해 주세요.'} />}
  </View>;
}

const s = StyleSheet.create({
  section: { gap: 12 }, heading: { gap: 3 }, list: { gap: 8 },
  title: { fontSize: 18, lineHeight: 25.2 }, subtitle: { fontSize: 13, lineHeight: 18.2, color: '#60656E' },
  card: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 14, backgroundColor: colors.surface, padding: 14, borderRadius: 24, minHeight: 116 },
  photo: { width: 82, height: 88, borderRadius: radii.small }, info: { flex: 1, minWidth: 0, gap: 5 },
  name: { fontSize: 15, lineHeight: 21 }, caption: { fontSize: 12, lineHeight: 16.8, color: '#60656E' },
  loading: { minHeight: 116, justifyContent: 'center', alignItems: 'center' },
});
