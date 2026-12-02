import { useState } from 'react';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText, Icon, Loading, Touch } from '../components/ui';
import { colors } from '../theme';
import type { FriendProfile } from './types';

export function Avatar({ profile, size = 52 }: { profile: Pick<FriendProfile, 'id' | 'name' | 'avatarUrl'> & { username?: string }; size?: number }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = profile.avatarUrl?.startsWith('https://') ? profile.avatarUrl : null;
  return <View accessibilityLabel={`${profile.name} 프로필 사진`} style={[s.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
    {url && failedUrl !== url
      ? <Image source={{ uri: url }} recyclingKey={`${profile.id}:${url}`} style={StyleSheet.absoluteFill} contentFit="cover" onError={() => setFailedUrl(url)} />
      : <AppText weight="semibold" style={{ fontSize: size * 0.34, lineHeight: size * 0.5 }}>{Array.from(profile.name || profile.username || '')[0] || '?'}</AppText>}
  </View>;
}

export function FriendAddButton() {
  return <Touch accessibilityLabel="친구 추가" onPress={() => router.push('/invite')} style={s.friendItem}>
    <View style={s.add}><Icon name="plus" /></View>
    <AppText weight="medium" style={s.friendName}>친구 추가</AppText>
  </Touch>;
}

export function FriendStrip({ friends }: { friends: FriendProfile[] }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.friendStrip} accessibilityLabel="나의 친구 목록">
    {friends.map(friend => <View key={friend.id} style={s.friendItem} accessible accessibilityLabel={`${friend.name}, ${friend.username}`}>
      <Avatar profile={friend} /><AppText weight="medium" numberOfLines={1} style={s.friendName}>{friend.name}</AppText>
    </View>)}
    <FriendAddButton />
  </ScrollView>;
}

export function SocialStatus({ ready, refreshing, error, retry }: { ready: boolean; refreshing: boolean; error: string; retry(): void }) {
  if (!ready) return <View style={s.status}><Loading /><AppText style={s.hint}>불러오는 중이에요.</AppText></View>;
  if (error) return <View style={s.status}><AppText accessibilityRole="alert" style={s.error}>{error}</AppText><Touch accessibilityLabel="친구와 알림 다시 불러오기" onPress={retry} disabled={refreshing}><AppText weight="medium">{refreshing ? '다시 불러오는 중…' : '다시 불러오기'}</AppText></Touch></View>;
  return null;
}

const s = StyleSheet.create({
  avatar: { backgroundColor: colors.line, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  friendStrip: { gap: 18, alignItems: 'flex-start', paddingVertical: 2 },
  friendItem: { width: 58, gap: 6, alignItems: 'center', flexShrink: 0 },
  friendName: { fontSize: 12, lineHeight: 17, textAlign: 'center', width: 58 },
  add: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  status: { gap: 8, paddingVertical: 12 }, hint: { color: colors.muted, fontSize: 12 }, error: { color: colors.error, fontSize: 13 },
});
