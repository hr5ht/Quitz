// One tab, opened from My tabs or straight from a link (quicktab://g/<slug> or https://quitz.tech/g/<slug>).
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, ScrollView, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ExpenseDetail, liveExpenses, payee, payMethod,
  shareCsv, ShareSheet, SummarySheet, type Ctx, type Editing,
} from "@/components/sheets";
import { Avatar, afterClose, FADE, useRefresh, Anim, CARD, CAT_LOOK, Disc, Empty, Tap, Btn, Icon, MenuRow, Opening, ROW, T, Toast, Torn, type ToastMsg } from "@/components/ui";
import { AddPeople } from "@/components/people";
import { BalancesSheet, Budget, CodeCard, SettleSheet, standTint, TabHeader } from "@/components/cards";
import { ExpenseForm } from "@/components/expense-form";
import { Who } from "@/components/who";
import { accountHeaders, claimTab, isSignedIn } from "@/lib/auth";
import { lastCopy, openTab } from "@/lib/offline";
import { byDay, api, ApiError, calDay, hasLink, leftText, lifeOf, loadIdentity, money, plural, saveIdentity, tripDates, type Expense, type Identity, type Tab } from "@/lib/api";
import { guessCat } from "@/lib/sum";
import { deep, TINT, useTheme } from "@/lib/theme";

type SheetName = "people" | "balances" | "share" | "form" | "summary" | "settle" | null;

