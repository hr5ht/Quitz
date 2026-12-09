// Open a tab: the website's /new in the app. The form on top, and a paper slip below that fills in as you go
// (your name, the headcount as seats, how people join) and gets an OPEN stamp once the tab exists.
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Share, View } from "react-native";
import Reanimated, { Keyframe } from "react-native-reanimated";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurTargetView } from "expo-blur";
import { FADE, GlassBar, Dashes, Anim, Barcode, Btn, EASE, Err, Field, Icon, Label, Logo, Receipt, ReceiptLabel, ReceiptRow, T, Tap, Toggle } from "@/components/ui";
import { api, saveIdentity, tabUrl } from "@/lib/api";
import { useTheme } from "@/lib/theme";

const MIN = 2, MAX = 50; // same cap as the server

export default function NewTab() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ name?: string }>();
  const [name, setName] = useState(params.name ?? "");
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
    if (protect && password.length < 4) return setError("Pick a password, at least 4 characters.");
    setBusy(true);
    try {
      const others = addNames ? names.slice(0, people - 1).map((n) => n?.trim()).filter(Boolean) : [];
      const { slug, admin_token, admin_id } = await api("POST", "/api/splits", {
        members: [{ name: name.trim() }, ...others.map((n) => ({ name: n }))],
        size: people,
        admin_password: protect ? password : null,
        website: "",
        name: "Quick Tab",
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

  const slip = <Slip name={name.trim()} people={people} protect={protect} opened={!!created} />;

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
              onPress={() => Share.share({ message: `Add what you paid on quitz, we'll settle up with UPI. ${link}`, url: link }).catch(() => {})} />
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
          <Eyebrow>New tab</Eyebrow>
          <T className="text-[44px] font-bold leading-[46px]" style={{ letterSpacing: -1.6 }}>{"Open a tab\nfor the group"}</T>
          <T className="text-[15px] leading-6 text-muted">No account needed. Open for 48 hours, read-only for a day, then deleted.</T>
        </Anim>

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

function Slip({ name, people, opened }: { name: string; people: number; protect: boolean; opened: boolean }) {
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
