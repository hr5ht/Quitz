// Activity: every change in your tabs and groups, newest first, by day. Tap one to open where it happened.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, CAT_LOOK, Disc, Err, Icon, PageTitle, T, Tap, usePrintRefresh } from "@/components/ui";
import { money, type Category } from "@/lib/api";
import { authed, type Me } from "@/lib/auth";
import { guessCat } from "@/lib/sum";
import { TINT, useTheme } from "@/lib/theme";

type Item = { id: number; action: string; details: any; created_at: number; slug: string; group_name: string; kind?: "expense" | "payment" | null; category?: Category | null };

// What one change says: [who, what they did, to what]. Who is empty when a tab didn't know who was on the phone.
function sentence(a: Item): [string, string, string] {
  const d = a.details, by: string = d.by || "", what: string = d.description || d.name || "";
  if (a.kind === "payment") {
    const [pay, how] = what.split(" · "); // "Neha paid You · Cash"
    return a.action === "added" ? ["", "", how ? `${pay} by ${how === "UPI" ? "UPI" : how.toLowerCase()}` : pay] : [by, by ? ` ${a.action} a payment: ` : `Payment ${a.action}: `, pay];
  }
  const verbs: Record<string, [by: string, alone: string]> = {
    added: ["added", "was added"], edited: ["edited", "was edited"], deleted: ["deleted", "was deleted"], restored: ["brought back", "was brought back"],
    created: ["opened", "was opened"], member_added: ["added", "joined"], member_removed: ["removed", "was removed"], upi_set: ["added a UPI ID for", "added a UPI ID"],
    member_left: ["left", "left"], renamed: ["renamed the group to", "is the group's new name"], owner_changed: ["handed the group to", "now owns the group"],
    group_deleted: ["deleted the group", "was deleted"], group_restored: ["restored the group", "was restored"],
  };
  const [verb, alone] = verbs[a.action] ?? [a.action.replace(/_/g, " "), a.action.replace(/_/g, " ")];
  if (a.action === "member_left") return [by || what, " left", ""];
  if (a.action === "member_renamed") {
    const [from, to = ""] = what.split(" → ");
    return [from, " is now ", to];
  }
  return by ? [by, ` ${verb} `, what] : ["", "", `${what}\u0000 ${alone}`]; // the part after the mark isn't bold
}

function dayOf(t: number) {
  const d = new Date(t * 1000);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" });
}

export default function Activity() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [feed, setFeed] = useState<Item[] | null>(null);
  const [me, setMe] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => Promise.all([authed<Item[]>("GET", "/api/me/activity"), authed<Me>("GET", "/api/me")])
    .then(([f, m]) => { setFeed(f); setMe(m.name); setError(""); }).catch((e) => setError(e.message)), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const refresh = usePrintRefresh(load, insets.top + 8);

  // The change as a small mark on the badge: what it was for when added, green for money that moved, red for gone
  const look = (a: Item): [icon: (p: { color: string; size?: number }) => ReactNode, tint: string] => {
    if (a.kind === "payment" && a.action === "added") return [Icon.Check, TINT.mint];
    if (a.action === "added") return CAT_LOOK[a.category ?? guessCat(a.details.description ?? "")];
    if (/deleted|removed|left/.test(a.action)) return [Icon.Trash, TINT.rose];
    if (/edited|renamed/.test(a.action)) return [Icon.Pencil, TINT.sky];
    if (/restored/.test(a.action)) return [Icon.History, TINT.amber];
    if (a.action === "upi_set") return [Icon.Rupee, TINT.mint];
    return a.action === "created" ? [Icon.Receipt, TINT.lilac] : [Icon.UserPlus, TINT.lilac];
  };

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-bg">
      <PageTitle>Activity</PageTitle>
      <ScrollView contentContainerClassName="pb-8" refreshControl={refresh.control}>
        {!!error && <View className="px-6 pt-2"><Err>{error}</Err></View>}
        {!feed && !error && <T className="px-6 pt-4 text-[15px] text-muted">Loading…</T>}
        {feed?.length === 0 && (
          <View className="mx-6 mt-4 items-center gap-2 rounded-2xl bg-surface-2 px-6 py-8">
            <Disc icon={Icon.Bell} tint={TINT.amber} size={56} />
            <T className="pt-2 text-[20px] font-bold">Nothing here yet</T>
            <T className="text-center text-[15px] leading-5 text-muted">When anyone in your tabs adds, changes or settles something, it shows up here.</T>
          </View>
        )}
        {feed?.map((a, i) => {
          const day = dayOf(a.created_at), [who, verb, what] = sentence(a), [bold, rest = ""] = what.split("\u0000"), [icon, tint] = look(a);
          const gone = a.action === "deleted";
          return (
            <View key={a.id}>
              {(!i || dayOf(feed[i - 1].created_at) !== day) && <T accessibilityRole="header" className={`px-6 pb-0.5 text-[15px] font-bold text-muted ${i ? "pt-5" : "pt-2"}`}>{day}</T>}
              <Tap accessibilityRole="button" onPress={() => router.push(`/g/${a.slug}`)} className="min-h-[68px] flex-row items-center gap-3.5 px-6 py-2">
                <View>
                  <Disc icon={icon} tint={tint} />
                  {!!who && <View className="absolute -bottom-1 -right-1.5 rounded-full border-2 border-bg"><Avatar name={who} size={22} you={who === me} /></View>}
                </View>
                <View className="min-w-0 flex-1">
                  <T className="text-base leading-[21px]" numberOfLines={2}>
                    {!!who && <T className="text-base font-semibold">{who === me ? "You" : who}</T>}{verb}<T className="text-base font-semibold">{bold}</T>{rest}
                  </T>
                  <T className="pt-0.5 text-sm text-muted" numberOfLines={1}>{a.group_name}, {new Date(a.created_at * 1000).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</T>
                </View>
                {!!a.details.amount_paise && <T className={`text-[17px] font-semibold ${gone ? "text-muted" : ""}`} style={gone ? { textDecorationLine: "line-through", color: colors.muted } : undefined}>{money(a.details.amount_paise)}</T>}
              </Tap>
            </View>
          );
        })}
      </ScrollView>
      {refresh.slipEl}
    </SafeAreaView>
  );
}
