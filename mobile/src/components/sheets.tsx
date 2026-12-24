// The pop-ups and full pages inside a tab: one expense, paying, sharing, and the summary image.
import * as Clipboard from "expo-clipboard";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ActivityIndicator, Linking, Platform, Share, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { captureRef } from "react-native-view-shot";
import { Btn, Dashes, Err, Icon, Label, Logo, MenuRow, Receipt, Rows, Sheet, T, type ToastMsg } from "@/components/ui";
import {
  BASE, calDay, CATS, catName, plainAmount, plural, money, tabUrl, tripDates,
  type Expense, type Identity, type Member, type Payment, type Tab,
} from "@/lib/api";
import { dropWaiting, markWaiting } from "@/lib/offline";
import { useTheme } from "@/lib/theme";

// What every sheet needs from the tab screen.
export type Ctx = {
  slug: string; data: Tab; identity: Identity; isAdmin: boolean;
  member: (id: number) => Member | undefined; nameOf: (id: number) => string; label: (id: number) => string;
  call: <R = any>(method: string, sub: string, body?: unknown) => Promise<R>; // sub: "/expenses" etc. under the tab
  adminApi: <R = any>(method: string, sub: string, body?: unknown) => Promise<R>;
  load: () => Promise<Tab | undefined>; latest: () => Tab; act: (fn: () => Promise<unknown>) => Promise<void>;
  toast: (t: ToastMsg) => void;
};

