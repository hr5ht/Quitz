// The app's building blocks: white pages, dark teal buttons that press in, soft fields that answer as you type, paper receipts.
import { type ComponentProps, type ComponentRef, type RefObject, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator, RefreshControl, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type PressableProps, type StyleProp, type TextInputInstance, type TextInputProps, type TextProps, type ViewStyle,
} from "react-native";
import { KeyboardAvoidingView, useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { BlurView } from "expo-blur";
import Reanimated, {
  Easing, FadeIn, FadeInDown, Keyframe, useAnimatedStyle, useSharedValue, withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, Line, Mask, Path, Rect } from "react-native-svg";
import { money, type Category } from "@/lib/api";
import { FONTS, MONO, TINT, useTheme } from "@/lib/theme";

// Entering animation around classed content. Reanimated's view is never registered with NativeWind: on Android the
// interop dropped its style (see-through sheets, no backdrop). So the animated view only animates, and the classes
// sit on a plain View inside it.
export function Anim({ className, children, ...props }: Omit<ComponentProps<typeof Reanimated.View>, "children"> & { className?: string; children?: ReactNode }) {
  return <Reanimated.View {...props}>{className ? <View className={className}>{children}</View> : children}</Reanimated.View>;
}

// Text in the theme's text colour, unless the className gives it another one. The weight picks the font:
// font-black is a big amount, so Alfa Slab One; the rest is Figtree at its own weight.
const COLOR = /(^|\s)text-(text|bg|muted|dim|accent|accent-text|ink-text|owe|owed|paper-ink|paper-2|pos-p|neg-p)(\s|$)/;
export const fontOf = (className: string, mono?: boolean) =>
  mono ? MONO : /(^|\s)font-black/.test(className) ? FONTS.num : /(^|\s)font-bold/.test(className) ? FONTS.serif : /(^|\s)font-semibold/.test(className) ? FONTS.semibold
    : /(^|\s)font-medium/.test(className) ? FONTS.medium : FONTS.sans;
export function T({ mono, className = "", style, ...props }: TextProps & { mono?: boolean; className?: string }) {
  // fontWeight normal: each weight is its own font file, and a synthesized bold on top would smear it.
  return <Text className={`${COLOR.test(className) ? "" : "text-text "}${className}`}
    style={[{ fontFamily: fontOf(className, mono), fontWeight: "normal" }, style]} {...props} />;
}

// Pressable that presses in while held. Plain styles only: a style function drops the className styles.
export function Tap({ style, onPressIn, onPressOut, ...props }: Omit<PressableProps, "style"> & { className?: string; style?: StyleProp<ViewStyle> }) {
  const [down, setDown] = useState(false);
  return (
    <Pressable
      {...props}
      onPressIn={(e) => { setDown(true); onPressIn?.(e); }}
      onPressOut={(e) => { setDown(false); onPressOut?.(e); }}
      style={[style, down && { opacity: 0.85, transform: [{ scale: 0.97 }] }]}
    />
  );
}

// A quiet sentence-case label, like the site's form labels. Old "[ LABEL ]" strings lose their brackets.
export const Label = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <T className={`text-[13px] text-muted ${className}`}>{typeof children === "string" ? children.replace(/^\[\s*|\s*\]$/g, "") : children}</T>
);

export function Tag({ children, live, className = "" }: { children: ReactNode; live?: boolean; className?: string }) {
  const { colors } = useTheme();
  // A small pill, like the site's .tag: green with a dot while live, a hairline outline once closed.
  return (
    <View className={`h-[22px] flex-row items-center gap-1.5 self-start rounded-full border px-2.5 ${live ? "" : "border-line-2"} ${className}`}
      style={live ? { borderColor: "rgba(11,100,96,0.3)", backgroundColor: "rgba(11,100,96,0.08)" } : undefined}>
      {live && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.owed }} />}
      <T mono className={`text-[11px] ${live ? "text-owed" : "text-muted"}`}>{children}</T>
    </View>
  );
}

type BtnProps = {
  title: string; onPress?: () => void; variant?: "ink" | "accent" | "plain" | "danger" | "dangerFill" | "dashed";
  small?: boolean; disabled?: boolean; busy?: boolean; className?: string; icon?: ReactNode; after?: ReactNode;
};
// Classes that place a control in its row (width, flex, margins) go on its outer view; the rest style the control itself.
const PLACE = /^(flex-1|flex-\d+|grow|shrink|min-w-0|w-\S+|self-\S+|m[trblxy]?-\S+)$/;
const split = (className: string) => {
  const t = className.split(/\s+/).filter(Boolean);
  return [t.filter((c) => PLACE.test(c)).join(" "), t.filter((c) => !PLACE.test(c)).join(" ")] as const;
};