export default function TabScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const base = `/api/splits/${slug}`;
  const [cached] = useState(() => lastCopy(slug)); // opened before: shown at once, then updated
  const [data, setData] = useState<Tab | null>(cached);
  const [identity, setIdentityState] = useState<Identity | null>(null);
  const [loadError, setLoadError] = useState("");
  const [sheet, setSheet] = useState<SheetName>(null);
  const [detail, setDetail] = useState<Expense | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [toast, setToast] = useState<ToastMsg>(null);
  const [switching, setSwitching] = useState(false); // a quick tab: back on "Which one is you?"
  const [formKey, setFormKey] = useState(0); // new key per opening: the form starts fresh
  const hideToast = useCallback(() => setToast(null), []); // the same one every time, or each reload starts the toast's 5 seconds again
  const latest = useRef<Tab | null>(cached);
  const idRef = useRef<Identity>({});

  const setIdentity = useCallback((next: Identity) => {
    idRef.current = next;
    setIdentityState(next);
    saveIdentity(slug, next);
    // Signed in, who you are here goes on your account too, so the tab is on your Home everywhere.
    if (next.me != null && !latest.current?.private) isSignedIn().then((yes) => yes && claimTab(slug, next).catch(() => {}));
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
        setLoadError("It was deleted after it closed, or the link is wrong.");
        setData((latest.current = null));
      } else setLoadError((err as Error).message);
    }
  }, [slug, setIdentity]);
  const refresh = useRefresh(load, insets.top + 52);

  // Opening a link saves the tab on this phone once it loads, so it's in My tabs even before you pick a name.
  // A link that doesn't exist is never saved (and dropped if it was). No signal: this phone's last copy.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on open; state is set after the request
    Promise.all([loadIdentity(slug), cached ?? load()]).then(([i, d]) => {
      if (cached) load();
      if (d?.private) i = { me: d.me ?? undefined }; // a trip or group: your account says who you are
      else if (d?.trip && i.me == null && d.me != null) i = { ...i, me: d.me }; // a trip from before trips were private. A quick tab isn't tied to accounts: it asks
      else if (d && hasLink(d) && !i.picked && !i.token) i = { adminToken: i.adminToken }; // asks "Which one is you?"
      if (d?.signedOut) i = {};
      idRef.current = i;
      setIdentityState(i);
      if (d?.group) return; // groups aren't kept on this phone; trips are, for when there's no signal
      if (!d) return; // gone (openTab forgot it), or no signal the first time
      saveIdentity(slug, i);
      // Opening a tab signed in ties it to your account: tabs you made, opened from a link, or had from before.
      if (i.me != null && !d.private) isSignedIn().then((yes) => yes && claimTab(slug, i).catch(() => {}));
    });

  }, [slug, load, cached]);

  // Live: reload every 15s while this screen is open and the app is in front, like the website.
  useFocusEffect(useCallback(() => {
    const t = setInterval(() => { if (AppState.currentState === "active") load(); }, 15000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && load());
    return () => { clearInterval(t); sub.remove(); };
  }, [load]));

  if (loadError && !data) {
    return (
      <SafeAreaView className="flex-1 bg-bg">
        <View className="flex-1 justify-center">
          <Empty icon={loadError.startsWith("It was") ? Icon.Trash : Icon.History} tint={TINT.grey} title={loadError.startsWith("It was") ? "Not here any more" : "It didn't load"}>{loadError}</Empty>
        </View>
        <View className="gap-2.5 px-6 pb-4">
          {!loadError.startsWith("It was") && <Btn variant="ink" title="Try again" onPress={() => { setLoadError(""); load(); }} />}
          <Btn variant={loadError.startsWith("It was") ? "ink" : "plain"} title="Back to Home" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
        </View>
      </SafeAreaView>
    );
  }
  if (!data || !identity) {
    return <View className="flex-1 bg-bg"><StatusBar style="light" />{!cached && <Opening />}</View>;
  }

  const member = (id: number) => data.members.find((m) => m.id === id);
  const nameOf = (id: number) => member(id)?.name ?? "?";
  const label = (id: number) => (id === identity.me ? "You" : nameOf(id));
  // In a protected tab you're only in once your password gave this phone a session.
  const known = !!member(identity.me!) && (!data.protected || data.ended || !!identity.token);
  const isAdmin = identity.me === data.admin_id && (!!identity.adminToken || data.open_admin);

  if (!known || switching) {
    return <Who slug={slug} data={data} identity={identity} reload={load} onCancel={known ? () => setSwitching(false) : undefined}
      setIdentity={(i) => { setSwitching(false); setIdentity({ ...i, picked: true }); }} />;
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
      if ((err as ApiError).status === 401 && !latest.current?.private) setIdentity({}); // session no longer valid: back to "Who are you?"
      throw err;
    }
  };
  const adminApi = async (method: string, sub: string, body?: unknown) => {
    try {
      return await call(method, sub, body);
    } catch (err) {
      if ((err as ApiError).status === 403 && !latest.current?.private) {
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
    loadError && `This may be out of date. ${loadError}`,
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

  const tint = deep(standTint(data.balances[me.id] || 0));
  const sub = data.group ? `Group, ${people}` : data.ended ? `${trip}Closed` : data.trip ? `${trip}${people}` : `${leftText(hours)} · ${people}`;

  return (
    <View className="flex-1 bg-bg">
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={refresh.control}
      >
        {/* pulled down, the header's colour goes on above it */}
        <View className="absolute left-0 right-0" style={{ top: -1000, height: 1001, backgroundColor: tint }} />
        <TabHeader key={me.id} c={c} top={insets.top + 52} onSettleUp={() => setSheet("settle")} onBalances={() => setSheet("balances")} onShare={() => setSheet("share")} />
        <View className="gap-3 px-4 pt-5">
        {data.name.endsWith("(demo)") && (
          <View className="rounded-2xl border border-line bg-surface p-4">
            <T className="text-sm leading-5 text-muted"><T className="text-sm font-semibold text-accent">Demo tab.</T> Sample data: add, edit or delete expenses, settle up, share it. It stays open 48 hours, turns read-only for a day, and is deleted after 72 hours.</T>
          </View>
        )}

        {!!unsent && (
          <View accessibilityLiveRegion="polite" className="rounded-2xl border border-line bg-surface px-4 py-3.5">
            <T className="text-sm leading-5 text-muted">{unsent}</T>
          </View>
        )}

        {data.ended && (
          <View className="gap-3 rounded-3xl border border-line bg-surface p-5">
            <T className="text-[22px] font-bold">It closed {when(data.expires_at)}</T>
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
          <MenuRow icon={Icon.Receipt} tint={TINT.amber} title="Trip summary" sub="Where it went and who pays whom" onPress={() => setSheet("summary")} />
        )}

        </View>

        <Anim entering={FADE} className="pt-2">
          {shown.length === 0 ? (
            <Empty icon={Icon.Receipt} tint={TINT.mint} title="No expenses yet" className="mt-3">Add what you paid for, and quitz splits it between everyone here.</Empty>
          ) : (
            byDay(shown, dayOf).map(({ day, list }, d) => (
            <View key={day}>
              <T accessibilityRole="header" className={`px-6 pb-2 text-[15px] font-bold text-muted ${d ? "pt-6" : "pt-3"}`}>{day}</T>
              <View className={CARD}>
              {list.map((e, i) => {
                const mine = e.shares[identity.me!] || 0;
                const payment = e.kind === "payment";
                const to = payee(e);
                const lent = e.amount_paise - mine;
                const [note, tone] = e.error ? ["Not counted", "text-owe"] : payment
                  ? [e.paid_by === identity.me ? "You paid" : to === identity.me ? "Paid to you" : "Settled up", to === identity.me ? "text-owed" : "text-muted"]
                  : e.paid_by === identity.me ? [lent ? `you get ${money(lent)}` : "just you", lent ? "text-owed" : "text-muted"]
                  : [mine ? `you pay ${money(mine)}` : "not in this one", mine ? "text-owe" : "text-muted"];
                const [icon, tint] = payment ? [Icon.Check, TINT.mint] : CAT_LOOK[e.category ?? guessCat(e.description)];
                return (
                    <Tap key={e.waiting ? e.client_id : e.id} accessibilityRole="button" onPress={() => setDetail(e)}
                      className={`min-h-[70px] flex-row items-center gap-3.5 px-4 py-2 ${i ? ROW : ""}`}>
                      <Disc icon={icon} tint={tint} />
                      <View className="min-w-0 flex-1">
                        <T className="text-[17px] font-semibold" numberOfLines={1}>{payment ? `${label(e.paid_by)} paid ${to === identity.me ? "you" : nameOf(to)}` : e.description}</T>
                        <T className="text-sm text-muted" numberOfLines={1}>
                          {e.waiting ? (e.error ? "Couldn't be added" : "Waiting to send") : payment ? payMethod(e) : `${label(e.paid_by)} paid`}
                        </T>
                      </View>
                      <View className="items-end">
                        <T className="text-[17px] font-semibold" style={{ fontVariant: ["tabular-nums"] }}>{money(e.amount_paise)}</T>
                        <T className={`text-sm ${tone}`}>{note}</T>
                      </View>
                    </Tap>
                );
              })}
              </View>
            </View>
            ))
          )}
        </Anim>
        <T className="px-6 pt-5 text-center text-[13px] text-dim">{money(live.reduce((a, e) => a + e.amount_paise, 0))} spent · {plural(live.length, "expense")}</T>
      </ScrollView>

      {refresh.drop}

      <View className="absolute left-0 right-0 top-0"><Torn flat color={tint} className="flex-row items-center px-4" style={{ paddingTop: insets.top, height: insets.top + 52 }}>
        <Tap accessibilityRole="button" accessibilityLabel="Back to Home" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} className="h-11 w-11 items-center justify-center">
          <Icon.Back color={colors.text} size={23} />
        </Tap>
        <View className="min-w-0 flex-1 items-center">
          <T accessibilityRole="header" className="text-[17px] font-bold leading-[22px]" numberOfLines={1}>{data.name}</T>
          <T className="text-[13px] leading-[17px] opacity-80" numberOfLines={1}>{sub}</T>
        </View>
        {hasLink(data) ? (
          <Tap accessibilityRole="button" accessibilityLabel={`You're ${me.name} here. Change who you are`} onPress={() => setSwitching(true)} className="h-11 w-11 items-center justify-center">
            <View className="rounded-full"><Avatar name={me.name} size={34} you /></View>
          </Tap>
        ) : data.ended || (data.private && !isAdmin) ? <View className="w-11" /> : ( // only the admin adds people
          <Tap accessibilityRole="button" accessibilityLabel="Add people" onPress={() => setSheet("people")} className="h-11 w-11 items-center justify-center">
            <Icon.UserPlus color={colors.text} size={22} />
          </Tap>
        )}
      </Torn></View>

      {!data.ended && (
        <View className="border-t border-line bg-bg px-6 pt-3" style={{ paddingBottom: insets.bottom + 14 }}>
          <Btn variant="ink" title="Add expense" icon={<Icon.Plus color={colors["ink-text"]} size={20} />}
            onPress={() => { setEditing(null); setFormKey((k) => k + 1); setSheet("form"); }} />
        </View>
      )}

      <ExpenseForm key={formKey} c={c} open={sheet === "form"} editing={editing} onClose={() => setSheet(null)} />
      <ExpenseDetail c={c} e={detail} onClose={() => setDetail(null)} onEdit={startEdit} />
      <AddPeople c={c} open={sheet === "people"} onClose={closeSheet} />
      <BalancesSheet c={c} open={sheet === "balances"} onClose={closeSheet} />
      <ShareSheet c={c} open={sheet === "share"} onClose={() => setSheet(null)} onImage={() => afterClose(() => setSheet("summary"))} top={<CodeCard c={c} />} />
      <SettleSheet c={c} open={sheet === "settle"} onClose={closeSheet} />
      <SummarySheet data={data} slug={slug} me={identity.me} open={sheet === "summary"} onClose={() => setSheet(null)} />
      <Toast msg={toast} onDone={hideToast} />
      {!cached && <Opening up />}
    </View>
  );
}
