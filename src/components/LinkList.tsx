import { View } from 'react-native';
import type { SavedLink } from '../data/model';
import { useApp } from '../data/AppProvider';
import { Touch, styles } from './ui';
import { LinkPreview } from './LinkPreview';
import { openExternalLink } from './openExternalLink';

export function LinkList({ links }: { links: SavedLink[] }) {
  const { data } = useApp();
  return <View style={{ gap: 12 }}>{links.map(link => <Touch key={link.id} accessibilityLabel={`${link.title} 링크 열기`} onPress={() => openExternalLink(link.url, data.settings.confirmExternalLinks)} style={[styles.card, { alignItems: 'stretch' }]}>
    <LinkPreview {...link} />
  </Touch>)}</View>;
}