export const liveExpenses = (t: Tab) => t.expenses.filter((e) => !e.deleted && e.kind === "expense");
export const payMethod = (e: Expense) => e.description.split(" · ").pop(); // payments are stored as "A paid B · Cash"
export const payee = (e: Expense) => Number(Object.keys(e.shares)[0]);
const when = (t: number) => new Date(t * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// Undo the latest change to one expense, looked up after the reload that recorded it.
const undoFor = (c: Ctx, expenseId: number) => () => c.act(() => {
  const a = c.latest().activity.find((x) => x.expense_id === expenseId);
  return a ? c.call("POST", `/activity/${a.id}/undo`) : Promise.resolve();
});

// ---------- add / edit expense ----------

export type Editing = { id: number; version: number; paidBy: number; description: string; expense: Expense } | null;

// ---------- one expense ----------

export function ExpenseDetail({ c, e: next, onClose, onEdit }: { c: Ctx; e: Expense | null; onClose: () => void; onEdit: (e: Expense) => void }) {
  // Keeps showing the last expense while the sheet slides away.
  const [last, setLast] = useState(next);
  if (next && next !== last) setLast(next);
  const e = next ?? last;
  if (!e) return null;
  const payment = e.kind === "payment";
  // Still only on this phone: it can be taken off the list, or sent again if the server refused it.
  const unsent = (fn: () => Promise<unknown>) => () => { onClose(); fn().then(c.load); };
  const del = async () => {
    onClose();
    await c.act(() => c.call("DELETE", `/expenses/${e.id}`));
    c.toast({ text: `Deleted ${payment ? "payment" : e.description}`, action: "Undo", onAction: undoFor(c, e.id) });
  };
  return (
    <Sheet open={!!next} onClose={onClose} kicker={payment ? "Payment" : "Expense"} title={payment ? "Settle-up" : e.description}
      footer={e.waiting ? <>
        <Btn variant="danger" className="flex-1" title="Remove" onPress={unsent(() => dropWaiting(c.slug, e.client_id!))} />
        <Btn variant="ink" className="flex-1" title="Try again" onPress={unsent(() => markWaiting(c.slug, e.client_id!))} />
      </> : c.data.ended ? undefined : <>
        <Btn variant="danger" className="flex-1" title="Delete" onPress={del} />
        {!payment && <Btn variant="ink" className="flex-1" title="Edit" onPress={() => { onClose(); onEdit(e); }} />}
      </>}>
      {e.waiting && (
        <T className={`text-sm leading-5 ${e.error ? "text-owe" : "text-muted"}`}>
          {e.error ? `Couldn't be added: ${e.error}` : "Waiting to send. It's only on this phone until you have signal."}
        </T>
      )}
      <T className="text-[44px] font-black leading-[54px]" style={{ includeFontPadding: false }}>{money(e.amount_paise)}</T>
      {payment ? (
        <T className="text-sm text-muted">{c.label(e.paid_by)} paid {c.label(payee(e))} · {payMethod(e)} · {when(e.created_at)}</T>
      ) : (
        <>
          <T className="text-sm text-muted">{c.data.trip ? `${catName(e.category)} · ` : ""}Paid by {c.label(e.paid_by)} · {when(e.created_at)}</T>
          <Label>Split between</Label>
          <Rows>
            {Object.entries(e.shares).map(([id, s]) => (
              <View key={id} className="flex-row justify-between bg-surface px-4 py-3">
                <T>{c.label(Number(id))}{e.weights?.[id] ? <T className="text-muted"> · {plural(e.weights[id], "share")}</T> : null}</T>
                <T mono>{money(s)}</T>
              </View>
            ))}
          </Rows>
        </>
      )}
    </Sheet>
  );
}

// ---------- settle up one payment: cash or UPI, then record it ----------

// iOS has no "pick a UPI app" chooser like Android, so it gets our own list. Same apps and schemes as the website.
// BHIM is left out: it refuses links that pay a personal UPI ID.
const IOS_APPS: [string, string][] = [["PhonePe", "phonepe://pay"], ["Google Pay", "tez://upi/pay"], ["Paytm", "paytmmp://pay"]];

// Same format as upi_link() in main.py: %20 not +, and @ left as is, for picky UPI apps.
function upiLink(to: Member, paise: number, tabName: string, scheme = "upi://pay") {
  const params = { pa: to.upi_id!, pn: to.name, am: plainAmount(paise), cu: "INR", tn: tabName.slice(0, 50) };
  return `${scheme}?${Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, "@")}`).join("&")}`;
}

export function PaySheet({ c, p: next, onClose }: { c: Ctx; p: Payment | null; onClose: () => void }) {
  // Two pop-ups: "How are you paying?", then Cash or UPI on its own sheet. Picking one slides the first down and the
  // next up (one after the other: iOS can't present two sheets at once); Back does the reverse.
  const [step, setStep] = useState<"Cash" | "UPI">("Cash");
  const [shown, setShown] = useState<"choose" | "method" | null>("choose");
  const [error, setError] = useState("");
  const [last, setLast] = useState(next);
  if (next && next !== last) {
    setLast(next);
    setShown("choose");
    setError("");
  }
  const p = next ?? last;
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!p) return null;
  const to = c.member(p.to)!;

  const swap = (to: "choose" | "method", method?: "Cash" | "UPI") => {
    setShown(null);
    setError("");
    setTimeout(() => {
      if (method) setStep(method);
      setShown(to);
    }, 260);
  };
  const done = async () => {
    setBusy(true);
    try {
      const { id } = await c.call("POST", "/expenses", {
        kind: "payment", paid_by: p.from, amount_paise: p.amount_paise, split: "exact", shares: { [p.to]: p.amount_paise },
        // Real names so the activity log reads right; the list swaps in "You".
        description: `${c.nameOf(p.from)} paid ${c.nameOf(p.to)} · ${step}`,
      });
      onClose();
      await c.load();
      c.toast({ text: `Paid ${c.nameOf(p.to)} ${money(p.amount_paise)}`, action: "Undo", onAction: undoFor(c, id) });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const openApp = (url: string) => Linking.openURL(url).catch(() => setError("That app isn't on this phone. Try another, or pay by hand to the UPI ID."));
  const title = `Pay ${money(p.amount_paise)} to ${to.name}`;

  return (
    <>
      <Sheet full open={!!next && shown === "choose"} onClose={onClose} kicker="Settle up" title={title}>
        <T className="text-sm text-muted">How are you paying?</T>
        <Rows>
          <MenuRow icon={Icon.Cash} title="Cash" sub="Paid in person, mark it here" onPress={() => swap("method", "Cash")} />
          <MenuRow icon={Icon.Phone} title="UPI" sub={to.upi_id ? `Opens your UPI app with ${money(p.amount_paise)} filled in` : "No UPI ID yet"}
            disabled={!to.upi_id} onPress={() => swap("method", "UPI")} />
        </Rows>
        {!to.upi_id && <T className="text-sm text-muted">{to.name} hasn't added a UPI ID yet, so it's cash for now.</T>}
      </Sheet>

      <Sheet full open={!!next && shown === "method"} onClose={onClose} kicker={step} title={title}
        footer={<>
          <Btn className="flex-1" title="Back" onPress={() => swap("choose")} />
          <Btn variant={step === "Cash" ? "ink" : "plain"} className="flex-1" busy={busy} onPress={done} title={step === "Cash" ? "Mark as paid" : "I've paid"} />
        </>}>
        {step === "Cash" ? <>
          <T className="text-lg font-semibold">Did you pay {to.name} {money(p.amount_paise)} in cash?</T>
          <T className="text-sm text-muted">Marking it paid updates balances for everyone.</T>
        </> : <>
          <UpiQr path={`/api/splits/${c.slug}/qr?to=${to.id}&amount=${p.amount_paise}`} />
          {c.data.name.endsWith("(demo)") && <Err>This is a demo, so this UPI ID is made up. Your UPI app may say it's invalid.</Err>}
          <T className="text-center text-sm leading-5 text-muted">Scan from any UPI app, or pay on this phone. The amount is filled in. Then come back and tap I've paid.</T>
          {Platform.OS === "ios" ? (
            <Rows>
              {IOS_APPS.map(([name, scheme]) => (
                <MenuRow key={name} icon={Icon.Phone} title={name} sub={`Pay ${money(p.amount_paise)} to ${to.upi_id}`}
                  onPress={() => openApp(upiLink(to, p.amount_paise, c.data.name, scheme))} />
              ))}
            </Rows>
          ) : (
            <Btn variant="accent" title="Pay now" onPress={() => openApp(upiLink(to, p.amount_paise, c.data.name))} />
          )}
          <View className="gap-1.5">
            <T className="text-sm text-muted">Or pay by hand to this UPI ID</T>
            <View className="h-14 flex-row items-center gap-2 rounded-xl border border-line-2 bg-surface-2 pl-4 pr-1.5">
              <T mono className="flex-1 text-sm" numberOfLines={1}>{to.upi_id}</T>
              <Btn small title={copied ? "Copied" : "Copy"} onPress={async () => { await Clipboard.setStringAsync(to.upi_id!); setCopied(true); setTimeout(() => setCopied(false), 1500); }} />
            </View>
          </View>
        </>}
        <Err>{error}</Err>
      </Sheet>
    </>
  );
}

// The tab's UPI QR from the API (the same one the website shows), dark squares on a white card so it scans in dark mode.
function UpiQr({ path }: { path: string }) {
  const [xml, setXml] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(BASE + path)
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((t) => live && setXml(t))
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [path]);
  if (failed) return null;
  return (
    <View className="items-center">
      <View className="h-[232px] w-[232px] items-center justify-center bg-white p-3">
        {xml ? <SvgXml xml={xml} width={208} height={208} /> : <ActivityIndicator color="#0d0d0c" />}
      </View>
    </View>
  );
}

// ---------- share: link, summary image, CSV ----------

export function ShareSheet({ c, open, onClose, onImage, top }: { c: Ctx; open: boolean; onClose: () => void; onImage: () => void; top?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const link = tabUrl(c.slug);
  return (
    <Sheet open={open} onClose={onClose} kicker="Send or save" title="Share">
      {top}
      <Rows>
        <MenuRow icon={copied ? Icon.Check : Icon.Link} title={copied ? "Copied" : "Copy link"} sub="Anyone with it can join and add expenses"
          onPress={async () => { await Clipboard.setStringAsync(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }} />
        <MenuRow icon={Icon.Share} title="Send link" sub="WhatsApp, Telegram, anything on your phone"
          onPress={() => Share.share({ message: `Add what you paid on quitz, we'll settle up with UPI. ${link}`, url: link }).catch(() => {})} />
        <MenuRow icon={Icon.Image} title="Summary image" sub="Balances and payments as one picture" onPress={() => { onClose(); onImage(); }} />
        <MenuRow icon={Icon.File} title="Export CSV" sub="Every expense and share, for a spreadsheet"
          onPress={() => shareCsv(c.data).catch((e) => c.toast({ text: `Couldn't export: ${e?.message || e}`, error: true }))} />
      </Rows>
    </Sheet>
  );
}