// A dashed line drawn as dashes. Phones don't draw a dashed border on one side only (it comes out solid), so the
// site's dashed rules and underlines are made this way.
export function Dashes({ color, width = 1, className = "" }: { color?: string; width?: number; className?: string }) {
  const { colors } = useTheme();
  return (
    <View className={className} style={{ height: width }}>
      <Svg width="100%" height={width}>
        <Line x1="0" y1={width / 2} x2="100%" y2={width / 2} stroke={color ?? colors.rule} strokeWidth={width} strokeDasharray="4 4" />
      </Svg>
    </View>
  );
}

export function Btn({ title, onPress, variant = "plain", small, disabled, busy, className = "", icon, after }: BtnProps) {
  const { colors } = useTheme();
  const box = {
    ink: "bg-ink border-ink", accent: "bg-ink border-ink", plain: "bg-surface-2 border-line-2",
    danger: "bg-surface-2 border-owe", dangerFill: "bg-owe border-owe", dashed: "bg-transparent border-line-2 border-dashed",
  }[variant];
  const text = { ink: "text-ink-text", accent: "text-ink-text", plain: "text-text", danger: "text-owe", dangerFill: "text-ink-text", dashed: "text-text" }[variant];
  const spin = { ink: colors["ink-text"], accent: colors["ink-text"], plain: colors.text, danger: colors.owe, dangerFill: colors["ink-text"], dashed: colors.text }[variant];
  const [outer, inner] = split(className);
  const k = useSharedValue(1);
  const face = useAnimatedStyle(() => ({ transform: [{ scale: k.value }] }));
  const to = (v: number, ms: number) => k.set(withTiming(v, { duration: ms }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      onPress={onPress}
      disabled={disabled || busy}
      onPressIn={() => to(0.97, 60)}
      onPressOut={() => to(1, 160)}
      className={outer}
      style={disabled ? { opacity: 0.4 } : undefined}
    >
      <Reanimated.View style={face}>
        <View className={`flex-row items-center justify-center gap-2 border ${/(^|\s)h-/.test(inner) ? "" : small ? "h-10" : "h-14"} ${small ? "rounded-xl" : "rounded-2xl"} ${/(^|\s)px-/.test(inner) ? "" : small ? "px-4" : "px-5"} ${box} ${inner}`}>
          {busy ? <ActivityIndicator color={spin} /> : icon}
          <T numberOfLines={1} className={`${small ? "text-sm" : "text-[17px]"} font-semibold ${text}`}>{title}</T>
          {!busy && after}
        </View>
      </Reanimated.View>
    </Pressable>
  );
}

// The ring around the field you're typing in
const ring = (color: string) => ({ boxShadow: `0 0 0 4px ${color}26` });

export function Field({ className = "", onFocus, onBlur, ...props }: TextInputProps & { className?: string }) {
  const { colors } = useTheme();
  const [focus, setFocus] = useState(false);
  const [outer, inner] = split(className);
  const bare = /(^|\s)border-0/.test(inner); // on a receipt row, which draws its own rule
  return (
    <View className={outer}>
      <TextInput
        placeholderTextColor={colors.dim}
        onFocus={(e) => { setFocus(true); onFocus?.(e); }}
        onBlur={(e) => { setFocus(false); onBlur?.(e); }}
        // Defaults step aside when the className sets its own height, text size or side padding, so they never fight.
        className={[
          !/(^|\s)h-/.test(inner) && (bare ? "h-12" : "h-14"),
          !/(^|\s)text-\[|(^|\s)text-(xs|sm|base|lg|xl|\dxl)/.test(inner) && "text-base",
          !/(^|\s)px-/.test(inner) && (bare ? "px-0.5" : "px-4"),
          "bg-transparent text-text", !bare && "rounded-2xl bg-surface", inner,
        ].filter(Boolean).join(" ")}
        {...props}
        style={[{ fontFamily: MONO, fontWeight: "normal", borderWidth: bare ? 0 : 1.5, borderColor: focus ? colors.accent : "#7d8f90" },
          !bare && focus && ring(colors.accent), props.style]}
      />
    </View>
  );
}

// A tall form field: icon, a label that stays in view, and what's wrong right under it. right: a button or a tick at the end.
export function Input({ label, icon, error, bad = !!error, right, ref, ...props }: TextInputProps & {
  label: string; icon: (p: { color: string; size?: number }) => ReactNode; error?: string; bad?: boolean; right?: ReactNode; ref?: RefObject<TextInputInstance | null>;
}) {
  const { colors } = useTheme();
  const [focus, setFocus] = useState(false);
  const tone = bad ? colors.owe : focus ? colors.accent : "#7d8f90";
  return (
    <View>
      <View className="h-[62px] rounded-2xl bg-surface" style={[{ borderWidth: 1.5, borderColor: tone }, focus && ring(tone)]}>
        <TextInput ref={ref} accessibilityLabel={label} placeholderTextColor={colors.dim} className="flex-1 pl-[48px] pr-[52px] text-[17px] text-text"
          {...props}
          onFocus={(e) => { setFocus(true); props.onFocus?.(e); }} onBlur={(e) => { setFocus(false); props.onBlur?.(e); }}
          style={{ fontFamily: FONTS.medium, paddingTop: 23, paddingBottom: 4, includeFontPadding: false, textAlignVertical: "center" }} />
        <View pointerEvents="none" className="absolute left-4 top-0 h-full flex-row items-center">{icon({ color: focus ? colors.accent : colors.muted, size: 21 })}</View>
        <T pointerEvents="none" className={`absolute left-[48px] top-[9px] text-[13px] font-semibold ${focus ? "text-accent" : "text-muted"}`}>{label}</T>
        {!!right && <View className="absolute right-0 top-0 h-full w-[52px] items-center justify-center">{right}</View>}
      </View>
      {!!error && <T accessibilityLiveRegion="polite" className="px-0.5 pt-1.5 text-[14px] font-medium text-owe">{error}</T>}
    </View>
  );
}

// One choice out of a few, as a pill
export function Seg<K extends string>({ options, value, onChange }: { options: readonly (readonly [K, string])[]; value: K; onChange: (k: K) => void }) {
  return (
    <View accessibilityRole="radiogroup" className="flex-row rounded-full bg-surface-2 p-1">
      {options.map(([k, name]) => (
        <Tap key={k} accessibilityRole="radio" accessibilityState={{ checked: k === value }} onPress={() => onChange(k)}
          className={`h-11 flex-1 items-center justify-center rounded-full ${k === value ? "bg-surface" : ""}`}
          style={k === value ? { boxShadow: "0 1px 4px rgba(6,48,47,0.18)" } : undefined}>
          <T className={`text-[15px] font-semibold ${k === value ? "" : "text-muted"}`}>{name}</T>
        </Tap>
      ))}
    </View>
  );
}

// The site's switch: a pill with a round knob that slides across, brass when on.
export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const { colors } = useTheme();
  const x = useSharedValue(value ? 1 : 0);
  useEffect(() => { x.value = withTiming(value ? 1 : 0, { duration: 220, easing: EASE }); }, [value, x]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * 18 }] }));
  return (
    <Tap accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }} onPress={() => onChange(!value)} hitSlop={8}
      style={{ width: 44, height: 26, padding: 3, borderRadius: 13, backgroundColor: value ? colors.accent : colors["surface-3"] }}>
      <Reanimated.View style={[{ width: 20, height: 20, borderRadius: 10, backgroundColor: "#ffffff" }, knob]} />
    </Tap>
  );
}

