import { Screen, EmptyState, AppText } from '../src/components/ui';
import { useApp } from '../src/data/AppProvider';
export default function NotificationsScreen() {
  const { notices } = useApp();
  return <Screen title="알림" back detail>{notices.length === 0 ? <EmptyState large title="아직 새로운 알림이 없어요." /> : notices.map(notice => <AppText key={notice.id}>{notice.title}</AppText>)}</Screen>;
}
