// Open a tab: the website's /new in the app. The form on top, and a paper slip below that fills in as you go
// (your name, the headcount as seats, how people join) and gets an OPEN stamp once the tab exists.
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { Platform, ScrollView, Share, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Reanimated, { Keyframe } from "react-native-reanimated";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurTargetView } from "expo-blur";
import { FADE, GlassBar, Dashes, Anim, Barcode, Btn, EASE, Err, Field, Icon, Label, Logo, Receipt, ReceiptLabel, ReceiptRow, T, Tap, Toggle } from "@/components/ui";
import { api, calDay, saveIdentity, tabUrl, tripDates, tripDays } from "@/lib/api";
import { useTheme } from "@/lib/theme";

const MIN = 2, MAX = 50; // same cap as the server
// A trip's days, as on the website: from 2 months back (a trip under way) to a year ahead, at most 60 days long.
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = calDay(s); d.setDate(d.getDate() + n); return iso(d); };
const TODAY = iso(new Date()), FIRST = addDays(TODAY, -60), LAST = addDays(TODAY, 424), MAX_DAYS = 60;

export default function NewTab() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ name?: string; kind?: string }>();
  const [name, setName] = useState(params.name ?? "");
  const [trip, setTrip] = useState(params.kind === "trip");
  const [tripName, setTripName] = useState("");
  const [range, setRange] = useState<{ from: string; to: string | null }>({ from: TODAY, to: addDays(TODAY, 2) });
  const [people, setPeople] = useState(MIN);
  const [addNames, setAddNames] = useState(false);
  const [names, setNames] = useState<string[]>([]);
  const [protect, setProtect] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null); // slug
  const [copied, setCopied] = useState(false);
  const insets = useSafeAreaInsets();
  const page = useRef<ComponentRef<typeof View>>(null); // the scrolling page, which the frosted top bar blurs on Android

  const setName_i = (i: number, v: string) => setNames((n) => Object.assign([...n], { [i]: v }));

  const create = async () => {
    setError("");
    if (!name.trim()) return setError("Enter your name.");
    if (trip && !tripName.trim()) return setError("Name the trip.");
    if (trip && !range.to) return setError("Tap the last day of the trip.");
    if (protect && password.length < 4) return setError("Pick a password, at least 4 characters.");
    setBusy(true);
    try {
      const others = addNames ? names.slice(0, people - 1).map((n) => n?.trim()).filter(Boolean) : [];
      const { slug, admin_token, admin_id } = await api("POST", "/api/splits", {
        members: [{ name: name.trim() }, ...others.map((n) => ({ name: n }))],
        size: people,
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

  const slip = <Slip name={name.trim()} people={people} protect={protect} opened={!!created}
    trip={trip ? { name: tripName.trim() || "Your trip", dates: range.to ? `${tripDates(range.from, range.to)} · ${tripDays(range.from, range.to)}d` : "Pick the dates" } : null} />;

  // As on home and a tab: the page scrolls under a frosted bar that runs up behind the status bar.
  const head = (
    <GlassBar target={page}>
      <Logo />
      <Tap accessibilityRole="button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        className="h-10 flex-row items-center gap-1.5 rounded-xl border border-line-2 bg-surface-2 pl-3 pr-4">
        <Icon.Back color={colors.text} size={16} />
        <T className="text-sm font-medium">Home</T>
      </Tap>
    </GlassBar>
  );

  if (created) {
    const link = tabUrl(created);
    return (
      <SafeAreaView edges={["bottom"]} className="flex-1 bg-bg">
        <BlurTargetView ref={page} style={{ flex: 1 }}>
        <ScrollView contentContainerClassName="gap-6 px-5 pb-10" contentContainerStyle={{ paddingTop: insets.top + 84 }}>
          <Anim entering={FADE} className="h-14 w-14 items-center justify-center rounded-full bg-owed">
            <Icon.Check color={colors["ink-text"]} size={26} />
          </Anim>
          <Anim entering={FADE} className="gap-3">
            <Eyebrow>Tab opened</Eyebrow>
            <T className="text-[44px] font-bold leading-[48px]">Send this link to the group</T>
          </Anim>
          <Anim entering={FADE} className="h-14 justify-center rounded-2xl border border-line-2 bg-surface px-5">
            <T mono className="text-sm" numberOfLines={1}>{link.replace(/^https?:\/\//, "")}</T>
          </Anim>
          <T className="text-[15px] leading-6 text-muted">
            {protect
              ? "Everyone opens the same link, picks their name and creates a password. Yours asks for the one you just set."
              : "Everyone opens the same link and picks their name."}
          </T>
          <View className="flex-row gap-2.5">
            <Btn className="flex-1" title={copied ? "Copied" : "Copy link"} onPress={async () => {
              await Clipboard.setStringAsync(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }} />
            <Btn className="flex-1" variant="ink" title="Share link"
              onPress={() => Share.share({ message: `${trip ? `Add what you pay on ${tripName.trim()} to quitz` : "Add what you paid on quitz"}, we'll settle up with UPI. ${link}`, url: link }).catch(() => {})} />
          </View>
          <Tap accessibilityRole="link" onPress={() => router.replace(`/g/${created}`)} className="flex-row items-center justify-center gap-2 py-2">
            <T className="text-[15px] font-medium text-accent">Open the tab</T>
            <Icon.Arrow color={colors.accent} size={16} />
          </Tap>
          <Anim entering={FADE}>{slip}</Anim>
        </ScrollView>
        </BlurTargetView>
        {head}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-bg">
      <BlurTargetView ref={page} style={{ flex: 1 }}>
      <KeyboardAvoidingView behavior={Platform.OS === "android" ? "height" : undefined} className="flex-1">
      <ScrollView contentContainerClassName="gap-7 px-5 pb-8" contentContainerStyle={{ paddingTop: insets.top + 84 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Anim entering={FADE} className="gap-3">
          <Eyebrow>{trip ? "New trip" : "Quick tab"}</Eyebrow>
          <T className="text-[44px] font-bold leading-[46px]" style={{ letterSpacing: -1.6 }}>{trip ? "Open a tab\nfor the trip" : "Open a tab\nfor the group"}</T>
          <T className="text-[15px] leading-6 text-muted">{trip
            ? "No account needed. Dates and categories, open until a week after you're back."
            : "No account needed. Open for 48 hours, read-only for a day, then deleted."}</T>
        </Anim>

        {/* trip or quick tab, as the website asks first */}
        <View accessibilityRole="radiogroup" className="flex-row gap-1 rounded-2xl border border-line bg-surface p-1">
          {([[false, "Quick tab", "48 hours"], [true, "Trip", "Dates and categories"]] as const).map(([k, title, sub]) => (
            <Tap key={title} accessibilityRole="radio" accessibilityState={{ checked: trip === k }} onPress={() => setTrip(k)}
              className={`flex-1 items-center rounded-xl py-2.5 ${trip === k ? "bg-ink" : ""}`}>
              <T className={`text-[15px] font-semibold ${trip === k ? "text-ink-text" : ""}`}>{title}</T>
              <T className={`text-[12px] ${trip === k ? "text-ink-text opacity-70" : "text-muted"}`}>{sub}</T>
            </Tap>
          ))}
        </View>

        {trip && (
          <Anim entering={FADE} className="gap-5">
            <View className="gap-2">
              <Label>Trip name</Label>
              <Field value={tripName} onChangeText={setTripName} placeholder="Goa 2027, Manali with college friends" maxLength={40} autoCapitalize="words" />
            </View>
            <View className="gap-2">
              <Label>When's the trip · tap the first day, then the last</Label>
              <Calendar range={range} onChange={setRange} />
            </View>
          </Anim>
        )}

        <View className="gap-2">
          <Label>Your name · you'll be the admin</Label>
          <Field value={name} onChangeText={setName} placeholder="As your friends know you" maxLength={40} autoCapitalize="words" autoComplete="name" />
        </View>

        <View className="overflow-hidden rounded-2xl border border-line bg-surface">
          <Opt title="People" sub={`Including you, up to ${MAX}`}>
            {/* the site's stepper: two square keys with the count big between them */}
            <View className="flex-row items-center gap-3">
              <Tap accessibilityLabel="One less" disabled={people === MIN} onPress={() => setPeople(people - 1)}
                className={`h-10 w-10 items-center justify-center rounded-xl border border-line-2 bg-surface-2 ${people === MIN ? "opacity-30" : ""}`}>
                <T className="text-xl leading-6">−</T>
              </Tap>
              <T className="w-8 text-center text-[24px] font-bold">{people}</T>
              <Tap accessibilityLabel="One more" disabled={people === MAX} onPress={() => setPeople(people + 1)}
                className={`h-10 w-10 items-center justify-center rounded-xl border border-line-2 bg-surface-2 ${people === MAX ? "opacity-30" : ""}`}>
                <T className="text-xl leading-6">+</T>
              </Tap>
            </View>
          </Opt>

          <Opt title="Add names now" sub="Or everyone adds themselves from the link" line>
            <Toggle label="Add names now" value={addNames} onChange={setAddNames} />
          </Opt>
          {addNames && (
            <Anim entering={FADE} className="px-4 pb-4">
              {/* the names on a torn receipt, numbered like the site's pop-up: you first, then a line per person */}
              <Receipt pad="px-5 py-2">
                <ReceiptLabel right={`${people} people`}>Who's splitting</ReceiptLabel>
                <ReceiptRow no="01"><T mono className="text-[15px] text-paper-ink">{name.trim() || "You"} <T mono className="text-[11px] text-paper-2">· admin</T></T></ReceiptRow>
                {Array.from({ length: people - 1 }, (_, i) => (
                  <ReceiptRow key={i} no={String(i + 2).padStart(2, "0")} last={i === people - 2}>
                    <Field className="h-12 border-0 text-paper-ink" value={names[i] ?? ""} onChangeText={(v) => setName_i(i, v)} placeholder={`Person ${i + 2}`} maxLength={40} autoCapitalize="words" />
                  </ReceiptRow>
                ))}
                <Dashes /><T mono className="pb-1 pt-2.5 text-[11px] leading-4 text-paper-2">Leave any blank. They tap "I'm not on the list" and add themselves.</T>
              </Receipt>
            </Anim>
          )}

          <Opt title="Password protect" sub={protect ? "Everyone signs in with their own password" : "Off: anyone can pick any name"} line>
            <Toggle label="Password protect" value={protect} onChange={setProtect} />
          </Opt>
          {protect && (
            <Anim entering={FADE} className="px-4 pb-4">
              <Receipt pad="px-5 py-2">
                <ReceiptLabel right="4+ characters">Admin lock</ReceiptLabel>
                <ReceiptRow no={<Icon.Lock color={colors["paper-2"]} size={16} />} last>
                  <Field className="h-12 border-0 text-paper-ink" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" maxLength={100} placeholder="Your password" />
                </ReceiptRow>
                <Dashes /><T mono className="pb-1 pt-2.5 text-[11px] leading-4 text-paper-2">You need it to open the tab as the admin, on this phone too. Everyone else creates their own the first time they pick their name.</T>
              </Receipt>
            </Anim>
          )}
        </View>

        <View className="gap-3">
          <Err>{error}</Err>
          <Btn variant="ink" title="Open tab" busy={busy} onPress={create} after={<Icon.Arrow color={colors["ink-text"]} size={16} />} />
        </View>

        {slip}
      </ScrollView>
      </KeyboardAvoidingView>
      </BlurTargetView>
      {head}
    </SafeAreaView>
  );
}

const Eyebrow = ({ children }: { children: string }) => {
  return (
    <View className="flex-row items-center gap-2.5">
      <View className="h-px w-4 bg-accent" />
      <T className="text-sm text-accent">{children}</T>
    </View>
  );
};

function Opt({ title, sub, line, children }: { title: string; sub: string; line?: boolean; children: React.ReactNode }) {
  return (
    <View className={`flex-row items-center justify-between gap-4 p-4 ${line ? "border-t border-line" : ""}`}>
      <View className="flex-1 gap-0.5">
        <T className="text-[16px]">{title}</T>
        <T className="text-[13px] text-muted">{sub}</T>
      </View>
      {children}
    </View>
  );
}

// The website's new-tab receipt: quitz and its line, the number, when, how many and who's admin, nothing spent or owed
// yet, and an OPEN stamp that waits faintly and lands once the tab exists.
const stampIn = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 1.8 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: EASE },
}).duration(450);

function Slip({ name, people, opened, trip }: { name: string; people: number; protect: boolean; opened: boolean; trip: { name: string; dates: string } | null }) {
  const { colors } = useTheme();
  const line = (k: string, v: string) => (
    <View className="flex-row justify-between gap-3 py-0.5">
      <T mono className="text-[13px] text-paper-2">{k}</T>
      <T mono className="shrink text-[13px] text-paper-ink" numberOfLines={1}>{v}</T>
    </View>
  );
  const rule = <Dashes className="my-3" />;
  const created = new Date().toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const stamp = (
    <View style={{ borderRadius: 6, borderWidth: 2.5, borderStyle: opened ? "solid" : "dashed", borderColor: colors["pos-p"], paddingHorizontal: 14, paddingVertical: 5,
      transform: [{ rotate: "-9deg" }], opacity: opened ? 1 : 0.3 }}>
      <T className="text-[20px] font-bold text-pos-p">OPEN</T>
    </View>
  );
  return (
    <Receipt>
      <View className="items-center pt-2"><Logo size={24} /></View>
      <T mono className="mt-1.5 text-center text-[12px] text-paper-2">Split it. Settle it. Call it quits.</T>
      {rule}
      {line("No.", "#new-tab")}
      {trip && line("Trip", trip.name)}
      {trip && line("Dates", trip.dates)}
      {line("Created", created)}
      {line("People", String(people))}
      {line("Admin", name || "You")}
      {rule}
      <View className="flex-row justify-between"><T mono className="text-[15px] text-paper-ink">Spent</T><T mono className="text-[15px] text-paper-ink">₹0</T></View>
      {rule}
      <T mono className="text-[11px] uppercase text-paper-2">Settle up</T>
      <T mono className="mt-1 text-[13px] text-paper-2">Nobody owes anything yet</T>
      <View className="my-3 items-center">{opened ? <Reanimated.View entering={stampIn}>{stamp}</Reanimated.View> : stamp}</View>
      {rule}
      <Barcode code="new-tab" />
      <T mono className="mt-3 text-center text-[12px] text-paper-ink">Thank you for splitting with quitz</T>
      <T mono className="mt-1 pb-2 text-center text-[11px] text-paper-2">quitz.tech</T>
    </Receipt>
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
  const cells: React.ReactNode[] = Array.from({ length: view.getDay() }, (_, i) => <View key={`b${i}`} style={{ width: cell, height: cell }} />);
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
          backgroundColor: end ? colors.accent : undefined, borderWidth: !end && day === TODAY ? 1 : 0, borderColor: colors["line-2"] }}>
          <T className={`text-[15px] ${end ? "font-semibold text-ink-text" : ""}`}>{d}</T>
        </View>
      </Tap>,
    );
  }
  const arrow = (n: number, disabled: boolean, label: string) => (
    <Tap accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={() => month(n)}
      className={`h-10 w-10 items-center justify-center rounded-xl border border-line-2 bg-surface-2 ${disabled ? "opacity-30" : ""}`}>
      <View style={n < 0 ? undefined : { transform: [{ rotate: "180deg" }] }}><Icon.Back color={colors.text} size={16} /></View>
    </Tap>
  );
  return (
    <View className="gap-3 rounded-2xl border border-line bg-surface p-4">
      <View className="flex-row items-center justify-between">
        {arrow(-1, iso(view) <= FIRST.slice(0, 8) + "01", "Last month")}
        <T className="text-[16px] font-semibold">{view.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</T>
        {arrow(1, iso(new Date(y, mo + 1, 1)) > LAST, "Next month")}
      </View>
      <View className="flex-row">
        {["S", "M", "T", "W", "T", "F", "S"].map((l, i) => <T key={i} style={{ width: cell }} className="text-center text-[12px] text-dim">{l}</T>)}
      </View>
      <View className="flex-row flex-wrap" onLayout={(e) => setW(e.nativeEvent.layout.width)}>{w > 0 && cells}</View>
      <View className="flex-row justify-between border-t border-line pt-3">
        <T className="text-sm">{to ? tripDates(from, to) : `${tripDates(from, from)} – pick the last day`}</T>
        {to && <T mono className="text-sm text-muted">{tripDays(from, to)} day{tripDays(from, to) === 1 ? "" : "s"}</T>}
      </View>
    </View>
  );
}
