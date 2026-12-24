// "Who are you?": the website's picker. Pick your name (and enter or create a password on a protected tab), or join.
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FADE, Dashes, Anim, Tap, Btn, Err, Field, Icon, Label, Receipt, ReceiptLabel, ReceiptRow, T } from "@/components/ui";
import { api, UPI_HINT, type Identity, type Member, type Tab } from "@/lib/api";
import { useTheme } from "@/lib/theme";

type Props = {
  slug: string; data: Tab; identity: Identity; known: boolean;
  setIdentity: (i: Identity) => void; reload: () => Promise<unknown>; onClose: () => void;
};

export function Who({ slug, data, identity, known, setIdentity, reload, onClose }: Props) {
  const { colors } = useTheme();
  const base = `/api/splits/${slug}`;
  const [step, setStep] = useState<"list" | "join" | "enter" | "rename">("list");
  const [picking, setPicking] = useState<{ member: Member; legacy: boolean } | null>(null);
  const [pw, setPw] = useState("");
  const [joinName, setJoinName] = useState("");
  const [joinPw, setJoinPw] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const full = data.members.length >= data.capacity;

  const pick = (m: Member) => {
    const admin = m.id === data.admin_id;
    const signedIn = m.id === identity.me && (!data.protected || !!identity.token);
    // A closed tab can't be changed, so anyone can look as anyone, no password.
    const needsPassword = data.protected && !data.ended && !signedIn;
    const legacy = admin && data.admin_login && !identity.adminToken && !data.ended;
    if (!needsPassword && !legacy) {
      // The admin token stays on this phone whoever is picked: only the admin's name uses it.
      setIdentity({ me: m.id, adminToken: identity.adminToken, token: m.id === identity.me ? identity.token : null });
      onClose();
      return;
    }
    setPicking({ member: m, legacy });
    setPw("");
    setError("");
    setStep("enter");
  };

  const enter = async () => {
    if (!picking) return;
    const m = picking.member;
    setBusy(true);
    setError("");
    try {
      if (picking.legacy) {
        const { admin_token } = await api("POST", `${base}/admin-login`, { password: pw });
        setIdentity({ me: m.id, adminToken: admin_token, token: null });
      } else {
        const r = await api("POST", `${base}/members/${m.id}/enter`, { password: pw });
        setIdentity({ me: m.id, token: r.token, adminToken: r.admin_token });
      }
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    setBusy(true);
    setError("");
    try {
      // Plain api(): this is a new person, not a member adding a friend.
      const { id, token } = await api("POST", `${base}/members`, { name: joinName.trim(), password: data.protected ? joinPw : null });
      setIdentity({ me: id, adminToken: identity.adminToken, token });
      await reload();
      onClose();
    } catch (err) {
      setError((err as any).status === 422 ? UPI_HINT : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Your own name; the admin changes anyone's from Admin.
  const [newName, setNewName] = useState("");
  const rename = async () => {
    setBusy(true);
    setError("");
    try {
      await api("PUT", `${base}/members/${identity.me}/name`, { name: newName.trim() }, identity.token ? { "X-Member-Token": identity.token } : undefined);
      await reload();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const back = () => { setStep("list"); setError(""); };
  const create = picking && !picking.legacy && !picking.member.has_password;
  const title = step === "list" ? "Who are you?" : step === "join" ? "Join this tab" : step === "rename" ? "Change my name" : picking!.member.name;

  return (
    <SafeAreaView className="flex-1 bg-bg">
      <View className="h-12 flex-row items-center justify-end px-2">
        {known && (
          <Tap accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} className="h-11 w-11 items-center justify-center">
            <Icon.X color={colors.text} />
          </Tap>
        )}
      </View>
      <ScrollView contentContainerClassName="gap-5 px-5 pb-10" keyboardShouldPersistTaps="handled">
        <Anim key={step} entering={FADE} className="gap-3">
          <View className="flex-row items-center gap-2">
            <Icon.Link color={colors.muted} size={14} />
            <Label>{data.ended ? "Closed tab" : "Live tab"}</Label>
          </View>
          <T className="text-[44px] font-bold leading-[48px]">{title}</T>
          {step === "list" && (
            <T className="text-[15px] leading-6 text-muted">
              {data.protected && !data.ended
                ? "Pick your name. The first time, you create a password, so nobody else can use your name."
                : "Pick your name to open the tab."} This phone remembers it.
            </T>
          )}
        </Anim>

        {step === "list" && (
          <>
            <View className="gap-px overflow-hidden rounded-2xl border border-line bg-line">
              {data.members.map((m, i) => {
                const current = m.id === identity.me && known;
                return (
                  <Anim key={m.id} entering={FADE}>
                    <Tap accessibilityRole="button" onPress={() => pick(m)}
                      className={`h-[60px] flex-row items-center gap-3 bg-surface px-4 ${current ? "border-l-2 border-accent" : ""}`}>
                      <View className={`h-9 w-9 items-center justify-center rounded-full ${current ? "bg-accent" : m.id === data.admin_id ? "bg-ink" : "bg-surface-3"}`}>
                        <T mono className={`text-[13px] ${current ? "text-accent-text" : m.id === data.admin_id ? "text-ink-text" : ""}`}>
                          {m.name.slice(0, 2).toUpperCase()}
                        </T>
                      </View>
                      <T className={`flex-1 text-base font-medium ${current ? "text-accent" : ""}`} numberOfLines={1}>{m.name}</T>
                      {m.id === data.admin_id && <T mono className="rounded-md border border-line-2 px-2 py-0.5 text-[11px] text-muted">admin</T>}
                      {current && <Icon.Check color={colors.accent} size={18} />}
                    </Tap>
                  </Anim>
                );
              })}
            </View>
            {known && !data.ended && (
              <Btn variant="dashed" title="Change my name" onPress={() => { setNewName(data.members.find((m) => m.id === identity.me)!.name); setStep("rename"); setError(""); }} />
            )}
            {!data.ended && (
              <Btn variant="dashed" disabled={full} onPress={() => { setStep("join"); setError(""); }}
                title={full ? `This tab is full (${data.capacity} people)` : "I'm not on the list"} />
            )}
            {data.protected && !data.ended && (
              <View className="flex-row gap-3 rounded-2xl border border-line bg-surface p-4">
                <Icon.Lock color={colors.muted} size={18} />
                <T className="flex-1 text-[13px] leading-5 text-muted">This tab has passwords. After you pick your name, enter yours, or create one the first time.</T>
              </View>
            )}
          </>
        )}

        {step === "join" && (
          <Anim entering={FADE} className="gap-4">
            <Receipt pad="px-5 py-2">
              <ReceiptLabel>Joining</ReceiptLabel>
              <ReceiptRow no={<Icon.User color={colors["paper-2"]} size={16} />} last={!data.protected}>
                <Field className="h-12 border-0 text-paper-ink" value={joinName} onChangeText={setJoinName} maxLength={40} placeholder="Your name, as friends know you" autoComplete="given-name" autoCapitalize="words" autoFocus />
              </ReceiptRow>
              {data.protected && (
                <ReceiptRow no={<Icon.Lock color={colors["paper-2"]} size={16} />} last>
                  <Field className="h-12 border-0 text-paper-ink" value={joinPw} onChangeText={setJoinPw} secureTextEntry maxLength={100} autoComplete="new-password" placeholder="Create a password, 4+ characters" />
                </ReceiptRow>
              )}
              <Dashes /><T mono className="pb-1 pt-2.5 text-[11px] leading-4 text-paper-2">{data.protected ? "You'll need the password to open the tab as you on another phone. " : ""}You can add your UPI ID once you're in.</T>
            </Receipt>
            <Err>{error}</Err>
            <Btn variant="ink" title="Join tab" busy={busy} disabled={!joinName.trim()} onPress={join} />
            <Btn variant="dashed" title="Back to the list" onPress={back} />
          </Anim>
        )}

        {step === "rename" && (
          <Anim entering={FADE} className="gap-4">
            <Receipt pad="px-5 py-2">
              <ReceiptLabel>Name</ReceiptLabel>
              <ReceiptRow no={<Icon.User color={colors["paper-2"]} size={16} />} last>
                <Field className="h-12 border-0 text-paper-ink" value={newName} onChangeText={setNewName} maxLength={40} accessibilityLabel="Name" autoCapitalize="words" autoFocus onSubmitEditing={rename} />
              </ReceiptRow>
              <Dashes /><T mono className="pb-1 pt-2.5 text-[11px] leading-4 text-paper-2">Everyone in the tab sees the new name. Expenses and balances stay the same.</T>
            </Receipt>
            <Err>{error}</Err>
            <Btn variant="ink" title="Save" busy={busy} disabled={!newName.trim()} onPress={rename} />
            <Btn variant="dashed" title="Back to the list" onPress={back} />
          </Anim>
        )}

        {step === "enter" && picking && (
          <Anim entering={FADE} className="gap-4">
            <Receipt pad="px-5 py-2">
              <ReceiptLabel right={picking.member.name}>{picking.legacy ? "Admin password" : create ? "Create a password" : "Your password"}</ReceiptLabel>
              <ReceiptRow no={<Icon.Lock color={colors["paper-2"]} size={16} />} last>
                <Field className="h-12 border-0 text-paper-ink" value={pw} onChangeText={setPw} secureTextEntry maxLength={100} autoFocus onSubmitEditing={enter}
                  placeholder={create ? "At least 4 characters" : "Password"} autoComplete={create ? "new-password" : "current-password"} />
              </ReceiptRow>
              <Dashes /><T mono className="pb-1 pt-2.5 text-[11px] leading-4 text-paper-2">
                {picking.legacy ? "This is the admin's name, so it needs the admin password."
                  : create ? `First time as ${picking.member.name}. You'll need this password to open the tab as ${picking.member.name} on another phone.`
                  : `Enter the password you created for ${picking.member.name}.`}
              </T>
            </Receipt>
            <Err>{error}</Err>
            <Btn variant="ink" title={create ? "Create and continue" : "Unlock"} busy={busy} disabled={!pw} onPress={enter} />
            <Btn variant="dashed" title="Not you? Back to the list" onPress={back} />
          </Anim>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