export const Err = ({ children }: { children?: string }) => (children ? <T className="text-sm text-owe">{children}</T> : null);

// Frosted glass: a light bar over a page (target), or the dark behind a pop-up. Android blurs only content inside the
// BlurTargetView passed as target (same window); without one (pop-ups are their own window) it's a see-through tint.
export function Glass({ target, dim = 0.55, style }: { target?: RefObject<ComponentRef<typeof View> | null>; dim?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: "hidden" }, style]}>
      <BlurView tint={target ? "light" : "dark"} intensity={40} blurTarget={target} blurMethod={target ? "dimezisBlurViewSdk31Plus" : "none"} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: target ? "rgba(255,255,255,0.8)" : `rgba(6,48,47,${dim})` }]} />
    </View>
  );
}

// Rows joined by hairlines in one rounded card, like the site's lists.
export const Rows = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <View className={`gap-px overflow-hidden rounded-2xl border border-line bg-line ${className}`}>{children}</View>
);

// The site's easing (--ease): quick out, soft landing.
export const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);
// The site's only entrance (@keyframes fade): in from 6px lower over .3s. Pages, opened options and the toast (.25s) use it.
// On web, Reanimated pins custom entrances with position: absolute when they end, so the web build just fades.
const fade = (ms: number) => Platform.OS === "web" ? FadeIn.duration(ms).easing(EASE)
  : FadeInDown.withInitialValues({ opacity: 0, transform: [{ translateY: 6 }] }).duration(ms).easing(EASE);
export const FADE = fade(300);
const TOAST = fade(250);

