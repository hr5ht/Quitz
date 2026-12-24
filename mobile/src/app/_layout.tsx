import "../../global.css";
import { useFonts } from "expo-font";
import { useLinkingURL } from "expo-linking";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef } from "react";
import { LogBox } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { slugFrom } from "@/lib/api";
import { useSignedIn } from "@/lib/auth";
import { ThemeProvider, useTheme } from "@/lib/theme";

// NativeWind 4 registers className on every core component at startup, ImageBackground included, which
// React Native 0.88 warns is deprecated. The app never uses it; drop when NativeWind stops touching it.
LogBox.ignoreLogs(["ImageBackground is deprecated"]);

function Screens() {
  const { colors } = useTheme();
  const signedIn = useSignedIn();
  // Someone's link, opened before you had an account: it waits, and opens once you're in.
  const url = useLinkingURL();
  const invite = useRef<string | null>(null), seen = useRef<string | null>(null);
  useEffect(() => {
    if (signedIn === undefined) return;
    if (url !== seen.current) {
      seen.current = url;
      if (!signedIn && url?.includes("/g/")) invite.current = slugFrom(url);
    }
    if (!signedIn || !invite.current) return;
    const slug = invite.current;
    invite.current = null;
    setTimeout(() => router.push(`/g/${slug}`), 100); // after the signed-in screens are in place
  }, [signedIn, url]);
  if (signedIn === undefined) return null; // a moment on first open
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: "fade", animationDuration: 300 }}>
        <Stack.Protected guard={signedIn} redirectTo="/welcome">
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="new" />
          <Stack.Screen name="g/[slug]" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn} redirectTo="/">
          <Stack.Screen name="welcome" />
          <Stack.Screen name="login" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  // Both fonts, cut down to Latin, punctuation and ₹ (assets/fonts); other scripts fall back to the system font.
  const [fontsReady] = useFonts({
    Figtree_400Regular: require("../../assets/fonts/Figtree_400Regular.ttf"),
    Figtree_500Medium: require("../../assets/fonts/Figtree_500Medium.ttf"),
    Figtree_600SemiBold: require("../../assets/fonts/Figtree_600SemiBold.ttf"),
    Figtree_800ExtraBold: require("../../assets/fonts/Figtree_800ExtraBold.ttf"),
    AlfaSlabOne_400Regular: require("../../assets/fonts/AlfaSlabOne_400Regular.ttf"),
  });
  if (!fontsReady) return null; // a moment on first open; the splash screen covers it
  return (
    // The keyboard's real size and motion on both platforms; Android 15+ no longer resizes an edge-to-edge app for it
    <KeyboardProvider statusBarTranslucent navigationBarTranslucent>
      <SafeAreaProvider>
        <ThemeProvider>
          <Screens />
        </ThemeProvider>
      </SafeAreaProvider>
    </KeyboardProvider>
  );
}
