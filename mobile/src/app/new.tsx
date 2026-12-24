// A new quick tab, trip or group: who's in (friends as you type, or an email), a trip's dates. Then a
// quick tab's link to send.
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Share, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Anim, Avatar, Btn, Disc, Err, FADE, Icon, Input, Seg, T, Tap, Torn, useCopy } from "@/components/ui";
import { api, calDay, plural, saveIdentity, tabUrl, tripDates, tripDays } from "@/lib/api";
import { addPick, PeopleField, PersonRow, pickOf, useFriends, type Pick } from "@/components/people";
import { authed, claimTab, type Me } from "@/lib/auth";
import { EDGE, TINT, useTheme } from "@/lib/theme";

const MAX = 50; // same cap as the server
// A trip's days, as on the website: from 2 months back (a trip under way) to a year ahead, at most 60 days long.
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = calDay(s); d.setDate(d.getDate() + n); return iso(d); };
const TODAY = iso(new Date()), FIRST = addDays(TODAY, -60), LAST = addDays(TODAY, 424), MAX_DAYS = 60;

export default function New() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<"tab" | "trip" | "group">(params.kind === "trip" || params.kind === "group" ? params.kind : "tab");
  const trip = kind === "trip", group = kind === "group", quick = kind === "tab";
  const [name, setName] = useState("");
  const [range, setRange] = useState<{ from: string; to: string | null }>({ from: TODAY, to: addDays(TODAY, 2) });
  const [dates, setDates] = useState(false); // the calendar is open
  const [me, setMe] = useState<Me | null>(null);
  const friends = useFriends();
  const [people, setPeople] = useState<Pick[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ slug: string; missed: string[] } | null>(null); // missed: who couldn't be added, and why
  const [copied, copy] = useCopy();

  useEffect(() => { authed<Me>("GET", "/api/me").then(setMe).catch(() => {}); }, []);

  const free = friends.filter((f) => !people.some((p) => p.friend_id === f.id));
  // Everyone added, or why the last one can't be
  const withPick = (p: Pick): Pick[] | string => {
    if (me && p.email === me.email) return "That's your own email.";
    if ([me?.name ?? "", ...people.map((x) => x.name)].some((n) => n.toLowerCase() === p.name.toLowerCase())) return `${p.name} is already in. Use another name, like ${p.name} K.`;
    return people.length >= MAX - 1 ? `That's the most: ${MAX} people.` : [...people, p];
  };
  const add = (p: Pick) => {
    const next = withPick(p);
    if (typeof next === "string") return setError(next);
    setError("");
    setPeople(next);
  };

  const create = async () => {
    setError("");
    if (!quick && !name.trim()) return setError(trip ? "Name the trip." : "Name the group.");
    if (trip && !range.to) { setDates(true); return setError("Tap the last day of the trip."); }
    let all = people;
    if (q.trim()) { // typed and not added yet: they count too
      const p = pickOf(q, free, quick), next = p ? withPick(p) : `Pick ${q.trim()} from your friends, or type their email.`;
      if (typeof next === "string") return setError(next);
      all = next;
    }
    setBusy(true);
    try {
      let slug: string;
      if (!group) {
        const you = me ?? await authed<Me>("GET", "/api/me");
        const t = await (trip ? authed : api)("POST", "/api/splits", {
          members: [you.name, ...all.filter((p) => !p.friend_id && !p.email).map((p) => p.name)].map((n) => ({ name: n })),
          admin_password: null, website: "", name: trip ? name.trim() : "Quick Tab",
          ...(trip && { trip: { starts_on: range.from, ends_on: range.to } }),
        });
        slug = t.slug;
        const id = { me: t.admin_id, adminToken: t.admin_token, token: null };
        await saveIdentity(slug, id);
        if (quick) await claimTab(slug, id); // a trip is your account's from the start
      } else slug = (await authed("POST", "/api/groups", { name: name.trim() })).slug;
      // One at a time: someone who can't be added doesn't undo the rest
      const missed: string[] = [];
      for (const p of all.filter((x) => x.friend_id || x.email)) await addPick(slug, p).catch((e) => missed.push(`${p.email ?? p.name}: ${(e as Error).message}`));
      setCreated({ slug, missed });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    const link = tabUrl(created.slug);
    return (
      <SafeAreaView className="flex-1 bg-bg">
        <View className="flex-1 items-center justify-center gap-3 px-6">
          <Anim entering={FADE}><Disc icon={quick ? Icon.Receipt : trip ? Icon.Trip : Icon.Flat} tint={quick ? TINT.mint : trip ? TINT.amber : TINT.lilac} size={96} /></Anim>
          <T accessibilityRole="header" className="pt-3 text-center text-[32px] font-bold leading-9">{quick ? "Your tab is open" : `${name.trim()} is ready`}</T>
          <T className="text-center text-base leading-6 text-muted">
            {quick ? "Send the link. It opens on the website, so nobody needs the app." : `Everyone you added has it on their Home. Add more people any time, from the top of the ${trip ? "trip" : "group"}.`}
          </T>
          {!!created.missed.length && <View className="w-full"><Err>{`Not added: ${created.missed.join(" ")}`}</Err></View>}
          {quick && (
            <Tap accessibilityRole="button" accessibilityLabel="Copy link" className="mt-3 h-14 w-full flex-row items-center gap-3 rounded-2xl bg-surface-2 px-4"
              onPress={() => copy(link)}>
              <T className="min-w-0 flex-1 text-[15px]" numberOfLines={1}>{link.replace(/^https?:\/\//, "")}</T>
              <T className="text-[15px] font-bold text-accent">{copied ? "Copied" : "Copy"}</T>
            </Tap>
          )}
        </View>
        <View className="gap-2.5 px-6 pb-4">
          {quick && <Btn variant="ink" title="Send the link" icon={<Icon.Send color={colors["ink-text"]} size={19} />}
            onPress={() => Share.share({ message: `Add what you paid on quitz, we'll settle up with UPI. ${link}` }).catch(() => {})} />}
          <Btn variant={quick ? "plain" : "ink"} title={quick ? "Open the tab" : trip ? "Open the trip" : "Open the group"} onPress={() => router.replace(`/g/${created.slug}`)} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View className="flex-1 bg-bg">
      <Torn over color={quick ? TINT.mint : trip ? TINT.amber : TINT.lilac} className="px-6 pb-3" style={{ paddingTop: insets.top }}>
      <View className="h-12 flex-row items-center justify-between">
        <Tap accessibilityRole="button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} className="h-11 w-[70px] justify-center"><T className="text-base font-semibold">Cancel</T></Tap>
        <T accessibilityRole="header" className="text-[17px] font-bold">{quick ? "New quick tab" : trip ? "New trip" : "New group"}</T>
        <View className="w-[70px]" />
      </View>
      <View className="pt-1.5"><Seg options={[["tab", "Quick tab"], ["trip", "Trip"], ["group", "Group"]]} value={kind} onChange={(k) => { setKind(k); setError(""); if (k !== "tab") setPeople(people.filter((p) => p.friend_id || p.email)); }} /></View>
      <T className="pt-2.5 text-center text-sm opacity-80">{quick ? "Open for 48 hours. Anyone with the link can use it" : trip ? "Has dates, and closes a week after you're back" : "For a flat, a couple or a team. Never closes"}</T>
      </Torn>
      <KeyboardAwareScrollView bottomOffset={150} keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 24 }}>

        {!quick && <View className="gap-3 pt-5">
          <Input label={trip ? "Trip name" : "Group name"} icon={trip ? Icon.Trip : Icon.Flat} value={name} onChangeText={(v) => { setName(v); setError(""); }} placeholder={trip ? "Goa 2027" : "Flat 302"}
            maxLength={40} autoCapitalize="words" returnKeyType="done" />
          {trip && (
            <Tap accessibilityRole="button" accessibilityLabel="Trip dates" accessibilityState={{ expanded: dates }} onPress={() => setDates(!dates)}
              className="h-[62px] flex-row items-center rounded-2xl bg-surface pl-4 pr-4" style={{ borderWidth: 1.5, borderColor: dates ? colors.accent : EDGE }}>
              <Icon.Cal color={dates ? colors.accent : colors.muted} size={21} />
              <View className="flex-1 pl-[10px]">
                <T className={`text-[13px] font-semibold ${dates ? "text-accent" : "text-muted"}`}>Dates</T>
                <T className="text-[17px] font-medium">{range.to ? tripDates(range.from, range.to) : `${tripDates(range.from, range.from)} to…`}</T>
              </View>
              {!!range.to && <T className="text-[15px] text-muted">{plural(tripDays(range.from, range.to), "day")}</T>}
            </Tap>
          )}
          {trip && dates && <Anim entering={FADE}><Calendar range={range} onChange={(r) => { setRange(r); if (r.to) setDates(false); }} /></Anim>}
        </View>}

        <View className="flex-row items-baseline justify-between pt-6">
          <T accessibilityRole="header" className="text-lg font-bold">Who&apos;s in</T>
          <T className="text-[15px] text-muted">{people.length ? `${people.length + 1} people` : "Just you so far"}</T>
        </View>
        <PersonRow badge={<Avatar name={me?.name ?? "You"} size={42} you />} end={<T className="text-[15px] text-muted">You</T>}>
          <T className="text-[17px] font-semibold" numberOfLines={1}>{me?.name ?? "You"}</T>
        </PersonRow>
        {people.map((p) => (
          <PersonRow key={p.email ?? p.friend_id ?? p.name} badge={<Avatar name={p.name} size={42} />}
            end={<Tap accessibilityRole="button" accessibilityLabel={`Take ${p.name} off`} onPress={() => setPeople(people.filter((x) => x !== p))} className="-mr-3 h-11 w-11 items-center justify-center"><Icon.X color={colors.muted} size={18} /></Tap>}>
            <T className="text-[17px] font-semibold" numberOfLines={1}>{p.email ?? p.name}</T>
            <T className="text-sm text-muted" numberOfLines={1}>{p.friend_id ? "Friend" : p.email ? "By email" : "Just the name"}</T>
          </PersonRow>
        ))}
        <View className="h-2" />
        <PeopleField q={q} setQ={(v) => { setQ(v); if (v) setError(""); }} friends={free} names={quick} onPick={add} />
      </KeyboardAwareScrollView>
      <View className="gap-2.5 border-t border-line px-6 pt-3" style={{ paddingBottom: insets.bottom + 14 }}>
        <Err>{error}</Err>
        <Btn variant="ink" title={quick ? "Open the tab" : trip ? "Create the trip" : "Create the group"} busy={busy} onPress={create} />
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
      className={`h-10 w-10 items-center justify-center rounded-full bg-surface-2 ${disabled ? "opacity-30" : ""}`}>
      <View style={n < 0 ? undefined : { transform: [{ rotate: "180deg" }] }}><Icon.Back color={colors.text} size={16} /></View>
    </Tap>
  );
  return (
    <View className="gap-3 rounded-3xl border border-line bg-surface p-4">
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
