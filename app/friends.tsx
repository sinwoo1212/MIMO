import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText, Button, EmptyState, Screen } from '../src/components/ui';
import { useFriends } from '../src/friends/FriendProvider';
import { Avatar, SocialStatus } from '../src/friends/components';
import { useSocialFocus } from '../src/friends/useSocialFocus';
import { colors } from '../src/theme';

export default function FriendsScreen() {
  const social = useFriends();
  useSocialFocus();
  return <Screen title="친구 관리" back detail>
    <SocialStatus ready={social.ready} refreshing={social.refreshing} error={social.error} retry={() => void social.refresh()} />
    {social.ready && !social.error && social.friends.length === 0 && <EmptyState large title="아직 추가한 친구가 없어요." description="친구를 초대하고 취향을 나눠보세요." />}
    {social.friends.map(friend => <View key={friend.id} style={s.friend}>
      <Avatar profile={friend} />
      <View style={{ flex: 1, gap: 4 }}><AppText weight="semibold" numberOfLines={1}>{friend.name}</AppText><AppText style={s.username} numberOfLines={1}>{friend.username}</AppText></View>
    </View>)}
    <Button title="친구 추가" onPress={() => router.push('/invite')} />
  </Screen>;
}
const s = StyleSheet.create({
  friend: { flexDirection: 'row', gap: 14, alignItems: 'center', padding: 16, backgroundColor: colors.surface, borderRadius: 20 },
  username: { fontSize: 12, color: colors.muted },
});
