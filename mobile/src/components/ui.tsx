// The website's design language in React Native: a warm dark table, green buttons with a pressed edge, dashed rules, Sora titles.
import { type ComponentProps, type ComponentRef, type RefObject, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { router } from "expo-router";
import {
  ActivityIndicator, RefreshControl, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  useWindowDimensions,
  type PressableProps, type StyleProp, type TextInputProps, type TextProps, type ViewStyle,
} from "react-native";
import { KeyboardAvoidingView, useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import Reanimated, {
  Easing, FadeIn, FadeInDown, Keyframe, useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, Line, Mask, Path, Rect } from "react-native-svg";
import { FONTS, MONO, useTheme } from "@/lib/theme";

// Entering animation around classed content. Reanimated's view is never registered with NativeWind: on Android the
// interop dropped its style (see-through sheets, no backdrop). So the animated view only animates, and the classes
// sit on a plain View inside it.
export function Anim({ className, children, ...props }: Omit<ComponentProps<typeof Reanimated.View>, "children"> & { className?: string; children?: ReactNode }) {
  return <Reanimated.View {...props}>{className ? <View className={className}>{children}</View> : children}</Reanimated.View>;
}

// Text in the theme's text colour, unless the className gives it another one. The weight picks the font, as on the
// site: font-bold is a title or a big amount, so Sora; the rest is Schibsted Grotesk at its own weight.
const COLOR = /(^|\s)text-(text|bg|muted|dim|accent|accent-text|ink-text|owe|owed|paper-ink|paper-2|pos-p|neg-p)(\s|$)/;
export const fontOf = (className: string, mono?: boolean) =>
  mono ? MONO : /(^|\s)font-bold/.test(className) ? FONTS.serif : /(^|\s)font-semibold/.test(className) ? FONTS.semibold
    : /(^|\s)font-medium/.test(className) ? FONTS.medium : FONTS.sans;
export function T({ mono, className = "", style, ...props }: TextProps & { mono?: boolean; className?: string }) {
  // fontWeight normal: each weight is its own font file, and a synthesized bold on top would smear it.
  return <Text className={`${COLOR.test(className) ? "" : "text-text "}${className}`}
    style={[{ fontFamily: fontOf(className, mono), fontWeight: "normal" }, style]} {...props} />;
}

// Pressable that dims while held. Plain styles only: a style function drops the className styles.
export function Tap({ style, onPressIn, onPressOut, ...props }: Omit<PressableProps, "style"> & { className?: string; style?: StyleProp<ViewStyle> }) {
  const [down, setDown] = useState(false);
  return (
    <Pressable
      {...props}
      onPressIn={(e) => { setDown(true); onPressIn?.(e); }}
      onPressOut={(e) => { setDown(false); onPressOut?.(e); }}
      style={[style, down && { opacity: 0.7 }]}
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
      style={live ? { borderColor: "rgba(76,178,130,0.3)", backgroundColor: "rgba(76,178,130,0.08)" } : undefined}>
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
  // The site's .btn: 12px corners; the main action green, sitting on a darker edge it presses into,
  // the rest a faint fill with a hairline (dashed for the quiet one).
  const box = {
    ink: "bg-ink border-ink", accent: "bg-ink border-ink", plain: "bg-surface-2 border-line-2",
    danger: "bg-surface-2 border-owe", dangerFill: "bg-owe border-owe", dashed: "bg-transparent border-line-2 border-dashed",
  }[variant];
  const text = { ink: "text-ink-text", accent: "text-ink-text", plain: "text-text", danger: "text-owe", dangerFill: "text-ink-text", dashed: "text-text" }[variant];
  const spin = { ink: colors["ink-text"], accent: colors["ink-text"], plain: colors.text, danger: colors.owe, dangerFill: colors["ink-text"], dashed: colors.text }[variant];
  const edge = variant === "ink" || variant === "accent";
  const [outer, inner] = split(className);
  // As on the site: up 1px on hover (a mouse or trackpad), down into the edge while pressed, back up on release.
  const y = useSharedValue(0);
  const face = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const to = (v: number, ms: number) => y.set(withTiming(v, { duration: ms }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || busy) }}
      onPress={onPress}
      disabled={disabled || busy}
      onPressIn={() => to(edge ? 2 : 1, 60)}
      onPressOut={() => to(0, 160)}
      onHoverIn={() => to(-1, 150)}
      onHoverOut={() => to(0, 150)}
      className={outer}
      style={disabled ? { opacity: 0.4 } : undefined}
    >
      {/* The edge is a slab 3px below the face, like the site's box-shadow: pressing slides the face onto it, never past a coloured top. */}
      <View style={edge ? { paddingBottom: 3 } : undefined}>
        {edge && <View style={{ position: "absolute", left: 0, right: 0, top: 3, bottom: 0, borderRadius: 12, backgroundColor: colors.edge }} />}
        <Reanimated.View style={face}>
          <View className={`flex-row items-center justify-center gap-2 rounded-xl border ${/(^|\s)h-/.test(inner) ? "" : small ? "h-10" : "h-12"} ${/(^|\s)px-/.test(inner) ? "" : small ? "px-4" : "px-5"} ${box} ${inner}`}>
            {busy ? <ActivityIndicator color={spin} /> : icon}
            <T numberOfLines={1} className={`${small ? "text-sm" : "text-[15px]"} font-semibold ${text}`}>{title}</T>
            {!busy && after}
          </View>
        </Reanimated.View>
      </View>
    </Pressable>
  );
}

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
          !/(^|\s)h-/.test(inner) && "h-12",
          !/(^|\s)text-\[|(^|\s)text-(xs|sm|base|lg|xl|\dxl)/.test(inner) && "text-base",
          !/(^|\s)px-/.test(inner) && "px-0.5",
          "bg-transparent text-text", inner,
        ].filter(Boolean).join(" ")}
        {...props}
        // The site's .field: mono on a dashed underline (drawn below) that turns green while typing.
        style={[{ fontFamily: MONO, fontWeight: "normal", borderWidth: 0 }, props.style]}
      />
      {!bare && <Dashes color={focus ? colors.accent : colors["line-2"]} width={1.5} />}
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
      <Reanimated.View style={[{ width: 20, height: 20, borderRadius: 10, backgroundColor: colors.text }, knob]} />
    </Tap>
  );
}

