import { router } from "expo-router";
import { Screen, EmptyState, Button } from "../src/components/ui";
export default function NotFound() {
  return (
    <Screen title="mimo." detail>
      <EmptyState title="화면을 찾을 수 없어요." />
      <Button title="홈으로 돌아가기" onPress={() => router.replace("/")} />
    </Screen>
  );
}
