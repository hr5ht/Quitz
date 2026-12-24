// One tab, opened from My tabs or straight from a link (quicktab://g/<slug> or https://quitz.tech/g/<slug>).
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useRef, useState } from "react";
import { AppState, Keyboard, Platform, ScrollView, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurTargetView } from "expo-blur";
import {
  ActivitySheet, AdminSheet, BalancesSheet, ExpenseDetail, ExpenseForm, liveExpenses, PaySheet, payee, payMethod,
  shareCsv, ShareSheet, SummarySheet, type Ctx, type Editing,
} from "@/components/sheets";
import { FADE, GlassBar, usePrintRefresh, Anim, Avatar, Tap, Btn, Dashes, Err, Field, Icon, initials, MenuRow, Receipt, ReceiptLabel, ReceiptRow, Rows, Sheet, T, Tag, Toast, type ToastMsg } from "@/components/ui";
import { Bill, Budget, CodeCard, SettleSheet } from "@/components/cards";
import { Who } from "@/components/who";
import { accountHeaders, claimTab, isSignedIn } from "@/lib/auth";
import { openTab } from "@/lib/offline";
import { api, ApiError, calDay, catName, leftText, lifeOf, loadIdentity, plural, rupees, saveIdentity, tripDates, UPI_HINT, type Expense, type Identity, type Payment, type Tab } from "@/lib/api";
import { useTheme } from "@/lib/theme";

type SheetName = "balances" | "share" | "activity" | "admin" | "form" | "summary" | "recap" | "settle" | null;