// One row per expense and payment with everyone's share, then the final balances. Same columns as the website's CSV.
export async function shareCsv(data: Tab) {
  const nameOf = (id: number) => data.members.find((m) => m.id === id)?.name ?? "?";
  // Names come from anyone with the link: quote them, and defuse spreadsheet formulas (=, +, -, @).
  const text = (v: unknown) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  const amount = (p: number) => (p < 0 ? "-" : "") + plainAmount(Math.abs(p));
  const cat = (e: Expense) => (data.trip ? [text(e.kind === "expense" ? catName(e.category) : "")] : []); // trips get a Category column
  const rows: string[][] = [["Date", "Type", ...(data.trip ? ["Category"] : []), "Description", "Paid by", "Amount (₹)", ...data.members.map((m) => m.name)].map(text)];
  for (const e of data.expenses.filter((x) => !x.deleted).reverse()) {
    rows.push([text(new Date(e.created_at * 1000).toLocaleString("en-IN")), text(e.kind), ...cat(e), text(e.description), text(nameOf(e.paid_by)),
      amount(e.amount_paise), ...data.members.map((m) => (e.shares[m.id] ? amount(e.shares[m.id]) : ""))]);
  }
  rows.push([], [text("Balance (+ gets back, - owes)"), "", "", "", "", ...cat({ kind: "payment" } as Expense), ...data.members.map((m) => amount(data.balances[m.id] || 0))]);
  const file = new File(Paths.cache, "quitz.csv");
  if (file.exists) file.delete();
  file.create();
  file.write("﻿" + rows.map((r) => r.join(",")).join("\r\n")); // BOM so Excel reads ₹ as UTF-8
  await Sharing.shareAsync(file.uri, { mimeType: "text/csv", dialogTitle: "quitz expenses", UTI: "public.comma-separated-values-text" });
}

