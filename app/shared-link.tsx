import { useLocalSearchParams } from 'expo-router';
import { openExternalLink } from '../src/components/openExternalLink';
import { AppText, Button, EmptyState, Screen } from '../src/components/ui';
import { normalizeUrl } from '../src/data/model';

export default function SharedLinkScreen() {
  const { url } = useLocalSearchParams<{ url?: string }>();
  let target: URL | undefined;
  if (typeof url === 'string' && url.length <= 8192) {
    try { target = new URL(normalizeUrl(url)); } catch { /* Show the invalid link state. */ }
  }
  return <Screen title="MIMO 공유 링크" detail>
    {target ? <>
      <AppText weight="semibold">{target.hostname}</AppText>
      <AppText selectable>{target.href}</AppText>
      <Button title="원본 링크 열기" onPress={() => { if (target) openExternalLink(target.href, false); }} />
    </> : <EmptyState title="공유 링크를 읽을 수 없어요." />}
  </Screen>;
}
