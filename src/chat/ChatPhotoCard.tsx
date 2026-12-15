import { useState } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { AppText, Touch } from '../components/ui';
import { chatPhotoUrl } from '../data/photoShare';
import { colors } from '../theme';
import type { MessagePhoto } from './types';

export function ChatPhotoCard({ photo, mine, onOpen, time }: {
  photo: MessagePhoto; mine: boolean; time: string; onOpen(uri: string, title: string): void;
}) {
  const [uri, setUri] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = photo.title || '사진';
  async function load(open: boolean) {
    if (loading) return;
    if (open && uri && !failed) { onOpen(uri, title); return; }
    setLoading(true);
    setFailed(false);
    try {
      const url = await chatPhotoUrl(photo.path);
      setUri(url);
      if (open) onOpen(url, title);
    } catch { setFailed(true); }
    finally { setLoading(false); }
  }

  return <View style={[s.group, mine && s.mine]}>
    <Touch accessibilityLabel={title + ', 사진 전체 보기'} onPress={() => { void load(true); }} style={s.card}>
      <View style={s.preview} onLayout={() => { if (!uri) void load(false); }}>
        {uri && !failed ? <Image source={uri} contentFit="contain" style={s.image} accessible={false}
          onError={() => setFailed(true)} /> :
          <AppText style={s.caption}>{failed ? '사진 다시 불러오기' : '사진 불러오는 중…'}</AppText>}
      </View>
      <AppText weight="semibold" numberOfLines={2}>{title}</AppText>
    </Touch>
    <View style={s.details}>
      {photo.tags.map(tag => <AppText key={tag} style={s.tag}># {tag}</AppText>)}
      <AppText style={s.caption}>{time}</AppText>
    </View>
  </View>;
}

const s = StyleSheet.create({
  group: { width: '83%', maxWidth: 345, alignSelf: 'flex-start', gap: 6 },
  mine: { alignSelf: 'flex-end' },
  card: { backgroundColor: colors.surface, padding: 10, borderRadius: 18, alignItems: 'stretch', gap: 8 },
  preview: { height: 160, backgroundColor: colors.background, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  details: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  caption: { fontSize: 11, color: colors.muted },
  tag: { fontSize: 11, color: colors.muted, paddingHorizontal: 7, paddingVertical: 4, backgroundColor: colors.surface, borderRadius: 8 },
});