export default function TabScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const page = useRef<ComponentRef<typeof View>>(null); // the scrolling page, which the frosted top bar blurs on Android
  const base = `/api/splits/${slug}`;
  const [data, setData] = useState<Tab | null>(null);
  const [identity, setIdentityState] = useState<Identity | null>(null);
  const [loadError, setLoadError] = useState("");
  const [picker, setPicker] = useState(false); // "Who are you?" opened from your name chip
  const [sheet, setSheet] = useState<SheetName>(null);
  const [detail, setDetail] = useState<Expense | null>(null);
  const [paying, setPaying] = useState<Payment | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [toast, setToast] = useState<ToastMsg>(null);
  const [formKey, setFormKey] = useState(0); // new key per opening: the form starts fresh
  const [typing, setTyping] = useState(false); // keyboard up: the Add expense button steps aside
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
  const refresh = usePrintRefresh(load, insets.top + 51);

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

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setTyping(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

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
          <T className="text-[44px] font-bold leading-[48px]">{loadError.startsWith("Tabs are") ? "Tab not found" : "This tab didn't load"}</T>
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

  if (!known || picker) {
    return <Who slug={slug} data={data} identity={identity} known={known} setIdentity={setIdentity} reload={load} onClose={() => setPicker(false)} />;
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
        setIdentity({ me: idRef.current.me, adminToken: null, token: idRef.current.token });
        throw new Error("Admin session ended. Tap your name at the top and enter the password again.");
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

  return (
    <SafeAreaView edges={[]} className="flex-1 bg-bg">
      {/* The page scrolls under a frosted top bar that runs up behind the status bar (BlurTargetView is what Android blurs). */}
      <BlurTargetView ref={page} style={{ flex: 1 }}>
      {/* A focused field (your UPI ID) scrolls into view above the keyboard: iOS through the scroll insets, Android by shrinking the page. */}
      <KeyboardAvoidingView behavior={Platform.OS === "android" ? "height" : undefined} className="flex-1">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerClassName="gap-5 px-5"
        contentContainerStyle={{ paddingTop: insets.top + 60, paddingBottom: insets.bottom + 110 }}
        refreshControl={refresh.control}
      >
        <Anim entering={FADE} className="gap-3 pt-3">
          <T className="text-[44px] font-bold leading-[46px]" style={{ letterSpacing: -1.6 }}>{data.name}</T>
          <View className="flex-row items-center gap-2">
            <View className={`h-1.5 w-1.5 rounded-full ${data.ended ? "bg-dim" : "bg-owed"}`} />
            <T className="flex-1 text-sm text-muted" numberOfLines={2}>
              {data.group ? `Group · ${people}` : data.ended ? `${trip}Closed · ${people}` : `${trip}Open until ${when(data.expires_at)} · ${leftText(hours)} · ${people}`}
            </T>
          </View>
          {data.name.endsWith("(demo)") && (
            // the site's demo note: a dashed green box, full width
            <View className="rounded-xl border border-dashed p-3.5" style={{ borderColor: "rgba(76,178,130,0.5)" }}>
              <T className="text-sm leading-5 text-muted"><T className="text-sm font-semibold text-accent">Demo tab.</T> Sample data: add, edit or delete expenses, settle up, share it. It stays open 48 hours, turns read-only for a day, and is deleted after 72 hours.</T>
            </View>
          )}
        </Anim>

        {!!unsent && (
          <View accessibilityLiveRegion="polite" className="rounded-xl border border-dashed p-3.5" style={{ borderColor: `${colors.accent}99` }}>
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

        <Anim entering={FADE}><Bill c={c} onSettleUp={() => setSheet("settle")} /></Anim>

        <Rows>
          <MenuRow icon={Icon.Chart} title="Balances" sub="Who owes whom" onPress={() => setSheet("balances")} />
          <MenuRow icon={Icon.History} title="Activity" sub={`Every change in this ${data.group ? "group" : "tab"}${data.activity.length ? ` · ${data.activity.length}` : ""}`} onPress={() => setSheet("activity")} />
        </Rows>

        {/* a trip's budget: yours alone, just above your UPI ID as on the website */}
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

        {/* keyed by person: another person's form starts empty */}
        {!data.ended && <UpiBox key={`upi-${me.id}`} c={c} />}

        <Anim entering={FADE} className="mt-2 gap-3">
          <View className="flex-row items-baseline gap-2.5">
            <T className="text-[34px] font-bold leading-10">Expenses</T>
            {!!shown.length && <T mono className="text-[13px] text-muted">{shown.length}</T>}
          </View>
          {shown.length === 0 ? (
            <View className="items-center gap-2 rounded-2xl border border-dashed border-line-2 px-6 py-8">
              <View className="mb-1 h-12 w-12 items-center justify-center rounded-2xl bg-surface-2"><Icon.Receipt color={colors.accent} size={22} /></View>
              <T className="text-[22px] font-bold">No expenses yet</T>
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
                  ? [e.paid_by === identity.me ? "You paid" : to === identity.me ? "Paid to you" : `Between ${nameOf(e.paid_by)} and ${nameOf(to)}`, to === identity.me ? "text-owed" : "text-muted"]
                  : e.paid_by === identity.me ? [lent ? `You lent ${rupees(lent)}` : "Just you", lent ? "text-owed" : "text-muted"]
                  : [mine ? `You owe ${rupees(mine)}` : "Not in this one", mine ? "text-owe" : "text-muted"];
                return (
                  <View key={e.waiting ? e.client_id : e.id}>
                    {newDay && <T className={`px-3 pb-2 text-[13px] text-muted ${i ? "pt-5" : ""}`}>{day}</T>}
                    <Tap onPress={() => setDetail(e)} className="flex-row items-center gap-3 rounded-2xl px-3 py-3.5">
                      {payment
                        ? <View className="h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: "rgba(95,211,155,0.12)" }}><Icon.Check color={colors.owed} size={18} /></View>
                        : <Avatar name={nameOf(e.paid_by)} />}
                      <View className="flex-1 gap-0.5">
                        <T className="text-[15px] font-medium" numberOfLines={1}>{payment ? `${label(e.paid_by)} paid ${label(to)}` : e.description}</T>
                        <T className="text-[13px] text-muted" numberOfLines={1}>
                          {e.waiting ? (e.error ? "Couldn't be added" : "Waiting to send") : payment ? `Settled up · ${payMethod(e)}` : `${data.trip ? `${catName(e.category)} · ` : ""}${label(e.paid_by)} paid${ways > 1 ? ` · split ${ways} ways` : ""}`}
                        </T>
                      </View>
                      <View className="items-end gap-0.5">
                        <T className="text-[20px] font-bold" style={{ fontVariant: ["tabular-nums"] }}>{rupees(e.amount_paise)}</T>
                        <T className={`text-xs ${tone}`}>{note}</T>
                      </View>
                    </Tap>
                  </View>
                );
              })}
            </View>
          )}
        </Anim>
        <T className="text-center text-xs text-dim">{plural(live.length, "expense")} · updates every few seconds</T>
      </ScrollView>
      </KeyboardAvoidingView>
      </BlurTargetView>

      {refresh.slipEl}

      <GlassBar target={page}>
        <Tap accessibilityRole="button" accessibilityLabel="Back to my tabs" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
          className="h-11 w-11 items-center justify-center rounded-xl border border-line-2 bg-surface-2">
          <Icon.Back color={colors.text} size={18} />
        </Tap>
        <View className="flex-1 flex-row items-center justify-end gap-2 pl-2">
          <Tap accessibilityRole="button" accessibilityLabel="Share" onPress={() => setSheet("share")}
            className="h-11 w-11 items-center justify-center rounded-xl border border-line-2 bg-surface-2">
            <Icon.Share color={colors.text} size={18} />
          </Tap>
          {/* The admin's controls, right where the admin's name is; in a group, everyone's (adding people). */}
          {(isAdmin || data.group) && !data.ended && (
            <Tap accessibilityRole="button" accessibilityLabel={data.group ? "Group" : "Admin"} onPress={() => setSheet("admin")}
              className="h-11 w-11 items-center justify-center rounded-xl border border-line-2 bg-surface-2">
              <Icon.Shield color={colors.accent} size={18} />
            </Tap>
          )}
          {/* Your name: the avatar sits in the pill's round end, 4px in all round, like the site's .you-chip. */}
          <Tap accessibilityRole="button" accessibilityLabel={`You're ${me.name}. Switch person`} onPress={() => !data.group && setPicker(true)}
            className="h-11 shrink flex-row items-center gap-2.5 rounded-xl border border-line-2 bg-surface-2 p-1 pr-3.5">
            {/* the site's .you-chip: a square green-tinted avatar, then "Name · admin" on one line */}
            <View className="h-9 w-9 items-center justify-center rounded-lg" style={{ backgroundColor: "rgba(76,178,130,0.14)" }}>
              <T className="text-[13px] text-accent">{initials(me.name).slice(0, 1)}{me.name.trim()[1]?.toLowerCase() ?? ""}</T>
            </View>
            <T className="shrink text-sm font-medium" numberOfLines={1}>{me.name}{isAdmin ? <T className="text-sm text-muted"> · admin</T> : null}</T>
            <Icon.Down color={colors.muted} size={14} />
          </Tap>
        </View>
      </GlassBar>


      {!data.ended && !typing && (
        // the site's Add expense: a wide green key with an edge it presses into
        <View pointerEvents="box-none" style={{ position: "absolute", right: 20, bottom: insets.bottom + 16 }}>
          <Btn variant="ink" title="Add expense" className="h-14 px-6" icon={<Icon.Plus color={colors["ink-text"]} size={18} />}
            onPress={() => { setEditing(null); setFormKey((k) => k + 1); setSheet("form"); }} />
        </View>
      )}

      <ExpenseForm key={formKey} c={c} open={sheet === "form"} editing={editing} onClose={() => setSheet(null)} />
      <ExpenseDetail c={c} e={detail} onClose={() => setDetail(null)} onEdit={startEdit} />
      <PaySheet c={c} p={paying} onClose={() => setPaying(null)} />
      <BalancesSheet c={c} open={sheet === "balances"} onClose={() => setSheet(null)} />
      <ActivitySheet c={c} open={sheet === "activity"} onClose={() => setSheet(null)} />
      <AdminSheet c={c} open={sheet === "admin"} onClose={() => setSheet(null)} />
      <ShareSheet c={c} open={sheet === "share"} onClose={() => setSheet(null)} onImage={() => setTimeout(() => setSheet("summary"), 350)} top={<CodeCard c={c} />} />
      <SettleSheet c={c} open={sheet === "settle"} onClose={closeSheet} onPay={(p) => { setSheet(null); setTimeout(() => setPaying(p), 350); }} />
      <SummarySheet data={data} slug={slug} me={identity.me} open={sheet === "summary"} onClose={() => setSheet(null)} />
      <SummarySheet recap data={data} slug={slug} me={identity.me} open={sheet === "recap"} onClose={closeSheet} />
      <Toast msg={toast} onDone={() => setToast(null)} />
    </SafeAreaView>
  );
}

