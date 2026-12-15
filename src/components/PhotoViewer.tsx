import { useState } from 'react';
import { Image } from 'expo-image';
import { Modal, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Touch } from './ui';
import { colors } from '../theme';

export function PhotoViewer({ uri, title, onClose }: { uri: string; title: string; onClose(): void }) {
  const { width, height } = useWindowDimensions();
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [failed, setFailed] = useState(false);
  const imageWidth = Math.min(width - 24, 900);
  const imageHeight = size?.width && size.height ? imageWidth * size.height / size.width : height / 2;

  return <Modal visible animationType="fade" onRequestClose={onClose}>
    <SafeAreaView style={s.screen}>
      <View style={s.header}>
        <AppText weight="semibold" numberOfLines={1} style={s.title}>{title || '사진'}</AppText>
        <Touch onPress={onClose} accessibilityLabel="사진 닫기" style={s.close}>
          <AppText style={s.closeText}>×</AppText>
        </Touch>
      </View>
      <ScrollView contentContainerStyle={s.body}>
        {failed
          ? <AppText accessibilityRole="alert" style={s.closeText}>사진을 불러오지 못했어요.</AppText>
          : <Image source={uri} contentFit="contain" style={{ width: imageWidth, height: imageHeight }}
              accessibilityLabel={title || '첨부 이미지'}
              onLoad={({ source }) => setSize(source)} onError={() => setFailed(true)} />}
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 12 },
  title: { flex: 1, color: colors.surface },
  close: { width: 44, height: 44 },
  closeText: { color: colors.surface, fontSize: 22 },
  body: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 12 },
});
