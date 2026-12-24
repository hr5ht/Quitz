// Friends: add someone by email, answer requests, who you settle with in each tab, and what's between you and each friend.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { afterClose, Avatar, Btn, CARD, Disc, Empty, Err, FADE, Anim, Icon, Input, Loading, MoneyRow, PageTitle, Sheet, T, Tap, useConfirm } from "@/components/ui";
import { money, type ApiError } from "@/lib/api";
import { authed, myList, phoneList, type Listed } from "@/lib/auth";
import { deep, TINT, useTheme } from "@/lib/theme";

type Person = { id: number; name?: string; email: string; balance?: number }; // balance: over every tab you share, + they pay you
type Lists = { friends: Person[]; requests: Person[]; sent: Person[] };

const Head = ({ children }: { children: string }) => <T accessibilityRole="header" className="px-6 pb-2.5 pt-6 text-lg font-bold">{children}</T>;

export default function Friends() {
  const { colors } = useTheme();
  const [lists, setLists] = useState<Lists | null>(null);
  const [tabs, setTabs] = useState<Listed[]>([]);
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [wrong, setWrong] = useState(""); // about the email
  const [error, setError] = useState(""); // about anything else
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Person | null>(null);
  const [confirmEl, ask] = useConfirm();

  const load = useCallback(() => authed<Lists>("GET", "/api/friends").then((l) => { setLists(l); setError(""); }).catch((e) => setError(e.message)), []);
  useFocusEffect(useCallback(() => { load(); myList().catch(phoneList).then(setTabs); }, [load])); // no signal: this phone's last copies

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
    await new Promise<void>((r) => afterClose(r));
    if (await ask(`Remove ${p.name || p.email}?`, "What you share stays as it is, and so does what you owe each other.", "Remove")) await act("DELETE", `/api/friends/${p.id}`);
  };
  const line = (p: Person, badge: ReactNode, title: string, sub: string, end: ReactNode) => (
    <View key={p.id} className="min-h-[72px] flex-row items-center gap-3.5 px-4 py-2">
      {badge}
      <View className="min-w-0 flex-1">
        <T className="text-[17px] font-semibold" numberOfLines={1}>{title}</T>
        <T className="text-sm text-muted" numberOfLines={1}>{sub}</T>
      </View>
      {end}
    </View>
  );
  const b = open?.balance ?? 0;
  const people = tabs.flatMap((t) => (t.people ?? []).map((p) => ({ ...p, slug: t.slug, tab: t.name })));

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: deep(TINT.lilac) }}>
      <PageTitle tint={TINT.lilac}>Friends</PageTitle>
        <ScrollView className="flex-1 bg-bg" contentContainerClassName="pb-8" keyboardShouldPersistTaps="handled">
          <View className="px-4 pt-6">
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
              <View className="gap-2.5 px-4">
                {lists.requests.map((p) => (
                  <View key={p.id} className="gap-3.5 rounded-3xl border border-line bg-surface p-4">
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

          {!!people.length && <Head>People</Head>}
          {!!people.length && <View className={CARD}>{people.map((p, i) => (
            <MoneyRow key={i} first={!i} badge={<Avatar name={p.name} size={46} />} name={p.name} sub={p.tab} amount={p.amount} onPress={() => router.push(`/g/${p.slug}`)} />
          ))}</View>}

          {!!lists?.friends.length && <Head>Your friends</Head>}
          {!!lists?.friends.length && <View className={CARD}>{lists.friends.map((p, i) => (
            <MoneyRow key={p.id} first={!i} badge={<Avatar name={p.name || p.email} size={46} />} name={p.name || p.email} sub={p.email} amount={p.balance ?? 0} onPress={() => setOpen(p)} />
          ))}</View>}
          {lists && !lists.friends.length && !lists.requests.length && !people.length && (
            <Empty icon={Icon.Users} tint={TINT.lilac} title="No friends yet" className="mt-6">Add someone by email. If they&apos;re new to quitz, your request waits until they sign up.</Empty>
          )}
          {!lists && !error && <Loading />}

          {!!lists?.sent.length && (
            <>
              <Head>Waiting for an answer</Head>
              <View className={CARD}>{lists.sent.map((p) => line(p, <Disc icon={Icon.Mail} tint={TINT.grey} />, p.email, "Request sent",
                <Tap accessibilityRole="button" accessibilityLabel={`Cancel the request to ${p.email}`} onPress={() => act("DELETE", `/api/friends/${p.id}`)} className="-mr-2 h-11 justify-center px-2">
                  <T className="text-[15px] font-semibold text-accent">Cancel</T>
                </Tap>))}</View>
            </>
          )}
        </ScrollView>

      <Sheet tint={TINT.lilac} open={!!open} onClose={() => setOpen(null)} badge={<Avatar name={open?.name || open?.email || "?"} size={52} />} title={open?.name || open?.email || ""} sub={open?.name ? open.email : undefined}
        footer={<Btn variant="danger" className="flex-1" title="Remove friend" onPress={() => remove(open!)} />}>
        {b ? (
          <View>
            <T className="text-[15px] text-muted">{b > 0 ? `${open?.name} owes you` : `You owe ${open?.name}`}</T>
            <T className={`text-[44px] font-black leading-[54px] ${b > 0 ? "text-owed" : "text-owe"}`} style={{ includeFontPadding: false }} numberOfLines={1} adjustsFontSizeToFit>{money(Math.abs(b))}</T>
            <T className="pt-1 text-[15px] leading-[21px] text-muted">Across everything you share. Settle up inside each one.</T>
          </View>
        ) : <T className="text-[15px] leading-[21px] text-muted">You&apos;re all settled.</T>}
      </Sheet>
      {confirmEl}
    </SafeAreaView>
  );
}
