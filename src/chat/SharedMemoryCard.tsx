import { StyleSheet, View } from 'react-native';
import { AppText, Touch } from '../components/ui';
import type { sharedLinkPreview } from '../data/memorySearch';
import { MemoryPhoto } from '../memory/components';
import { colors } from '../theme';

type Props = {
  memory: NonNullable<ReturnType<typeof sharedLinkPreview>>;
  mine: boolean;
  peerName?: string;
  onPress(): void;
};

export function SharedMemoryCard({ memory, mine, peerName, onPress }: Props) {
  const label = mine ? '내가 공유한 기억' : `${peerName ?? '친구'}가 공유한 기억`;
  const action = memory.source === '네이버지도' || memory.source === '카카오맵' ? '장소 보기' : '콘텐츠 보기';
  return <View style={[s.group, mine && s.sent]}>
    <AppText weight="medium" style={s.label}>{label}</AppText>
    <Touch accessibilityLabel={`${memory.title}, 기억 상세 열기`} onPress={onPress} style={s.card}>
      <MemoryPhoto url={memory.thumbnailUrl} style={s.photo} />
      <View style={s.info}>
        <AppText weight="medium" numberOfLines={1} style={s.caption}>{memory.source}</AppText>
        <AppText weight="semibold" numberOfLines={2} style={s.title}>{memory.title}</AppText>
        <AppText numberOfLines={1} style={s.caption}>{memory.source} · {action}</AppText>
      </View>
    </Touch>
    {memory.tags.length > 0 && <View style={[s.tags, mine && s.sentTags]}>
      {memory.tags.map(tag => <View key={tag} style={s.tag}>
        <AppText weight="medium" style={s.tagText}># {tag}</AppText>
      </View>)}
    </View>}
  </View>;
}

const s = StyleSheet.create({
  group: { width: '100%', maxWidth: 345, alignSelf: 'flex-start', gap: 8 },
  sent: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  label: { fontSize: 11, lineHeight: 15.4, color: '#737880' },
  card: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 24, backgroundColor: colors.surface },
  photo: { width: 82, height: 88, borderRadius: 16 },
  info: { flex: 1, minWidth: 0, gap: 5 },
  caption: { fontSize: 11, lineHeight: 15.4, color: '#73777E' },
  title: { fontSize: 15, lineHeight: 21 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sentTags: { justifyContent: 'flex-end' },
  tag: { backgroundColor: colors.surface, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  tagText: { fontSize: 10, lineHeight: 14, color: '#737880' },
});
