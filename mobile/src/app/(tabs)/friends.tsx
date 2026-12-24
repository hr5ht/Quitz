// Friends: add someone by email, answer requests, and see what's between you and each of them.
import { useFocusEffect } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Avatar, Btn, Disc, Err, FADE, Anim, Icon, Input, MoneyRow, PageTitle, Sheet, T, Tap, useConfirm } from "@/components/ui";
import { money, type ApiError } from "@/lib/api";
import { authed } from "@/lib/auth";
import { TINT, useTheme } from "@/lib/theme";

type Person = { id: number; name?: string; email: string; balance?: number }; // balance: over every tab you share, + they pay you
type Lists = { friends: Person[]; requests: Person[]; sent: Person[] };

const Head = ({ children }: { children: string }) => <T accessibilityRole="header" className="px-6 pb-1 pt-6 text-lg font-bold">{children}</T>;

export default function Friends() {
  const { colors } = useTheme();
  const [lists, setLists] = useState<Lists | null>(null);
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [wrong, setWrong] = useState(""); // about the email
  const [error, setError] = useState(""); // about anything else
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Person | null>(null);
  const [confirmEl, ask] = useConfirm();

  const load = useCallback(() => authed<Lists>("GET", "/api/friends").then((l) => { setLists(l); setError(""); }).catch((e) => setError(e.message)), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const act = async (method: string, url: string) => {
    setError("");
    try {
      await authed(method, url);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const add = async () => {
    setWrong(""); setNote("");
    if (!email.trim()) return setWrong("Enter their email address.");
    setBusy(true);
    try {
      await authed("POST", "/api/friends", { email: email.trim() });
      setNote(`Request sent to ${email.trim()}.`);
      setEmail("");
      await load();
    } catch (e) {
      setWrong((e as ApiError).status === 422 ? "That doesn't look like an email address." : (e as Error).message);
    }
    setBusy(false);
  };
  const remove = async (p: Person) => {
    setOpen(null);
    await new Promise((r) => setTimeout(r, 350)); // one pop-up at a time: iOS can't stack them
    if (await ask(`Remove ${p.name || p.email}?`, "Tabs you share stay as they are, and so does what you owe each other.", "Remove")) await act("DELETE", `/api/friends/${p.id}`);
  };
  const line = (p: Person, badge: ReactNode, title: string, sub: string, end: ReactNode) => (
    <View key={p.id} className="min-h-[68px] flex-row items-center gap-3.5 px-6 py-2">
      {badge}
      <View className="min-w-0 flex-1">
        <T className="text-[17px] font-semibold" numberOfLines={1}>{title}</T>
        <T className="text-sm text-muted" numberOfLines={1}>{sub}</T>
      </View>
      {end}
    </View>
  );
  const b = open?.balance ?? 0;

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-bg">
      <PageTitle>Friends</PageTitle>
        <ScrollView contentContainerClassName="pb-8" keyboardShouldPersistTaps="handled">
          <View className="px-6 pt-2">
            <Input label="Add a friend by email" icon={Icon.Mail} value={email} onChangeText={(v) => { setEmail(v); setWrong(""); setNote(""); }} onSubmitEditing={add}
              placeholder="friend@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={254} returnKeyType="send" error={wrong}
              right={
                <Tap accessibilityRole="button" accessibilityLabel="Add friend" disabled={busy} onPress={add} className={`mr-2 h-11 w-11 items-center justify-center rounded-full ${email.trim() && !busy ? "bg-ink" : "bg-surface-3"}`}>
                  <Icon.Plus color={email.trim() && !busy ? colors["ink-text"] : colors.muted} size={20} />
                </Tap>
              } />
            {!!note && (
              <Anim entering={FADE} className="flex-row items-center gap-2 pt-2.5">
                <Icon.Check color={colors.owed} size={17} /><T accessibilityLiveRegion="polite" className="flex-1 text-sm font-medium text-owed">{note}</T>
              </Anim>
            )}
            {!!error && <View className="pt-2.5"><Err>{error}</Err></View>}
          </View>

          {!!lists?.requests.length && (
            <>
              <Head>Wants to be friends</Head>
              <View className="gap-2.5 px-6 pt-1">
                {lists.requests.map((p) => (
                  <View key={p.id} className="gap-3.5 rounded-2xl bg-surface-2 p-4">
                    <View className="flex-row items-center gap-3.5">
                      <Avatar name={p.name || p.email} size={46} />
                      <View className="min-w-0 flex-1">
                        <T className="text-[17px] font-semibold" numberOfLines={1}>{p.name || p.email}</T>
                        <T className="text-sm text-muted" numberOfLines={1}>{p.email}</T>
                      </View>
                    </View>
                    <View className="flex-row gap-2.5">
                      <Btn className="flex-1" title="Decline" onPress={() => act("POST", `/api/friends/${p.id}/decline`)} />
                      <Btn className="flex-1" variant="ink" title="Accept" onPress={() => act("POST", `/api/friends/${p.id}/accept`)} />
                    </View>
                  </View>
                ))}
              </View>
            </>
          )}

          {!!lists?.friends.length && <Head>Your friends</Head>}
          {lists?.friends.map((p) => (
            <MoneyRow key={p.id} badge={<Avatar name={p.name || p.email} size={46} />} name={p.name || p.email} sub={p.email} amount={p.balance ?? 0} onPress={() => setOpen(p)} />
          ))}
          {lists && !lists.friends.length && !lists.requests.length && (
            <View className="mx-6 mt-6 items-center gap-2 rounded-2xl bg-surface-2 px-6 py-8">
              <Disc icon={Icon.Users} tint={TINT.lilac} size={56} />
              <T className="pt-2 text-[20px] font-bold">No friends yet</T>
              <T className="text-center text-[15px] leading-5 text-muted">Add someone by email. If they&apos;re new to quitz, your request waits until they sign up.</T>
            </View>
          )}
          {!lists && !error && <T className="px-6 pt-6 text-[15px] text-muted">Loading…</T>}

          {!!lists?.sent.length && (
            <>
              <Head>Waiting for an answer</Head>
              {lists.sent.map((p) => line(p, <Disc icon={Icon.Mail} tint={TINT.grey} />, p.email, "Request sent",
                <Tap accessibilityRole="button" accessibilityLabel={`Cancel the request to ${p.email}`} onPress={() => act("DELETE", `/api/friends/${p.id}`)} className="-mr-2 h-11 justify-center px-2">
                  <T className="text-[15px] font-semibold text-accent">Cancel</T>
                </Tap>))}
            </>
          )}
        </ScrollView>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.name || open?.email || ""} footer={<Btn variant="danger" className="flex-1" title="Remove friend" onPress={() => remove(open!)} />}>
        <View className="items-center pb-2">
          <Avatar name={open?.name || open?.email || "?"} size={84} />
          <T className="pt-2.5 text-[15px] text-muted">{open?.email}</T>
          <T className="pt-5 text-base text-muted">{b > 0 ? `${open?.name} owes you` : b < 0 ? `You owe ${open?.name}` : "You're all settled"}</T>
          {!!b && <T className={`text-[44px] font-black leading-[54px] ${b > 0 ? "text-owed" : "text-owe"}`} style={{ includeFontPadding: false }}>{money(Math.abs(b))}</T>}
          {!!b && <T className="pt-1 text-center text-sm text-muted">Across every tab you share. Settle up inside each tab.</T>}
        </View>
      </Sheet>
      {confirmEl}
    </SafeAreaView>
  );
}
