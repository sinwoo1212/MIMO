import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { SavedLink } from '../data/model';
import { colors } from '../theme';
import { AppText } from './ui';
import { MemoryPhoto } from '../memory/components';

type Preview = Pick<SavedLink, 'title' | 'url' | 'source' | 'thumbnailUrl' | 'note'> & { createdAt?: string };

const savedTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });

function Thumbnail({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <Image source={url} contentFit="cover" accessible={false} onError={() => setFailed(true)} style={previewStyles.image} />;
}

export function LinkPreview({ title, url, source, thumbnailUrl, createdAt, note }: Preview) {
  return <View style={previewStyles.content}>
    {thumbnailUrl?.startsWith('mimo-image:') ? <MemoryPhoto url={thumbnailUrl} style={previewStyles.image} /> : thumbnailUrl && <Thumbnail key={thumbnailUrl} url={thumbnailUrl} />}
    <AppText weight="medium" numberOfLines={1} style={previewStyles.caption}>{source}</AppText>
    <AppText weight="semibold" numberOfLines={2} style={previewStyles.title}>{title}</AppText>
    {!thumbnailUrl?.startsWith('mimo-image:') && <AppText numberOfLines={2} style={previewStyles.caption}>{url}</AppText>}
    {note ? <AppText>{note}</AppText> : null}
    {createdAt && <AppText style={previewStyles.caption}>{savedTime.format(new Date(createdAt))} 저장</AppText>}
  </View>;
}

const previewStyles = StyleSheet.create({
  content: { gap: 6 },
  image: { width: '100%', aspectRatio: 2, borderRadius: 14, backgroundColor: colors.background, marginBottom: 4 },
  title: { fontSize: 16, lineHeight: 23 },
  caption: { color: colors.muted, fontSize: 12, lineHeight: 17 },
});
