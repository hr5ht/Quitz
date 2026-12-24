// A tab's own pieces: the coloured top with where you stand and who with, Settle up, a trip's personal budget, and
// the join code in Share.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { inText, liveExpenses, PaySheet, type Ctx } from "@/components/sheets";
import { Avatar, Btn, Icon, Input, MenuRow, Sheet, T, Tap, Toggle, Torn, useCopy, useCountUp } from "@/components/ui";
import { hasLink, money, plural, toPaise, type Payment } from "@/lib/api";
import { ON, TINT, useTheme } from "@/lib/theme";

// Where you stand, whom you give or get from, then the things you do about it. Everyone else is in Balances.
const LINES = 5;
export const standTint = (b: number) => (b < 0 ? TINT.rose : TINT.mint); // the page's colour: rose when you owe
export function TabHeader({ c, top, onSettleUp, onBalances, onShare }: { c: Ctx; top: number; onSettleUp: () => void; onBalances: () => void; onShare: () => void }) {
  const { data } = c, me = c.identity.me!, b = data.balances[me] || 0;
  const mine = data.settlement.filter((p) => p.from === me || p.to === me);
  const shown = useCountUp(Math.abs(b), me);
  const label = b > 0 ? "You get" : b < 0 ? "You pay" : "You're all settled";
  const act = (icon: ReactNode, tint: string, title: string, onPress: () => void) => (
    <Tap key={title} accessibilityRole="button" onPress={onPress} className="w-[104px] items-center gap-2">
      <View className="h-[58px] w-[58px] items-center justify-center rounded-full" style={{ backgroundColor: tint }}>{icon}</View>
      <T className="text-sm font-semibold" numberOfLines={1}>{title}</T>
    </Tap>
  );
  return (
    <View>
      <Torn color={standTint(b)} className="px-6 pb-4" style={{ paddingTop: top + 8 }}>
        <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${label} ${money(Math.abs(b))}`}>
          <T className="text-center text-base opacity-80">{label}</T>
          <T className="text-center text-[50px] font-black leading-[60px]" style={{ includeFontPadding: false }} numberOfLines={1} adjustsFontSizeToFit>{money(shown)}</T>
        </View>
        <View className="gap-1 pt-1.5">
          {mine.slice(0, LINES).map((p) => (
            <T key={`${p.from}-${p.to}`} className="text-center text-base leading-6">
              {p.from === me ? `You give ${c.nameOf(p.to)}` : `You get from ${c.nameOf(p.from)}`} <T className="text-base font-bold">{money(p.amount_paise)}</T>
            </T>
          ))}
          {mine.length > LINES && (
            <Tap accessibilityRole="button" onPress={onBalances} className="h-11 justify-center self-center px-4">
              <T className="text-[15px] font-semibold">{mine.length - LINES} more in Balances</T>
            </Tap>
          )}
        </View>
      </Torn>
      <View className="flex-row justify-center gap-1.5 pt-3">
        {!data.ended && b !== 0 && act(<Icon.Rupee color={ON} size={23} />, TINT.mint, "Settle up", onSettleUp)}
        {act(<Icon.Chart color={ON} size={22} />, TINT.lilac, "Balances", onBalances)}
        {act(<Icon.Share color={ON} size={22} />, TINT.sky, "Share", onShare)}
      </View>
    </View>
  );
}

const Big = ({ paise }: { paise: number }) => <T className="text-[46px] font-black leading-[56px]" style={{ includeFontPadding: false }} numberOfLines={1} adjustsFontSizeToFit>{money(paise)}</T>;

// Where everyone stands, and in words who gives whom. You first, then from who gets the most to who owes the most.
export function BalancesSheet({ c, open, onClose }: { c: Ctx; open: boolean; onClose: () => void }) {
  const { data } = c, me = c.identity.me!, of = (id: number) => data.balances[id] || 0;
  const people = [...data.members].sort((x, y) => Number(y.id === me) - Number(x.id === me) || of(y.id) - of(x.id));
  return (
    <Sheet full tint={TINT.lilac} open={open} onClose={onClose} title="Balances" top={<>
      <T className="text-base opacity-80">Total spent</T>
      <Big paise={liveExpenses(data).reduce((a, e) => a + e.amount_paise, 0)} />
      <T className="text-center text-[15px] leading-[21px] opacity-80">{data.settlement.length ? `${plural(data.settlement.length, "payment")} and everyone's settled` : "Everyone's settled"}</T>
    </>}>
      {people.map((m) => {
        const b = of(m.id), you = m.id === me;
        const lines = data.settlement.filter((p) => p.from === m.id || p.to === m.id);
        return (
          <View key={m.id} className="flex-row gap-3.5 rounded-3xl border border-line bg-surface p-4">
            <Avatar name={m.name} size={46} you={you} />
            <View className="min-w-0 flex-1">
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
                    {p.from === m.id ? `${you ? "give" : "gives"} ${inText(c, p.to)}` : `${you ? "get" : "gets"} from ${inText(c, p.from)}`}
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

// Settle up: your total, then each person, with Pay on the ones you owe. Pay opens over it.
export function SettleSheet({ c, open, onClose }: { c: Ctx; open: boolean; onClose: () => void }) {
  const [paying, setPaying] = useState<Payment | null>(null);
  const me = c.member(c.identity.me!)!;
  const b = c.data.balances[me.id] || 0;
  const mine = c.data.settlement.filter((p) => p.from === me.id || p.to === me.id);
  useEffect(() => { if (open && !b) onClose(); }, [open, b, onClose]); // all paid
  return (
    <Sheet full tint={standTint(b)} open={open} onClose={onClose} title="Settle up"
      overlay={paying && <PaySheet c={c} p={paying} onClose={() => setPaying(null)} onPaid={() => { setPaying(null); onClose(); }} />}
      top={<>
        <T className="text-base opacity-80">{b < 0 ? "You pay" : "You get"}</T>
        <Big paise={Math.abs(b)} />
        <T className="text-center text-[15px] leading-[21px] opacity-80">
          {b < 0 ? "By UPI or in cash. Each payment updates the balances for everyone." : me.upi_id ? "They pay you. Each one drops off here once they've paid." : "Add your UPI ID in You, and friends can pay you in one tap."}
        </T>
      </>}>
        {mine.map((p) => {
          const paying = p.from === me.id, other = c.member(paying ? p.to : p.from);
          return (
            <View key={`${p.from}-${p.to}`} className="flex-row items-center gap-3.5 rounded-3xl border border-line bg-surface p-4">
              <Avatar name={other?.name ?? "?"} size={46} />
              <View className="min-w-0 flex-1">
                <T className="text-[17px] font-semibold" numberOfLines={1}>{other?.name}</T>
                <T className="text-[15px] text-muted" numberOfLines={1}>{money(p.amount_paise)}{paying && !other?.upi_id ? ", in cash" : ""}</T>
              </View>
              {paying && <Btn small variant="ink" title="Pay" className="h-11 px-5" onPress={() => setPaying(p)} />}
            </View>
          );
        })}
    </Sheet>
  );
}

// A trip's budget is yours alone, saved on your member so it's the same on every device. Never asked for: you set it
// from its bar if you want one. undefined: loading. null or 0: none.
const budgets: Record<string, number | null> = {}; // as last read, by trip and person, so opening a trip again shows it at once
export function Budget({ c }: { c: Ctx }) {
  const { colors } = useTheme();
  const me = c.identity.me!;
  const [budget, setBudget] = useState<number | null | undefined>(budgets[`${c.slug}/${me}`]);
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
      budgets[`${c.slug}/${me}`] = budget_paise;
      if (!alive || openRef.current) return;
      setBudget(budget_paise);
    }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- c.data is a new object whenever the tab changed, budget included
  }, [me, c.data]);

  const keep = async (paise: number) => {
    setBusy(true);
    try {
      await c.call("PUT", url, { budget_paise: paise });
      setBudget((budgets[`${c.slug}/${me}`] = paise));
      setOpen(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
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
      {budget === undefined ? null : !budget ? <View className="rounded-3xl border border-line bg-surface px-4 py-1.5"><MenuRow icon={Icon.Chart} tint={TINT.sky} title="Set a trip budget" sub="Only you see it" onPress={edit} /></View> : (
        <Tap accessibilityRole="button" accessibilityLabel="Change your budget" onPress={edit} className="rounded-3xl border border-line bg-surface px-4 py-4">
          <View className="flex-row items-baseline justify-between gap-3">
            <T className="text-[15px] font-bold" style={over ? { color: colors.owe } : undefined}>{over ? `${money(used - budget)} over` : `${money(budget - used)} left`}</T>
            <T className="shrink text-[15px] text-muted" numberOfLines={1}>{money(used)} of {money(budget)} spent</T>
          </View>
          <View className="mt-2.5 h-2 overflow-hidden rounded-full bg-surface-3"><View className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: tone }} /></View>
        </Tap>
      )}
      <Sheet tint={TINT.sky} open={open} onClose={() => setOpen(false)} title="Trip budget"
        footer={<>
          {!!budget && <Btn variant="danger" className="flex-1" title="Remove" disabled={busy} onPress={() => keep(0)} />}
          <Btn variant="ink" className="flex-1" title="Save" busy={busy} onPress={save} />
        </>}>
        <T className="text-[15px] leading-[21px] text-muted">Only you see it. It counts your share of what&apos;s spent, whoever paid{used ? `: ${money(used)} so far` : ""}.</T>
        <Input label="Your budget" icon={Icon.Rupee} value={typed} onChangeText={(v) => { setTyped(v); setError(""); }} keyboardType="number-pad" placeholder="15000" maxLength={12} autoFocus onSubmitEditing={save} error={error} />
      </Sheet>
    </>
  );
}

// Share: a quick tab's join code, big for reading out. The admin gets the switch; while off, only the admin sees it
export function CodeCard({ c }: { c: Ctx }) {
  const { colors } = useTheme();
  const { data } = c;
  const [copied, copy] = useCopy();
  if (!data.code || !hasLink(data)) return null; // people are added to trips and groups
  const on = !!data.code_on && !data.ended;
  if (!on && !c.isAdmin) return null;
  return (
    <View className="gap-3.5 rounded-3xl border border-line bg-surface-2 p-[18px]">
      <View className="flex-row items-center gap-3">
        <View className="min-w-0 flex-1">
          <T className="text-base font-semibold">Join code</T>
          <T className="text-sm leading-[19px] text-muted">{data.ended ? "It has closed" : on ? "For someone who has the app" : "Off. Only the link opens it"}</T>
        </View>
        {on && <Btn small title={copied ? "Copied" : "Copy"} onPress={() => copy(data.code!)} />}
      </View>
      <View accessible accessibilityLabel={`Join code ${data.code.split("").join(" ")}`} className="flex-row gap-1.5">
        {[...data.code].map((ch, i) => (
          <View key={i} className={`h-[52px] flex-1 items-center justify-center rounded-[14px] ${i === 3 ? "ml-2" : ""}`} style={{ backgroundColor: on ? "#123b35" : colors["surface-3"] }}>
            <T className={`text-[23px] font-bold ${on ? "text-accent" : "text-dim"}`}>{ch}</T>
          </View>
        ))}
      </View>
      {c.isAdmin && !data.ended && (
        <View className="flex-row items-center gap-3 border-t border-line pt-3.5">
          <T className="flex-1 text-[15px] font-medium">People can join with it</T>
          <Toggle label="People can join with the code" value={!!data.code_on} onChange={(v) => c.act(() => c.adminApi("PUT", "/code", { on: v }))} />
        </View>
      )}
    </View>
  );
}
