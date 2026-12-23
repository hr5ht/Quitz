import "../../global.css";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { LogBox } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ThemeProvider, useTheme } from "@/lib/theme";

// NativeWind 4 registers className on every core component at startup, ImageBackground included, which
// React Native 0.88 warns is deprecated. The app never uses it; drop when NativeWind stops touching it.
LogBox.ignoreLogs(["ImageBackground is deprecated"]);

function Screens() {
  const { colors } = useTheme();
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: "fade", animationDuration: 300 }} />
    </>
  );
}

export default function RootLayout() {
  // The site's fonts, cut down to Latin, punctuation and ₹ (assets/fonts); other scripts fall back to the system font.
  const [fontsReady] = useFonts({
    Sora_800ExtraBold: require("../../assets/fonts/Sora_800ExtraBold.ttf"),
    SchibstedGrotesk_400Regular: require("../../assets/fonts/SchibstedGrotesk_400Regular.ttf"),
    SchibstedGrotesk_500Medium: require("../../assets/fonts/SchibstedGrotesk_500Medium.ttf"),
    SchibstedGrotesk_600SemiBold: require("../../assets/fonts/SchibstedGrotesk_600SemiBold.ttf"),
    FragmentMono_400Regular: require("../../assets/fonts/FragmentMono_400Regular.ttf"),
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
