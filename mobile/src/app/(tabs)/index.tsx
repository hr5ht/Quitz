// Home: where you stand overall, then every tab, trip and group on your account. Who you settle with is in Friends.
// No signal: this phone's last copies, so your tabs never vanish.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, Btn, Empty, Err, Field, HOLE, Icon, Loading, Logo, Seg, Sheet, T, Tap, Torn, useConfirm, useRefresh } from "@/components/ui";
import { type ApiError, leftText, money } from "@/lib/api";
import { authed, dropTab, lastList, myList, phoneList, type Listed } from "@/lib/auth";
import { deep, TINT, useTheme } from "@/lib/theme";

const SHOW = [["all", "All"], ["get", "To get"], ["pay", "To pay"]] as const;
type Show = (typeof SHOW)[number][0];

export default function Home() {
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
  useEffect(() => { lastList().then((l) => setList((now) => now ?? l)); }, []); // the last one at once; load() brings the new one
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const [confirmEl, ask] = useConfirm();
  const drop = async (t: Listed, name: string) => {
    const group = t.kind === "group", leaves = group || t.trip, unsettled = t.balance ? ` You still ${t.balance > 0 ? "get" : "owe"} ${money(Math.abs(t.balance))} here.` : "";
    if (leaves && !t.admin && t.balance) return setNote(`Settle up in ${name} first. You can leave once you owe nothing and are owed nothing.`); // the server says the same
    const lost = t.waiting ? " Expenses not sent yet are lost." : "";
    const sure = t.admin
      ? await ask(`Delete ${name}?`, `${group ? "It closes for everyone, and is deleted after a day." : "It's deleted for everyone, with all its expenses and payments. This can't be undone."}${unsettled}${lost}`, "Delete")
      : await ask(leaves ? `Leave ${name}?` : `Remove ${name}?`, `${leaves ? "Your past expenses stay for the others." : "Only you lose it from Home. Everyone else keeps it, and you can come back with its link."}${unsettled}${lost}`, leaves ? "Leave" : "Remove");
    if (!sure) return;
    try {
      await dropTab(t);
      setList((l) => l && l.filter((x) => x.slug !== t.slug));
      setNote("");
    } catch (err) {
      setNote((err as Error).message);
    }
  };
  const refresh = useRefresh(load, insets.top + 8);

  const keep = (n: number) => show === "all" || (show === "get" ? n > 0 : n < 0);
  const tabs = (list ?? []).filter((t) => keep(t.balance));
  const total = tabs.reduce((a, t) => a + t.balance, 0);
  const label = show === "get" ? "You get" : show === "pay" ? "You pay" : total > 0 ? "Overall, you get" : total < 0 ? "Overall, you pay" : "Overall";

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: deep(TINT.mint) }}>
      <Torn over color={TINT.mint} className="px-6 pb-4 pt-3">
        <View className="h-11 flex-row items-center justify-between">
          <Logo />
          <Tap accessibilityRole="button" onPress={() => setJoining(true)} className="h-11 justify-center rounded-full px-[18px]" style={HOLE}>
            <T className="text-[15px] font-semibold">Join with code</T>
          </Tap>
        </View>
        <T className="pt-4 text-base opacity-80">{label}</T>
        <T className="pb-4 text-[52px] font-black leading-[62px]" style={{ includeFontPadding: false }} numberOfLines={1} adjustsFontSizeToFit>{list ? money(Math.abs(total)) : " "}</T>
        <Seg options={SHOW} value={show} onChange={setShow} />
      </Torn>
      <ScrollView className="flex-1 bg-bg" contentContainerClassName="pb-6 pt-2" refreshControl={refresh.control}>
        {!!note && <T accessibilityLiveRegion="polite" className="mx-6 mt-2 rounded-2xl border border-line bg-surface px-4 py-3 text-sm leading-5 text-muted">{note}</T>}
        {list?.length === 0 ? (
          <Empty icon={Icon.Receipt} tint={TINT.mint} title="Nothing to split yet" className="mt-4">Tap + for a quick tab, a trip or a group. Got a code for a friend&apos;s quick tab? Join with it above.</Empty>
        ) : list && !tabs.length ? (
          <T className="px-6 pt-6 text-[15px] text-muted">{show === "get" ? "Nobody owes you right now." : "You don't owe anyone right now."}</T>
        ) : null}
        {!!tabs.length && <T accessibilityRole="header" className="px-6 pb-1 pt-3 text-lg font-bold">Tabs, trips and groups</T>}
        {tabs.map((t) => {
          const tint = t.ended ? TINT.grey : t.kind === "group" ? TINT.lilac : t.trip ? TINT.amber : TINT.mint;
          const what = t.kind === "group" ? "Group" : t.trip ? "Trip" : "Quick tab";
          const sub = t.waiting ? "Expenses waiting to be sent" : t.ended ? `${what}, closed` : t.kind === "group" ? `Group, ${t.members.length === 1 ? "1 person" : `${t.members.length} people`}`
            : t.trip ? `Trip, ${t.members.length === 1 ? "1 person" : `${t.members.length} people`}` : `Quick tab, ${leftText(t.hours ?? 0)}`;
          // quick tabs all share one name, so they go by who's in them
          const name = /^quick tab$/i.test(t.name) && t.members.length > 1 ? t.members.slice(0, 3).join(", ") + (t.members.length > 3 ? ` +${t.members.length - 3}` : "") : t.name;
          const canDrop = t.admin !== undefined && !(t.ended && (t.kind === "group" || (t.trip && !t.admin))); // no signal, or it's on its way out already
          return <TabCard key={t.slug} t={t} tint={tint} name={name} sub={sub} onHold={canDrop ? () => drop(t, name) : undefined} />;
        })}
        {!list && <Loading />}
      </ScrollView>
      {refresh.drop}
      {confirmEl}
      <JoinCode open={joining} onClose={() => setJoining(false)} />
    </SafeAreaView>
  );
}

