// Home and Profile live here. Accounts are switched off for now (the server answers 503), so there's no bottom bar and no
// Profile: Home only, with a wide "+ Open a tab" button bottom right, the same shape as the site's Add expense, and
// "Join with code" just above it.
import { router } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useState } from "react";
import { Linking, Platform, View } from "react-native";
import { Btn, Err, Field, Icon, Label, Sheet } from "@/components/ui";
import { api, ApiError, BASE } from "@/lib/api";
import { useTheme } from "@/lib/theme";

export default function TabsLayout() {
  const { colors } = useTheme();
  const [joining, setJoining] = useState(false);
  return (
    <>
      <Tabs
        screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}
        tabBar={({ insets }) => (
          <View pointerEvents="box-none" style={{ position: "absolute", right: 20, bottom: insets.bottom + 20 }} className="items-end gap-2.5">
            <Btn small title="Join with code" onPress={() => setJoining(true)} icon={<Icon.Link color={colors.text} size={16} />} />
            <Btn variant="ink" title="Open a tab" onPress={() => router.push("/new")} className="h-14 px-6"
              icon={<Icon.Plus color={colors["ink-text"]} size={18} />} />
          </View>
        )}
      >
        <Tabs.Screen name="index" />
        <Tabs.Screen name="profile" />
      </Tabs>
      <JoinCode open={joining} onClose={() => setJoining(false)} />
    </>
  );
}

// A tab's 6-character code ("K7M-4QX"): the server swaps it for the tab.
function JoinCode({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const shown = code.length > 3 ? `${code.slice(0, 3)}-${code.slice(3)}` : code; // "K7M-4QX"
  const close = () => { setCode(""); setError(""); onClose(); };
  const join = async () => {
    if (code.length !== 6) return setError("A code is 6 letters and numbers.");
    setBusy(true);
    try {
      const { slug } = await api<{ slug: string }>("POST", "/api/code", { code });
      close();
      router.push(`/g/${slug}`);
    } catch (err) {
      // After a wrong code the server wants Cloudflare's bot check, which only runs in a browser
      if (err instanceof ApiError && err.status === 428) { close(); return Linking.openURL(`${BASE}/?code=${code}`); }
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={close} kicker="Got a code?" title="Join a tab"
      footer={<Btn variant="ink" className="flex-1" title="Join" busy={busy} disabled={code.length !== 6} onPress={join} />}>
      <View className="gap-2.5">
        <Label>The 6-character code from the tab's Share screen</Label>
        <Field value={shown} onChangeText={(v) => { setCode(v.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 6)); setError(""); }}
          onSubmitEditing={join} autoFocus placeholder="K7M-4QX" autoCapitalize="characters" autoCorrect={false} autoComplete="off"
          keyboardType={Platform.OS === "android" ? "visible-password" : "default"} maxLength={7} returnKeyType="go"
          // tall enough for the big letters with Android's own padding taken out, so the text sits still instead of scrolling
          className="h-14 py-0 text-center text-[22px]" style={{ letterSpacing: 4, textAlignVertical: "center", includeFontPadding: false }} />
        <Err>{error}</Err>
      </View>
    </Sheet>
  );
}
