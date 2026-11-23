import { Screen, EmptyState, AppText } from '../../src/components/ui';
import { useApp } from '../../src/data/AppProvider';
export default function ChatScreen() {
  const { conversations } = useApp();
  return <Screen title="채팅">{conversations.length === 0 ? <EmptyState large title="아직 시작한 대화가 없어요." description="친구와의 대화가 여기에 모여요." /> : conversations.map(item => <AppText key={item.id}>{item.title}</AppText>)}</Screen>;
}