// A pop-up in the middle of the screen, or with `full` a page of its own, for the screens that matter: settling up, balances, admin.
export function Sheet({ open, onClose, title, kicker, children, footer, overlay, full }: {
  open: boolean; onClose: () => void; title: string; kicker?: string; children: ReactNode; footer?: ReactNode; full?: boolean;
  overlay?: ReactNode; // another pop-up shown over this one (a confirm), nested so it stacks on every platform
}) {
  const insets = useSafeAreaInsets();
  const { colors, vars } = useTheme();
  const kb = useKeyboardState((k) => k.isVisible); // the keyboard covers the home-indicator strip, so no padding for it then
  if (!open) return null;
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={[vars, { flex: 1 }]}>
        <View accessibilityViewIsModal style={full ? { flex: 1 } : { flex: 1, justifyContent: "center", paddingHorizontal: 20, paddingTop: insets.top + 16, paddingBottom: kb ? 16 : insets.bottom + 16 }}>
          {full ? <StatusBar style="dark" /> : (
            <Anim entering={FADE} style={StyleSheet.absoluteFill}>
              <Glass dim={0.5} />
              <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1" />
            </Anim>
          )}
          <Reanimated.View entering={full ? pageIn : popIn} style={full ? { flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + 6 }
            : { flexShrink: 1, width: "100%", maxWidth: 440, alignSelf: "center", overflow: "hidden", borderRadius: 26, backgroundColor: colors.surface }}>
            <View className={`flex-row items-center justify-between ${full ? "pb-1 pl-6 pr-4 pt-2" : "pl-5 pr-3 pt-4"}`}>
              <View className="flex-1 gap-1">
                {kicker && <Label className="text-accent">{kicker}</Label>}
                <T accessibilityRole="header" className={`font-bold ${full ? "text-[32px] leading-9" : "text-[24px] leading-7"}`} numberOfLines={1}>{title}</T>
              </View>
              <Tap accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} className="h-11 w-11 items-center justify-center rounded-full bg-surface-2">
                <Icon.X color={colors.text} size={19} />
              </Tap>
            </View>
            <ScrollView style={full ? { flex: 1 } : { flexGrow: 0 }} keyboardShouldPersistTaps="handled" contentContainerClassName={full ? "gap-4 px-6 py-4" : "gap-4 p-5"}>
              {children}
            </ScrollView>
            {footer && <View className={`flex-row gap-2.5 ${full ? "border-t border-line px-6 pt-3" : "px-5 pb-5"}`}>{footer}</View>}
            {full && <View style={{ height: kb ? 12 : insets.bottom + 14 }} />}
          </Reanimated.View>
        </View>
        {overlay}
      </KeyboardAvoidingView>
    </Modal>
  );
}

// In-app stand-in for a confirm alert, like the website's dialog.confirm: a card that pops in (.26s) over a dark backdrop.
// const [confirmEl, ask] = useConfirm(); ... if (await ask("Remove Riya?", "…", "Remove")) …
type Ask = { title: string; text: string; ok: string; resolve: (v: boolean) => void };
const popIn = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.94 }, { translateY: 8 }] },
  100: { opacity: 1, transform: [{ scale: 1 }, { translateY: 0 }], easing: EASE },
}).duration(260);
const pageIn = new Keyframe({ 0: { opacity: 0, transform: [{ translateX: 48 }] }, 100: { opacity: 1, transform: [{ translateX: 0 }], easing: EASE } }).duration(240);

export function useConfirm() {
  const { vars, colors } = useTheme();
  const [req, setReq] = useState<Ask | null>(null);
  const ask = (title: string, text: string, ok: string) => new Promise<boolean>((resolve) => setReq({ title, text, ok, resolve }));
  const done = (v: boolean) => { req?.resolve(v); setReq(null); };
  const el = req && (
    <Modal visible transparent animationType="none" onRequestClose={() => done(false)} statusBarTranslucent>
      <View className="flex-1 items-center justify-center px-6" style={vars}>
        <View style={StyleSheet.absoluteFill}>
          <Glass dim={0.5} />
          <Pressable accessibilityLabel="Cancel" onPress={() => done(false)} className="flex-1" />
        </View>
        <Reanimated.View entering={popIn} style={{ width: "100%", maxWidth: 400, borderRadius: 24, borderWidth: 1, borderColor: colors["line-2"], backgroundColor: colors.surface }}>
          <View className="gap-2 p-6 pb-4">
            <T className="text-[26px] font-bold leading-8">{req.title}</T>
            <T className="text-sm leading-5 text-muted">{req.text}</T>
          </View>
          <View className="flex-row gap-2.5 px-6 pb-6">
            <Btn className="flex-1" title="Cancel" onPress={() => done(false)} />
            <Btn className="flex-1" variant="dangerFill" title={req.ok} onPress={() => done(true)} />
          </View>
        </Reanimated.View>
      </View>
    </Modal>
  );
  return [el, ask] as const;
}

