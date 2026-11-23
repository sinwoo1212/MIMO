import { router } from 'expo-router';
import { AppText, Button, EmptyState, Screen } from '../src/components/ui';
import { useApp } from '../src/data/AppProvider';
export default function FriendsScreen() {
  const { friends } = useApp();
  return <Screen title="친구 관리" back detail>
    {friends.length === 0 ? <EmptyState large title="아직 추가한 친구가 없어요." description="친구를 초대하고 취향을 나눠보세요." /> : friends.map(friend => <AppText key={friend.id}>{friend.name}</AppText>)}
    <Button title="친구 초대" onPress={() => router.push('/invite')} />
  </Screen>;
}
