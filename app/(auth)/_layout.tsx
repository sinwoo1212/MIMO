import { Stack } from 'expo-router';
import { colors } from '../../src/theme';
export default function AuthLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
    <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
    <Stack.Screen name="introduction" options={{ animation: 'fade' }} />
    <Stack.Screen name="login" />
    <Stack.Screen name="signup" />
    <Stack.Screen name="help" />
    <Stack.Screen name="verify-email" />
  </Stack>;
}