// "Added Dinner · Undo" at the bottom, like the site's .toast: light card, fades in over .25s, gone after 5 seconds.
export type ToastMsg = { text: string; action?: string; onAction?: () => void; error?: boolean } | null;
export function Toast({ msg, onDone }: { msg: ToastMsg; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(onDone, 5000);
    return () => clearTimeout(t);
  }, [msg, onDone]);
  return (
    <View pointerEvents="box-none" className="absolute left-4 right-4" style={{ bottom: insets.bottom + 88 }}>
      {msg && (
        <Reanimated.View key={msg.text} entering={TOAST}
          style={{ overflow: "hidden", borderRadius: 12, backgroundColor: colors.text, shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 8 }}>
          <View className="flex-row items-center gap-3 px-4 py-3.5">
            <View className={`h-5 w-5 items-center justify-center rounded-full ${msg.error ? "bg-owe" : "bg-owed"}`}>
              {msg.error ? <T className="text-xs font-semibold text-ink-text">!</T> : <Icon.Check color={colors["ink-text"]} size={13} />}
            </View>
            <T className="flex-1 text-sm font-medium text-bg">{msg.text}</T>
            {msg.action && (
              <Tap accessibilityRole="button" onPress={() => { onDone(); msg.onAction?.(); }} hitSlop={10}>
                <T className="text-sm font-semibold text-bg underline">{msg.action}</T>
              </Tap>
            )}
          </View>
        </Reanimated.View>
      )}
    </View>
  );
}

// A choice in a sheet: icon, title, one line of what it does, and an arrow. Rows stack with hairlines (inside <Rows>).
export function MenuRow({ icon, title, sub, onPress, disabled }: {
  icon: (p: { color: string; size?: number }) => ReactNode; title: string; sub?: string; onPress: () => void; disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Tap accessibilityRole="button" onPress={onPress} disabled={disabled} className={`min-h-[64px] flex-row items-center gap-3.5 bg-surface px-4 py-3 ${disabled ? "opacity-40" : ""}`}>
      <View className="h-10 w-10 items-center justify-center rounded-full bg-surface-2">{icon({ color: colors.accent, size: 19 })}</View>
      <View className="flex-1 gap-0.5">
        <T className="text-[15px] font-semibold">{title}</T>
        {sub && <T className="text-xs leading-4 text-muted">{sub}</T>}
      </View>
      <Icon.Chev color={colors.dim} size={16} />
    </Tap>
  );
}

// A tab or a person, and what's between you
export function MoneyRow({ badge, name, sub, amount, onPress, onHold, hint }: { badge: ReactNode; name: string; sub: string; amount: number; onPress: () => void; onHold?: () => void; hint?: string }) {
  return (
    <Tap accessibilityRole="button" accessibilityHint={hint} onPress={onPress} onLongPress={onHold} className="min-h-[68px] flex-row items-center gap-3.5 px-6 py-2">
      {badge}
      <View className="min-w-0 flex-1">
        <T className="text-[17px] font-semibold" numberOfLines={1}>{name}</T>
        <T className="text-sm text-muted" numberOfLines={1}>{sub}</T>
      </View>
      <View className="items-end">
        {!!amount && <T className="text-[13px] text-muted">{amount > 0 ? "to get" : "to pay"}</T>}
        <T className={`text-[17px] font-semibold ${amount > 0 ? "text-owed" : amount < 0 ? "text-owe" : "text-muted"}`}>{amount ? money(Math.abs(amount)) : "Settled"}</T>
      </View>
    </Tap>
  );
}

// A tab's title, for the screens in the bottom bar
export const PageTitle = ({ children }: { children: string }) => (
  <T accessibilityRole="header" className="px-6 pb-2 pt-4 text-[32px] font-bold leading-9" style={{ letterSpacing: -0.6 }}>{children}</T>
);

export function Logo({ size = 26 }: { size?: number }) {
  // The site's mark (frontend/logo.svg): a ring with its corner cut away, and two lines in the gap.
  const { colors } = useTheme();
  return (
    <View className="flex-row items-center gap-2">
      <Svg width={size} height={size} viewBox="0 0 120 120">
        <Defs>
          <Mask id="logo-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="120">
            <Rect width={120} height={120} fill="#fff" />
            <Rect x={60} y={82} width={60} height={38} rx={12} fill="#000" />
          </Mask>
        </Defs>
        <Circle cx={49} cy={49} r={36} fill="none" stroke={colors.text} strokeWidth={21} mask="url(#logo-cut)" />
        <Rect x={66} y={88} width={50} height={11} rx={5.5} fill={colors.accent} />
        <Rect x={66} y={104} width={50} height={11} rx={5.5} fill={colors.accent} />
      </Svg>
      <T className="font-bold" style={{ fontSize: size * 0.85, letterSpacing: -size * 0.035 }}>quitz</T>
    </View>
  );
}

