// Home: where you stand overall, then every tab and group on your account and the people in them.
// No signal: this phone's last copies, so your tabs never vanish.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, Btn, Disc, Err, Field, Icon, Label, Logo, MoneyRow, Seg, Sheet, T, Tap, useConfirm, usePrintRefresh } from "@/components/ui";
import { api, ApiError, BASE, leftText, money } from "@/lib/api";
import { dropTab, myList, phoneList, type Listed } from "@/lib/auth";
import { TINT, useTheme } from "@/lib/theme";

const SHOW = [["all", "All"], ["get", "To get"], ["pay", "To pay"]] as const;
type Show = (typeof SHOW)[number][0];

export default function Home() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [list, setList] = useState<Listed[] | null>(null);
  const [note, setNote] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [joining, setJoining] = useState(false);

  const load = useCallback(async () => {
    try {
      setList(await myList());
      setNote("");
    } catch (err) {
      setList(await phoneList());
      setNote((err as ApiError).status ? (err as Error).message : "No signal. These are the last copies on this phone.");
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const [confirmEl, ask] = useConfirm();
  const drop = async (t: Listed, name: string) => {
    const group = t.kind === "group", unsettled = t.balance ? ` You still ${t.balance > 0 ? "get" : "owe"} ${money(Math.abs(t.balance))} here.` : "";
    const lost = t.waiting ? " Expenses not sent yet are lost." : "";
    const sure = t.admin
      ? await ask(`Delete ${name}?`, `${group ? "It closes for everyone, and is deleted after a day." : "It's deleted for everyone, with all its expenses and payments. This can't be undone."}${unsettled}${lost}`, "Delete")
      : await ask(group ? `Leave ${name}?` : `Remove ${name}?`, `${group ? "Your past expenses stay for the others." : "Only you lose it from Home. Everyone else keeps it, and its link still works."}${unsettled}${lost}`, group ? "Leave" : "Remove");
    if (!sure) return;
    try {
      await dropTab(t);
      setList((l) => l && l.filter((x) => x.slug !== t.slug));
      setNote("");
    } catch (err) {
      setNote((err as Error).message);
    }
  };
  const refresh = usePrintRefresh(load, insets.top + 8);

  const keep = (n: number) => show === "all" || (show === "get" ? n > 0 : n < 0);
  const tabs = (list ?? []).filter((t) => keep(t.balance));
  const people = (list ?? []).flatMap((t) => (t.people ?? []).map((p) => ({ ...p, slug: t.slug, tab: t.name }))).filter((p) => keep(p.amount));
  const total = tabs.reduce((a, t) => a + t.balance, 0);
  const label = show === "get" ? "You get" : show === "pay" ? "You pay" : total > 0 ? "Overall, you get" : total < 0 ? "Overall, you pay" : "Overall";

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-bg">
      <View className="px-6 pb-3 pt-3">
        <View className="h-11 flex-row items-center justify-between">
          <Logo />
          <Tap accessibilityRole="button" onPress={() => setJoining(true)} className="h-11 justify-center rounded-full bg-surface-2 px-[18px]">
            <T className="text-[15px] font-semibold">Join with code</T>
          </Tap>
        </View>
        <T className="pt-4 text-base text-muted">{label}</T>
        <T className="pb-4 text-[52px] font-black leading-[62px]" style={{ includeFontPadding: false }} numberOfLines={1} adjustsFontSizeToFit>{list ? money(Math.abs(total)) : "…"}</T>
        <Seg options={SHOW} value={show} onChange={setShow} />
      </View>
      <ScrollView contentContainerClassName="pb-6" refreshControl={refresh.control}>
        {!!note && <T accessibilityLiveRegion="polite" className="mx-6 mt-2 rounded-2xl bg-surface-2 px-4 py-3 text-sm leading-5 text-muted">{note}</T>}
        {list?.length === 0 ? (
          <View className="mx-6 mt-4 items-center gap-2 rounded-2xl bg-surface-2 px-6 py-8">
            <Disc icon={Icon.Receipt} tint={TINT.mint} size={56} />
            <T className="pt-2 text-[20px] font-bold">Nothing to split yet</T>
            <T className="text-center text-[15px] leading-5 text-muted">Tap + to open a tab for a bill, a trip or a night out. Or join a friend&apos;s with their code.</T>
          </View>
        ) : list && !tabs.length && !people.length ? (
          <T className="px-6 pt-6 text-[15px] text-muted">{show === "get" ? "Nobody owes you right now." : "You don't owe anyone right now."}</T>
        ) : null}
        {!!tabs.length && <T accessibilityRole="header" className="px-6 pb-1 pt-3 text-lg font-bold">Tabs</T>}
        {tabs.map((t) => {
          const [icon, tint] = t.ended ? [Icon.Receipt, TINT.grey] : t.kind === "group" ? [Icon.Flat, TINT.lilac] : t.trip ? [Icon.Trip, TINT.amber] : [Icon.Receipt, TINT.mint];
          const what = t.kind === "group" ? "Group" : t.trip ? "Trip" : "Quick tab";
          const sub = t.waiting ? "Expenses waiting to be sent" : t.ended ? `${what}, closed` : t.kind === "group" ? `Group, ${t.members.length === 1 ? "1 person" : `${t.members.length} people`}`
            : t.trip ? `Trip, ${t.members.length === 1 ? "1 person" : `${t.members.length} people`}` : `Quick tab, ${leftText(t.hours ?? 0)}`;
          // quick tabs all share one name, so they go by who's in them
          const name = /^quick tab$/i.test(t.name) && t.members.length > 1 ? t.members.slice(0, 3).join(", ") + (t.members.length > 3 ? ` +${t.members.length - 3}` : "") : t.name;
          const canDrop = t.admin !== undefined && !(t.kind === "group" && t.ended); // no signal, or a group already on its way out
          return <MoneyRow key={t.slug} badge={<Disc icon={icon} tint={tint} />} name={name} sub={sub} amount={t.balance} onPress={() => router.push(`/g/${t.slug}`)}
            hint={canDrop ? "Hold to delete" : undefined} onHold={canDrop ? () => drop(t, name) : undefined} />;
        })}
        {!!people.length && <T accessibilityRole="header" className="px-6 pb-1 pt-5 text-lg font-bold">People</T>}
        {people.map((p, i) => (
          <MoneyRow key={i} badge={<Avatar name={p.name} size={46} />} name={p.name} sub={p.tab} amount={p.amount} onPress={() => router.push(`/g/${p.slug}`)} />
        ))}
        {!list && <T className="px-6 pt-4 text-[15px]" style={{ color: colors.muted }}>Loading…</T>}
      </ScrollView>
      {refresh.slipEl}
      {confirmEl}
      <JoinCode open={joining} onClose={() => setJoining(false)} />
    </SafeAreaView>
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
          className="h-16 py-0 text-center text-[24px] font-semibold" style={{ letterSpacing: 4, textAlignVertical: "center", includeFontPadding: false }} />
        <Err>{error}</Err>
      </View>
    </Sheet>
  );
}