export const Err = ({ children }: { children?: string }) => (children ? <T className="text-sm text-owe">{children}</T> : null);

// Frosted glass: what's behind shows through, blurred and darkened. Android blurs only content inside the
// BlurTargetView passed as target (same window); without one (pop-ups are their own window) it's a see-through tint.
export function Glass({ target, dim = 0.55, style }: { target?: RefObject<ComponentRef<typeof View> | null>; dim?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: "hidden" }, style]}>
      <BlurView tint="dark" intensity={40} blurTarget={target} blurMethod={target ? "dimezisBlurViewSdk31Plus" : "none"} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(18,17,14,${dim})` }]} />
    </View>
  );
}

// The frosted top bar: pinned over the page, running up behind the status bar, 60px tall below it. Put the page in a
// BlurTargetView (ref = target) and give its scroll content insets.top + 60 of top padding so it starts below the bar.
export function GlassBar({ target, children }: { target: RefObject<ComponentRef<typeof View> | null>; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View className="absolute left-0 right-0 top-0 flex-row items-center justify-between border-b border-line px-5" style={{ paddingTop: insets.top, height: insets.top + 60 }}>
      <Glass target={target} />
      {children}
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

// Bottom sheet: the site's dialog.sheet on phones. The panel slides up in .35s over a backdrop that fades in .2s;
// closing is instant, as on the site. A drag down on the header closes it.
export function Sheet({ open, onClose, title, kicker, children, footer, overlay }: {
  open: boolean; onClose: () => void; title: string; kicker?: string; children: ReactNode; footer?: ReactNode;
  overlay?: ReactNode; // another pop-up shown over this one (a confirm), nested so it stacks on every platform
}) {
  const insets = useSafeAreaInsets();
  const { colors, vars } = useTheme();
  const { height } = useWindowDimensions();
  const shown = useSharedValue(0);
  const dim = useSharedValue(0);
  const drag = useSharedValue(0);
  const kb = useKeyboardState((k) => k.isVisible); // the keyboard covers the home-indicator strip, so no padding for it then

  useEffect(() => {
    if (!open) return;
    drag.set(0);
    shown.set(0);
    dim.set(0);
    shown.set(withTiming(1, { duration: 350, easing: EASE }));
    dim.set(withTiming(1, { duration: 200 }));
  }, [open, shown, dim, drag]);

  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderMove: (_, g) => drag.set(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > 110 || g.vy > 0.9) onClose();
      else drag.set(withSpring(0, { damping: 20, stiffness: 220, overshootClamping: true })); // never springs up off the bottom
    },
  }), [onClose, drag]);

  const backdrop = useAnimatedStyle(() => ({ opacity: dim.value * (1 - Math.min(drag.value / 400, 0.6)) }));
  const panel = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - shown.value) * height + drag.value }] }));

  if (!open) return null;
  return (
    // Drawn behind the navigation bar too, so the panel reaches the very bottom of the screen on Android as on iOS
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" className="flex-1 justify-end" style={vars}>
        <Reanimated.View style={[StyleSheet.absoluteFill, backdrop]}>
          <Glass dim={0.5} />
          <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1" />
        </Reanimated.View>
        <Reanimated.View style={[{ maxHeight: "90%", borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderBottomWidth: 0,
          borderColor: colors["line-2"], backgroundColor: colors.surface, paddingBottom: kb ? 0 : insets.bottom }, panel]}>
          {/* the panel runs on below the screen's edge, so a lift or the keyboard sliding in never shows a gap under it */}
          <View pointerEvents="none" style={{ position: "absolute", left: -1, right: -1, top: "100%", height: height, backgroundColor: colors.surface,
            borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors["line-2"] }} />
          <View {...pan.panHandlers}>
            <View className="items-center pt-2.5"><View className="h-1 w-10 rounded-full bg-surface-3" /></View>
            <View className="flex-row items-center justify-between pb-2 pl-5 pr-3 pt-2">
              <View className="flex-1 gap-1">
                {kicker && <Label className="text-accent">{kicker}</Label>}
                <T className="text-[28px] font-bold leading-8" numberOfLines={1}>{title}</T>
              </View>
              <Tap accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} className="h-10 w-10 items-center justify-center rounded-xl border border-line-2 bg-surface-2">
                <Icon.X color={colors.text} size={18} />
              </Tap>
            </View>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="gap-4 p-5">
            {children}
          </ScrollView>
          {footer && (
            <View className="flex-row gap-2.5 border-t border-line px-5 py-3">{footer}</View>
          )}
        </Reanimated.View>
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
      <View className="h-10 w-10 items-center justify-center rounded-xl bg-surface-2">{icon({ color: colors.accent, size: 18 })}</View>
      <View className="flex-1 gap-0.5">
        <T className="text-[15px] font-semibold">{title}</T>
        {sub && <T className="text-xs leading-4 text-muted">{sub}</T>}
      </View>
      <Icon.Chev color={colors.dim} size={16} />
    </Tap>
  );
}

// A screen's top: a round back button and its title.
export function BackBar({ title }: { title: string }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row items-center gap-3 px-5 py-2">
      <Tap accessibilityRole="button" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/profile"))}
        className="h-11 w-11 items-center justify-center rounded-xl border border-line-2 bg-surface-2">
        <Icon.Back color={colors.text} size={18} />
      </Tap>
      <T className="text-[28px] font-bold">{title}</T>
    </View>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  // The site's mark (frontend/logo.svg): a ring with its corner cut away, and two green lines in the gap.
  return (
    <View className="flex-row items-center gap-2">
      <Svg width={size} height={size} viewBox="0 0 120 120">
        <Defs>
          <Mask id="logo-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="120">
            <Rect width={120} height={120} fill="#fff" />
            <Rect x={60} y={82} width={60} height={38} rx={12} fill="#000" />
          </Mask>
        </Defs>
        <Circle cx={49} cy={49} r={36} fill="none" stroke="#f2ede2" strokeWidth={21} mask="url(#logo-cut)" />
        <Rect x={66} y={88} width={50} height={11} rx={5.5} fill="#2f9a6a" />
        <Rect x={66} y={104} width={50} height={11} rx={5.5} fill="#2f9a6a" />
      </Svg>
      <T className="font-bold" style={{ fontSize: size * 0.85, letterSpacing: -size * 0.035 }}>quitz</T>
    </View>
  );
}

// A receipt, as on the site: dark paper with zigzag torn edges top and bottom, and a thin outline that follows them.
export function Receipt({ children, className = "", pad = "px-6 py-3" }: { children: ReactNode; className?: string; pad?: string }) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const D = 9;
  const edge = (top: boolean) => {
    const n = Math.max(1, Math.round(w / 16)), t = w / n;
    let d = `M0.5 ${top ? D : 0}`;
    for (let i = 0; i < n; i++) d += ` L${i * t + t / 2} ${top ? 0.5 : D - 0.5} L${Math.min((i + 1) * t, w - 0.5)} ${top ? D : 0}`;
    return (
      <Svg width={w} height={D} style={top ? { marginBottom: -0.5 } : { marginTop: -0.5 }}>
        <Path d={`${d} Z`} fill={colors.paper} />
        <Path d={d} fill="none" stroke={colors.rule} strokeWidth={1} />
      </Svg>
    );
  };
  return (
    <View className={className} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && edge(true)}
      <View className={pad} style={{ backgroundColor: colors.paper, borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.rule }}>{children}</View>
      {w > 0 && edge(false)}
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

// A printed barcode under a receipt: decoration, the same bars every time.
const BARS = [3, 1, 2, 1, 1, 3, 1, 2, 2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1, 1, 3, 1, 2, 1, 2, 3, 1, 1, 2, 1, 3, 2, 1, 2, 1];
export function Barcode({ code }: { code: string }) {
  return (
    <View className="items-center">
      <View className="h-9 flex-row gap-[1.5px]">{BARS.map((w, i) => <View key={i} className="h-9 bg-paper-ink" style={{ width: w }} />)}</View>
      <T mono className="mt-1.5 text-[11px] text-paper-2">* {code} *</T>
    </View>
  );
}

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
  Lock: svg((p) => <><Rect x={5} y={11} width={14} height={10} rx={2} {...p} /><Path d="M8 11V8a4 4 0 0 1 8 0v3" {...p} /></>),
};

// A person as a round avatar with their initials, like the site's .avatar.
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
export function Avatar({ name, size = 36, paper }: { name: string; size?: number; paper?: boolean }) {
  return (
    <View className={`items-center justify-center rounded-full ${paper ? "bg-[#e2dccf]" : "border border-line-2 bg-surface-2"}`} style={{ width: size, height: size }}>
      <T className={`font-medium ${paper ? "text-paper-ink" : "text-muted"}`} style={{ fontSize: size * 0.36 }}>{initials(name)}</T>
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