// Saved: one line with Edit. Not saved yet, or editing: the form.
function UpiBox({ c }: { c: Ctx }) {
  const { colors } = useTheme();
  const me = c.member(c.identity.me!)!;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const has = !!me.upi_id;
  const edit = () => { setValue(me.upi_id ?? ""); setError(""); setOpen(true); };
  const save = async () => {
    setError("");
    setBusy(true);
    try {
      await c.call("PUT", `/members/${me.id}/upi`, { upi_id: value.trim() });
      setOpen(false);
      await c.load();
      c.toast({ text: "UPI ID saved" });
    } catch (err) {
      setError((err as ApiError).status === 422 ? UPI_HINT : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {/* the budget bar's shape: saved, a quiet bar with Edit; not yet, dashed with Add */}
      <Tap accessibilityRole="button" accessibilityLabel={has ? "Change your UPI ID" : "Add your UPI ID"} onPress={edit}
        className={`h-14 flex-row items-center gap-2.5 rounded-xl pl-4 pr-1.5 ${has ? "border border-line-2 bg-surface" : "border-[1.5px] border-dashed"}`}
        style={has ? undefined : { borderColor: `${colors.accent}99` }}>
        <Icon.Cash color={colors.accent} size={18} />
        {has ? (
          <>
            <T className="text-[13px] text-muted">UPI</T>
            <T mono className="flex-1 text-[13px]" numberOfLines={1}>{me.upi_id}</T>
          </>
        ) : <T className="flex-1 text-[14px] font-medium text-accent" numberOfLines={1}>Add your UPI ID to get paid</T>}
        <View className={`h-10 justify-center rounded-lg px-3.5 ${has ? "border border-line-2 bg-surface-2" : "bg-ink"}`}>
          <T className={`text-sm font-semibold ${has ? "" : "text-ink-text"}`}>{has ? "Edit" : "Add"}</T>
        </View>
      </Tap>
      <Sheet open={open} onClose={() => setOpen(false)} kicker="So people can pay you" title={has ? "Change UPI ID" : "Your UPI ID"}
        footer={<>
          <Btn className="flex-1" title="Cancel" onPress={() => setOpen(false)} />
          <Btn variant="ink" className="flex-1" title="Save" busy={busy} disabled={!value.trim()} onPress={save} />
        </>}>
        <Receipt pad="px-5 py-2">
          <ReceiptLabel right={me.name}>UPI ID</ReceiptLabel>
          <ReceiptRow no={<Icon.Cash color={colors["paper-2"]} size={16} />} last>
            <Field value={value} onChangeText={setValue} placeholder="name@bank" autoCapitalize="none" autoCorrect={false} autoFocus
              maxLength={100} onSubmitEditing={save} className="h-12 border-0 text-paper-ink" />
          </ReceiptRow>
          <Dashes /><T mono className="pb-1 pt-2.5 text-[11px] leading-4 text-paper-2">Whoever owes you taps Pay and their UPI app opens with your ID and the amount filled in.</T>
        </Receipt>
        <Err>{error}</Err>
      </Sheet>
    </>
  );
}
