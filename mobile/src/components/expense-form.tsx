// Add or edit an expense, on one screen: what for, how much on a keypad that does sums, and who's in.
// The number pad shows whenever the phone's own keyboard isn't up for the name, and its tick saves.
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Modal, ScrollView, TextInput, View, type TextInputInstance } from "react-native";
import { KeyboardAvoidingView, KeyboardEvents } from "react-native-keyboard-controller";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Ctx, Editing } from "@/components/sheets";
import { Avatar, CAT_LOOK, Disc, Err, HOLE, Icon, Seg, T, Tap, tintOf, Torn } from "@/components/ui";
import { CATS, money, plainAmount, rupees, type ApiError, type Category } from "@/lib/api";
import { keepWaiting, newId } from "@/lib/offline";
import { guessCat, isSum, pressKey, sumPaise } from "@/lib/sum";
import { EDGE, FONTS, TINT, useTheme } from "@/lib/theme";
import { splitShares } from "@/lib/waiting";

const SPLITS = [["equal", "Equally"], ["shares", "Shares"], ["exact", "Exact"]] as const;
const OP = "#31504b"; // the keys that aren't letters or numbers
const KEYS = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], [".", "0", "00"]];
const SAY: Record<string, string> = { "÷": "Divide", "×": "Times", "−": "Minus", "+": "Plus", ".": "Point", "00": "Double zero" };
const plain = (p: number) => plainAmount(p).replace(/\.00$/, "");

// One key. It types as the finger lands: a press only counts one finger at a time, so quick typing with two thumbs would
// lose digits. onPress is left for screen readers and a mouse, which don't touch.
function Key({ face, say, onKey, onHold, tone = "#22332f" }: {
  face: ReactNode; say: string; onKey: () => void; onHold?: () => void; tone?: string;
}) {
  const touched = useRef(false);
  return (
    <Tap accessibilityRole="button" accessibilityLabel={say} onLongPress={onHold}
      onTouchStart={() => { touched.current = true; onKey(); }} onTouchCancel={() => { touched.current = false; }}
      onPress={() => { if (!touched.current) onKey(); touched.current = false; }}
      className="items-center justify-center rounded-xl" style={{ flex: 1, height: 45, backgroundColor: tone }}>
      {typeof face === "string" ? <T className="text-[21px] font-semibold">{face}</T> : face}
    </Tap>
  );
}

// Where the next key goes
const Caret = ({ color }: { color: string }) => (
  <Animated.View style={{ width: 2, height: 22, borderRadius: 1, backgroundColor: color, animationName: { from: { opacity: 1 }, to: { opacity: 0 } }, animationDuration: "550ms", animationIterationCount: "infinite", animationDirection: "alternate" }} />
);

