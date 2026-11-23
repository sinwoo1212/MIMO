import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider, useApp } from '../src/data/AppProvider';
import { AppText, Button, Loading } from '../src/components/ui';
import { View } from 'react-native';
import { colors } from '../src/theme';

function Routes() {
  const { ready, loadError, retry } = useApp();
  if (!ready) return <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background, padding: 24, gap: 20 }}>
    {loadError ? <><AppText>{loadError}</AppText><Button title="다시 불러오기" onPress={retry} /></> : <Loading />}
  </View>;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
    <Stack.Screen name="(tabs)" />
    <Stack.Screen name="save" options={{ presentation: 'modal', gestureEnabled: true }} />
  </Stack>;
}
export default function RootLayout() {
  const [loaded, error] = useFonts({
    'Pretendard-Regular': require('../assets/fonts/Pretendard-Regular.otf'),
    'Pretendard-Medium': require('../assets/fonts/Pretendard-Medium.otf'),
    'Pretendard-SemiBold': require('../assets/fonts/Pretendard-SemiBold.otf'),
    'Pretendard-Bold': require('../assets/fonts/Pretendard-Bold.otf'),
  });
  if (!loaded && !error) return <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center' }}><Loading /></View>;
  if (error) return <View style={{ flex: 1, padding: 40, justifyContent: 'center' }}><AppText>글꼴을 불러오지 못했어요. 앱을 다시 실행해주세요.</AppText></View>;
  return <SafeAreaProvider><AppProvider><Routes /></AppProvider></SafeAreaProvider>;
}