// A tab, trip or group: a torn-off coloured top, then where you stand and who's in it, as on the website
function TabCard({ t, tint, name, sub, onHold }: { t: Listed; tint: string; name: string; sub: string; onHold?: () => void }) {
  const { colors } = useTheme();
  const b = t.balance, more = t.members.length - 3;
  return (
    <Tap accessibilityRole="button" accessibilityHint={onHold ? "Hold to delete" : undefined} onPress={() => router.push(`/g/${t.slug}`)} onLongPress={onHold} className="mx-4 mt-3 rounded-3xl bg-surface"
      style={{ borderWidth: 1, borderColor: colors.line }}>
      <View className="overflow-hidden rounded-t-[23px]">
        <Torn color={tint} className="px-5 pb-2.5 pt-3.5">
          <T className="text-[19px] font-bold leading-6" numberOfLines={1}>{name}</T>
          <T className="text-sm leading-5 opacity-80" numberOfLines={1}>{sub}</T>
        </Torn>
      </View>
      <View className="flex-row items-center justify-between gap-3 pb-3.5 pl-5 pr-4 pt-1.5">
        <View className="min-w-0 flex-1">
          <T className="text-sm text-muted">{b > 0 ? "You get" : b < 0 ? "You pay" : "You're all settled"}</T>
          <T className={`text-[24px] font-black leading-[31px] ${b > 0 ? "text-owed" : b < 0 ? "text-owe" : ""}`} style={{ includeFontPadding: false }} numberOfLines={1} adjustsFontSizeToFit>{money(Math.abs(b))}</T>
        </View>
        <View className="flex-row">
          {t.members.slice(0, 3).map((m, i) => <View key={i} className="-ml-2.5 rounded-full border-2 border-surface"><Avatar name={m} size={34} /></View>)}
          {more > 0 && <View className="-ml-2.5 h-[38px] w-[38px] items-center justify-center rounded-full border-2 border-surface" style={{ backgroundColor: colors["surface-3"] }}><T className="text-xs font-semibold">+{more}</T></View>}
        </View>
      </View>
    </Tap>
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
      const { slug } = await authed<{ slug: string }>("POST", "/api/code", { code });
      close();
      router.push(`/g/${slug}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={close} title="Join with a code"
      footer={<Btn variant="ink" className="flex-1" title="Join" busy={busy} disabled={code.length !== 6} onPress={join} />}>
      <View className="gap-4">
        <T className="text-[15px] leading-[21px] text-muted">For quick tabs: a friend finds it under Share. To be in a trip or group, ask someone in it to add you.</T>
        <Field value={shown} onChangeText={(v) => { setCode(v.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 6)); setError(""); }}
          onSubmitEditing={join} autoFocus placeholder="K7M-4QX" autoCapitalize="characters" autoCorrect={false} autoComplete="off"
          keyboardType={Platform.OS === "android" ? "visible-password" : "default"} maxLength={7} returnKeyType="go"
          // tall enough for the big letters with Android's own padding taken out, so the text sits still instead of scrolling
          className="h-16 py-0 text-center text-[24px] font-semibold" style={{ letterSpacing: 4, textAlignVertical: "center", includeFontPadding: false }} />
        {!!error && <Err>{error}</Err>}
      </View>
    </Sheet>
  );
}
