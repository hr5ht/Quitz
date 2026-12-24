// Adding people by typing: your friends come up as you type a name, and any email works. An email with an account joins straight
// away; anyone else gets an invite email and a place that becomes theirs when they say yes (the server decides).
import { useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import type { Ctx } from "@/components/sheets";
import { Anim, Avatar, Disc, Err, FADE, Icon, Input, Sheet, T, Tap } from "@/components/ui";
import { authed } from "@/lib/auth";
import { TINT, useTheme } from "@/lib/theme";

export type Friend = { id: number; name: string; email: string };
export type Pick = { name: string; friend_id?: number; email?: string }; // neither: a plain name, for someone without an account

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function useFriends() {
  const [friends, setFriends] = useState<Friend[]>([]);
  useEffect(() => { authed<{ friends: Friend[] }>("GET", "/api/friends").then((r) => setFriends(r.friends)).catch(() => {}); }, []);
  return friends;
}

// Who the typed text means as it stands: a friend's full name or email, an email, or (in a quick tab) just a name
export function pickOf(q: string, friends: Friend[], names: boolean): Pick | null {
  const s = q.trim(), f = friends.find((x) => same(x.name, s) || same(x.email, s));
  if (!s) return null;
  if (f) return { name: f.name, friend_id: f.id };
  if (EMAIL.test(s)) return { name: s.split("@")[0], email: s.toLowerCase() };
  return names ? { name: s.slice(0, 40) } : null;
}
export const addPick = (slug: string, p: Pick) => authed("POST", `/api/groups/${slug}/members`, p.email ? { email: p.email } : { friend_id: p.friend_id });

export const PersonRow = ({ badge, children, end }: { badge: ReactNode; children: ReactNode; end?: ReactNode }) => (
  <View className="h-[58px] flex-row items-center gap-3.5">{badge}<View className="h-full min-w-0 flex-1 justify-center">{children}</View>{end}</View>
);

export function PeopleField({ q, setQ, friends, names, onPick, autoFocus }: {
  q: string; setQ: (q: string) => void; friends: Friend[]; names: boolean; onPick: (p: Pick) => void; autoFocus?: boolean;
}) {
  const { colors } = useTheme();
  const [focus, setFocus] = useState(false);
  const s = q.trim().toLowerCase(), typed = pickOf(q, friends, names);
  const found = s || focus ? friends.filter((f) => f.name.toLowerCase().includes(s) || f.email.toLowerCase().includes(s)).slice(0, 4) : [];
  const take = (p: Pick) => { onPick(p); setQ(""); }; // the field keeps the keyboard, ready for the next one
  const option = (key: string, badge: ReactNode, title: string, sub: string, p: Pick) => (
    <Tap key={key} accessibilityRole="button" onPress={() => take(p)} className="min-h-[58px] flex-row items-center gap-3 px-3 py-1.5">
      {badge}
      <View className="min-w-0 flex-1"><T className="text-base font-semibold" numberOfLines={1}>{title}</T><T className="text-sm text-muted" numberOfLines={1}>{sub}</T></View>
      <Icon.Plus color={colors.accent} size={19} />
    </Tap>
  );
  return (
    <View>
      <Input label="Add someone" icon={Icon.UserPlus} value={q} onChangeText={setQ} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} onSubmitEditing={() => typed && take(typed)} submitBehavior="submit"
        autoFocus={autoFocus} placeholder={names ? "Name or email" : "Friend's name or email"} accessibilityLabel="Add someone by name or email" autoCapitalize="none" autoCorrect={false} maxLength={254} returnKeyType="done" />
      {(!!found.length || !!s) && (
        <Anim entering={FADE} className="mt-2 rounded-2xl bg-surface-2 py-1.5">
          {found.map((f) => option(`f${f.id}`, <Avatar name={f.name} size={38} />, f.name, f.email, { name: f.name, friend_id: f.id }))}
          {!!typed?.email && option("email", <Disc icon={Icon.Mail} tint={TINT.sky} size={38} />, typed.email, "Add by email. New to quitz? They get an invite", typed)}
          {!!typed && !typed.email && !typed.friend_id && option("name", <Avatar name={typed.name} size={38} />, `Add "${typed.name}"`, "Just a name, no account needed", typed)}
          {!typed && !found.length && <T className="px-4 py-3 text-[15px] leading-5 text-muted">No friend called {q.trim()}. Type their email to add them.</T>}
        </Anim>
      )}
    </View>
  );
}

// More people for a trip or group that's already open. Each one is added as soon as you pick them.
export function AddPeople({ c, open, onClose }: { c: Ctx; open: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const friends = useFriends();
  const [q, setQ] = useState("");
  const [added, setAdded] = useState("");
  const [error, setError] = useState("");
  const inIt = (n: string) => c.data.members.some((m) => same(m.name, n));
  const add = async (p: Pick) => {
    setAdded(""); setError("");
    try {
      await addPick(c.slug, p);
      await c.load();
      setAdded(p.name);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <Sheet tint={TINT.lilac} open={open} onClose={() => { setQ(""); setAdded(""); setError(""); onClose(); }} title="Add people">
      <View>
        <PeopleField q={q} setQ={(v) => { setQ(v); if (v) { setAdded(""); setError(""); } }} friends={friends.filter((f) => !inIt(f.name))} names={false} onPick={add} autoFocus />
        {!!added && <View className="flex-row items-center gap-2 pt-2"><Icon.Check color={colors.owed} size={18} /><T accessibilityLiveRegion="polite" className="flex-1 text-[15px] font-medium text-owed">{added} is in</T></View>}
        {!!error && <View className="pt-2"><Err>{error}</Err></View>}
        <View className="flex-row flex-wrap gap-2 pt-4">
          {c.data.members.map((m) => (
            <View key={m.id} className="h-9 flex-row items-center gap-2 rounded-full bg-surface-2 pl-1 pr-3.5">
              <Avatar name={m.name} size={28} you={m.id === c.identity.me} /><T className="text-sm font-medium" numberOfLines={1}>{c.label(m.id)}</T>
            </View>
          ))}
        </View>
      </View>
    </Sheet>
  );
}
