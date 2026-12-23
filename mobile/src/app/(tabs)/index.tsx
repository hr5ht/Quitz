// Home. Signed out: every tab this phone opened or created, with who you are in it, so this list is the account.
// Signed in: your account's groups and tabs, the same on every device.
import { router, useFocusEffect } from "expo-router";
import { type ComponentRef, useCallback, useRef, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurTargetView } from "expo-blur";
import { FADE, GlassBar, usePrintRefresh, Anim, Tap, Btn, Err, Field, Icon, Label, Logo, T, Tag, useConfirm } from "@/components/ui";
import { api, ApiError, BASE, forgetTab, rupees, savedTabs, slugFrom, tabTitle, lifeOf, type Identity, type Tab } from "@/lib/api";
import { isSignedIn, myList, type Listed } from "@/lib/auth";
import { useTheme } from "@/lib/theme";

type Row = { slug: string; identity: Identity; data?: Tab; error?: string };

export default function Home() {
  const { colors } = useTheme();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [list, setList] = useState<Listed[] | null>(null); // signed in: from your account
  const [link, setLink] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (await isSignedIn()) {
      try {
        setList(await myList());
        return setError("");
      } catch {} // offline, a lapsed session or an older server: this phone's own list, so your tabs never vanish
    }
    setList(null);
    const saved = await savedTabs();
    const loaded = await Promise.all(saved.map(async ({ slug, addedAt, ...identity }): Promise<Row | null> => {
      try {
        return { slug, identity, data: await api<Tab>("GET", `/api/splits/${slug}`) };
      } catch (err) {
        // Gone for good (a day after it closed, or the admin deleted it): drop it from the phone too.
        if (err instanceof ApiError && err.status === 404) {
          await forgetTab(slug);
          return null;
        }
        return { slug, identity, error: (err as Error).message };
      }
    }));
    setRows(loaded.filter((r): r is Row => r !== null));
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  const insets = useSafeAreaInsets();
  const page = useRef<ComponentRef<typeof View>>(null); // the scrolling page, which the frosted top bar blurs on Android
  const refresh = usePrintRefresh(load, insets.top + 51);

  const open = async () => {
    // A 6-character join code ("K7M 4QX") instead of a link: the server swaps it for the tab
    const code = link.toUpperCase().replace(/[^0-9A-Z]/g, "");
    if (link.trim().length <= 8 && code.length === 6) {
      try {
        const { slug } = await api<{ slug: string }>("POST", "/api/code", { code });
        setError("");
        setLink("");
        return router.push(`/g/${slug}`);
      } catch (err) {
        // After a wrong code the server wants Cloudflare's bot check, which only runs in a browser
        if (err instanceof ApiError && err.status === 428) return Linking.openURL(`${BASE}/?code=${code}`);
        return setError((err as Error).message);
      }
    }
    const slug = slugFrom(link);
    if (!slug) return setError("Paste the link someone sent you, or type its 6-character code.");
    setError("");
    setLink("");
    router.push(`/g/${slug}`);
  };

  const [confirmEl, ask] = useConfirm();
  const remove = async (slug: string) => {
    if (!(await ask("Remove from this phone?", "The tab stays open for everyone else. You can open it again from the link.", "Remove"))) return;
    await forgetTab(slug);
    load();
  };

  return (
    <SafeAreaView edges={[]} className="flex-1 bg-bg">
      {/* As on a tab: the page scrolls under a frosted logo bar that runs up behind the status bar. */}
      <BlurTargetView ref={page} style={{ flex: 1 }}>
      <ScrollView
        contentContainerClassName="gap-8 px-5 pb-8"
        contentContainerStyle={{ paddingTop: insets.top + 76 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={refresh.control}
      >
        <View className="gap-2.5">
          <Label>Got a link or a code?</Label>
          <View className="flex-row items-center gap-3">
            <Field
              value={link} onChangeText={setLink} onSubmitEditing={open}
              placeholder="Paste a link or type a code" autoCapitalize="none" autoCorrect={false} returnKeyType="go" className="flex-1"
            />
            <Btn small variant="ink" title="Open" onPress={open} />
          </View>
          <Err>{error}</Err>
        </View>

        {list ? (
          list.length === 0 ? (
            <View className="items-center gap-2 rounded-2xl border border-dashed border-line-2 px-6 py-8">
              <View className="mb-2 h-12 w-12 items-center justify-center rounded-2xl bg-surface-2"><Icon.Receipt color={colors.accent} size={22} /></View>
              <T className="text-[22px] font-bold">Nothing to split yet</T>
              <T className="text-center text-sm leading-5 text-muted">Tap + to open a tab. Your tabs and groups are kept on your account, on every device.</T>
            </View>
          ) : (
            <>
              <Section title="Groups" rows={list.filter((r) => r.kind === "group")} />
              <Section title="Tabs" rows={list.filter((r) => r.kind !== "group")} />
            </>
          )
        ) : (
        <View className="gap-4">
          <View className="flex-row items-baseline gap-2.5">
            <T className="text-[30px] font-bold leading-9">Saved on this phone</T>
            {!!rows?.length && <T mono className="text-[13px] text-muted">{rows.length}</T>}
          </View>
          {rows === null ? (
            <T className="text-sm text-muted">Loading…</T>
          ) : rows.length === 0 ? (
            <View className="items-center gap-2 rounded-2xl border border-dashed border-line-2 px-6 py-8">
              <View className="mb-2 h-12 w-12 items-center justify-center rounded-2xl bg-surface-2"><Icon.Receipt color={colors.accent} size={22} /></View>
              <T className="text-[22px] font-bold">No tabs yet</T>
              <T className="text-center text-sm leading-5 text-muted">Tap + to open a new tab, or open a link a friend sent. It's saved here with who you are, so you never have to keep the link.</T>
            </View>
          ) : (
            <View className="overflow-hidden rounded-2xl border border-line bg-surface p-1.5">
              {rows.map((r, i) => (
                <Anim key={r.slug} entering={FADE}>
                  <TabCard row={r} first={i === 0} onPress={() => router.push(`/g/${r.slug}`)} onLongPress={() => remove(r.slug)} />
                </Anim>
              ))}
            </View>
          )}
          {!!rows?.length && <T className="text-xs text-dim">Hold a tab to remove it from this phone.</T>}
        </View>
        )}
      </ScrollView>
      </BlurTargetView>

      {refresh.slipEl}
      <GlassBar target={page}><Logo /></GlassBar>

      {confirmEl}
    </SafeAreaView>
  );
}

// Signed in: your groups, or your tabs, as one card of rows. Nothing to show, no section.
function Section({ title, rows }: { title: string; rows: Listed[] }) {
  if (!rows.length) return null;
  return (
    <View className="gap-4">
      <View className="flex-row items-baseline gap-2.5">
        <T className="text-[30px] font-bold leading-9">{title}</T>
        <T mono className="text-[13px] text-muted">{rows.length}</T>
      </View>
      <View className="overflow-hidden rounded-2xl border border-line bg-surface p-1.5">
        {rows.map((r, i) => (
          <Anim key={r.slug} entering={FADE}>
            <ListCard row={r} first={i === 0} onPress={() => router.push(`/g/${r.slug}`)} />
          </Anim>
        ))}
      </View>
    </View>
  );
}

// One tab as a list row, like the website's Home: a receipt icon, the name with a time-left tag, who you are,
// and where you stand in serif, green or red.
function TabCard({ row, first, onPress, onLongPress }: { row: Row; first: boolean; onPress: () => void; onLongPress: () => void }) {
  const { colors } = useTheme();
  const t = row.data;
  const line = first ? "" : "border-t border-line";
  if (!t) {
    return (
      <Tap onPress={onPress} onLongPress={onLongPress} className={`gap-1 rounded-2xl px-3.5 py-4 ${line}`}>
        <T className="font-medium">Quick Tab</T>
        <T className="text-sm text-muted">{row.error}</T>
      </Tap>
    );
  }
  const me = t.members.find((m) => m.id === row.identity.me);
  const b = me ? t.balances[me.id] || 0 : 0;
  const { hours } = lifeOf(t);
  return (
    <Tap onPress={onPress} onLongPress={onLongPress} className={`flex-row items-center gap-3.5 px-3.5 py-4 ${line} ${t.ended ? "opacity-60" : ""}`}>
      <View className="h-11 w-11 items-center justify-center rounded-xl border border-line-2 bg-surface-2">
        <Icon.Receipt color={colors.accent} size={19} />
      </View>
      <View className="flex-1 gap-1.5">
        <T className="text-[20px] font-bold leading-6" numberOfLines={1}>{tabTitle(t)}</T>
        <View className="flex-row items-center gap-2">
          {t.ended ? <Tag>closed</Tag> : <Tag live>{hours}h left</Tag>}
          <T className="flex-1 text-[13px] text-muted" numberOfLines={1}>
            {me ? `${me.name}${me.id === t.admin_id ? " · admin" : ""}` : "Pick your name"}
          </T>
        </View>
      </View>
      {me && (
        <View className="items-end gap-0.5">
          {!!b && <T className="text-xs text-muted">{b > 0 ? "You get back" : "You owe"}</T>}
          <T className={`font-bold ${b ? "text-[20px]" : "text-base text-muted"} ${b > 0 ? "text-owed" : b < 0 ? "text-owe" : ""}`}>
            {b ? rupees(Math.abs(b)) : "Settled"}
          </T>
        </View>
      )}
    </Tap>
  );
}

// A group or tab from your account: what it is, who's in it and what was spent, and where you stand.
function ListCard({ row, first, onPress }: { row: Listed; first: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const group = row.kind === "group";
  const names = row.members.length > 3 ? `${row.members.slice(0, 3).join(", ")} +${row.members.length - 3}` : row.members.join(", ");
  const b = row.balance;
  return (
    <Tap onPress={onPress} className={`flex-row items-center gap-3.5 px-3.5 py-4 ${first ? "" : "border-t border-line"} ${row.ended ? "opacity-60" : ""}`}>
      <View className="h-11 w-11 items-center justify-center rounded-xl border border-line-2 bg-surface-2">
        {group ? <Icon.Users color={colors.accent} size={19} /> : <Icon.Receipt color={colors.accent} size={19} />}
      </View>
      <View className="flex-1 gap-1.5">
        <T className="text-[20px] font-bold leading-6" numberOfLines={1}>{row.name}</T>
        <View className="flex-row items-center gap-2">
          {group ? <Tag live={!row.ended}>{row.ended ? "deleted" : "group"}</Tag> : row.ended ? <Tag>closed</Tag> : <Tag live>{row.hours}h left</Tag>}
          <T className="flex-1 text-[13px] text-muted" numberOfLines={1}>{names} · {rupees(row.spent)}</T>
        </View>
      </View>
      <View className="items-end gap-0.5">
        {!!b && <T className="text-xs text-muted">{b > 0 ? "You get back" : "You owe"}</T>}
        <T className={`font-bold ${b ? "text-[20px]" : "text-base text-muted"} ${b > 0 ? "text-owed" : b < 0 ? "text-owe" : ""}`}>
          {b ? rupees(Math.abs(b)) : "Settled"}
        </T>
      </View>
    </Tap>
  );
}
