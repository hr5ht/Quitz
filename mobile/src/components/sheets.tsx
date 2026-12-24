// Everything that slides up inside a tab: the website's sheets, one for one.
import * as Clipboard from "expo-clipboard";
import { File, Paths } from "expo-file-system";
import { router } from "expo-router";
import * as Sharing from "expo-sharing";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ActivityIndicator, Linking, Platform, Share, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { captureRef } from "react-native-view-shot";
import { PeopleSheet, myFriends, type Friend, type Pick } from "@/components/people";
import { Avatar, Tap, Btn, Dashes, Err, Field, Icon, Label, Logo, MenuRow, Receipt, Rows, Sheet, T, useConfirm, type ToastMsg } from "@/components/ui";
import {
  BASE, calDay, CATS, catName, forgetTab, plainAmount, plural, rupees, tabUrl, toPaise, tripDates, UPI_HINT, type ApiError, type Category,
  type Expense, type Identity, type Member, type Payment, type Tab,
} from "@/lib/api";
import { authed } from "@/lib/auth";
import { dropWaiting, keepWaiting, markWaiting, newId } from "@/lib/offline";
import { splitShares } from "@/lib/waiting";
import { MONO, useTheme } from "@/lib/theme";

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

export function ExpenseForm({ c, open, editing, onClose }: { c: Ctx; open: boolean; editing: Editing; onClose: () => void }) {
  const { data, identity } = c;
  const { colors } = useTheme();
  // Mounted fresh each time it opens (keyed by the screen): everyone ticked for a new expense, the saved split for an edit.
  const e = editing?.expense;
  const amounts = e ? Object.values(e.shares) : [];
  const [amount, setAmount] = useState(e ? plainAmount(e.amount_paise) : "");
  const [desc, setDesc] = useState(e?.description ?? "");
  const byShares = Object.keys(e?.weights ?? {}).length > 0;
  const [split, setSplit] = useState<"equal" | "shares" | "exact">(byShares ? "shares" : e && Math.max(...amounts) - Math.min(...amounts) > 1 ? "exact" : "equal");
  const [picked, setPicked] = useState<number[]>(e ? Object.keys(e.shares).map(Number) : data.members.map((m) => m.id));
  const [exact, setExact] = useState<Record<number, string>>(e ? Object.fromEntries(Object.entries(e.shares).map(([id, s]) => [id, plainAmount(s)])) : {});
  const [weights, setWeights] = useState<Record<number, number>>( // shares each: everyone 1 to start, or as saved
    Object.fromEntries(data.members.map((m) => [m.id, byShares ? e!.weights![m.id] ?? 0 : !e || m.id in e.shares ? 1 : 0])));
  const [cat, setCat] = useState<Category>(e?.category ?? "other"); // trips only
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setError("");
    const paise = toPaise(amount);
    if (!paise) return setError("Enter a valid amount, like 1200 or 99.50.");
    const body: any = {
      // Left empty: "Expense #N" (counting deleted ones, so numbers don't repeat), or the old name when editing.
      description: desc.trim() || (editing ? editing.description : `Expense #${data.expenses.filter((x) => x.kind === "expense").length + 1}`),
      amount_paise: paise,
      paid_by: editing ? editing.paidBy : identity.me, // new expenses are paid by you; editing keeps whoever paid
      split,
      ...(data.trip && { category: cat }),
    };
    if (split === "equal") {
      body.participants = picked;
      if (!picked.length) return setError("Pick at least one person.");
    } else if (split === "shares") {
      body.weights = weights;
      if (!Object.values(weights).some(Boolean)) return setError("Give at least one person a share.");
    } else {
      body.shares = {};
      for (const [id, v] of Object.entries(exact)) {
        if (!v.trim()) continue;
        const p = toPaise(v);
        if (p === null) return setError("Exact amounts must be numbers.");
        body.shares[id] = p;
      }
      const sum = Object.values<number>(body.shares).reduce((a, b) => a + b, 0);
      if (sum !== paise) return setError(`Exact amounts add up to ${rupees(sum)}, not ${rupees(paise)}.`);
    }
    setBusy(true);
    try {
      if (editing) await c.call("PUT", `/expenses/${editing.id}`, { ...body, version: editing.version });
      else {
        // Kept on this phone when there's no signal. Its id makes a second send harmless.
        const item = { ...body, client_id: newId(), added_at: Math.floor(Date.now() / 1000) };
        await c.call("POST", "/expenses", item).catch((err) => {
          if ((err as ApiError).status || data.group) throw err;
          return keepWaiting(c.slug, item);
        });
      }
      onClose();
      const now = await c.load();
      c.toast({ text: editing ? "Changes saved" : now?.offline ? `Kept ${body.description}. It's sent once you have signal` : `Added ${body.description}` });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const paise = toPaise(amount);
  const gets = splitShares(paise || 0, data.members.map((m) => m.id), weights);
  return (
    <Sheet open={open} onClose={onClose} kicker={editing ? "Edit" : "New expense"} title={editing ? "Edit expense" : "Add expense"}
      footer={<Btn variant="accent" className="flex-1" busy={busy} onPress={save}
        title={editing ? "Save changes" : paise ? `Add ${rupees(paise).replace(/\.00$/, "")} expense` : "Add expense"} />}>
      <T className="text-sm text-muted">Paid by {editing ? (editing.paidBy === identity.me ? "you" : c.nameOf(editing.paidBy)) : "you"}</T>
      <View className="gap-1.5">
        <Label>Amount (₹)</Label>
        {/* Same size for both, centred: baseline alignment is unreliable on a TextInput. Android's font padding would push the digits off centre. */}
        <View className="flex-row items-center gap-2 border-b border-accent">
          <T className="text-[40px] font-bold text-muted" style={{ includeFontPadding: false }}>₹</T>
          <Field value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" autoFocus={!editing}
            className="h-14 min-w-0 flex-1 border-0 bg-transparent px-0 text-[40px] font-bold"
            style={{ borderWidth: 0, paddingVertical: 0, includeFontPadding: false, textAlignVertical: "center" }} />
        </View>
      </View>
      <View className="gap-2">
        <Label>What for? <T className="text-[11px] normal-case text-dim">optional</T></Label>
        <Field value={desc} onChangeText={setDesc} maxLength={100} placeholder="Dinner, cab, tickets…" />
      </View>
      {data.trip && (
        <View className="gap-2">
          <Label>Category</Label>
          <View className="flex-row flex-wrap gap-2">
            {CATS.map(([k, name]) => (
              <Tap key={k} accessibilityRole="radio" accessibilityState={{ checked: cat === k }} onPress={() => setCat(k)}
                className={`h-10 justify-center rounded-full border px-4 ${cat === k ? "border-ink bg-ink" : "border-line-2 bg-surface"}`}>
                <T className={`text-sm ${cat === k ? "font-semibold text-ink-text" : "text-muted"}`}>{name}</T>
              </Tap>
            ))}
          </View>
        </View>
      )}
      <View className="gap-2">
        <Label>Split</Label>
        <View className="flex-row gap-1 rounded-xl border border-line-2 bg-surface-2 p-1">
          {(["equal", "shares", "exact"] as const).map((s) => (
            <Tap key={s} accessibilityRole="radio" accessibilityState={{ checked: split === s }} onPress={() => setSplit(s)}
              className={`h-10 flex-1 items-center justify-center rounded-lg ${split === s ? "bg-ink" : ""}`}>
              <T className={`text-sm font-medium ${split === s ? "text-ink-text" : ""}`}>{s === "equal" ? "Equally" : s === "shares" ? "Shares" : "Exact"}</T>
            </Tap>
          ))}
        </View>
        {split === "equal" ? (
          <View className="flex-row flex-wrap gap-2">
            {data.members.map((m) => {
              const on = picked.includes(m.id);
              return (
                <Tap key={m.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  onPress={() => setPicked(on ? picked.filter((x) => x !== m.id) : [...picked, m.id])}
                  className={`h-11 max-w-full justify-center rounded-xl border px-4 ${on ? "border-ink bg-ink" : "border-line-2 bg-surface"}`}>
                  <T className={`text-sm ${on ? "font-semibold text-ink-text" : "text-muted"}`} numberOfLines={1}>{m.name}</T>
                </Tap>
              );
            })}
          </View>
        ) : split === "shares" ? (
          <>
            <T className="text-[13px] leading-5 text-muted">2 for a couple, or one for each night someone stayed. 0 leaves them out.</T>
            <Rows>
              {data.members.map((m) => {
                const key = (by: number, icon: ReactNode, what: string) => (
                  <Tap accessibilityRole="button" accessibilityLabel={`${what} for ${m.name}`} className="h-11 w-11 items-center justify-center rounded-xl border border-line-2 bg-surface-2"
                    onPress={() => setWeights((w) => ({ ...w, [m.id]: Math.min(100, Math.max(0, w[m.id] + by)) }))}>{icon}</Tap>
                );
                return (
                  <View key={m.id} className="flex-row items-center gap-2 bg-surface py-2 pl-4 pr-2">
                    <T className="min-w-0 flex-1 text-[15px]" numberOfLines={1}>{m.name}</T>
                    <T mono className="text-[13px] text-muted">{gets[m.id] ? rupees(gets[m.id]) : ""}</T>
                    {key(-1, <Icon.Minus color={colors.text} size={16} />, "One share less")}
                    <T className="w-7 text-center text-[18px] font-semibold">{weights[m.id]}</T>
                    {key(1, <Icon.Plus color={colors.text} size={16} />, "One share more")}
                  </View>
                );
              })}
            </Rows>
          </>
        ) : (
          <Rows>
            {data.members.map((m) => (
              <View key={m.id} className="flex-row items-center gap-3 bg-surface pl-4">
                <T className="flex-1 text-[15px]" numberOfLines={1}>{m.name}</T>
                <Field value={exact[m.id] ?? ""} onChangeText={(v) => setExact({ ...exact, [m.id]: v })} keyboardType="decimal-pad" placeholder="0"
                  className="w-32 border-0 border-l border-line text-right" style={{ fontFamily: MONO, borderLeftWidth: 1 }} />
              </View>
            ))}
          </Rows>
        )}
      </View>
      <Err>{error}</Err>
    </Sheet>
  );
}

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
      <T className="text-[48px] font-bold leading-[52px]">{rupees(e.amount_paise)}</T>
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
                <T mono>{rupees(s)}</T>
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
      c.toast({ text: `Paid ${c.nameOf(p.to)} ${rupees(p.amount_paise)}`, action: "Undo", onAction: undoFor(c, id) });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const openApp = (url: string) => Linking.openURL(url).catch(() => setError("That app isn't on this phone. Try another, or pay by hand to the UPI ID."));
  const title = `Pay ${rupees(p.amount_paise)} to ${to.name}`;

  return (
    <>
      <Sheet open={!!next && shown === "choose"} onClose={onClose} kicker="Settle up" title={title}>
        <T className="text-sm text-muted">How are you paying?</T>
        <Rows>
          <MenuRow icon={Icon.Cash} title="Cash" sub="Paid in person, mark it here" onPress={() => swap("method", "Cash")} />
          <MenuRow icon={Icon.Phone} title="UPI" sub={to.upi_id ? `Opens your UPI app with ${rupees(p.amount_paise)} filled in` : "No UPI ID yet"}
            disabled={!to.upi_id} onPress={() => swap("method", "UPI")} />
        </Rows>
        {!to.upi_id && <T className="text-sm text-muted">{to.name} hasn't added a UPI ID yet, so it's cash for now.</T>}
      </Sheet>

      <Sheet open={!!next && shown === "method"} onClose={onClose} kicker={step} title={title}
        footer={<>
          <Btn className="flex-1" title="Back" onPress={() => swap("choose")} />
          <Btn variant={step === "Cash" ? "ink" : "plain"} className="flex-1" busy={busy} onPress={done} title={step === "Cash" ? "Mark as paid" : "I've paid"} />
        </>}>
        {step === "Cash" ? <>
          <T className="text-lg font-semibold">Did you pay {to.name} {rupees(p.amount_paise)} in cash?</T>
          <T className="text-sm text-muted">Marking it paid updates balances for everyone.</T>
        </> : <>
          <UpiQr path={`/api/splits/${c.slug}/qr?to=${to.id}&amount=${p.amount_paise}`} />
          {c.data.name.endsWith("(demo)") && <Err>This is a demo, so this UPI ID is made up. Your UPI app may say it's invalid.</Err>}
          <T className="text-center text-sm leading-5 text-muted">Scan from any UPI app, or pay on this phone. The amount is filled in. Then come back and tap I've paid.</T>
          {Platform.OS === "ios" ? (
            <Rows>
              {IOS_APPS.map(([name, scheme]) => (
                <MenuRow key={name} icon={Icon.Phone} title={name} sub={`Pay ${rupees(p.amount_paise)} to ${to.upi_id}`}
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

// ---------- balances ----------

export function BalancesSheet({ c, open, onClose }: { c: Ctx; open: boolean; onClose: () => void }) {
  const { data, identity } = c;
  return (
    <Sheet open={open} onClose={onClose} kicker={`${c.data.members.length} people`} title="Balances">
      <T className="text-sm text-muted">Debts are simplified, so each line is one real payment.</T>
      <Rows>
        {data.members.map((m) => {
          const b = data.balances[m.id] || 0;
          const you = m.id === identity.me;
          const pays = data.settlement.filter((p) => p.from === m.id || p.to === m.id);
          return (
            <View key={m.id} className="gap-1.5 bg-surface px-4 py-3">
              <View className="flex-row justify-between gap-3">
                <T className="flex-1 font-medium">{c.label(m.id)}</T>
                <T mono className={b > 0 ? "text-owed" : b < 0 ? "text-owe" : "text-muted"}>
                  {b > 0 ? `${you ? "get" : "gets"} back ${rupees(b)}` : b < 0 ? `${you ? "owe" : "owes"} ${rupees(-b)}` : "settled"}
                </T>
              </View>
              {pays.map((p, i) => (
                <View key={i} className="flex-row justify-between border-l border-line-2 pl-3">
                  <T className="text-[13px] text-muted">{c.label(p.from)} → {c.label(p.to)}</T>
                  <T mono className="text-[13px] text-muted">{rupees(p.amount_paise)}</T>
                </View>
              ))}
            </View>
          );
        })}
      </Rows>
    </Sheet>
  );
}

// ---------- activity ----------

const ACTIONS: Record<string, string> = {
  created: "Tab opened", added: "Added", edited: "Edited", deleted: "Deleted", restored: "Restored",
  member_added: "Member added:", member_removed: "Member removed:", upi_set: "UPI ID updated for", member_renamed: "Name changed:",
};

export function ActivitySheet({ c, open, onClose }: { c: Ctx; open: boolean; onClose: () => void }) {
  const { data } = c;
  const kindOf = (id: number | null) => data.expenses.find((e) => e.id === id)?.kind;
  // New expenses are already in the expense list, so the log keeps payments and every other change.
  const shown = data.activity.filter((a) => !(a.action === "added" && kindOf(a.expense_id) === "expense"));
  return (
    <Sheet open={open} onClose={onClose} kicker="History" title="Activity">
      {shown.length ? <Rows>
        {shown.map((a) => {
          const d = a.details;
          const what = d.description ? `${d.description} (${rupees(d.amount_paise)})` : d.name || "";
          // Only the latest change to each expense can be undone; the server checks this too.
          const canUndo = !data.ended && !!a.expense_id && data.activity.find((x) => x.expense_id === a.expense_id) === a;
          return (
            <View key={a.id} className="flex-row items-center gap-3 bg-surface px-4 py-3">
              <View className="flex-1 gap-0.5">
                <T className="text-[15px]">{a.action === "added" ? what : `${ACTIONS[a.action] || a.action} ${what}`}</T>
                <T className="text-xs text-muted">{when(a.created_at)}</T>
              </View>
              {canUndo && <Btn small title="Undo" onPress={() => c.act(() => c.call("POST", `/activity/${a.id}/undo`))} />}
            </View>
          );
        })}
      </Rows> : <T className="text-muted">Nothing yet.</T>}
    </Sheet>
  );
}

// ---------- admin ----------

export function AdminSheet({ c, open, onClose }: { c: Ctx; open: boolean; onClose: () => void }) {
  if (c.data.group) return <GroupSheet c={c} open={open} onClose={onClose} />;
  return <TabAdminSheet c={c} open={open} onClose={onClose} />;
}

// A group's people, and adding more from your friends or by email, like the website's group sheet.
function GroupSheet({ c, open, onClose }: { c: Ctx; open: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const { data } = c;
  const [friends, setFriends] = useState<Friend[]>([]);
  const [picking, setPicking] = useState(0);
  const [error, setError] = useState("");
  const add = async (list: Pick[]) => {
    setError("");
    const failed: string[] = [];
    for (const p of list) {
      await authed("POST", `/api/groups/${c.slug}/members`, p.email ? { email: p.email } : { friend_id: p.friend_id })
        .catch((e) => failed.push((e as Error).message));
    }
    await c.load();
    setError(failed.join(" "));
  };
  return (
    <Sheet open={open} onClose={onClose} title="Group"
      overlay={picking ? <PeopleSheet key={picking} open onClose={() => setPicking(0)} friends={friends} taken={data.members.map((m) => m.name)} onDone={add} /> : null}>
      <Rows>
        {data.members.map((m) => (
          <View key={m.id} className="flex-row items-center gap-3 bg-surface px-4 py-3">
            <Avatar name={m.name} />
            <View className="flex-1 gap-0.5">
              <T className="text-[15px] font-medium" numberOfLines={1}>{m.name}</T>
              <T className="text-xs text-muted" numberOfLines={1}>
                {m.id === data.admin_id ? "Owner" : m.invited ? "Invited, waiting for them to say yes" : m.account === false ? "Not in the group any more" : m.upi_id || "No UPI ID"}
              </T>
            </View>
          </View>
        ))}
      </Rows>
      <Btn variant="ink" title="Add people" icon={<Icon.UserPlus color={colors["ink-text"]} size={16} />}
        onPress={() => { myFriends().then(setFriends); setPicking((k) => k + 1); }} />
      <Err>{error}</Err>
    </Sheet>
  );
}

function TabAdminSheet({ c, open, onClose }: { c: Ctx; open: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const { data } = c;
  const [name, setName] = useState("");
  const [upi, setUpi] = useState("");
  const [edit, setEdit] = useState<{ id: number; what: "name" | "upi"; value: string } | null>(null);
  const [error, setError] = useState("");
  const full = data.members.length >= data.capacity;

  const run = async (fn: () => Promise<unknown>, upiError = false) => {
    setError("");
    try {
      await fn();
      await c.load();
      return true;
    } catch (err) {
      setError(upiError && (err as any).status === 422 ? UPI_HINT : (err as Error).message);
      return false;
    }
  };
  const [confirmEl, ask] = useConfirm();
  const remove = async (m: Member) => {
    if (await ask(`Remove ${m.name}?`, "They can join again from the link if they need to.", "Remove")) run(() => c.adminApi("DELETE", `/members/${m.id}`));
  };
  const deleteTab = async () => {
    if (!(await ask("Delete this tab?", "It's deleted for everyone, with all its expenses and payments. This can't be undone.", "Delete tab"))) return;
    try {
      await c.adminApi("DELETE", "");
      await forgetTab(c.slug);
      onClose();
      router.replace("/");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} kicker="Admin only" title="Admin" overlay={confirmEl}>
      <Rows>
        {data.members.map((m) => (
          <View key={m.id} className="gap-2 bg-surface px-4 py-3">
            <View className="flex-row items-center gap-2">
              <Tap accessibilityRole="button" accessibilityLabel={`Change ${m.name}'s name`} className="flex-1" hitSlop={8}
                onPress={() => setEdit({ id: m.id, what: "name", value: m.name })}>
                <View className="flex-row items-center gap-2"><T className="shrink font-medium">{m.name}</T><Icon.Pencil color={colors.muted} size={13} /></View>
                <T mono className="text-xs text-muted">{m.upi_id || "no UPI ID"}</T>
              </Tap>
              <Btn small title="UPI" onPress={() => setEdit({ id: m.id, what: "upi", value: m.upi_id || "" })} />
              {m.id !== data.admin_id && <Btn small title="Remove" onPress={() => remove(m)} />}
            </View>
            {edit?.id === m.id && (
              <View className="flex-row gap-2">
                <Field key={edit.what} className="h-10 flex-1" value={edit.value} onChangeText={(value) => setEdit({ ...edit, value })} maxLength={edit.what === "name" ? 40 : 100}
                  accessibilityLabel={edit.what === "name" ? "New name" : "UPI ID"} placeholder={edit.what === "name" ? "Name" : "name@bank (empty to clear)"}
                  autoCapitalize={edit.what === "name" ? "words" : "none"} autoCorrect={false} autoFocus />
                <Btn small variant="ink" title="Save" disabled={edit.what === "name" && !edit.value.trim()} onPress={async () => {
                  const value = edit.value.trim();
                  if (await run(() => c.adminApi("PUT", `/members/${m.id}/${edit.what}`, edit.what === "name" ? { name: value } : { upi_id: value || null }), edit.what === "upi")) setEdit(null);
                }} />
              </View>
            )}
          </View>
        ))}
      </Rows>
      <Label>Add someone</Label>
      <Field value={name} onChangeText={setName} maxLength={40} placeholder="Name" autoCapitalize="words" />
      <Field value={upi} onChangeText={setUpi} maxLength={100} placeholder="UPI ID (optional)" autoCapitalize="none" autoCorrect={false} />
      <Btn variant="ink" disabled={full || !name.trim()} title={full ? "Full: remove someone first" : "Add person"} onPress={async () => {
        if (await run(() => c.adminApi("POST", "/members", { name: name.trim(), upi_id: upi.trim() || null }), true)) { setName(""); setUpi(""); }
      }} />
      <Err>{error}</Err>
      <View className="mt-2 border-t border-line pt-4">
        <Btn variant="danger" title="Delete this tab now" onPress={deleteTab} />
      </View>
    </Sheet>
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
  const money = (p: number) => rupees(p).replace(/\.00$/, ""); // ₹650, not ₹650.00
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
    <Sheet open={open} onClose={onClose} kicker={recap ? data.name : "PNG"} title={recap ? "Trip recap" : "Summary image"} footer={<Btn variant="accent" className="flex-1" busy={busy} title="Share image" onPress={share} />}>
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