// Where a trip's money went: by category (biggest first), by day (oldest first) and the biggest expense, as on the website.
// Expenses carry the time they were added, not a date of their own, so that is the day they count under.
function recapOf(data: Tab) {
  const all = liveExpenses(data).reverse(), sum = (list: Expense[]) => list.reduce((t, e) => t + e.amount_paise, 0);
  const cats = CATS.map(([k, name]) => [name, sum(all.filter((e) => (e.category || "other") === k))] as const).filter(([, p]) => p).sort((a, b) => b[1] - a[1]);
  const first = calDay(data.trip!.starts_on), after = calDay(data.trip!.ends_on);
  after.setDate(after.getDate() + 1);
  const days = new Map<string, Expense[]>();
  for (const e of all) {
    const d = new Date(e.created_at * 1000);
    const day = d < first ? "Before the trip" : d >= after ? "After the trip" : d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  return { cats, days: [...days].map(([day, list]) => ({ day, paise: sum(list), list })), count: all.length,
    biggest: all.reduce((a, e) => (e.amount_paise > a.amount_paise ? e : a)) };
}

// The website's summary receipt, drawn as a view and shared as a PNG. Always light, like the website's image.
// The website's saved receipt image (split.js, download-png), rebuilt from the app's receipt pieces and captured to a PNG:
// quitz and its line, No./Created/People, Spent, Settle up, Transfers, a stamp, a barcode from the tab's code, thank you.
// recap: a trip's money by category and day in the middle, instead of who pays whom.
export function SummarySheet({ data, slug, me, open, onClose, recap }: { data: Tab; slug: string; me?: number; open: boolean; onClose: () => void; recap?: boolean }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const { colors: c } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Laid out at the site's fixed 576px width whatever the screen, then shown scaled to fit: the PNG is the same on every phone.
  const [fit, setFit] = useState({ w: 0, h: 0 });
  const nameOf = (id: number) => data.members.find((m) => m.id === id)?.name ?? "?";
  const total = liveExpenses(data).reduce((a, e) => a + e.amount_paise, 0);
  const payments = data.expenses.filter((e) => !e.deleted && e.kind === "payment").reverse();
  const created = data.created_at
    ? new Date(data.created_at * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })
    : "—"; // an older server
  const left = data.settlement;
  const r = recap && data.trip && total ? recapOf(data) : null;
  // The same bars every time for the same tab, from the site's seeded generator: decoration only.
  const bars: number[][] = [];
  let seed = [...slug].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
  for (let x = 0; x < 238;) { const w = 1 + Math.floor(rnd() * 3), gap = 1 + Math.floor(rnd() * 3); bars.push([w, gap]); x += w + gap; }

  const share = async () => {
    setBusy(true);
    try {
      const uri = await captureRef(ref, { format: "png", quality: 1 });
      await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: recap ? "Trip recap" : "quitz summary" });
    } catch (err) {
      setError(`Couldn't make the image: ${(err as Error)?.message || err}`);
    } finally {
      setBusy(false);
    }
  };
  const rule = <View className="my-2.5"><Dashes /></View>;
  const row = (l: string, r: string, lc = c["paper-ink"], rc = lc, size = 14, mine = false) => (
    <View className="flex-row justify-between gap-4 py-[3px]" style={mine ? { marginHorizontal: -10, paddingHorizontal: 10, backgroundColor: "rgba(76,178,130,0.16)" } : undefined}>
      <T mono numberOfLines={1} className="shrink" style={{ fontSize: size, color: lc }}>{l}</T>
      <T mono numberOfLines={1} style={{ fontSize: size, color: rc, flexShrink: 0 }}>{r}</T>
    </View>
  );
  const label = (s: string) => <T mono className="pb-1 pt-2 text-xs text-paper-2">{s}</T>;
  const stamp = left.length ? "SETTLE UP" : "ALL SQUARE", sc = left.length ? c["neg-p"] : c["pos-p"];

  return (
    <Sheet full open={open} onClose={onClose} kicker={recap ? data.name : "PNG"} title={recap ? "Trip recap" : "Summary image"} footer={<Btn variant="accent" className="flex-1" busy={busy} title="Share image" onPress={share} />}>
      {/* the table the paper lies on, captured with it */}
      <View onLayout={(e) => setFit((f) => ({ ...f, w: e.nativeEvent.layout.width }))} style={{ height: fit.w ? fit.h * (fit.w / 576) : undefined, overflow: "hidden" }}>
      <View style={{ width: 576, transformOrigin: "top left", transform: [{ scale: fit.w ? fit.w / 576 : 1 }] }}>
      <View ref={ref} collapsable={false} onLayout={(e) => setFit((f) => ({ ...f, h: e.nativeEvent.layout.height }))} style={{ width: 576, backgroundColor: c.bg, padding: 36 }}>
        <Receipt pad="px-8 pb-3 pt-6">
          <View className="items-center gap-2">
            <Logo size={26} />
            <T mono className="text-xs text-paper-2">{recap ? "Trip recap" : "Split it. Settle it. Call it quits."}</T>
          </View>
          {rule}
          {row("No.", `#${slug}`, c["paper-2"], c["paper-ink"])}
          {data.trip && row("Trip", `${data.name} · ${tripDates(data.trip.starts_on, data.trip.ends_on)}`, c["paper-2"], c["paper-ink"])}
          {row("Created", created, c["paper-2"], c["paper-ink"])}
          {row("People", String(data.members.length), c["paper-2"], c["paper-ink"])}
          {rule}
          {row("Spent", money(total), c["paper-ink"], c["paper-ink"], 17)}
          {rule}
          {r && <>
            {label("WHERE IT WENT")}
            {r.cats.map(([name, p]) => <View key={name}>{row(name, `${money(p)} · ${Math.round((100 * p) / total)}%`)}</View>)}
            {rule}
            {label("DAY BY DAY")}
            {r.days.map(({ day, paise, list }) => (
              <View key={day} className="pb-1.5">
                {row(day, money(paise))}
                {/* more than 60 and it's a CSV */}
                {r.count <= 60 && list.map((e) => <View key={e.id} className="pl-4">{row(`${e.description} · ${nameOf(e.paid_by)}`, money(e.amount_paise), c["paper-2"])}</View>)}
              </View>
            ))}
            {rule}
            {label("BIGGEST EXPENSE")}
            {row(`${r.biggest.description} · ${nameOf(r.biggest.paid_by)} paid`, money(r.biggest.amount_paise))}
          </>}
          {!recap && label(left.length ? "SETTLE UP" : "NOBODY OWES ANYTHING")}
          {!recap && left.map((p, i) => <View key={i}>{row(`${nameOf(p.from)} pays ${nameOf(p.to)}`, money(p.amount_paise), undefined, undefined, 14, p.from === me || p.to === me)}</View>)}
          {!recap && payments.length > 0 && <>
            {rule}
            {label("TRANSFERS")}
            {payments.map((p) => <View key={p.id}>{row(`${nameOf(p.paid_by)} paid ${nameOf(payee(p))}`, `${money(p.amount_paise)} · ${payMethod(p)}`, c["paper-ink"], c["paper-2"])}</View>)}
          </>}
          {/* the stamp: green when everyone's square, red while money is still owed */}
          <View className="items-center py-7">
            <View style={{ transform: [{ rotate: "-9deg" }], borderWidth: 3, borderColor: sc, borderRadius: 7, paddingHorizontal: 16, height: 40, justifyContent: "center" }}>
              <T className="text-[22px] font-bold" style={{ color: sc }}>{stamp}</T>
            </View>
          </View>
          {rule}
          <View className="items-center pt-3">
            <View className="h-[46px] flex-row">{bars.map(([w, gap], i) => <View key={i} style={{ width: w, marginRight: gap, backgroundColor: c["paper-ink"] }} />)}</View>
            <T mono className="mt-2 text-[11px] text-paper-2">* {slug} *</T>
            <T mono className="mt-4 text-center text-[13px] text-paper-ink">Thank you for splitting with quitz</T>
            <T mono className="mt-1 pb-3 text-[11px] text-paper-2">quitz.tech</T>
          </View>
        </Receipt>
      </View>
      </View>
      </View>
      <Err>{error}</Err>
    </Sheet>
  );
}
