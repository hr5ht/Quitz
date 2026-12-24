// Signed out: one bill coming apart into everyone's part, and the two ways in. The app needs an account.
import { useLinkingURL } from "expo-linking";
import { router } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import Reanimated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming, type SharedValue } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { Btn, EASE, Glow, Icon, Logo, T, Tap } from "@/components/ui";
import { ON, TINT } from "@/lib/theme";

const W = 264, PART = W / 4;

export default function Welcome() {
  const url = useLinkingURL();
  return (
    <SafeAreaView className="flex-1 bg-ground">
      <View className="flex-1 px-6">
        <View className="pt-5"><Logo /></View>
        <View className="flex-1 items-center justify-center"><Bill /></View>
        <T className="text-[32px] font-bold leading-9" style={{ letterSpacing: -0.6 }}>Split bills with friends</T>
        <T className="pb-6 pt-2 text-[17px] leading-6 text-muted">
          {url?.includes("/g/") ? "You've been invited. It opens as soon as you're in." : "See who pays whom, then settle up by UPI."}
        </T>
        <Btn variant="ink" title="Create an account" onPress={() => router.push({ pathname: "/login", params: { mode: "signup" } })} />
        <View className="flex-row items-center justify-center pb-2 pt-1">
          <T className="text-base text-muted">Have an account?</T>
          <Tap accessibilityRole="link" onPress={() => router.push("/login")} className="h-12 justify-center px-2">
            <T className="text-base font-semibold text-accent">Sign in</T>
          </Tap>
        </View>
      </View>
    </SafeAreaView>
  );
}

// A receipt with nothing readable on it: what counts is that its bottom comes apart into four.
function Bill() {
  const still = useReducedMotion();
  const open = useSharedValue(still ? 1 : 0);
  useEffect(() => { open.set(withDelay(350, withTiming(1, { duration: 800, easing: EASE }))); }, [open]);
  const line = (l: number, r: number) => (
    <View className="flex-row justify-between"><View className="h-3 rounded-full bg-line-2" style={{ width: l }} /><View className="h-3 rounded-full bg-line-2" style={{ width: r }} /></View>
  );
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="A bill split into four equal parts" style={{ width: W, height: 366 }}>
      <Glow color={TINT.mint} size={620} style={{ left: (W - 620) / 2, top: -150 }} />
      <View className="items-stretch gap-4 border border-b-0 border-line-2 bg-surface-2 px-6 pb-7 pt-7" style={{ borderTopLeftRadius: 24, borderTopRightRadius: 24, height: 226 }}>
        <T className="text-center text-[52px] font-black leading-[62px]" style={{ includeFontPadding: false }}>₹</T>
        {line(96, 44)}{line(124, 36)}{line(76, 52)}
      </View>
      {[TINT.mint, TINT.lilac, TINT.amber, TINT.rose].map((color, i) => <Part key={color} i={i} color={color} open={open} ink={ON} />)}
    </View>
  );
}

function Part({ i, color, open, ink }: { i: number; color: string; open: SharedValue<number>; ink: string }) {
  const from = i - 1.5; // -1.5 … 1.5: how far from the middle
  const move = useAnimatedStyle(() => ({
    transform: [{ translateX: from * 12 * open.value }, { translateY: (12 + Math.abs(from) * 5) * open.value }, { rotate: `${-from * 3 * open.value}deg` }],
  }));
  const H = 122, t = PART / 4; // four teeth along the torn edge
  let d = `M0 0H${PART}V${H - 8}`;
  for (let k = 4; k > 0; k--) d += ` L${(k - 0.5) * t} ${H} L${(k - 1) * t} ${H - 8}`;
  return (
    <Reanimated.View style={[{ position: "absolute", top: 225, left: i * PART, width: PART, height: H }, move]}>
      <Svg width={PART} height={H}><Path d={`${d}Z`} fill={color} /></Svg>
      <View className="absolute w-full items-center" style={{ top: 34 }}>
        <View className="h-11 w-11 items-center justify-center rounded-full" style={{ backgroundColor: "rgba(6,48,47,0.14)" }}><Icon.User color={ink} size={22} /></View>
      </View>
    </Reanimated.View>
  );
}
