import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText, Touch } from '../components/ui';
import { chatPhotoUrl } from '../data/photoShare';
import { colors } from '../theme';
import { MemoryPhoto } from './components';

export function MemoryResultCard({ title, caption, thumbnail, photoPath, onPress }: {
  title: string; caption: string; thumbnail?: string; photoPath?: string; onPress(): void;
}) {
  const [photo, setPhoto] = useState<{ path: string; url: string }>();
  useEffect(() => {
    if (!photoPath) return;
    let active = true;
    void chatPhotoUrl(photoPath).then(url => { if (active) setPhoto({ path: photoPath, url }); }).catch(() => undefined);
    return () => { active = false; };
  }, [photoPath]);
  const image = photoPath ? (photo?.path === photoPath ? photo?.url : undefined) : thumbnail;
  return <View style={s.card}>
    <Touch style={s.record} accessibilityLabel={`${title}, ${caption}`} onPress={onPress}>
      <MemoryPhoto url={image} style={s.photo} />
      <View style={s.content}>
        <AppText weight="semibold" numberOfLines={2}>{title}</AppText>
        <AppText style={s.caption} numberOfLines={3}>{caption}</AppText>
      </View>
    </Touch>
  </View>;
}

export const memoryCardGrid = { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 } as const;

const s = StyleSheet.create({
  card: { width: '48.5%', borderRadius: 18, overflow: 'hidden', backgroundColor: colors.surface },
  record: { flex: 1, alignItems: 'stretch', justifyContent: 'flex-start' },
  photo: { width: '100%', aspectRatio: 1.18 },
  content: { paddingHorizontal: 12, paddingVertical: 10, gap: 6 },
  caption: { color: colors.muted, fontSize: 12, lineHeight: 17 },
});
