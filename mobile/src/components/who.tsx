// "Which one is you?": asked the first time a phone opens a quick tab, even one you made, and again from your badge at the top. Pick your name (and enter or create a
// password on a protected tab), or join as someone new.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Anim, Avatar, Btn, Disc, FADE, HOLE, Icon, Input, ROW, T, Tap, Torn } from "@/components/ui";
import { api, type Identity, type Member, type Tab } from "@/lib/api";
import { authed, type Me } from "@/lib/auth";
import { TINT, useTheme } from "@/lib/theme";

type Props = { slug: string; data: Tab; identity: Identity; setIdentity: (i: Identity) => void; reload: () => Promise<unknown>; onCancel?: () => void }; // onCancel: you were already in

export function Who({ slug, data, identity, setIdentity, reload, onCancel }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const base = `/api/splits/${slug}`;
  const [step, setStep] = useState<"list" | "join" | "enter">("list");
  const [picking, setPicking] = useState<{ member: Member; legacy: boolean } | null>(null);
  const [name, setName] = useState("");
  const [pw, setPw] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const full = data.members.length >= data.capacity;

  useEffect(() => { authed<Me>("GET", "/api/me").then((m) => setName((n) => n || m.name)).catch(() => {}); }, []); // yours, from your account

  const pick = (m: Member) => {
    // A closed tab can't be changed, so anyone can look as anyone, no password.
    const legacy = m.id === data.admin_id && data.admin_login && !identity.adminToken && !data.ended;
    // The admin token stays on this phone whoever is picked: only the admin's name uses it.
    if ((!data.protected || data.ended) && !legacy) return setIdentity({ me: m.id, adminToken: identity.adminToken, token: null });
    setPicking({ member: m, legacy });
    setPw(""); setError(""); setStep("enter");
  };
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try { await fn(); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  const enter = () => run(async () => {
    const m = picking!.member;
    if (picking!.legacy) {
      const { admin_token } = await api("POST", `${base}/admin-login`, { password: pw });
      setIdentity({ me: m.id, adminToken: admin_token, token: null });
    } else {
      const r = await api("POST", `${base}/members/${m.id}/enter`, { password: pw });
      setIdentity({ me: m.id, token: r.token, adminToken: r.admin_token });
    }
  });
  const join = () => run(async () => {
    const { id, token } = await api("POST", `${base}/members`, { name: name.trim(), password: data.protected ? pw : null });
    await reload(); // first, so the tab already has you in it when this screen goes
    setIdentity({ me: id, adminToken: identity.adminToken, token });
  });

  const list = step === "list", create = picking && !picking.legacy && !picking.member.has_password;
  const back = () => (!list ? (setStep("list"), setError("")) : onCancel ? onCancel() : router.canGoBack() ? router.back() : router.replace("/"));
  const quick = data.name.startsWith("Quick Tab");
  const title = list ? "Which one is you?" : step === "join" ? "Join as someone new" : `Hi ${picking!.member.name}`;
  const text = list ? `${quick ? "Pick your name to open it." : `Pick your name to open ${data.name}.`} To change it later, tap your badge at the top.`
    : step === "join" ? "This is how everyone here will see you."
    : picking!.legacy ? "This is the admin's name, so it needs the admin password."
    : create ? "Make a password, so nobody else can use your name here." : "Enter the password you made here.";
  const password = (label: string, fresh: boolean, go: () => void) => (
    <Input label={label} icon={Icon.Lock} value={pw} onChangeText={(v) => { setPw(v); setError(""); }} secureTextEntry maxLength={100} autoCapitalize="none" autoFocus={step === "enter"}
      onSubmitEditing={go} placeholder={fresh ? "4 characters or more" : undefined} autoComplete={fresh ? "new-password" : "current-password"} error={error} />
  );

  return (
    <View className="flex-1 bg-bg">
      <StatusBar style="light" />
      <Torn over color={TINT.mint} className="px-6 pb-3" style={{ paddingTop: insets.top + 6 }}>
        <Tap accessibilityRole="button" accessibilityLabel="Back" onPress={back} className="-ml-3 h-11 w-11 items-center justify-center rounded-full" style={HOLE}><Icon.Back color={colors.text} size={22} /></Tap>
        <T accessibilityRole="header" className="pt-3 text-[32px] font-bold leading-9">{title}</T>
        <T className="pb-1 pt-1.5 text-base leading-6 opacity-80">{text}</T>
      </Torn>
      <KeyboardAwareScrollView bottomOffset={90} keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 24, paddingBottom: insets.bottom + 24 }}>
        <Anim key={step} entering={FADE}>
          {list && (
            <View className="overflow-hidden rounded-3xl border border-line bg-surface">
              {data.members.map((m, i) => (
                <Tap key={m.id} accessibilityRole="button" onPress={() => pick(m)} className={`h-[70px] flex-row items-center gap-3.5 px-4 ${i ? ROW : ""}`}>
                  <Avatar name={m.name} size={46} />
                  <T className="min-w-0 flex-1 text-[17px] font-semibold" numberOfLines={1}>{m.name}</T>
                  {data.protected && !data.ended && <Icon.Lock color={colors.muted} size={17} />}
                  <Icon.Chev color={colors.muted} size={18} />
                </Tap>
              ))}
              {!data.ended && (
                <Tap accessibilityRole="button" disabled={full} onPress={() => { setPw(""); setError(""); setStep("join"); }} className={`h-[70px] flex-row items-center gap-3.5 px-4 ${ROW} ${full ? "opacity-50" : ""}`}>
                  <Disc icon={Icon.UserPlus} tint={TINT.grey} />
                  <T className="flex-1 text-[17px] font-semibold text-accent">{full ? `It's full (${data.capacity} people)` : "I'm not on the list"}</T>
                </Tap>
              )}
            </View>
          )}
          {step === "join" && (
            <View className="gap-3">
              <Input label="Your name" icon={Icon.User} value={name} onChangeText={(v) => { setName(v); setError(""); }} maxLength={40} autoComplete="name" autoCapitalize="words"
                onSubmitEditing={data.protected ? undefined : join} error={data.protected ? undefined : error} />
              {data.protected && password("Make a password", true, join)}
              <Btn className="mt-2" variant="ink" title="Join" busy={busy} disabled={!name.trim() || (data.protected && !pw)} onPress={join} />
            </View>
          )}
          {step === "enter" && (
            <View className="gap-3">
              {password(picking!.legacy ? "Admin password" : create ? "Make a password" : "Your password", !!create, enter)}
              <Btn className="mt-2" variant="ink" title="Open" busy={busy} disabled={!pw} onPress={enter} />
            </View>
          )}
        </Anim>
      </KeyboardAwareScrollView>
    </View>
  );
}