// A receipt: white paper with round top corners and a torn zigzag bottom, in a thin outline.
export function Receipt({ children, className = "", pad = "px-6 py-3" }: { children: ReactNode; className?: string; pad?: string }) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const D = 8, n = Math.max(1, Math.round(w / 14)), t = w / n;
  let d = "M0.5 0";
  for (let i = 0; i < n; i++) d += ` L${i * t + t / 2} ${D - 0.5} L${Math.min((i + 1) * t, w - 0.5)} 0`;
  return (
    <View className={className} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <View className={pad} style={{ backgroundColor: colors.paper, borderWidth: 1, borderBottomWidth: 0, borderColor: colors.rule, borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>{children}</View>
      {w > 0 && (
        <Svg width={w} height={D} style={{ marginTop: -0.5 }}>
          <Path d={`${d} Z`} fill={colors.paper} />
          <Path d={d} fill="none" stroke={colors.rule} strokeWidth={1} />
        </Svg>
      )}
    </View>
  );
}

// Pull to refresh, as a receipt: a slip feeds out from under the top bar while the tab reloads (a green line fills
// along its dashed rule), then says when it was updated and slides back under the glass. state: null, "printing" or the time.
export function PrintSlip({ state, top }: { state: null | "printing" | string; top: number }) {
  const { colors } = useTheme();
  const y = useSharedValue(-90);
  const fed = useSharedValue(0);
  useEffect(() => {
    if (state === "printing") { fed.set(0); fed.set(withTiming(0.9, { duration: 1200, easing: EASE })); }
    else if (state) fed.set(withTiming(1, { duration: 150 }));
    y.set(withTiming(state ? 0 : -90, { duration: state ? 300 : 250, easing: EASE }));
  }, [state, y, fed]);
  const slide = useAnimatedStyle(() => ({ opacity: 1 + y.value / 90, transform: [{ translateY: y.value }] }));
  const bar = useAnimatedStyle(() => ({ width: `${fed.value * 100}%` }));
  const done = !!state && state !== "printing";
  return (
    <Reanimated.View pointerEvents="none" style={[{ position: "absolute", top, alignSelf: "center", width: 220 }, slide]}>
      <Receipt pad="px-4 pb-2.5 pt-1.5">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-1.5">
            {done && <Icon.Check color={colors.owed} size={12} />}
            <T mono className={`text-[11px] uppercase ${done ? "text-owed" : "text-paper-2"}`}>{done ? "Up to date" : "Printing latest"}</T>
          </View>
          <T mono className="text-[11px] uppercase text-paper-2">{done ? state : "···"}</T>
        </View>
        <View className="mt-2 justify-center">
          <Dashes color={colors.rule} />
          <Reanimated.View style={[{ position: "absolute", left: 0, height: 2, borderRadius: 1, backgroundColor: colors.accent }, bar]} />
        </View>
      </Receipt>
    </Reanimated.View>
  );
}

// The receipt pull-to-refresh for a ScrollView: the phone's own spinner hidden (clear on iOS, parked off screen on
// Android) and a PrintSlip in its place. Render slipEl after the scrolling page and before the top bar.
export function usePrintRefresh(load: () => Promise<unknown>, top: number) {
  const [slip, setSlip] = useState<null | "printing" | string>(null);
  const control = (
    <RefreshControl refreshing={slip === "printing"} tintColor="transparent" colors={["transparent"]}
      progressBackgroundColor="transparent" progressViewOffset={-200}
      onRefresh={async () => {
        setSlip("printing");
        const t = Date.now();
        await load();
        await new Promise((r) => setTimeout(r, Math.max(0, 900 - (Date.now() - t)))); // long enough to read
        setSlip(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
        setTimeout(() => setSlip((s) => (s === "printing" ? s : null)), 1400);
      }} />
  );
  return { control, slipEl: <PrintSlip state={slip} top={top} /> };
}

// One line of a receipt form, like the site's name list: a mono number (or an icon) and a borderless input on a dashed rule.
export function ReceiptRow({ no, children, last }: { no: ReactNode; children: ReactNode; last?: boolean }) {
  return (
    <View>
      <View className="min-h-12 flex-row items-center gap-3">
        <View className="w-6">{typeof no === "string" ? <T mono className="text-[13px] text-paper-2">{no}</T> : no}</View>
        <View className="flex-1">{children}</View>
      </View>
      {!last && <Dashes />}
    </View>
  );
}
// The receipt's section label: small mono capitals.
export const ReceiptLabel = ({ children, right }: { children: string; right?: string }) => (
  <View className="flex-row justify-between py-1.5">
    <T mono className="text-[11px] uppercase text-paper-2">{children}</T>
    {right ? <T mono className="text-[11px] uppercase text-paper-2">{right}</T> : null}
  </View>
);

// Stroke icons, same shapes as the website's.
type IconProps = { color: string; size?: number };
const stroke = (color: string) => ({ fill: "none", stroke: color, strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const });
const svg = (draw: (p: ReturnType<typeof stroke>) => ReactNode) =>
  function StrokeIcon({ color, size = 20 }: IconProps) {
    return <Svg width={size} height={size} viewBox="0 0 24 24">{draw(stroke(color))}</Svg>;
  };
export const Icon = {
  Back: svg((p) => <Path d="M15 5l-7 7 7 7" {...p} />),
  Chev: svg((p) => <Path d="M9 6l6 6-6 6" {...p} />),
  Down: svg((p) => <Path d="M6 9l6 6 6-6" {...p} />),
  User: svg((p) => <><Circle cx={12} cy={8} r={4} {...p} /><Path d="M4 21a8 8 0 0 1 16 0" {...p} /></>),
  Users: svg((p) => <><Circle cx={9} cy={8} r={3.5} {...p} /><Path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" {...p} /></>),
  Receipt: svg((p) => <Path d="M5 3h14v18l-2.3-1.5L14.3 21 12 19.5 9.7 21l-2.4-1.5L5 21zM9 8h6M9 12h6M9 16h3" {...p} />),
  History: svg((p) => <><Path d="M3 12a9 9 0 1 0 3-6.7L3 8" {...p} /><Path d="M3 3v5h5M12 7v5l3 2" {...p} /></>),
  X: svg((p) => <Path d="M6 6l12 12M18 6L6 18" {...p} />),
  Plus: svg((p) => <Path d="M12 4v16M4 12h16" {...p} />),
  Minus: svg((p) => <Path d="M4 12h16" {...p} />),
  Pencil: svg((p) => <Path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" {...p} />),
  Arrow: svg((p) => <Path d="M4 12h15M13 6l6 6-6 6" {...p} />),
  Check: svg((p) => <Path d="M5 12.5l4.5 4.5L19 7.5" {...p} />),
  Chart: svg((p) => <Path d="M3 3v18h18M8 17v-4M13 17V9M18 17V5" {...p} />),
  Share: svg((p) => <Path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13" {...p} />),
  Shield: svg((p) => <Path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" {...p} />),
  Link: svg((p) => <Path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" {...p} />),
  Image: svg((p) => <><Rect x={3} y={4} width={18} height={16} rx={3} {...p} /><Circle cx={9} cy={10} r={1.6} {...p} /><Path d="M21 16l-5-5-9 9" {...p} /></>),
  File: svg((p) => <Path d="M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6" {...p} />),
  Cash: svg((p) => <><Rect x={2} y={6} width={20} height={12} rx={2} {...p} /><Circle cx={12} cy={12} r={2.5} {...p} /><Path d="M6 10v4M18 10v4" {...p} /></>),
  Phone: svg((p) => <><Rect x={6} y={2} width={12} height={20} rx={3} {...p} /><Path d="M11 18h2" {...p} /></>),
  Mail: svg((p) => <><Rect x={3} y={5} width={18} height={14} rx={2} {...p} /><Path d="M3 7l9 6 9-6" {...p} /></>),
  UserPlus: svg((p) => <><Circle cx={9} cy={7} r={4} {...p} /><Path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M19 8v6M22 11h-6" {...p} /></>),
  More: svg((p) => <Path d="M5 12h.01M12 12h.01M19 12h.01" {...p} strokeWidth={3} />),
  Home: svg((p) => <Path d="M3 11l9-7 9 7v9h-6v-6H9v6H3z" {...p} />),
  Bell: svg((p) => <Path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4" {...p} />),
  Eye: svg((p) => <><Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" {...p} /><Circle cx={12} cy={12} r={3} {...p} /></>),
  EyeOff: svg((p) => <Path d="M4 4l16 16M9.5 6a9 9 0 0 1 2.500-.5c6 0 9.500 6.500 9.500 6.500a16 16 0 0 1-3 3.600M6 8a16 16 0 0 0-3.500 4S6 18.500 12 18.500a9 9 0 0 0 4-1" {...p} />),
  Rupee: svg((p) => <Path d="M7 4h10M7 9h10M7 4h3.500a4.500 4.500 0 0 1 0 9H7l7.500 7" {...p} />),
  Send: svg((p) => <Path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" {...p} />),
  Cal: svg((p) => <Path d="M4 6h16v14H4zM4 10.500h16M8.500 3.500v4M15.500 3.500v4" {...p} />),
  Trip: svg((p) => <Path d="M4 8h16v12H4zM9 8V5h6v3M4 13h16" {...p} />),
  Flat: svg((p) => <Path d="M4 21V9l8-6 8 6v12zM10 21v-6h4v6" {...p} />),
  Bed: svg((p) => <><Path d="M3 18V6M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-8v5" {...p} /><Circle cx={6.5} cy={10.5} r={1.5} {...p} /></>),
  Train: svg((p) => <><Rect x={5} y={3} width={14} height={13} rx={3} {...p} /><Path d="M5 10h14M8 20l2-4M16 20l-2-4M9 13h.01M15 13h.01" {...p} /></>),
  Food: svg((p) => <Path d="M7 3v8a2 2 0 0 0 4 0V3M9 11v10M17 3c-2 0-3 2-3 5s1 4 3 4v9" {...p} />),
  Ticket: svg((p) => <Path d="M3 7h18v4a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM14 7v11" {...p} />),
  Bag: svg((p) => <Path d="M5 8h14l1 13H4zM9 8V6.500a3 3 0 0 1 6 0V8" {...p} />),
  Del: svg((p) => <Path d="M9 5h12v14H9l-6-7zM12.500 9.500l5 5M17.500 9.500l-5 5" {...p} />),
  Out: svg((p) => <Path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" {...p} />),
  Trash: svg((p) => <Path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6" {...p} />),
  Lock: svg((p) => <><Rect x={5} y={11} width={14} height={10} rx={2} {...p} /><Path d="M8 11V8a4 4 0 0 1 8 0v3" {...p} /></>),
};

// What an expense was for, as a round coloured icon
export const CAT_LOOK: Record<Category, [(p: IconProps) => ReactNode, string]> = {
  food: [Icon.Food, TINT.amber], travel: [Icon.Train, TINT.mint], stay: [Icon.Bed, TINT.lilac],
  activities: [Icon.Ticket, TINT.rose], shopping: [Icon.Bag, TINT.sky], other: [Icon.Receipt, TINT.grey],
};
export function Disc({ icon, tint, size = 46 }: { icon: (p: IconProps) => ReactNode; tint: string; size?: number }) {
  const { colors } = useTheme();
  return <View className="items-center justify-center rounded-full" style={{ width: size, height: size, backgroundColor: tint }}>{icon({ color: colors.text, size: size * 0.48 })}</View>;
}

// A person as a round badge: initials on a colour that stays theirs, since it comes from the name.
export const initials = (name: string) => {
  const w = name.trim().split(/\s+/);
  return (w.length > 1 ? w[0].slice(0, 1).toUpperCase() + w[1].slice(0, 1).toUpperCase() : w[0].slice(0, 1).toUpperCase() + w[0].slice(1, 2)) || "?";
};
const PEOPLE = [TINT.amber, TINT.lilac, TINT.mint, TINT.rose, TINT.sky, "#d6e07a"];
export const tintOf = (name: string) => PEOPLE[[...name.trim().toLowerCase()].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) % PEOPLE.length];
// you: dark, so your own badge never shares a colour with a friend's
export function Avatar({ name, size = 36, you }: { name: string; size?: number; you?: boolean }) {
  const { colors } = useTheme();
  return (
    <View className="items-center justify-center rounded-full" style={{ width: size, height: size, backgroundColor: you ? colors.ink : tintOf(name) }}>
      <T className={`font-semibold ${you ? "text-ink-text" : ""}`} style={{ fontSize: size * 0.35 }}>{initials(name)}</T>
    </View>
  );
}

// Rolls a number to its new value instead of jumping, like the site's countUp. A new key (another person) starts from 0.
export function useCountUp(value: number, key: unknown, ms = 700) {
  const [shown, setShown] = useState(value);
  const last = useRef({ value: 0, key: undefined as unknown });
  useEffect(() => {
    const a = last.current.key === key ? last.current.value : 0;
    last.current = { value, key };
    if (a === value) return setShown(value);
    const start = Date.now();
    let raf = 0;
    const step = () => {
      const k = Math.min(1, (Date.now() - start) / ms);
      setShown(Math.round(a + (value - a) * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, key, ms]);
  return shown;
}
