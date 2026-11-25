import { useState } from 'react';
import { router } from 'expo-router';
import { TextInput, View } from 'react-native';
import { AppText, Button, EmptyState, Icon, Screen, Touch, styles } from '../../src/components/ui';
import { LinkList } from '../../src/components/LinkList';
import { useApp } from '../../src/data/AppProvider';
import { searchLinks } from '../../src/data/model';
import { colors, fonts } from '../../src/theme';

export default function SearchScreen() {
  const { data } = useApp();
  const [query, setQuery] = useState('');
  const results = searchLinks(data.links, query);
  return <Screen title="검색">
    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 20, paddingLeft: 16 }}>
      <Icon name="search" />
      <TextInput accessibilityLabel="저장한 링크 검색" placeholder="어떤게 궁금해?" placeholderTextColor={colors.muted} value={query} onChangeText={setQuery} returnKeyType="search" style={{ flex: 1, minHeight: 56, padding: 14, fontFamily: fonts.medium, fontSize: 16, color: colors.text }} />
      {query.length > 0 && <Touch accessibilityLabel="검색어 지우기" onPress={() => setQuery('')}><AppText>×</AppText></Touch>}
    </View>
    <AppText weight="semibold">{query.trim() ? `검색 결과 ${results.length}` : '저장한 링크'}</AppText>
    {data.links.length === 0 ? <><EmptyState large title="아직 저장한 링크가 없어요." description="링크를 저장하면 여기서 검색할 수 있어요." /><Button title="첫 링크 저장하기" onPress={() => router.push('/save')} /></> : results.length === 0 ? <EmptyState large title="검색 결과가 없어요." description="다른 제목, 출처 또는 주소로 검색해보세요." /> : <LinkList links={results} />}
  </Screen>;
}