export function ExpenseForm({ c, open, editing, onClose }: { c: Ctx; open: boolean; editing: Editing; onClose: () => void }) {
  const { data, identity } = c;
  const { colors, vars } = useTheme();
  const insets = useSafeAreaInsets();
  // Mounted fresh each time it opens (keyed by the screen): everyone in for a new expense, the saved split for an edit.
  const e = editing?.expense;
  const ids = data.members.map((m) => m.id);
  const saved = e ? Object.values(e.shares) : [];
  const byShares = Object.keys(e?.weights ?? {}).length > 0;
  const [expr, setExpr] = useState(e ? plain(e.amount_paise) : "");
  const [desc, setDesc] = useState(e?.description ?? "");
  const [split, setSplit] = useState<"equal" | "shares" | "exact">(byShares ? "shares" : e && Math.max(...saved) - Math.min(...saved) > 1 ? "exact" : "equal");
  const [picked, setPicked] = useState<number[]>(e ? Object.keys(e.shares).map(Number) : ids);
  const [exact, setExact] = useState<Record<number, string>>(e ? Object.fromEntries(Object.entries(e.shares).map(([id, s]) => [id, plain(s)])) : {});
  const [weights, setWeights] = useState<Record<number, number>>( // shares each: everyone 1 to start, or as saved
    Object.fromEntries(ids.map((id) => [id, byShares ? e!.weights![id] ?? 0 : !e || id in e.shares ? 1 : 0])));
  const [cat, setCat] = useState<Category | null>(e?.category ?? null); // null: guessed from what you type
  const [payer, setPayer] = useState(editing?.paidBy ?? identity.me!);
  const [picking, setPicking] = useState<"cat" | "payer" | null>(null); // the row of choices open under the name
  const [at, setAt] = useState<"name" | "amount" | number>("amount"); // where the keys type: a number is that person's exact amount
  const name = useRef<TextInputInstance>(null);
  useEffect(() => { // Android's back button hides the keyboard but leaves the name focused, and the pad would stay away
    const sub = KeyboardEvents.addListener("keyboardDidHide", () => name.current?.blur());
    return () => sub.remove();
  }, []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const paise = sumPaise(expr);
  const kind = cat ?? guessCat(desc), [catIcon, catTint] = CAT_LOOK[kind];
  const typed = (id: number) => sumPaise(exact[id] ?? "");
  const gets: Record<number, number> = split === "exact" ? Object.fromEntries(ids.map((id) => [id, typed(id)]))
    : splitShares(paise, ids, split === "shares" ? weights : Object.fromEntries(picked.map((id) => [id, 1])));
  const inIt = (id: number) => (split === "exact" ? !!gets[id] : split === "shares" ? !!weights[id] : picked.includes(id));
  const count = ids.filter(inIt).length;
  const rest = paise - Object.values(gets).reduce((a, b) => a + b, 0);

  const save = async () => {
    setError("");
    if (!paise) return setError("Enter an amount.");
    const body: any = {
      // Left empty: "Expense #N" (counting deleted ones, so numbers don't repeat), or the old name when editing.
      description: desc.trim() || (editing ? editing.description : `Expense #${data.expenses.filter((x) => x.kind === "expense").length + 1}`),
      amount_paise: paise,
      paid_by: payer,
      split,
      ...(data.trip && { category: kind }),
    };
    if (split === "exact") {
      if (rest) return setError(`Exact amounts add up to ${rupees(paise - rest)}, not ${rupees(paise)}.`);
      body.shares = Object.fromEntries(ids.filter((id) => gets[id]).map((id) => [id, gets[id]]));
    } else {
      if (!count) return setError("Pick at least one person.");
      if (split === "equal") body.participants = picked;
      else body.weights = weights;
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

  const note = !paise ? "" : split === "exact" ? (rest > 0 ? `${money(rest)} left to give out.` : rest < 0 ? `${money(-rest)} too much.` : "It all adds up.")
    : !count ? "Pick at least one person." : split === "shares" ? "2 for a couple, or one for each night someone stayed."
    : count === ids.length ? "Split between everyone." : `Split between ${count} ${count === 1 ? "person" : "people"}.`;
  const wrong = !!paise && (split === "exact" ? !!rest : !count);
  const sum = typeof at === "number" ? exact[at] ?? "" : expr;
  const num = (change: (x: string) => string) => {
    setError("");
    if (typeof at === "number") setExact((x) => ({ ...x, [at]: change(x[at] ?? "") }));
    else setExpr(change);
  };
  const key = (k: string) => <Key key={k} face={k} say={SAY[k] ?? k} tone={isSum(k) ? OP : undefined} onKey={() => num((x) => pressKey(x, k))} />;
  const step = (id: number, by: number, icon: ReactNode, say: string) => (
    <Tap accessibilityRole="button" accessibilityLabel={say} className="h-11 w-11 items-center justify-center"
      onPress={() => setWeights((w) => ({ ...w, [id]: Math.min(100, Math.max(0, (w[id] ?? 0) + by)) }))}>{icon}</Tap>
  );
  const choice = (key: string | number, on: boolean, badge: ReactNode, name: string, pick: () => void) => (
    <Tap key={key} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { pick(); setPicking(null); }}
      className={`h-11 flex-row items-center gap-2 rounded-full pl-1.5 pr-4 ${on ? "bg-ink" : "bg-surface-2"}`}>
      {badge}<T className={`text-[15px] font-semibold ${on ? "text-ink-text" : ""}`}>{name}</T>
    </Tap>
  );

  return (
    <Modal visible={open} animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={[vars, { flex: 1, backgroundColor: colors.bg }]}>
        {/* a touch anywhere but the name puts the keyboard away, and still does what it touched */}
        <View style={{ flex: 1 }} onTouchStart={() => name.current?.blur()}>
        <StatusBar style="light" />
        <Torn over color={TINT.lime} className="px-6 pb-2.5" style={{ paddingTop: insets.top }}>
          <View className="h-12 flex-row items-center justify-between">
            <Tap accessibilityRole="button" onPress={onClose} className="h-11 min-w-[60px] justify-center"><T className="text-base font-semibold">Cancel</T></Tap>
            <T accessibilityRole="header" className="text-[17px] font-bold">{editing ? "Edit expense" : "Add expense"}</T>
            <Tap accessibilityRole="button" onPress={save} disabled={busy} className="h-11 min-w-[60px] items-end justify-center"><T className="text-base font-bold">Save</T></Tap>
          </View>
          <View className="h-[52px] flex-row items-center gap-2.5 rounded-2xl pl-2 pr-1.5" style={{ backgroundColor: "rgba(0,0,0,0.32)" }}>
            <Tap accessibilityRole="button" accessibilityLabel={`Category: ${kind}`} disabled={!data.trip} onPress={() => setPicking(picking === "cat" ? null : "cat")} hitSlop={6}><Disc icon={catIcon} tint={catTint} size={36} /></Tap>
            <View className="h-full min-w-0 flex-1" onTouchStart={(ev) => ev.stopPropagation()}>
              <TextInput ref={name} value={desc} onChangeText={(v) => { setDesc(v); setError(""); }} onFocus={() => setAt("name")} onBlur={() => setAt((a) => (a === "name" ? "amount" : a))}
                maxLength={100} placeholder="What was it for?" accessibilityLabel="What was it for?" placeholderTextColor={colors.dim} returnKeyType="next"
                className="h-full text-base text-text" style={{ fontFamily: FONTS.semibold, paddingVertical: 0 }} />
            </View>
            <Tap accessibilityRole="button" accessibilityLabel={`${c.label(payer)} paid. Change who paid`} accessibilityState={{ expanded: picking === "payer" }}
              onPress={() => setPicking(picking === "payer" ? null : "payer")} className="h-10 max-w-[45%] flex-row items-center gap-1 rounded-xl pl-3 pr-2" style={HOLE}>
              <T className="shrink text-[15px] font-semibold text-accent" numberOfLines={1}>{c.label(payer)} paid</T>
              <Icon.Down color={colors.accent} size={16} />
            </Tap>
          </View>
        </Torn>
        {picking && (
          <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerClassName="gap-2 px-6 pb-1.5 pt-[18px]">
            {picking === "cat"
              ? CATS.map(([k, name]) => choice(k, kind === k, <Disc icon={CAT_LOOK[k][0]} tint={CAT_LOOK[k][1]} size={32} />, name, () => setCat(k)))
              : data.members.map((m) => choice(m.id, payer === m.id, <Avatar name={m.name} size={32} you={m.id === identity.me && payer !== m.id} />, c.label(m.id), () => setPayer(m.id)))}
          </ScrollView>
        )}
        <ScrollView className="flex-1" contentContainerClassName="pb-3 pt-2" keyboardShouldPersistTaps="always">
        <View className="px-6">
          <Tap accessibilityRole="button" accessibilityLabel={`Amount ${money(paise)}. Change it`} onPress={() => setAt("amount")} className="pt-2.5">
            <T className={`text-center text-[48px] font-black leading-[58px] ${paise ? "" : "text-dim"}`} style={{ includeFontPadding: false }} numberOfLines={1} adjustsFontSizeToFit>{money(paise)}</T>
          </Tap>
          <T accessibilityLiveRegion="polite" className={`h-5 text-center text-sm ${wrong && !isSum(sum) ? "text-owe" : "text-muted"}`} numberOfLines={1} ellipsizeMode="head">{isSum(sum) ? sum : note}</T>
          {/* the bill, cut the way it's split */}
          <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden className="mb-3 mt-1 h-3.5 flex-row gap-[3px] overflow-hidden rounded-full bg-line">
            {data.members.filter((m) => inIt(m.id)).map((m) => (
              <View key={m.id} style={{ flexGrow: gets[m.id] || (split === "shares" ? weights[m.id] : 1), backgroundColor: m.id === identity.me ? colors.text : tintOf(m.name) }} />
            ))}
          </View>
          <Seg options={SPLITS} value={split} onChange={(k) => { setSplit(k); setAt(k === "exact" && paise ? ids[0] : "amount"); }} />
        </View>
        <View className="pt-1.5">
          {data.members.map((m) => {
            const on = inIt(m.id);
            const amount = <T className={`text-[17px] font-semibold ${on ? "" : "text-muted"}`}>{money(gets[m.id] ?? 0)}</T>;
            const who = <><Avatar name={m.name} size={38} you={m.id === identity.me} /><T className="min-w-0 flex-1 text-[17px] font-semibold" numberOfLines={1}>{c.label(m.id)}</T></>;
            if (split === "equal") {
              return (
                <Tap key={m.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => setPicked(on ? picked.filter((x) => x !== m.id) : [...picked, m.id])}
                  className="h-[54px] flex-row items-center gap-3.5 px-6">
                  {who}{amount}
                  <View className={`h-[26px] w-[26px] items-center justify-center rounded-full border-2 ${on ? "border-ink bg-ink" : "bg-surface"}`} style={on ? undefined : { borderColor: EDGE }}>
                    {on && <Icon.Check color={colors["ink-text"]} size={15} />}
                  </View>
                </Tap>
              );
            }
            return (
              <View key={m.id} className="h-[54px] flex-row items-center gap-3.5 px-6">
                {who}
                {split === "shares" ? (
                  <>
                    {amount}
                    <View className="-mr-2 flex-row items-center">
                      {step(m.id, -1, <Icon.Minus color={colors.accent} size={18} />, `One share less for ${m.name}`)}
                      <T className="w-6 text-center text-[17px] font-bold">{weights[m.id] ?? 0}</T>
                      {step(m.id, 1, <Icon.Plus color={colors.accent} size={18} />, `One share more for ${m.name}`)}
                    </View>
                  </>
                ) : (
                  <Tap accessibilityRole="button" accessibilityLabel={`${m.name}'s amount, ${money(gets[m.id])}. Change it`} accessibilityState={{ selected: at === m.id }} onPress={() => setAt(m.id)}
                    className={`h-11 w-[116px] flex-row items-center rounded-xl border-2 bg-surface-2 px-2.5 ${at === m.id ? "border-ink" : "border-surface-2"}`}>
                    <T className="flex-1 text-base text-muted">₹</T>
                    <T className={`shrink text-[17px] font-semibold ${exact[m.id] ? "" : "text-dim"}`} numberOfLines={1} ellipsizeMode="head">{exact[m.id] || "0"}</T>
                    {at === m.id && <Caret color={colors.accent} />}
                  </Tap>
                )}
              </View>
            );
          })}
        </View>
        </ScrollView>
        {!!error && <View className="px-6 py-2"><Err>{error}</Err></View>}
        {at !== "name" && (
          <View className="gap-1.5 rounded-t-[28px] border border-b-0 border-line px-3.5 pt-3.5" style={{ backgroundColor: colors.surface, paddingBottom: insets.bottom + 12 }}>
            <View className="flex-row gap-1.5">{["÷", "×", "−", "+"].map(key)}</View>
            <View className="flex-row gap-1.5">
              {KEYS[0].map(key)}
              <Key face={<Icon.Del color={colors.text} size={22} />} say="Delete" tone={OP} onKey={() => num((x) => pressKey(x, "del"))} onHold={() => num(() => "")} />
            </View>
            <View className="flex-row gap-1.5">
              <View className="gap-1.5" style={{ flex: 3 }}>{KEYS.slice(1).map((line) => <View key={line[0]} className="flex-row gap-1.5">{line.map(key)}</View>)}</View>
              <Tap accessibilityRole="button" accessibilityLabel={editing ? "Save changes" : "Add expense"} disabled={busy} onPress={save} className="items-center justify-center rounded-xl bg-ink" style={{ flex: 1 }}>
                {busy ? <ActivityIndicator color={colors["ink-text"]} /> : <Icon.Check color={colors["ink-text"]} size={28} />}
              </Tap>
            </View>
          </View>
        )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
