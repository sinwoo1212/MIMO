import { View } from 'react-native';
import type { SavedLink } from '../data/model';
import { useApp } from '../data/AppProvider';
import { Touch, styles } from './ui';
import { LinkPreview } from './LinkPreview';
import { openExternalLink } from './openExternalLink';
import { router } from 'expo-router';
import { useMemoryFlow } from '../memory/MemoryFlowProvider';

export function LinkList({ links }: { links: SavedLink[] }) {
  const { data } = useApp();
  const { select } = useMemoryFlow();
  return <View style={{ gap: 12 }}>{links.map(link => <Touch key={link.id} accessibilityLabel={`${link.title} 기억 열기`} onPress={() => {
    if (link.screenshot) { select({ memory: link }); router.push('/memory'); }
    else openExternalLink(link.url, data.settings.confirmExternalLinks);
  }} style={[styles.card, { alignItems: 'stretch' }]}>
    <LinkPreview {...link} />
  </Touch>)}</View>;
}
