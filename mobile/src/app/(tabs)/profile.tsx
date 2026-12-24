// You: how friends see you, where you stand, your UPI ID, signing out, and deleting the account.
import Constants from "expo-constants";
import { useFocusEffect } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { useCallback, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, Btn, Err, Icon, Input, MenuRow, Rows, Sheet, T, Tap, useConfirm } from "@/components/ui";
import { money, UPI_HINT, type ApiError } from "@/lib/api";
import { authed, deleteAccount, myList, signOut, type Me } from "@/lib/auth";
import { useTheme } from "@/lib/theme";

export default function Profile() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [me, setMe] = useState<Me | null>(null);
  const [sums, setSums] = useState<{ get: number; pay: number } | null>(null);
  const [error, setError] = useState("");
  const [confirmEl, ask] = useConfirm();
  const [sheet, setSheet] = useState<"details" | "delete" | null>(null);
  const [name, setName] = useState("");
  const [upi, setUpi] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [wrong, setWrong] = useState(""); // in the pop-up that's open
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    setStatusBarStyle("light"); // over the dark header
    authed<Me>("GET", "/api/me").then((m) => { setMe(m); setError(""); }).catch((err) => setError((err as Error).message));
    myList().then((l) => {
      const all = l.flatMap((t) => t.people ?? []);
      setSums({ get: all.reduce((a, p) => a + Math.max(0, p.amount), 0), pay: all.reduce((a, p) => a + Math.max(0, -p.amount), 0) });
    }).catch(() => {});
    return () => setStatusBarStyle("dark");
  }, []));

  const edit = () => { if (!me) return; setName(me.name); setUpi(me.upi_id || ""); setWrong(""); setSheet("details"); };
  const save = async () => {
    setWrong("");
    if (!name.trim()) return setWrong("Enter your name.");
    setBusy(true);
    try {
      setMe(await authed<Me>("PATCH", "/api/me", { name: name.trim(), upi_id: upi.trim() || null }));
      setSheet(null);
    } catch (err) {
      setWrong((err as ApiError).status === 422 ? UPI_HINT : (err as Error).message);
    }
    setBusy(false);
  };
  const leave = async () => {
    if (await ask("Sign out?", "Your tabs and groups stay on your account.", "Sign out")) await signOut(); // back to Welcome (app/_layout)
  };
  const remove = async () => {
    setWrong("");
    if (!password) return setWrong("Enter your password.");
    setBusy(true);
    try {
      await deleteAccount(password); // back to Welcome too
    } catch (err) {
      setWrong((err as Error).message);
    }
    setBusy(false);
  };
  const pill = (label: string, paise?: number) => (
    <View className="h-[58px] flex-1 items-center justify-center rounded-[18px]" style={{ backgroundColor: "#174847" }}>
      <T className="text-[13px]" style={{ color: "#d5e8e6" }}>{label}</T>
      <T className="text-[17px] font-semibold text-ink-text" numberOfLines={1}>{paise == null ? "…" : money(paise)}</T>
    </View>
  );
  const nameWrong = wrong === "Enter your name.";

  return (
    <View className="flex-1 bg-bg">
      <ScrollView contentContainerClassName="pb-8">
        <View className="absolute left-0 right-0 bg-ink" style={{ top: -1000, height: 1001 }} />
        <View className="items-center bg-ink px-6 pb-7" style={{ paddingTop: insets.top + 26, borderBottomLeftRadius: 30, borderBottomRightRadius: 30 }}>
          <Tap accessibilityRole="button" accessibilityLabel="Edit your details" onPress={edit}>
            <Avatar name={me?.name ?? "?"} size={92} />
            <View className="absolute -bottom-0.5 -right-0.5 h-[34px] w-[34px] items-center justify-center rounded-full border-[3px] border-ink bg-surface"><Icon.Pencil color={colors.text} size={15} /></View>
          </Tap>
          <T accessibilityRole="header" className="pt-3 text-[28px] font-bold leading-8 text-ink-text" numberOfLines={1}>{me?.name ?? " "}</T>
          <T className="pt-1 text-[15px]" style={{ color: "#b9d2d0" }} numberOfLines={1}>{me?.email ?? " "}</T>
          <View className="w-full flex-row gap-2 pt-5">{pill("To get", sums?.get)}{pill("To pay", sums?.pay)}</View>
        </View>
        <View className="gap-3 px-6 pt-5">
          {!!error && <Err>{error}</Err>}
          <T accessibilityRole="header" className="text-lg font-bold">Your details</T>
          <Rows>
            <MenuRow icon={Icon.User} title={me?.name ?? "…"} sub="Your name in every tab" onPress={edit} />
            <MenuRow icon={Icon.Rupee} title={me?.upi_id || "Add your UPI ID"} sub={me?.upi_id ? "Friends pay you here by UPI" : "So friends can pay you in one tap"} onPress={edit} />
          </Rows>
          <T accessibilityRole="header" className="pt-3 text-lg font-bold">Account</T>
          <Rows>
            <MenuRow icon={Icon.Out} title="Sign out" sub="Your tabs stay on your account" onPress={leave} />
            <MenuRow icon={() => <Icon.Trash color={colors.owe} size={19} />} title="Delete account" sub="For good, with your friends list" onPress={() => { setPassword(""); setWrong(""); setSheet("delete"); }} />
          </Rows>
          <T className="pt-3 text-center text-[13px] text-dim">quitz {Constants.expoConfig?.version}</T>
        </View>
      </ScrollView>

      <Sheet open={sheet === "details"} onClose={() => setSheet(null)} title="Your details"
        footer={<>
          <Btn className="flex-1" title="Cancel" onPress={() => setSheet(null)} />
          <Btn variant="ink" className="flex-1" title="Save" busy={busy} onPress={save} />
        </>}>
        <Input label="Your name" icon={Icon.User} value={name} onChangeText={setName} maxLength={40} autoComplete="name" autoCapitalize="words" error={nameWrong ? wrong : ""} />
        <Input label="Your UPI ID, if you have one" icon={Icon.Rupee} value={upi} onChangeText={setUpi} maxLength={321} placeholder="name@bank" autoCapitalize="none" autoCorrect={false}
          onSubmitEditing={save} error={nameWrong ? "" : wrong} />
        <T className="text-sm leading-5 text-muted">Both change in every tab and group you&apos;re in.</T>
      </Sheet>

      <Sheet open={sheet === "delete"} onClose={() => setSheet(null)} title="Delete account?"
        footer={<>
          <Btn className="flex-1" title="Cancel" onPress={() => setSheet(null)} />
          <Btn variant="danger" className="flex-1" title="Delete for good" busy={busy} onPress={remove} />
        </>}>
        <T className="text-[15px] leading-[22px] text-muted">This can&apos;t be undone. Your profile and friends go. Your groups pass to another member, and your part in their expenses stays so their balances still add up.</T>
        <Input label="Your password, to confirm" icon={Icon.Lock} value={password} onChangeText={setPassword} secureTextEntry={!showPw} maxLength={128} autoCapitalize="none" autoComplete="current-password"
          onSubmitEditing={remove} error={wrong} right={
            <Tap accessibilityRole="button" accessibilityLabel={showPw ? "Hide password" : "Show password"} onPress={() => setShowPw(!showPw)} className="h-12 w-12 items-center justify-center">
              {showPw ? <Icon.EyeOff color={colors.accent} size={22} /> : <Icon.Eye color={colors.accent} size={22} />}
            </Tap>
          } />
      </Sheet>
      {confirmEl}
    </View>
  );
}
