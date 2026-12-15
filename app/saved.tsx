import { router } from 'expo-router';
import { Button, EmptyState, Screen } from '../src/components/ui';
import { LinkList } from '../src/components/LinkList';
import { useApp } from '../src/data/AppProvider';
export default function SavedScreen() {
  const { data } = useApp();
  return <Screen title="저장한 링크" back detail>
    {data.links.length === 0 ? <EmptyState large title="아직 저장한 링크가 없어요." description="마음에 드는 링크를 저장해보세요." /> : <LinkList links={data.links} />}
    <Button title="스크린샷 저장하기" onPress={() => router.push("/screenshot")} />
    <Button title="링크 저장하기" onPress={() => router.push('/save')} />
  </Screen>;
}
