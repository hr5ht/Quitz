// You: how friends see you, where you stand, your UPI ID, signing out, and deleting the account.
import Constants from "expo-constants";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, Btn, CARD, Err, HOLE, Icon, Input, MenuRow, Sheet, T, Tap, Torn, useConfirm } from "@/components/ui";
import { money, UPI_HINT, type ApiError } from "@/lib/api";
import { authed, deleteAccount, myList, signOut, type Me } from "@/lib/auth";
import { deep, TINT, useTheme } from "@/lib/theme";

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
    authed<Me>("GET", "/api/me").then((m) => { setMe(m); setError(""); }).catch((err) => setError((err as Error).message));
    myList().then((l) => {
      const all = l.flatMap((t) => t.people ?? []);
      setSums({ get: all.reduce((a, p) => a + Math.max(0, p.amount), 0), pay: all.reduce((a, p) => a + Math.max(0, -p.amount), 0) });
    }).catch(() => {});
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
    if (await ask("Sign out?", "Your tabs, trips and groups stay on your account.", "Sign out", true)) await signOut(); // back to Welcome (app/_layout)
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
    <View className="h-[58px] flex-1 items-center justify-center rounded-[18px]" style={HOLE}>
      <T className="text-[13px] opacity-80">{label}</T>
      <T className="text-[17px] font-semibold" numberOfLines={1}>{paise == null ? "…" : money(paise)}</T>
    </View>
  );
  const nameWrong = wrong === "Enter your name.";

  return (
    <View className="flex-1 bg-bg">
      <ScrollView contentContainerClassName="pb-8">
        <View className="absolute left-0 right-0" style={{ top: -1000, height: 1001, backgroundColor: deep(TINT.sky) }} />
        <Torn color={TINT.sky} className="items-center px-6 pb-5" style={{ paddingTop: insets.top + 26 }}>
          <Tap accessibilityRole="button" accessibilityLabel="Edit your details" onPress={edit}>
            <Avatar name={me?.name ?? "?"} size={92} />
            <View className="absolute -bottom-0.5 -right-0.5 h-[34px] w-[34px] items-center justify-center rounded-full border-[3px] bg-surface" style={{ borderColor: deep(TINT.sky) }}><Icon.Pencil color={colors.text} size={15} /></View>
          </Tap>
          <T accessibilityRole="header" className="pt-3 text-[28px] font-bold leading-8" numberOfLines={1}>{me?.name ?? " "}</T>
          <T className="pt-1 text-[15px] opacity-80" numberOfLines={1}>{me?.email ?? " "}</T>
          <View className="w-full flex-row gap-2 pt-5">{pill("To get", sums?.get)}{pill("To pay", sums?.pay)}</View>
        </Torn>
        <View className="gap-2.5 pt-6">
          {!!error && <View className="px-6"><Err>{error}</Err></View>}
          <T accessibilityRole="header" className="px-6 text-lg font-bold">Your details</T>
          <View className={`${CARD} px-4 py-1.5`}>
            <MenuRow icon={Icon.User} tint={TINT.lilac} title={me?.name ?? "…"} sub="The name everyone sees" onPress={edit} />
            <MenuRow icon={Icon.Rupee} tint={TINT.mint} title={me?.upi_id || "Add your UPI ID"} sub={me?.upi_id ? "Friends pay you here by UPI" : "So friends can pay you in one tap"} onPress={edit} />
          </View>
          <T accessibilityRole="header" className="px-6 pt-4 text-lg font-bold">Account</T>
          <View className={`${CARD} px-4 py-1.5`}>
            <MenuRow icon={Icon.Out} title="Sign out" sub="Everything stays on your account" onPress={leave} />
            <MenuRow icon={Icon.Trash} tint={TINT.rose} title="Delete account" sub="For good, with your friends list" onPress={() => { setPassword(""); setWrong(""); setSheet("delete"); }} />
          </View>
          <T className="pt-3 text-center text-[13px] text-dim">quitz {Constants.expoConfig?.version}</T>
        </View>
      </ScrollView>

      <Sheet tint={TINT.lilac} open={sheet === "details"} onClose={() => setSheet(null)} title="Your details"
        footer={<Btn variant="ink" className="flex-1" title="Save" busy={busy} onPress={save} />}>
        <Input label="Your name" icon={Icon.User} value={name} onChangeText={setName} maxLength={40} autoComplete="name" autoCapitalize="words" error={nameWrong ? wrong : ""} />
        <Input label="Your UPI ID, if you have one" icon={Icon.Rupee} value={upi} onChangeText={setUpi} maxLength={321} placeholder="name@bank" autoCapitalize="none" autoCorrect={false}
          onSubmitEditing={save} error={nameWrong ? "" : wrong} />
        <T className="text-sm leading-5 text-muted">Both change everywhere you&apos;re in.</T>
      </Sheet>

      <Sheet tint={TINT.rose} open={sheet === "delete"} onClose={() => setSheet(null)} title="Delete account?"
        footer={<Btn variant="dangerFill" className="flex-1" title="Delete for good" busy={busy} onPress={remove} />}>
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
