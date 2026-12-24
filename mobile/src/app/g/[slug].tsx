// One tab, opened from My tabs or straight from a link (quicktab://g/<slug> or https://quitz.tech/g/<slug>).
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, ScrollView, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ExpenseDetail, liveExpenses, PaySheet, payee, payMethod,
  shareCsv, ShareSheet, SummarySheet, type Ctx, type Editing,
} from "@/components/sheets";
import { FADE, usePrintRefresh, Anim, Avatar, CAT_LOOK, Disc, Tap, Btn, Icon, T, Tag, Toast, type ToastMsg } from "@/components/ui";
import { BalancesSheet, Budget, CodeCard, SettleSheet, TabHeader } from "@/components/cards";
import { ExpenseForm } from "@/components/expense-form";
import { Who } from "@/components/who";
import { accountHeaders, claimTab, isSignedIn } from "@/lib/auth";
import { openTab } from "@/lib/offline";
import { api, ApiError, calDay, leftText, lifeOf, loadIdentity, money, plural, saveIdentity, tripDates, type Expense, type Identity, type Payment, type Tab } from "@/lib/api";
import { guessCat } from "@/lib/sum";
import { TINT, useTheme } from "@/lib/theme";

type SheetName = "balances" | "share" | "form" | "summary" | "recap" | "settle" | null;

