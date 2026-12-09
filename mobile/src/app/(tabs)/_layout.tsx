// Home and Profile live here. Accounts are switched off for now (the server answers 503), so there's no bottom bar and no
// Profile: Home only, with a wide "+ Open a tab" button bottom right, the same shape as the site's Add expense.
import { router } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { View } from "react-native";
import { Btn, Icon } from "@/components/ui";
import { useTheme } from "@/lib/theme";

export default function TabsLayout() {
  const { colors } = useTheme();
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}
      tabBar={({ insets }) => (
        <View pointerEvents="box-none" style={{ position: "absolute", right: 20, bottom: insets.bottom + 20 }}>
          <Btn variant="ink" title="Open a tab" onPress={() => router.push("/new")} className="h-14 px-6"
            icon={<Icon.Plus color={colors["ink-text"]} size={18} />} />
        </View>
      )}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
