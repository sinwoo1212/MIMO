import { Tabs } from 'expo-router';
import { BottomTabBar } from '../../src/components/BottomTabBar';

export default function TabLayout() {
  return <Tabs tabBar={() => <BottomTabBar />} screenOptions={{ headerShown: false, animation: 'none' }}>
    <Tabs.Screen name="index" options={{ title: '홈' }} />
    <Tabs.Screen name="search" options={{ title: '검색' }} />
    <Tabs.Screen name="chat" options={{ title: '채팅' }} />
    <Tabs.Screen name="my" options={{ title: 'MY' }} />
  </Tabs>;
}
