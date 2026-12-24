// A tab's own pieces: the dark header with where you stand and who with, Settle up, a trip's personal budget, and
// the join code in Share.
import * as Clipboard from "expo-clipboard";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Linking, Share, View } from "react-native";
import { liveExpenses, type Ctx } from "@/components/sheets";
import { Avatar, Btn, Dashes, Err, Field, Icon, Receipt, ReceiptLabel, ReceiptRow, Sheet, T, Tap, Toggle, useCountUp } from "@/components/ui";
import { money, tabUrl, toPaise, type Payment } from "@/lib/api";
import { useTheme } from "@/lib/theme";

const alpha = (hex: string, a: number) => hex + Math.round(a * 255).toString(16).padStart(2, "0");

// Where you stand, whom you give or get from, then the things you do about it. Everyone else is in Balances.
const LINES = 5;
export function TabHeader({ c, top, onSettleUp, onBalances, onShare }: { c: Ctx; top: number; onSettleUp: () => void; onBalances: () => void; onShare: () => void }) {
  const { colors } = useTheme();
  const { data } = c, me = c.identity.me!, b = data.balances[me] || 0;
  const mine = data.settlement.filter((p) => p.from === me || p.to === me);
  const shown = useCountUp(Math.abs(b), me);
  const label = b > 0 ? "You get" : b < 0 ? "You pay" : "You're all settled";
  const act = (icon: ReactNode, title: string, onPress: () => void) => (
    <Tap key={title} accessibilityRole="button" onPress={onPress} className="w-[104px] items-center gap-2">
      <View className="h-[58px] w-[58px] items-center justify-center rounded-full bg-surface" style={{ boxShadow: "0 3px 12px rgba(6,48,47,0.2)" }}>{icon}</View>
      <T className="text-sm font-semibold" numberOfLines={1}>{title}</T>
    </Tap>
  );
  return (
    <View>
      <View className="bg-ink px-6 pb-[52px]" style={{ paddingTop: top + 8, borderBottomLeftRadius: 30, borderBottomRightRadius: 30 }}>
        <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${label} ${money(Math.abs(b))}`}>
          <T className="text-center text-base" style={{ color: "#d5e8e6" }}>{label}</T>
          <T className="text-center text-[50px] font-black leading-[60px] text-ink-text" style={{ includeFontPadding: false }} numberOfLines={1} adjustsFontSizeToFit>{money(shown)}</T>
        </View>
        <View className="gap-1 pt-1.5">
          {mine.slice(0, LINES).map((p) => (
            <T key={`${p.from}-${p.to}`} className="text-center text-base leading-6 text-ink-text">
              {p.from === me ? `You give ${c.nameOf(p.to)}` : `You get from ${c.nameOf(p.from)}`} <T className="text-base font-bold text-ink-text">{money(p.amount_paise)}</T>
            </T>
          ))}
          {mine.length > LINES && (
            <Tap accessibilityRole="button" onPress={onBalances} className="h-11 justify-center self-center px-4">
              <T className="text-[15px] font-semibold text-ink-text">{mine.length - LINES} more in Balances</T>
            </Tap>
          )}
        </View>
      </View>
      <View className="flex-row justify-center gap-1.5" style={{ marginTop: -29 }}>
        {!data.ended && b !== 0 && act(<Icon.Rupee color={colors.accent} size={23} />, "Settle up", onSettleUp)}
        {act(<Icon.Chart color={colors.accent} size={22} />, "Balances", onBalances)}
        {act(<Icon.Share color={colors.accent} size={22} />, "Share", onShare)}
      </View>
    </View>
  );
}

// Where everyone stands, and in words who gives whom. You first, then from who gets the most to who owes the most.
export function BalancesSheet({ c, open, onClose }: { c: Ctx; open: boolean; onClose: () => void }) {
  const { data } = c, me = c.identity.me!, of = (id: number) => data.balances[id] || 0;
  const people = [...data.members].sort((x, y) => Number(y.id === me) - Number(x.id === me) || of(y.id) - of(x.id));
  return (
    <Sheet full open={open} onClose={onClose} title="Balances">
      {people.map((m) => {
        const b = of(m.id), you = m.id === me;
        const lines = data.settlement.filter((p) => p.from === m.id || p.to === m.id);
        return (
          <View key={m.id} className="flex-row gap-3.5">
            <Avatar name={m.name} size={46} you={you} />
            <View className="min-w-0 flex-1 border-b border-line pb-4">
              <View className="min-h-[46px] flex-row items-center gap-3">
                <T className="min-w-0 flex-1 text-[17px] font-semibold" numberOfLines={1}>{c.label(m.id)}</T>
                {b ? (
                  <View className="items-end">
                    <T className="text-sm text-muted">{b > 0 ? (you ? "get back" : "gets back") : you ? "owe" : "owes"}</T>
                    <T className={`text-[17px] font-semibold ${b > 0 ? "text-owed" : "text-owe"}`}>{money(Math.abs(b))}</T>
                  </View>
                ) : <T className="text-[15px] text-muted">Settled</T>}
              </View>
              {lines.map((p) => (
                <View key={`${p.from}-${p.to}`} className="flex-row justify-between gap-3 pt-1">
                  <T className="min-w-0 flex-1 text-[15px] text-muted" numberOfLines={1}>
                    {p.from === m.id ? `${you ? "give" : "gives"} ${p.to === me ? "you" : c.nameOf(p.to)}` : `${you ? "get" : "gets"} from ${p.from === me ? "you" : c.nameOf(p.from)}`}
                  </T>
                  <T className="text-[15px] text-muted">{money(p.amount_paise)}</T>
                </View>
              ))}
            </View>
          </View>
        );
      })}
    </Sheet>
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
    <Sheet full open={open} onClose={onClose} kicker="Settle up" title={b < 0 ? "Whom you pay" : "Who pays you"}>
      <View className="overflow-hidden rounded-[18px] border bg-surface-2 p-4" style={{ borderColor: alpha(tone, 0.3), backgroundColor: alpha(tone, 0.07) }}>
        <T className="text-[13px] font-semibold" style={{ color: tone }}>{b < 0 ? "You owe" : "You get back"}</T>
        <T className="text-[38px] font-black leading-[46px]" style={{ includeFontPadding: false }}>{money(Math.abs(b))}</T>
        <T className="text-[13px] text-muted">
          {b < 0 ? "Pay each person below, by UPI or in cash." : me.upi_id ? "They pay you below. You'll see it here once they do." : "They pay you below. Add your UPI ID under You so they can pay in one tap."}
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
                  {paying ? other?.upi_id ? "By UPI or in cash" : "Cash only for now" : "Pays you"}
                </T>
              </View>
              <T mono className="text-[15px]">{money(p.amount_paise)}</T>
              {paying ? <Btn variant="ink" small title="Pay" className="h-9 px-4" onPress={() => onPay(p)} />
                : <Btn small title="Remind" className="h-9 px-3" onPress={() => remind(c, p)} />}
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

// A trip's budget is yours alone, saved on your member so it's the same on every device. Never asked for: you set it
// from its bar if you want one. undefined: loading. null or 0: none.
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
  const close = () => setOpen(false);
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
        <Tap accessibilityRole="button" accessibilityLabel={budget ? "Change your budget" : "Set a trip budget"} onPress={edit}
          className={budget ? "rounded-2xl bg-surface-2 px-4 py-3.5" : "h-14 flex-row items-center gap-2.5 rounded-2xl border-[1.5px] border-dashed px-4"}
          style={budget ? undefined : { borderColor: alpha(colors.accent, 0.6) }}>
          {budget ? (
            <>
              <View className="flex-row items-baseline justify-between gap-3">
                <T className="text-[15px] font-bold" style={over ? { color: colors.owe } : undefined}>{over ? `${money(used - budget)} over` : `${money(budget - used)} left`}</T>
                <T className="shrink text-[15px] text-muted" numberOfLines={1}>{money(used)} of {money(budget)} spent</T>
              </View>
              <View className="mt-2.5 h-2 overflow-hidden rounded-full bg-surface-3"><View className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: tone }} /></View>
            </>
          ) : (
            <>
              <Icon.Chart color={tone} size={18} />
              <T className="flex-1 text-[15px] font-semibold text-accent">Set a trip budget</T>
              <Icon.Chev color={colors.accent} size={18} />
            </>
          )}
        </Tap>
      )}
      <Sheet open={open} onClose={close} kicker="Just for you" title="Trip budget"
        footer={<>
          <Btn className="flex-1" title="Cancel" onPress={close} />
          <Btn variant="ink" className="flex-1" title="Save" busy={busy} onPress={save} />
        </>}>
        <Receipt pad="px-5 py-2">
          <ReceiptLabel right={used ? `${money(used)} so far` : "Nothing yet"}>Your budget</ReceiptLabel>
          <ReceiptRow no={<T mono className="text-[22px] text-paper-2">₹</T>} last>
            <Field value={typed} onChangeText={setTyped} keyboardType="number-pad" placeholder="15000" autoFocus onSubmitEditing={save}
              className="h-14 border-0 py-0 text-[28px] font-semibold text-paper-ink" style={{ includeFontPadding: false, textAlignVertical: "center" }} />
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