export default function TabScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const base = `/api/splits/${slug}`;
  const [data, setData] = useState<Tab | null>(null);
  const [identity, setIdentityState] = useState<Identity | null>(null);
  const [loadError, setLoadError] = useState("");
  const [sheet, setSheet] = useState<SheetName>(null);
  const [detail, setDetail] = useState<Expense | null>(null);
  const [paying, setPaying] = useState<Payment | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [toast, setToast] = useState<ToastMsg>(null);
  const [openRow, setOpenRow] = useState<number | null>(null); // the expense showing who is in it
  const [formKey, setFormKey] = useState(0); // new key per opening: the form starts fresh
  const latest = useRef<Tab | null>(null);
  const idRef = useRef<Identity>({});

  const setIdentity = useCallback((next: Identity) => {
    idRef.current = next;
    setIdentityState(next);
    saveIdentity(slug, next);
    // Signed in, who you are here goes on your account too, so the tab is on your Home everywhere.
    if (next.me != null && !latest.current?.group) isSignedIn().then((yes) => yes && claimTab(slug, next).catch(() => {}));
  }, [slug]);

  const load = useCallback(async () => {
    try {
      const d = await openTab(slug, await accountHeaders());
      if (d.signedOut) setIdentity({}); // back to "Who are you?", and then they're sent
      latest.current = d;
      setData(d);
      setLoadError("");
      return d;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setLoadError("Tabs are deleted a day after they close, or the link is wrong.");
        if (latest.current?.expenses.some((e) => e.waiting)) setData((latest.current = null)); // the last unsent expense was removed
      }
      else if (!latest.current) setLoadError((err as Error).message);
    }
  }, [slug, setIdentity]);
  const refresh = usePrintRefresh(load, insets.top + 52);

  // Opening a link saves the tab on this phone once it loads, so it's in My tabs even before you pick a name.
  // A link that doesn't exist is never saved (and dropped if it was). No signal: this phone's last copy.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on open; state is set after the request
    Promise.all([loadIdentity(slug), load()]).then(([i, d]) => {
      if (d?.group) i = { me: d.me ?? undefined }; // your account says who you are; nothing kept on this phone
      if (d?.signedOut) i = {};
      idRef.current = i;
      setIdentityState(i);
      if (d?.group) return;
      if (!d) return; // gone (openTab forgot it), or no signal the first time
      saveIdentity(slug, i);
      // Opening a tab signed in ties it to your account: tabs you made, opened from a link, or had from before.
      if (i.me != null) isSignedIn().then((yes) => yes && claimTab(slug, i).catch(() => {}));
    });

  }, [slug, load]);

  // Live: reload every 15s while this screen is open and the app is in front, like the website.
  useFocusEffect(useCallback(() => {
    const t = setInterval(() => { if (AppState.currentState === "active") load(); }, 15000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && load());
    return () => { clearInterval(t); sub.remove(); };
  }, [load]));

  if (loadError && !data) {
    return (
      <SafeAreaView className="flex-1 bg-bg">
        {/* Padding lives on an inner view: SafeAreaView sets its own and overrides className padding. */}
        <Anim entering={FADE} className="gap-4 px-5 pt-16">
          <Tag>{loadError.startsWith("Tabs are") ? "not found" : "error"}</Tag>
          <T className="text-[32px] font-bold leading-9">{loadError.startsWith("Tabs are") ? "Tab not found" : "This tab didn't load"}</T>
          <T className="leading-6 text-muted">{loadError}</T>
          <Btn variant="ink" title="Back to my tabs" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
        </Anim>
      </SafeAreaView>
    );
  }
  if (!data || !identity) {
    return <SafeAreaView className="flex-1 bg-bg"><View className="px-5 pt-16"><Tag live>loading</Tag></View></SafeAreaView>;
  }

  const member = (id: number) => data.members.find((m) => m.id === id);
  const nameOf = (id: number) => member(id)?.name ?? "?";
  const label = (id: number) => (id === identity.me ? "You" : nameOf(id));
  // In a protected tab you're only in once your password gave this phone a session.
  const known = !!member(identity.me!) && (!data.protected || data.ended || !!identity.token);
  const isAdmin = identity.me === data.admin_id && (!!identity.adminToken || data.open_admin);

  if (!known) {
    return <Who slug={slug} data={data} identity={identity} setIdentity={setIdentity} reload={load} />;
  }

  // Every change carries this phone's sessions: the member one (protected tabs) and the admin one.
  const call = async (method: string, sub: string, body?: unknown) => {
    const id = idRef.current;
    const headers: Record<string, string> = await accountHeaders();
    if (id.token) headers["X-Member-Token"] = id.token;
    if (id.adminToken) headers["X-Admin-Token"] = id.adminToken;
    try {
      return await api(method, base + sub, body, headers);
    } catch (err) {
      if ((err as ApiError).status === 401) setIdentity({}); // session no longer valid: back to "Who are you?"
      throw err;
    }
  };
  const adminApi = async (method: string, sub: string, body?: unknown) => {
    try {
      return await call(method, sub, body);
    } catch (err) {
      if ((err as ApiError).status === 403) {
        setIdentity({}); // back to "Which one is you?", which asks for the password
        throw new Error("Your admin session ended. Pick your name and enter the password again.");
      }
      throw err;
    }
  };
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      setToast({ text: (err as Error).message, error: true });
    }
    await load();
  };
  const c: Ctx = {
    slug, data, identity, isAdmin, member, nameOf, label, call, adminApi, load, act,
    latest: () => latest.current!, toast: setToast,
  };

  const me = member(identity.me!)!;
  const live = liveExpenses(data);
  const shown = data.expenses.filter((e) => !e.deleted || e.error);
  const waiting = shown.filter((e) => e.waiting && !e.error).length, refused = shown.filter((e) => e.error).length;
  const unsent = [
    data.offline && "No signal. This is the last copy; you can still add expenses.",
    waiting && `${plural(waiting, "expense")} waiting to be sent${data.offline ? ". Open quitz again when you have signal" : ""}.`,
    refused && `${plural(refused, "expense")} couldn't be added. Tap to see why.`,
  ].filter(Boolean).join(" ");
  const dayOf = (t: number) => {
    const d = new Date(t * 1000), now = new Date();
    const days = Math.round((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
    return days === 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" });
  };
  const when = (t: number) => new Date(t * 1000).toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit" });
  const { hours } = lifeOf(data);
  const trip = data.trip ? `${tripDates(data.trip.starts_on, data.trip.ends_on)} · ` : "";
  const people = data.members.length === 1 ? "1 person" : `${data.members.length} people`;
  const closeSheet = () => setSheet(null);
  const startEdit = (e: Expense) => {
    setEditing({ id: e.id, version: e.version, paidBy: e.paid_by, description: e.description, expense: e });
    setFormKey((k) => k + 1);
    setSheet("form");
  };

  const sub = data.group ? `Group, ${people}` : data.ended ? `${trip}Closed` : data.trip ? `${trip}${people}` : `${leftText(hours)} · ${people}`;

  return (
    <View className="flex-1 bg-bg">
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={refresh.control}
      >
        {/* pulled down, the header's colour goes on above it */}
        <View className="absolute left-0 right-0 bg-ink" style={{ top: -1000, height: 1001 }} />
        <TabHeader key={me.id} c={c} top={insets.top + 52} onSettleUp={() => setSheet("settle")} onBalances={() => setSheet("balances")} onShare={() => setSheet("share")} />
        <View className="gap-4 px-6 pt-5">
        {data.name.endsWith("(demo)") && (
          <View className="rounded-2xl bg-surface-2 p-4">
            <T className="text-sm leading-5 text-muted"><T className="text-sm font-semibold text-accent">Demo tab.</T> Sample data: add, edit or delete expenses, settle up, share it. It stays open 48 hours, turns read-only for a day, and is deleted after 72 hours.</T>
          </View>
        )}

        {!!unsent && (
          <View accessibilityLiveRegion="polite" className="rounded-2xl border border-dashed p-3.5" style={{ borderColor: `${colors.accent}99` }}>
            <T className="text-sm leading-5 text-muted">{unsent}</T>
          </View>
        )}

        {data.ended && (
          <View className="gap-3 rounded-2xl border border-line bg-surface p-5">
            <T className="text-[22px] font-bold">This tab closed {when(data.expires_at)}</T>
            <T className="text-sm leading-5 text-muted">Nothing can be added now. Save the summary before {when(data.deletes_at)}, when it's deleted for good.</T>
            <View className="flex-row gap-2.5">
              <Btn className="flex-1" title="Save image" onPress={() => setSheet("summary")} />
              <Btn variant="ink" className="flex-1" title="Export CSV" onPress={() => shareCsv(data).catch((e) => setToast({ text: `Couldn't export: ${e?.message || e}`, error: true }))} />
            </View>
          </View>
        )}

        {/* a trip's budget: yours alone */}
        {data.trip && <Budget key={`budget-${me.id}`} c={c} />}

        {/* a trip from its last day on: where the money went, as a receipt to share */}
        {data.trip && live.length > 0 && (data.ended || calDay(data.trip.ends_on) <= new Date()) && (
          <Tap accessibilityRole="button" accessibilityLabel="Trip recap" onPress={() => setSheet("recap")}
            className="h-14 flex-row items-center gap-2.5 rounded-xl border border-line-2 bg-surface pl-4 pr-1.5">
            <Icon.Receipt color={colors.accent} size={18} />
            <T className="flex-1 text-[14px] font-semibold" numberOfLines={1}>Trip recap</T>
            <T mono className="text-[12px] text-muted">{plural(live.length, "expense")}</T>
            <View className="h-10 justify-center rounded-lg border border-line-2 bg-surface-2 px-3.5"><T className="text-sm font-semibold">View</T></View>
          </Tap>
        )}

        </View>

        <Anim entering={FADE} className="pt-2">
          {shown.length === 0 ? (
            <View className="mx-6 mt-3 items-center gap-2 rounded-2xl bg-surface-2 px-6 py-8">
              <Disc icon={Icon.Receipt} tint={TINT.mint} size={56} />
              <T className="pt-2 text-[20px] font-bold">No expenses yet</T>
              <T className="text-center text-sm leading-5 text-muted">Add what you paid for, and quitz splits it between everyone on the tab.</T>
            </View>
          ) : (
            <View>
              {shown.map((e, i) => {
                const day = dayOf(e.created_at);
                const newDay = !i || dayOf(shown[i - 1].created_at) !== day;
                const mine = e.shares[identity.me!] || 0;
                const payment = e.kind === "payment";
                const to = payee(e);
                const ways = Object.keys(e.shares).length;
                const lent = e.amount_paise - mine;
                const [note, tone] = e.error ? ["Not counted", "text-owe"] : payment
                  ? [e.paid_by === identity.me ? "You paid" : to === identity.me ? "Paid to you" : "Settled up", to === identity.me ? "text-owed" : "text-muted"]
                  : e.paid_by === identity.me ? [lent ? `you get ${money(lent)}` : "just you", lent ? "text-owed" : "text-muted"]
                  : [mine ? `you pay ${money(mine)}` : "not in this one", mine ? "text-owe" : "text-muted"];
                const [icon, tint] = payment ? [Icon.Check, TINT.mint] : CAT_LOOK[e.category ?? guessCat(e.description)];
                const opens = !payment && !e.waiting, on = opens && openRow === e.id; // the rest go straight to their details
                const parts = Object.values(e.shares), even = Math.max(...parts) - Math.min(...parts) <= 1;
                return (
                  <View key={e.waiting ? e.client_id : e.id}>
                    {newDay && <T className={`px-6 pb-0.5 text-[15px] font-bold text-muted ${i ? "pt-4" : "pt-3"}`}>{day}</T>}
                    <Tap accessibilityRole="button" accessibilityState={opens ? { expanded: on } : undefined} onPress={() => (opens ? setOpenRow(on ? null : e.id) : setDetail(e))}
                      className="min-h-[64px] flex-row items-center gap-3.5 px-6 py-2">
                      <Disc icon={icon} tint={tint} />
                      <View className="min-w-0 flex-1">
                        <T className="text-[17px] font-semibold" numberOfLines={1}>{payment ? `${label(e.paid_by)} paid ${label(to)}` : e.description}</T>
                        <T className="text-sm text-muted" numberOfLines={1}>
                          {e.waiting ? (e.error ? "Couldn't be added" : "Waiting to send") : payment ? payMethod(e) : `${label(e.paid_by)} paid`}
                        </T>
                      </View>
                      <View className="items-end">
                        <T className="text-[17px] font-semibold" style={{ fontVariant: ["tabular-nums"] }}>{money(e.amount_paise)}</T>
                        <T className={`text-sm ${tone}`}>{note}</T>
                      </View>
                    </Tap>
                    {on && (
                      <Anim entering={FADE}>
                        <View className="mx-6 mb-2 min-h-[52px] flex-row items-center gap-2.5 rounded-2xl bg-surface-2 pl-3 pr-1.5">
                          <View className="flex-row">
                            {Object.keys(e.shares).slice(0, 5).map((id, k) => (
                              <View key={id} className="rounded-full border-2" style={{ borderColor: colors["surface-2"], marginLeft: k ? -9 : 0 }}><Avatar name={nameOf(Number(id))} size={28} you={Number(id) === identity.me} /></View>
                            ))}
                          </View>
                          <T className="min-w-0 flex-1 text-[15px]" numberOfLines={1}>{even ? `${money(Math.max(...parts))} each` : `Split ${ways} ways`}</T>
                          <Tap accessibilityRole="button" accessibilityLabel={`Details of ${e.description}`} onPress={() => setDetail(e)} className="h-11 justify-center px-2.5">
                            <T className="text-[15px] font-bold text-accent">{data.ended ? "Details" : "Edit"}</T>
                          </Tap>
                        </View>
                      </Anim>
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </Anim>
        <T className="px-6 pt-5 text-center text-[13px] text-dim">{money(live.reduce((a, e) => a + e.amount_paise, 0))} spent · {plural(live.length, "expense")}</T>
      </ScrollView>

      {refresh.slipEl}

      <View className="absolute left-0 right-0 top-0 flex-row items-center bg-ink px-4" style={{ paddingTop: insets.top, height: insets.top + 52 }}>
        <Tap accessibilityRole="button" accessibilityLabel="Back to Home" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} className="h-11 w-11 items-center justify-center">
          <Icon.Back color="#ffffff" size={23} />
        </Tap>
        <View className="min-w-0 flex-1 items-center">
          <T accessibilityRole="header" className="text-[17px] font-bold leading-[22px] text-ink-text" numberOfLines={1}>{data.name}</T>
          <T className="text-[13px] leading-[17px]" style={{ color: "#b9d2d0" }} numberOfLines={1}>{sub}</T>
        </View>
        <View className="w-11" />
      </View>

      {!data.ended && (
        <View className="border-t border-line bg-bg px-6 pt-3" style={{ paddingBottom: insets.bottom + 14 }}>
          <Btn variant="ink" title="Add expense" icon={<Icon.Plus color={colors["ink-text"]} size={20} />}
            onPress={() => { setEditing(null); setFormKey((k) => k + 1); setSheet("form"); }} />
        </View>
      )}

      <ExpenseForm key={formKey} c={c} open={sheet === "form"} editing={editing} onClose={() => setSheet(null)} />
      <ExpenseDetail c={c} e={detail} onClose={() => setDetail(null)} onEdit={startEdit} />
      <PaySheet c={c} p={paying} onClose={() => setPaying(null)} />
      <BalancesSheet c={c} open={sheet === "balances"} onClose={closeSheet} />
      <ShareSheet c={c} open={sheet === "share"} onClose={() => setSheet(null)} onImage={() => setTimeout(() => setSheet("summary"), 350)} top={<CodeCard c={c} />} />
      <SettleSheet c={c} open={sheet === "settle"} onClose={closeSheet} onPay={(p) => { setSheet(null); setTimeout(() => setPaying(p), 350); }} />
      <SummarySheet data={data} slug={slug} me={identity.me} open={sheet === "summary"} onClose={() => setSheet(null)} />
      <SummarySheet recap data={data} slug={slug} me={identity.me} open={sheet === "recap"} onClose={closeSheet} />
      <Toast msg={toast} onDone={() => setToast(null)} />
    </View>
  );
}
