import { useFonts } from "expo-font";
import { useAssets } from "expo-asset";
import * as NativeSplash from "expo-splash-screen";
import { useCallback, useState } from "react";
import { Stack } from "expo-router";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { AppProvider, useApp } from "../src/data/AppProvider";
import { Pressable, StatusBar, Text } from "react-native";
import { colors } from "../src/theme";
import { AuthProvider, useAuth } from "../src/auth/AuthProvider";
import { FriendProvider } from "../src/friends/FriendProvider";
import { ChatProvider } from "../src/chat/ChatProvider";
import { onboardingAssets } from "../src/onboarding/assets";
import { AnimatedSplash } from "../src/onboarding/AnimatedSplash";
import { startupPhase } from "../src/onboarding/startup";
import { IncomingLink } from "../src/data/IncomingLink";
import { OverlayConnection } from "../src/data/OverlayConnection";
import { MemoryFlowProvider } from "../src/memory/MemoryFlowProvider";

// The OS launch screen is static black. Hide it only after the matching React
// surface is laid out, then draw the animated logo on the UI thread.
void NativeSplash.preventAutoHideAsync().catch(() => undefined);
NativeSplash.setOptions({ fade: false });

// A direct /save launch still has a real app screen beneath the transparent sheet.
export const unstable_settings = { anchor: "(tabs)" };

function Routes() {
  const auth = useAuth();
  return (
    <MemoryFlowProvider key={auth.session?.userId ?? "signed-out"}>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Protected guard={!auth.session}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={!!auth.session}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="save"
            options={{
              presentation: "transparentModal",
              animation: "fade",
              gestureEnabled: false,
              contentStyle: { backgroundColor: "transparent" },
            }}
          />
          <Stack.Screen name="saved" />
          <Stack.Screen name="friends" />
          <Stack.Screen
            name="invite"
            options={{
              presentation: "transparentModal",
              animation: "fade",
              contentStyle: { backgroundColor: "transparent" },
            }}
          />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="kakao-link/[attempt]" />
          <Stack.Screen name="chat/[id]" />
          <Stack.Screen name="memory" />
          <Stack.Screen name="schedule/date" />
          <Stack.Screen name="schedule/hours" />
          <Stack.Screen name="schedule/[id]" />
        </Stack.Protected>
      </Stack>
    </MemoryFlowProvider>
  );
}
function Startup({
  prepared,
  resourceError,
  onRetry,
}: {
  prepared: boolean;
  resourceError: boolean;
  onRetry(): void;
}) {
  const app = useApp();
  const auth = useAuth();
  const [animationDone, setAnimationDone] = useState(false);
  const finish = useCallback(() => setAnimationDone(true), []);
  const error = resourceError
    ? "화면 자료를 불러오지 못했어요. 다시 시도해주세요."
    : app.loadError || auth.error;
  const phase = startupPhase({
    prepared,
    appReady: app.ready,
    authReady: auth.ready,
    animationDone,
    error,
  });
  if (phase === "error")
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: "#000000",
          justifyContent: "center",
          padding: 24,
          gap: 20,
        }}
        onLayout={() => {
          void NativeSplash.hideAsync().catch(() => undefined);
        }}
      >
        <StatusBar barStyle="light-content" />
        <Text
          accessibilityRole="alert"
          style={{ color: "#FFFFFF", fontSize: 16, lineHeight: 24 }}
        >
          {error}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="다시 불러오기"
          onPress={onRetry}
          style={({ pressed }) => ({
            minHeight: 52,
            borderRadius: 18,
            backgroundColor: "#FFFFFF",
            justifyContent: "center",
            alignItems: "center",
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Text style={{ color: "#191B1E", fontSize: 16 }}>다시 불러오기</Text>
        </Pressable>
      </SafeAreaView>
    );
  if (phase === "splash")
    return <AnimatedSplash prepared={prepared} onComplete={finish} />;
  return (
    <>
      <StatusBar barStyle="dark-content" />
      <Routes />
      <IncomingLink signedIn={!!auth.session} />
      <OverlayConnection />
    </>
  );
}

function Application({ onRetry }: { onRetry(): void }) {
  const [assets, assetError] = useAssets(Object.values(onboardingAssets));
  const [loaded, error] = useFonts({
    "Pretendard-Regular": require("../assets/fonts/Pretendard-Regular.otf"),
    "Pretendard-Medium": require("../assets/fonts/Pretendard-Medium.otf"),
    "Pretendard-SemiBold": require("../assets/fonts/Pretendard-SemiBold.otf"),
    "Pretendard-Bold": require("../assets/fonts/Pretendard-Bold.otf"),
  });
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <FriendProvider>
          <ChatProvider>
            <AppProvider>
              <Startup
                prepared={loaded && !!assets}
                resourceError={!!error || !!assetError}
                onRetry={onRetry}
              />
            </AppProvider>
          </ChatProvider>
        </FriendProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

export default function RootLayout() {
  const [attempt, setAttempt] = useState(0);
  return (
    <Application
      key={attempt}
      onRetry={() => setAttempt((value) => value + 1)}
    />
  );
}
