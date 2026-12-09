// Groups, like the website: the "Add people" popup that lists your friends, filters as you type a name, and takes
// any email. An email with an account joins straight away; anyone else gets an invite email (the server decides).
import { useState } from "react";
import { View } from "react-native";
import { Avatar, Btn, Field, Icon, Rows, Sheet, T, Tap } from "@/components/ui";
import { authed } from "@/lib/auth";
import { useTheme } from "@/lib/theme";

export type Friend = { id: number; name: string; email: string };
export type Pick = { name: string; friend_id?: number; email?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const keyOf = (p: Pick) => (p.email ? `e:${p.email}` : `f:${p.friend_id}`);
export const myFriends = () => authed<{ friends: Friend[] }>("GET", "/api/friends").then((r) => r.friends).catch(() => [] as Friend[]);

// Mount it with a new key each time it opens, so it starts from what's chosen so far.
export function PeopleSheet({ open, onClose, friends, taken = [], chosen = [], onDone }: {
  open: boolean; onClose: () => void; friends: Friend[]; taken?: string[]; chosen?: Pick[]; onDone: (picked: Pick[]) => void;
}) {
  const { colors } = useTheme();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Pick[]>(chosen);
  const has = (p: Pick) => picked.some((x) => keyOf(x) === keyOf(p));
  const toggle = (p: Pick) => setPicked((now) => (now.some((x) => keyOf(x) === keyOf(p)) ? now.filter((x) => keyOf(x) !== keyOf(p)) : [...now, p]));
  const free = friends.filter((f) => !taken.includes(f.name));
  const s = q.trim().toLowerCase();
  const typedEmail = EMAIL_RE.test(s) && !free.some((f) => f.email.toLowerCase() === s) ? { name: s, email: s } : null;
  const addEmail = () => { if (typedEmail) { if (!has(typedEmail)) toggle(typedEmail); setQ(""); } };

  const row = (p: Pick, sub: string, mail: boolean) => {
    const on = has(p);
    return (
      <Tap key={keyOf(p)} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { toggle(p); if (p.email) setQ(""); }}
        className="flex-row items-center gap-3 px-4 py-3" style={{ backgroundColor: on ? "#1c1a17" : colors.surface }}>
        {mail ? <View className="h-9 w-9 items-center justify-center rounded-full bg-surface-2"><Icon.Mail color={colors.text} size={16} /></View> : <Avatar name={p.name} />}
        <View className="flex-1 gap-0.5">
          <T className="text-[15px] font-medium" numberOfLines={1}>{p.name}</T>
          <T className="text-xs text-muted" numberOfLines={1}>{sub}</T>
        </View>
        {on ? <Icon.Check color={colors.accent} size={18} /> : <Icon.Plus color={colors.dim} size={18} />}
      </Tap>
    );
  };
  const rows = [
    ...(typedEmail && !has(typedEmail) ? [row(typedEmail, "Add by email", true)] : []),
    ...picked.filter((p) => p.email).map((p) => row(p, "Joins if they're on quitz, or gets an invite email", true)),
    ...free.filter((f) => !s || f.name.toLowerCase().includes(s) || f.email.toLowerCase().includes(s))
      .map((f) => row({ name: f.name, friend_id: f.id }, f.email, false)),
  ];
  const n = picked.length;
  return (
    <Sheet open={open} onClose={onClose} title="Add people"
      footer={<Btn variant="ink" className="flex-1" disabled={!n} title={n ? `Add ${n} ${n === 1 ? "person" : "people"}` : "Add people"}
        onPress={() => { onDone(picked); onClose(); }} />}>
      <Field value={q} onChangeText={setQ} onSubmitEditing={addEmail} placeholder="Search friends or type an email"
        autoCapitalize="none" autoCorrect={false} returnKeyType="done" submitBehavior="submit" />
      {rows.length ? <Rows>{rows}</Rows> : (
        <T className="text-sm leading-5 text-muted">
          {s ? `No friend matches "${q.trim()}". Type their email to add them.` : "Type an email to add someone. Your friends show up here."}
        </T>
      )}
    </Sheet>
  );
}
