import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { LinkPreview } from '../../src/components/LinkPreview';
import { openExternalLink } from '../../src/components/openExternalLink';
import { AppText, Button, EmptyState, Loading, Screen, SectionTitle, Touch, styles } from '../../src/components/ui';
import { useApp } from '../../src/data/AppProvider';
import { useKakaoContacts } from '../../src/data/KakaoContactsProvider';
import { Avatar } from '../../src/friends/components';
import { colors } from '../../src/theme';

export default function KakaoProfileScreen() {
  const { id, sentId } = useLocalSearchParams<{ id: string; sentId?: string }>();
  const { contacts, ready, error, reload } = useKakaoContacts();
  const { data } = useApp();
  const contact = contacts.find(item => item.id === id);
  return <Screen title="카카오톡 친구" back detail>
    {!ready && !error ? <Loading /> : error
      ? <EmptyState title={error}><Button title="다시 시도" secondary onPress={() => { void reload(); }} /></EmptyState>
      : contact ? <>
        <View style={styles.card}>
          <Avatar profile={contact} />
          <AppText weight="bold" style={{ fontSize: 20 }}>{contact.name}</AppText>
          <AppText style={{ color: colors.muted }}>연결한 날짜 {new Date(contact.connectedAt).toLocaleDateString('ko-KR')}</AppText>
          <Button title="링크 보내기" onPress={() => router.push({ pathname: '/save', params: { kakaoContactId: contact.id, intent: 'share' } })} />
          {contact.sent.some(item => item.id === sentId) && <AppText accessibilityLiveRegion="polite">카카오톡으로 보냈어요.</AppText>}
        </View>
        <SectionTitle title="카카오톡으로 보낸 기억" />
        {contact.sent.length ? contact.sent.map(item =>
          <Touch key={item.id} style={[styles.card, { alignItems: 'stretch' }]} accessibilityLabel={item.title + ' 링크 열기'}
            onPress={() => openExternalLink(item.url, data.settings.confirmExternalLinks)}>
            <LinkPreview {...item} createdAt={undefined} />
            <AppText style={{ color: colors.muted }}>{new Date(item.createdAt).toLocaleString('ko-KR')} 전송</AppText>
          </Touch>
        ) : <EmptyState title="아직 보낸 링크가 없어요." />}
      </> : <EmptyState title="저장된 카카오톡 프로필을 찾지 못했어요." />}
  </Screen>;
}
