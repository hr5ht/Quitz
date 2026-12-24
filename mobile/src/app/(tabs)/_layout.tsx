// The bottom bar, icons only: Home, Friends, a round + that opens a tab, Activity and You. The page you're on has its icon in mint.
import { router } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { View } from "react-native";
import { Icon, Tap } from "@/components/ui";
import { useTheme } from "@/lib/theme";

const BAR = [["index", "Home", Icon.Home], ["friends", "Friends", Icon.Users], null, ["activity", "Activity", Icon.Bell], ["profile", "You", Icon.User]] as const;

export default function TabsLayout() {
  const { colors } = useTheme();
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}
      tabBar={({ state, insets }) => (
        <View className="flex-row items-center border-t border-line bg-surface px-2.5" style={{ height: 74 + insets.bottom, paddingBottom: insets.bottom }}>
          {BAR.map((item) => {
            if (!item) {
              return (
                <Tap key="new" accessibilityRole="button" accessibilityLabel="New tab, trip or group" onPress={() => router.push("/new")}
                  className="mx-2 h-[58px] w-[58px] items-center justify-center rounded-full bg-ink">
                  <Icon.Plus color={colors["ink-text"]} size={26} />
                </Tap>
              );
            }
            const [name, title, I] = item, on = state.routes[state.index].name === name;
            return (
              <Tap key={name} accessibilityRole="tab" accessibilityLabel={title} accessibilityState={{ selected: on }} onPress={() => router.navigate(name === "index" ? "/" : `/${name}`)} className="h-[60px] flex-1 items-center justify-center">
                <I color={on ? colors.accent : colors.muted} size={26} />
              </Tap>
            );
          })}
        </View>
      )}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="friends" />
      <Tabs.Screen name="activity" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
