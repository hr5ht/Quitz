// The tab's newer cards, as on the website: the bill as a soft card that glows in your state's colour, Settle up,
// a trip's personal budget bar, and the join code in Share.
import * as Clipboard from "expo-clipboard";
import { useEffect, useId, useRef, useState } from "react";
import { Linking, Share, StyleSheet, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { liveExpenses, type Ctx } from "@/components/sheets";
import { Avatar, Btn, Dashes, Err, Field, Icon, Receipt, ReceiptLabel, ReceiptRow, Sheet, T, Tap, Toggle, useCountUp } from "@/components/ui";
import { plural, rupees, tabUrl, toPaise, type Payment } from "@/lib/api";
import { useTheme } from "@/lib/theme";

const money = (p: number) => rupees(p).replace(/\.00$/, "");
const alpha = (hex: string, a: number) => hex + Math.round(a * 255).toString(16).padStart(2, "0");

// A soft light from the top-right corner, in one colour
export function Glow({ color, strength = 0.22 }: { color: string; strength?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Defs>
        <RadialGradient id={id} cx="100%" cy="0%" rx="110%" ry="90%" fx="100%" fy="0%">
          <Stop offset="0" stopColor={color} stopOpacity={strength} />
          <Stop offset="0.65" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

const toneOf = (b: number, colors: ReturnType<typeof useTheme>["colors"]) => (b > 0 ? colors.accent : b < 0 ? colors.owe : colors.muted);

// Your balance: a chip saying which way it goes, the amount counting up, Settle up, and what was spent
export function Bill({ c, onSettleUp }: { c: Ctx; onSettleUp: () => void }) {
  const { colors } = useTheme();
  const { data } = c;
  const me = c.member(c.identity.me!)!;
  const b = data.balances[me.id] || 0;
  const tone = toneOf(b, colors);
  const live = liveExpenses(data);
  const total = live.reduce((a, e) => a + e.amount_paise, 0);
  const [whole, paise] = rupees(useCountUp(Math.abs(b), me.id)).split(".");
  return (
    <View className="overflow-hidden rounded-[20px] border bg-surface p-5" style={{ borderColor: alpha(tone, 0.35) }}>
      <Glow color={tone} />
      <View className="flex-row items-center gap-2 self-start rounded-full border py-1.5 pl-2.5 pr-3"
        style={{ backgroundColor: alpha(tone, 0.14), borderColor: alpha(tone, 0.28) }}>
        <View className="h-2 w-2 rounded-full" style={{ backgroundColor: tone }} />
        <T className="text-[13px] font-semibold" style={{ color: tone }}>{b > 0 ? "You get back" : b < 0 ? "You owe" : "You're all settled"}</T>
      </View>
      <T className="mt-2.5 text-[52px] font-bold leading-[58px]">{whole}<T className="text-[26px] font-bold text-muted">.{paise ?? "00"}</T></T>
      {b !== 0 && !data.ended && (
        <Btn variant={b < 0 ? "ink" : "plain"} className="mt-4" title="Settle up" onPress={onSettleUp}
          after={<Icon.Arrow color={b < 0 ? colors["ink-text"] : colors.text} size={16} />} />
      )}
      {b === 0 && (
        <View className="mt-4 flex-row items-center gap-2.5 rounded-xl px-3 py-2.5" style={{ backgroundColor: alpha(colors.accent, 0.1) }}>
          <Icon.Check color={colors.accent} size={16} />
          <T className="flex-1 text-[13px] font-medium text-accent">{live.length ? "Nothing to pay or collect" : "Nothing spent yet. Share the link so others can join"}</T>
        </View>
      )}
      <View className="mt-4 border-t border-line pt-3">
        <T mono className="text-[12px] text-muted">{rupees(total)} spent · {plural(live.length, "expense")}</T>
      </View>
    </View>
  );
}

// WhatsApp with the message written; you pick the chat there, since quitz never asks for phone numbers. No WhatsApp: any app.
function remind(c: Ctx, p: Payment) {
  const what = c.data.name.startsWith("Quick Tab") ? "on our quitz tab" : `for ${c.data.name}`;
  const text = `Hi ${c.nameOf(p.from)}, you owe ${c.nameOf(p.to)} ${money(p.amount_paise)} ${what}. Settle up here: ${tabUrl(c.slug)}`;
  Linking.openURL(`whatsapp://send?text=${encodeURIComponent(text)}`).catch(() => Share.share({ message: text }).catch(() => {}));
}

// Settle up: your total, then a tile per person, with Pay on the ones you owe and Remind on the ones who owe you
export function SettleSheet({ c, open, onClose, onPay }: { c: Ctx; open: boolean; onClose: () => void; onPay: (p: Payment) => void }) {
  const { colors } = useTheme();
  const me = c.member(c.identity.me!)!;
  const b = c.data.balances[me.id] || 0;
  const tone = b < 0 ? colors.owe : colors.accent;
  const mine = c.data.settlement.filter((p) => p.from === me.id || p.to === me.id);
  useEffect(() => { if (open && !b) onClose(); }, [open, b, onClose]); // all paid
  return (
    <Sheet open={open} onClose={onClose} kicker="Settle up" title={b < 0 ? "Whom you pay" : "Who pays you"}>
      <View className="overflow-hidden rounded-[18px] border bg-surface-2 p-4" style={{ borderColor: alpha(tone, 0.3) }}>
        <Glow color={tone} strength={0.24} />
        <T className="text-[13px] font-semibold" style={{ color: tone }}>{b < 0 ? "You owe" : "You get back"}</T>
        <T className="text-[40px] font-bold leading-[46px]">{rupees(Math.abs(b))}</T>
        <T className="text-[13px] text-muted">
          {b < 0 ? "Pay each person below, by UPI or in cash." : me.upi_id ? "They pay you below. You'll see it here once they do." : "They pay you below. Add your UPI ID so they can pay in one tap."}
        </T>
      </View>
      <View className="gap-2">
        {mine.map((p, i) => {
          const paying = p.from === me.id;
          const other = c.member(paying ? p.to : p.from);
          return (
            <View key={i} className="flex-row items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3">
              <Avatar name={other?.name ?? "?"} size={40} />
              <View className="min-w-0 flex-1">
                <T className="text-[15px] font-semibold" numberOfLines={1}>{other?.name}</T>
                <T className="text-[12px] text-muted" numberOfLines={1}>
                  {paying ? other?.upi_id ?? "No UPI ID yet, cash only" : "Pays you"}
                </T>
              </View>
              <T mono className="text-[15px]">{rupees(p.amount_paise)}</T>
              {paying ? <Btn variant="ink" small title="Pay" className="h-9 px-4" onPress={() => onPay(p)} />
                : <Btn small title="Remind" className="h-9 px-3" onPress={() => remind(c, p)} />}
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

// A trip's budget is yours alone, saved on your member so it's the same on every device. Asked once; the bar edits it.
// undefined: loading. null: never asked. 0: skipped.
export function Budget({ c }: { c: Ctx }) {
  const { colors } = useTheme();
  const me = c.identity.me!;
  const [budget, setBudget] = useState<number | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const url = `/members/${me}/budget`;
  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; }, [open]);

  // Read again whenever the tab reloads, so a budget changed on another device shows here; not while you're typing one
  useEffect(() => {
    let alive = true;
    c.call<{ budget_paise: number | null }>("GET", url).then(({ budget_paise }) => {
      if (!alive || openRef.current) return;
      setBudget(budget_paise);
      if (budget_paise === null && !c.data.ended) setOpen(true);
    }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- c.data is a new object after each 15s reload
  }, [me, c.data]);

  const keep = async (paise: number) => {
    setBusy(true);
    try {
      await c.call("PUT", url, { budget_paise: paise });
      setBudget(paise);
      setOpen(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const close = () => (budget === null ? keep(0) : setOpen(false)); // closing unanswered counts as skipping
  const edit = () => { setTyped(budget ? String(budget / 100) : ""); setError(""); setOpen(true); };
  const save = () => {
    const raw = typed.replace(/[₹,\s]/g, "");
    const paise = raw ? toPaise(raw) : 0;
    if (paise === null) return setError("Enter it like 15000, or leave it empty.");
    keep(paise);
  };

  const used = liveExpenses(c.data).reduce((t, e) => t + (e.shares[me] || 0), 0);
  const over = !!budget && used > budget;
  const tone = over ? colors.owe : colors.accent;
  const pct = budget ? Math.min(100, (100 * used) / budget) : 0;
  return (
    <>
      {budget !== undefined && (
        <Tap accessibilityRole="button" accessibilityLabel="Your budget" onPress={edit}
          className={`h-14 flex-row items-center gap-2.5 overflow-hidden rounded-xl pl-4 pr-1.5 ${budget ? "border border-line-2 bg-surface" : "border-[1.5px] border-dashed"}`}
          style={budget ? undefined : { borderColor: alpha(colors.accent, 0.6) }}>
          {!!budget && (
            <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${pct}%`, backgroundColor: alpha(tone, 0.16), borderRightWidth: 2, borderRightColor: tone }} />
          )}
          <Icon.Chart color={tone} size={18} />
          <T className={`flex-1 text-[14px] ${budget ? "font-semibold" : "font-medium text-accent"}`} style={over ? { color: colors.owe } : undefined} numberOfLines={1}>
            {!budget ? "Set a trip budget" : over ? `${money(used - budget)} over` : `${money(budget - used)} left`}
          </T>
          {!!budget && <T mono className="text-[12px] text-muted">{money(used)} / {money(budget)}</T>}
          <View className={`h-10 justify-center rounded-lg px-3.5 ${budget ? "border border-line-2 bg-surface-2" : "bg-ink"}`}>
            <T className={`text-sm font-semibold ${budget ? "" : "text-ink-text"}`}>{budget ? "Edit" : "Set"}</T>
          </View>
        </Tap>
      )}
      <Sheet open={open} onClose={close} kicker="Just for you" title="Trip budget"
        footer={<>
          <Btn className="flex-1" title={budget === null ? "Skip" : "Cancel"} onPress={() => (budget === null ? keep(0) : setOpen(false))} />
          <Btn variant="ink" className="flex-1" title="Save" busy={busy} onPress={save} />
        </>}>
        <Receipt pad="px-5 py-2">
          <ReceiptLabel right={used ? `${money(used)} so far` : "Nothing yet"}>Your budget</ReceiptLabel>
          <ReceiptRow no={<T mono className="text-[22px] text-paper-2">₹</T>} last>
            <Field value={typed} onChangeText={setTyped} keyboardType="number-pad" placeholder="15000" autoFocus onSubmitEditing={save}
              className="h-14 border-0 py-0 text-[28px] text-paper-ink" style={{ includeFontPadding: false, textAlignVertical: "center" }} />
          </ReceiptRow>
          <Dashes /><T mono className="pb-1 pt-2.5 text-[11px] leading-4 text-paper-2">Just for you, nobody else sees it. The bar fills with your share of what's spent, whoever paid.</T>
        </Receipt>
        <Err>{error}</Err>
      </Sheet>
    </>
  );
}

// Share: the join code, big and spaced for reading out. The admin gets the switch; while off, only the admin sees it
export function CodeCard({ c }: { c: Ctx }) {
  const { colors } = useTheme();
  const { data } = c;
  const [copied, setCopied] = useState(false);
  if (!data.code) return null;
  const on = !!data.code_on && !data.ended;
  if (!on && !c.isAdmin) return null;
  const tone = on ? colors.accent : colors.muted;
  return (
    <View className="gap-1 overflow-hidden rounded-[18px] border bg-surface-2 p-4" style={{ borderColor: alpha(tone, 0.3) }}>
      {on && <Glow color={colors.accent} strength={0.2} />}
      <T className="text-[13px] font-semibold" style={{ color: tone }}>Join code</T>
      <View className="flex-row items-center gap-3">
        <T mono className="flex-1 text-[34px]" style={{ letterSpacing: 4, color: on ? colors.text : colors.dim, textDecorationLine: on ? "none" : "line-through" }}>
          {data.code.slice(0, 3)} {data.code.slice(3)}
        </T>
        {on && <Btn small title={copied ? "Copied" : "Copy"} onPress={async () => { await Clipboard.setStringAsync(data.code!); setCopied(true); }} />}
      </View>
      <T className="text-[13px] text-muted">{data.ended ? "This tab has closed" : on ? "Type it on quitz.tech or in the app" : "Switched off: only the link opens this tab"}</T>
      {c.isAdmin && !data.ended && (
        <View className="mt-2.5 flex-row items-center gap-3 border-t border-line pt-3">
          <T className="flex-1 text-sm">Let people join with the code</T>
          <Toggle label="Let people join with the code" value={!!data.code_on}
            onChange={(v) => c.act(() => c.adminApi("PUT", "/code", { on: v }))} />
        </View>
      )}
    </View>
  );
}
