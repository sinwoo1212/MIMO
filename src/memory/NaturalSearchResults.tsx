import { StyleSheet, View } from 'react-native';
import { AppText, Button, Loading, Touch } from '../components/ui';
import type { NaturalSearchResponse, SearchSelection } from '../data/naturalSearch';
import type { MemoryCardGroup } from '../data/memoryCards';
import { colors } from '../theme';
import { MemoryCards } from './MemoryCards';

export type NaturalSearchState = { kind: 'loading' } | { kind: 'error'; message: string } | NaturalSearchResponse;

export function NaturalSearchResults({ state, groups, loading, failed, onChoice, onOpen, onRetry, onMore }: {
  state: NaturalSearchState; groups: MemoryCardGroup[]; loading: boolean; failed: boolean;
  onChoice(field: keyof SearchSelection, id: string): void; onOpen(group: MemoryCardGroup): void;
  onRetry(): void; onMore(): void;
}) {
  if (state.kind === 'loading') return <View style={s.section}><Loading /></View>;
  if (state.kind === 'error') return <View style={s.section}>
    <AppText accessibilityRole="alert">{state.message}</AppText>
    <Button secondary title="다시 검색" onPress={onRetry} />
  </View>;
  if (state.kind === 'unmatched') return <View style={s.section}>
    <AppText>{state.field === 'person' ? `${state.term}님과의 기록을 현재 친구 조건에서 찾지 못했어요.` : `${state.term} 채팅방을 찾지 못했어요.`}</AppText>
  </View>;
  if (state.kind === 'clarify') return <View style={s.section}>
    <AppText weight="semibold">{state.term}에 해당하는 항목을 선택해 주세요.</AppText>
    {state.options.map(option => <Touch key={option.id} style={s.row} onPress={() => onChoice(state.field, option.id)}>
      <AppText weight="semibold">{option.label}</AppText>
      {!!option.context && <AppText style={s.caption}>{option.context}</AppText>}
    </Touch>)}
  </View>;
  if (state.kind !== 'results') return null;
  if (loading) return <View style={s.section}><Loading /></View>;
  return <View style={s.section}>
    <MemoryCards groups={groups} onOpen={onOpen} />
    {failed ? <>
      <AppText accessibilityRole="alert">검색에 해당하는 기억을 불러오지 못했어요.</AppText>
      <Button secondary title="다시 검색" onPress={onRetry} />
    </> : !groups.length && <AppText accessibilityLiveRegion="polite">질문에 해당하는 기억을 찾지 못했어요.</AppText>}
    {!failed && state.hasMore && <Button secondary title="검색 결과 더 보기" onPress={onMore} />}
  </View>;
}

const s = StyleSheet.create({
  section: { gap: 10, marginBottom: 16 },
  row: { padding: 14, gap: 6, borderRadius: 16, alignItems: 'stretch', backgroundColor: colors.surface },
  caption: { color: colors.muted, fontSize: 12 },
});
