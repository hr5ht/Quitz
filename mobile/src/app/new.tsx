// Open a tab or a trip: who's in, a trip's dates, and a password if you want one. Then the link to send.
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Share, TextInput, View, type TextInputInstance } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Anim, Avatar, Btn, Disc, Err, FADE, Icon, Input, Seg, T, Tap, Toggle } from "@/components/ui";
import { api, calDay, plural, saveIdentity, tabUrl, tripDates, tripDays } from "@/lib/api";
import { authed, type Me } from "@/lib/auth";
import { FONTS, TINT, useTheme } from "@/lib/theme";

const MAX = 50; // same cap as the server
// A trip's days, as on the website: from 2 months back (a trip under way) to a year ahead, at most 60 days long.
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = calDay(s); d.setDate(d.getDate() + n); return iso(d); };
const TODAY = iso(new Date()), FIRST = addDays(TODAY, -60), LAST = addDays(TODAY, 424), MAX_DAYS = 60;

export default function NewTab() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<"tab" | "trip">(params.kind === "trip" ? "trip" : "tab");
  const trip = kind === "trip";
  const [tripName, setTripName] = useState("");
  const [range, setRange] = useState<{ from: string; to: string | null }>({ from: TODAY, to: addDays(TODAY, 2) });
  const [dates, setDates] = useState(false); // the calendar is open
  const [name, setName] = useState("");
  const [names, setNames] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const adding = useRef<TextInputInstance>(null);
  const [protect, setProtect] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null); // slug
  const [copied, setCopied] = useState(false);

  useEffect(() => { authed<Me>("GET", "/api/me").then((m) => setName((n) => n || m.name)).catch(() => {}); }, []); // yours, from your account

  // Everyone but you, with a name still in the box counted too
  const others = typed.trim() ? [...names, typed.trim()] : names;
  const twice = (n: string) => [name, ...names].some((x) => x.trim().toLowerCase() === n.trim().toLowerCase());
  const add = () => {
    if (!typed.trim()) return;
    if (twice(typed)) return setError(`${typed.trim()} is already in. Use another name, like ${typed.trim()} K.`);
    setError("");
    setNames(others);
    setTyped("");
    adding.current?.focus();
  };

  const create = async () => {
    setError("");
    if (trip && !tripName.trim()) return setError("Name the trip.");
    if (trip && !range.to) { setDates(true); return setError("Tap the last day of the trip."); }
    if (!name.trim()) return setError("Enter your name.");
    if (typed.trim() && twice(typed)) return setError(`${typed.trim()} is already in. Use another name, like ${typed.trim()} K.`);
    if (protect && password.length < 4) return setError("Pick a password, at least 4 characters.");
    setBusy(true);
    try {
      const { slug, admin_token, admin_id } = await api("POST", "/api/splits", {
        members: [name.trim(), ...others].map((n) => ({ name: n })),
        admin_password: protect ? password : null,
        website: "",
        name: trip ? tripName.trim() : "Quick Tab",
        ...(trip && { trip: { starts_on: range.from, ends_on: range.to } }),
      });
      // No passwords: this phone opens the tab as you. Protected: you sign in with your password like everyone.
      await saveIdentity(slug, protect ? {} : { me: admin_id, adminToken: admin_token });
      setCreated(slug);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    const link = tabUrl(created);
    return (
      <SafeAreaView className="flex-1 bg-bg">
        <View className="flex-1 items-center justify-center gap-3 px-6">
          <Anim entering={FADE}><Disc icon={trip ? Icon.Trip : Icon.Receipt} tint={TINT.mint} size={96} /></Anim>
          <T accessibilityRole="header" className="pt-3 text-center text-[32px] font-bold leading-9">{trip ? `${tripName.trim()} is open` : "Your tab is open"}</T>
          <T className="text-center text-base leading-6 text-muted">
            {protect ? "Send the link. Everyone picks their name and makes a password. Yours asks for the one you just set."
              : "Send the link. Everyone picks their name, or adds themselves."}
          </T>
          <Tap accessibilityRole="button" accessibilityLabel="Copy link" className="mt-3 h-14 w-full flex-row items-center gap-3 rounded-2xl bg-surface-2 px-4"
            onPress={async () => { await Clipboard.setStringAsync(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
            <T className="min-w-0 flex-1 text-[15px]" numberOfLines={1}>{link.replace(/^https?:\/\//, "")}</T>
            <T className="text-[15px] font-bold text-accent">{copied ? "Copied" : "Copy"}</T>
          </Tap>
        </View>
        <View className="gap-2.5 px-6 pb-4">
          <Btn variant="ink" title="Send the link" icon={<Icon.Send color={colors["ink-text"]} size={19} />}
            onPress={() => Share.share({ message: `${trip ? `Add what you pay on ${tripName.trim()} to quitz` : "Add what you paid on quitz"}, we'll settle up with UPI. ${link}`, url: link }).catch(() => {})} />
          <Btn title={trip ? "Open the trip" : "Open the tab"} onPress={() => router.replace(`/g/${created}`)} />
        </View>
      </SafeAreaView>
    );
  }

  const row = (key: string, badge: ReactNode, middle: ReactNode, end?: ReactNode) => (
    <View key={key} className="h-[58px] flex-row items-center gap-3.5">{badge}<View className="h-full min-w-0 flex-1 justify-center">{middle}</View>{end}</View>
  );
  const bare = { className: "h-full text-[17px] text-text", style: { fontFamily: FONTS.semibold, paddingVertical: 0 }, placeholderTextColor: colors.dim, maxLength: 40, autoCapitalize: "words" as const };

  return (
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top }}>
      <View className="h-12 flex-row items-center justify-between px-6">
        <Tap accessibilityRole="button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} className="h-11 w-[70px] justify-center"><T className="text-base font-semibold text-accent">Cancel</T></Tap>
        <T accessibilityRole="header" className="text-[17px] font-bold">{trip ? "New trip" : "New tab"}</T>
        <View className="w-[70px]" />
      </View>
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24 }}>
        <Seg options={[["tab", "Quick tab"], ["trip", "Trip"]]} value={kind} onChange={(k) => { setKind(k); setError(""); }} />
        <T className="pt-2.5 text-center text-sm text-muted">{trip ? "Stays open until a week after you're back" : "Stays open for 48 hours"}</T>

        {trip && (
          <Anim entering={FADE} className="gap-3 pt-5">
            <Input label="Trip name" icon={Icon.Trip} value={tripName} onChangeText={setTripName} placeholder="Goa 2027" maxLength={40} autoCapitalize="words" returnKeyType="done" />
            <Tap accessibilityRole="button" accessibilityLabel="Trip dates" accessibilityState={{ expanded: dates }} onPress={() => setDates(!dates)}
              className="h-[62px] flex-row items-center rounded-2xl bg-surface pl-4 pr-4" style={{ borderWidth: 1.5, borderColor: dates ? colors.accent : "#7d8f90" }}>
              <Icon.Cal color={dates ? colors.accent : colors.muted} size={21} />
              <View className="flex-1 pl-[10px]">
                <T className={`text-[13px] font-semibold ${dates ? "text-accent" : "text-muted"}`}>Dates</T>
                <T className="text-[17px] font-medium">{range.to ? tripDates(range.from, range.to) : `${tripDates(range.from, range.from)} to…`}</T>
              </View>
              {!!range.to && <T className="text-[15px] text-muted">{plural(tripDays(range.from, range.to), "day")}</T>}
            </Tap>
            {dates && <Anim entering={FADE}><Calendar range={range} onChange={(r) => { setRange(r); if (r.to) setDates(false); }} /></Anim>}
          </Anim>
        )}

        <View className="flex-row items-baseline justify-between pt-6">
          <T accessibilityRole="header" className="text-lg font-bold">Who&apos;s in</T>
          <T className="text-[15px] text-muted">{others.length ? `${others.length + 1} people` : "Just you so far"}</T>
        </View>
        {row("you", <Avatar name={name || "You"} size={42} you />,
          <TextInput {...bare} value={name} onChangeText={setName} placeholder="Your name" accessibilityLabel="Your name" autoComplete="name" />, <T className="text-[15px] text-muted">You</T>)}
        {names.map((n) => row(n, <Avatar name={n} size={42} />, <T className="text-[17px] font-semibold" numberOfLines={1}>{n}</T>,
          <Tap accessibilityRole="button" accessibilityLabel={`Take ${n} off`} onPress={() => setNames(names.filter((x) => x !== n))} className="-mr-3 h-11 w-11 items-center justify-center"><Icon.X color={colors.muted} size={18} /></Tap>))}
        {names.length < MAX - 1 && row("add", <Disc icon={Icon.UserPlus} tint={TINT.grey} size={42} />,
          <TextInput {...bare} ref={adding} value={typed} onChangeText={(v) => { setTyped(v); setError(""); }} onSubmitEditing={add} submitBehavior="submit" returnKeyType="done" placeholder="Add a name" accessibilityLabel="Add a name" autoCorrect={false} />,
          !!typed.trim() && <Tap accessibilityRole="button" accessibilityLabel={`Add ${typed.trim()}`} onPress={add} className="h-11 w-11 items-center justify-center rounded-full bg-ink"><Icon.Plus color={colors["ink-text"]} size={20} /></Tap>)}
        <T className="pt-1 text-sm leading-5 text-muted">Anyone you leave out can add themselves from the link.</T>

        <View className="mt-6 rounded-2xl bg-surface-2 p-4">
          <View className="flex-row items-center gap-3.5">
            <Disc icon={Icon.Lock} tint={TINT.lilac} size={42} />
            <View className="flex-1">
              <T className="text-base font-semibold">Password protect</T>
              <T className="text-sm text-muted">{protect ? "Everyone makes their own password" : "Off, the link is enough"}</T>
            </View>
            <Toggle label="Password protect" value={protect} onChange={setProtect} />
          </View>
          {protect && (
            <Anim entering={FADE} className="pt-4">
              <Input label="Your password" icon={Icon.Lock} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" autoCapitalize="none" maxLength={100} placeholder="4 characters or more" />
            </Anim>
          )}
        </View>
      </KeyboardAwareScrollView>
      <View className="gap-2.5 border-t border-line px-6 pt-3" style={{ paddingBottom: insets.bottom + 14 }}>
        <Err>{error}</Err>
        <Btn variant="ink" title={trip ? "Open the trip" : "Open the tab"} busy={busy} onPress={create} />
      </View>
    </View>
  );
}

// The website's trip calendar: a month at a time. Tap the first day, then the last; tapping before the first day,
// or once both are set, starts again.
function Calendar({ range: { from, to }, onChange }: { range: { from: string; to: string | null }; onChange: (r: { from: string; to: string | null }) => void }) {
  const { colors } = useTheme();
  const [view, setView] = useState(() => { const d = calDay(from); d.setDate(1); return d; });
  const y = view.getFullYear(), mo = view.getMonth(), days = new Date(y, mo + 1, 0).getDate();
  const month = (n: number) => setView(new Date(y, mo + n, 1));
  const pick = (day: string) => onChange(to || day < from ? { from: day, to: null } : { from, to: day });
  // Cells sized from the grid's measured width, so the circles stay round on any phone; the range is a band
  // that runs between the two circles, half a cell into the first and last day.
  const [w, setW] = useState(0);
  const cell = Math.floor(w / 7), dot = Math.min(cell - 4, 44), band = { position: "absolute" as const, top: (cell - dot) / 2, height: dot, backgroundColor: `${colors.accent}2e` };
  const cells: ReactNode[] = Array.from({ length: view.getDay() }, (_, i) => <View key={`b${i}`} style={{ width: cell, height: cell }} />);
  for (let d = 1; d <= days; d++) {
    const day = iso(new Date(y, mo, d));
    const off = day < FIRST || day > LAST || (!to && day > from && tripDays(from, day) > MAX_DAYS);
    const end = day === from || day === (to ?? from), inside = !!to && day > from && day < to, span = !!to && to !== from;
    cells.push(
      <Tap key={day} disabled={off} onPress={() => pick(day)} accessibilityRole="button" accessibilityState={{ selected: end || inside, disabled: off }}
        accessibilityLabel={calDay(day).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
        style={{ width: cell, height: cell, alignItems: "center", justifyContent: "center", opacity: off ? 0.25 : 1 }}>
        {inside && <View style={[band, { left: 0, right: 0 }]} />}
        {span && day === from && <View style={[band, { left: cell / 2, right: 0 }]} />}
        {span && day === to && <View style={[band, { left: 0, right: cell / 2 }]} />}
        <View style={{ width: dot, height: dot, borderRadius: dot / 2, alignItems: "center", justifyContent: "center",
          backgroundColor: end ? colors.ink : undefined, borderWidth: !end && day === TODAY ? 1 : 0, borderColor: colors["line-2"] }}>
          <T className={`text-[15px] ${end ? "font-semibold text-ink-text" : ""}`}>{d}</T>
        </View>
      </Tap>,
    );
  }
  const arrow = (n: number, disabled: boolean, label: string) => (
    <Tap accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={() => month(n)}
      className={`h-10 w-10 items-center justify-center rounded-full bg-surface ${disabled ? "opacity-30" : ""}`}>
      <View style={n < 0 ? undefined : { transform: [{ rotate: "180deg" }] }}><Icon.Back color={colors.text} size={16} /></View>
    </Tap>
  );
  return (
    <View className="gap-3 rounded-2xl bg-surface-2 p-4">
      <View className="flex-row items-center justify-between">
        {arrow(-1, iso(view) <= FIRST.slice(0, 8) + "01", "Last month")}
        <T className="text-[16px] font-semibold">{view.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</T>
        {arrow(1, iso(new Date(y, mo + 1, 1)) > LAST, "Next month")}
      </View>
      <View className="flex-row">
        {["S", "M", "T", "W", "T", "F", "S"].map((l, i) => <T key={i} style={{ width: cell }} className="text-center text-[12px] text-dim">{l}</T>)}
      </View>
      <View className="flex-row flex-wrap" onLayout={(e) => setW(e.nativeEvent.layout.width)}>{w > 0 && cells}</View>
      {!to && <T className="text-center text-sm text-muted">Now tap the last day</T>}
    </View>
  );
}
