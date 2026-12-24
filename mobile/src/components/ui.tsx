// The app's building blocks: white pages, dark teal buttons that press in, soft fields that answer as you type, paper receipts.
import * as Clipboard from "expo-clipboard";
import { type ComponentProps, type ComponentRef, type RefObject, useEffect, useRef, useState, type ReactNode, useId } from "react";
import {
  ActivityIndicator, RefreshControl, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
  type PressableProps, type StyleProp, type TextInputInstance, type TextInputProps, type TextProps, type ViewStyle,
} from "react-native";
import { KeyboardAvoidingView, useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { BlurView } from "expo-blur";
import Reanimated, {
  Easing, FadeIn, FadeInDown, Keyframe, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming, type SharedValue,
} from "react-native-reanimated";
import Svg, { Circle, Defs, Line, Mask, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { money, type Category } from "@/lib/api";
import { deep, EDGE, FONTS, lit, MONO, ON, TINT, useTheme } from "@/lib/theme";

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
        <Line x1="0" y1={width / 2} x2="100%" y2={width / 2} stroke={color ?? colors["line-2"]} strokeWidth={width} strokeDasharray="4 4" />
      </Svg>
    </View>
  );
}

export function Btn({ title, onPress, variant = "plain", small, disabled, busy, className = "", icon, after }: BtnProps) {
  const { colors } = useTheme();
  const box = {
    ink: "bg-ink border-ink", accent: "bg-ink border-ink", plain: "bg-surface-2 border-line-2",
    danger: "bg-surface-2 border-line-2", dangerFill: "bg-owe border-owe", dashed: "bg-transparent border-line-2 border-dashed",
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
        <View className={`flex-row items-center justify-center gap-2 border ${/(^|\s)h-/.test(inner) ? "" : small ? "h-10" : "h-14"} ${small ? "rounded-full" : "rounded-2xl"} ${/(^|\s)px-/.test(inner) ? "" : small ? "px-4" : "px-5"} ${box} ${inner}`}>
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
        style={[{ fontFamily: MONO, fontWeight: "normal", borderWidth: bare ? 0 : 1.5, borderColor: focus ? colors.accent : EDGE },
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
  const tone = bad ? colors.owe : focus ? colors.accent : EDGE;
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
    <View accessibilityRole="radiogroup" className="flex-row rounded-full border p-1" style={{ backgroundColor: "rgba(0,0,0,0.3)", borderColor: "rgba(255,255,255,0.08)" }}>
      {options.map(([k, name]) => (
        <Tap key={k} accessibilityRole="radio" accessibilityState={{ checked: k === value }} onPress={() => onChange(k)}
          className="h-11 flex-1 items-center justify-center rounded-full" style={k === value ? { backgroundColor: "rgba(255,255,255,0.17)" } : undefined}>
          <T className={`text-[15px] font-semibold ${k === value ? "" : "opacity-70"}`}>{name}</T>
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
      <Reanimated.View style={[{ width: 20, height: 20, borderRadius: 10, backgroundColor: value ? colors["accent-text"] : "#ffffff" }, knob]} />
    </Tap>
  );
}

export const Err = ({ children }: { children?: string }) => (children ? <T className="text-sm text-owe">{children}</T> : null);

// Frosted glass: a light bar over a page (target), or the dark behind a pop-up. Android blurs only content inside the
// BlurTargetView passed as target (same window); without one (pop-ups are their own window) it's a see-through tint.
export function Glass({ target, dim = 0.55, style }: { target?: RefObject<ComponentRef<typeof View> | null>; dim?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: "hidden" }, style]}>
      <BlurView tint="dark" intensity={40} blurTarget={target} blurMethod={target ? "dimezisBlurViewSdk31Plus" : "none"} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: target ? "rgba(12,24,23,0.8)" : `rgba(0,0,0,${dim})` }]} />
    </View>
  );
}

// A round button on a coloured top
export const HOLE = { backgroundColor: "rgba(255,255,255,0.14)" };

// The site's easing (--ease): quick out, soft landing.
export const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);
// The site's only entrance (@keyframes fade): in from 6px lower over .3s. Pages, opened options and the toast (.25s) use it.
// On web, Reanimated pins custom entrances with position: absolute when they end, so the web build just fades.
const fade = (ms: number) => Platform.OS === "web" ? FadeIn.duration(ms).easing(EASE)
  : FadeInDown.withInitialValues({ opacity: 0, transform: [{ translateY: 6 }] }).duration(ms).easing(EASE);
export const FADE = fade(300);
const TOAST = fade(250);

// A coloured top torn off along its bottom, as on the website: pop-ups, whole screens, the cards on Home. style: on the coloured part.
// over: it lies on what comes next, so a list scrolls under its teeth and not up to a straight line below them (give the list 8 more on top)
// flat: one colour, for a bar that lies on another torn top.
export function Torn({ color, over, flat, className, style, children }: { color: string; over?: boolean; flat?: boolean; className?: string; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const [w, setW] = useState(0);
  const n = Math.max(1, Math.round(w / 16)), t = w / n;
  const teeth = Array.from({ length: n }, (_, i) => `L${(i + 0.5) * t} 8 L${(i + 1) * t} 1`).join(" ");
  const top = deep(color), end = flat ? top : lit(color);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={over && { zIndex: 1, marginBottom: -8 }}>
      {/* The fade is the view's own background: an Svg laid inside is sized without the padding on Android, and stops short */}
      <View className={className} style={[{ backgroundColor: top }, !flat && { backgroundImage: `linear-gradient(to bottom, ${top} 40%, ${end} 100%)` }, style]}>
        {children}
      </View>
      <View style={{ height: 9, marginTop: -1, marginBottom: -1 }}>{w > 0 && (
        <Svg width={w} height={9}>
          <Path d={`M0 0 L0 1 ${teeth} L${w} 0 Z`} fill={end} />
          {!flat && <Path d={`M0 1 ${teeth}`} fill="none" stroke={color} strokeOpacity={0.5} />}
        </Svg>
      )}</View>
    </View>
  );
}

// Light from behind something, fading into the page
export function Glow({ color, size, style }: { color: string; size: number; style?: StyleProp<ViewStyle> }) {
  const id = useId().replace(/\W/g, "");
  return (
    <View pointerEvents="none" style={[{ position: "absolute", width: size, height: size }, style]}>
      <Svg width={size} height={size}>
        <Defs><RadialGradient id={id} cx="50%" cy="50%" r="50%"><Stop offset="0" stopColor={color} stopOpacity={0.34} /><Stop offset="0.5" stopColor={color} stopOpacity={0.1} /><Stop offset="1" stopColor={color} stopOpacity={0} /></RadialGradient></Defs>
        <Rect width={size} height={size} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

// A list lies on one of these, a hairline between its rows (ROW on each but the first)
export const CARD = "mx-4 overflow-hidden rounded-3xl border border-line bg-surface";
export const ROW = "border-t border-line";

// A pop-up in the middle of the screen, or with `full` a page of its own, for the screens that matter: settling up, paying, balances.
export function Sheet({ open, onClose, title, sub, badge, children, footer, overlay, full, tint = TINT.mint, top }: {
  open: boolean; onClose: () => void; title: string; sub?: string; badge?: ReactNode; children: ReactNode; footer?: ReactNode; full?: boolean;
  tint?: string; top?: ReactNode; // its torn top's colour, and on a full one what goes under the title: an amount, a line about it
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
          {full ? <StatusBar style="light" /> : (
            <Anim entering={FADE} style={StyleSheet.absoluteFill}>
              <Glass dim={0.5} />
              <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1" />
            </Anim>
          )}
          <Reanimated.View entering={full ? pageIn : popIn} style={full ? { flex: 1, backgroundColor: colors.ground }
            : { flexShrink: 1, width: "100%", maxWidth: 440, alignSelf: "center", overflow: "hidden", borderRadius: 28, borderWidth: 1, borderColor: colors["line-2"], backgroundColor: colors.surface }}>
            {full ? (
              <Torn over color={tint} className="px-3 pb-3" style={{ paddingTop: insets.top + 6 }}>
                <View className="h-12 flex-row items-center">
                  <Tap accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} className="h-11 w-11 items-center justify-center rounded-full" style={HOLE}><Icon.Back color={colors.text} size={22} /></Tap>
                  <T accessibilityRole="header" className="min-w-0 flex-1 text-center text-[20px] font-bold" numberOfLines={1}>{title}</T>
                  <View className="w-11" />
                </View>
                {!!top && <View className="items-center px-3 pb-2 pt-1.5">{top}</View>}
              </Torn>
            ) : (
              <Torn over color={tint} className="flex-row items-center gap-3.5 pb-3.5 pl-6 pr-4 pt-4">
                {!!badge && <View className="rounded-full border-[3px] border-surface">{badge}</View>}
                <View className="min-w-0 flex-1">
                  <T accessibilityRole="header" className={`font-bold ${badge ? "text-[20px] leading-[25px]" : "text-[24px] leading-[30px]"}`} numberOfLines={2}>{title}</T>
                  {!!sub && <T className="text-sm leading-5" numberOfLines={1}>{sub}</T>}
                </View>
                <Tap accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} className="h-11 w-11 items-center justify-center rounded-full" style={HOLE}><Icon.X color={colors.text} size={19} /></Tap>
              </Torn>
            )}
            <ScrollView style={full ? { flex: 1 } : { flexGrow: 0 }} keyboardShouldPersistTaps="handled" contentContainerClassName={full ? "gap-3 px-4 pt-6" : "gap-4 px-6 pb-6 pt-5"}
              contentContainerStyle={full && { paddingBottom: footer ? 24 : insets.bottom + 24 }}>
              {children}
            </ScrollView>
            {footer && <View className={`flex-row gap-2.5 ${full ? "border-t border-line px-6 pt-3" : "px-6 pb-6"}`}>{footer}</View>}
            {full && footer && <View style={{ height: kb ? 12 : insets.bottom + 14 }} />}
          </Reanimated.View>
        </View>
        {overlay}
      </KeyboardAvoidingView>
    </Modal>
  );
}

// In-app stand-in for a confirm alert, like the website's dialog.confirm: a card that pops in (.26s) over a dark backdrop.
// const [confirmEl, ask] = useConfirm(); ... if (await ask("Remove Riya?", "…", "Remove")) …
type Ask = { title: string; text: string; ok: string; calm?: boolean; resolve: (v: boolean) => void };
const popIn = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.94 }, { translateY: 8 }] },
  100: { opacity: 1, transform: [{ scale: 1 }, { translateY: 0 }], easing: EASE },
}).duration(260);
const pageIn = new Keyframe({ 0: { opacity: 0, transform: [{ translateX: 48 }] }, 100: { opacity: 1, transform: [{ translateX: 0 }], easing: EASE } }).duration(240);

export function useConfirm() {
  const { vars, colors } = useTheme();
  const [req, setReq] = useState<Ask | null>(null);
  const ask = (title: string, text: string, ok: string, calm?: boolean) => new Promise<boolean>((resolve) => setReq({ title, text, ok, calm, resolve })); // calm: nothing is lost, so no red
  const done = (v: boolean) => { req?.resolve(v); setReq(null); };
  const el = req && (
    <Modal visible transparent animationType="none" onRequestClose={() => done(false)} statusBarTranslucent navigationBarTranslucent>
      <View className="flex-1 items-center justify-center px-5" style={vars}>
        <View style={StyleSheet.absoluteFill}>
          <Glass dim={0.5} />
          <Pressable accessibilityLabel="Cancel" onPress={() => done(false)} className="flex-1" />
        </View>
        <Reanimated.View entering={popIn} style={{ width: "100%", maxWidth: 440, overflow: "hidden", borderRadius: 28, borderWidth: 1, borderColor: colors["line-2"], backgroundColor: colors.surface }}>
          <Torn color={req.calm ? TINT.mint : TINT.rose} className="px-6 pb-3.5 pt-5"><T accessibilityRole="header" className="text-[24px] font-bold leading-[30px]">{req.title}</T></Torn>
          <View className="px-6 pb-5 pt-3">
            <T className="text-[15px] leading-[22px] text-muted">{req.text}</T>
          </View>
          <View className="flex-row gap-2.5 px-6 pb-6">
            <Btn className="flex-1" title="Cancel" onPress={() => done(false)} />
            <Btn className="flex-1" variant={req.calm ? "ink" : "dangerFill"} title={req.ok} onPress={() => done(true)} />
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
          style={{ overflow: "hidden", borderRadius: 18, backgroundColor: colors.text, shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 8 }}>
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

// A choice: a round icon, a title, one line of what it does, and an arrow. Spaced like the app's lists, no box around it.
export function MenuRow({ icon, tint = TINT.grey, title, sub, onPress }: { icon: (p: { color: string; size?: number }) => ReactNode; tint?: string; title: string; sub?: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Tap accessibilityRole="button" onPress={onPress} className="min-h-[62px] flex-row items-center gap-3.5 py-1.5">
      <Disc icon={icon} tint={tint} />
      <View className="min-w-0 flex-1">
        <T className="text-[17px] font-semibold leading-[22px]" numberOfLines={1}>{title}</T>
        {!!sub && <T className="text-sm leading-[19px] text-muted">{sub}</T>}
      </View>
      <Icon.Chev color={colors.muted} size={18} />
    </Tap>
  );
}

// Nothing here (yet), and what to do about it
export const Empty = ({ icon, tint, title, children, className = "" }: { icon: (p: { color: string; size?: number }) => ReactNode; tint: string; title: string; children: ReactNode; className?: string }) => (
  <View className={`mx-6 items-center gap-2 rounded-3xl border border-line bg-surface px-6 py-9 ${className}`}>
    <Disc icon={icon} tint={tint} size={56} />
    <T className="pt-2 text-center text-[20px] font-bold">{title}</T>
    <T className="text-center text-[15px] leading-[21px] text-muted">{children}</T>
  </View>
);
export const Loading = () => <View className="items-center pt-20"><Splitting size={104} /></View>;

// iOS can't open a pop-up while another one is closing
export const afterClose = (fn: () => void) => setTimeout(fn, Platform.OS === "ios" ? 350 : 0);

// "Copy", then "Copied" for a moment
export function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = async (text: string) => { await Clipboard.setStringAsync(text); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  return [copied, copy] as const;
}

// A tab or a person, and what's between you
export function MoneyRow({ badge, name, sub, amount, first, onPress, onHold, hint }: { badge: ReactNode; name: string; sub: string; amount: number; first?: boolean; onPress: () => void; onHold?: () => void; hint?: string }) {
  return (
    <Tap accessibilityRole="button" accessibilityHint={hint} onPress={onPress} onLongPress={onHold} className={`min-h-[72px] flex-row items-center gap-3.5 px-4 py-2 ${first ? "" : ROW}`}>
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

// The title of a screen in the bottom bar. The page behind it is the same colour, so it runs up under the clock
export const PageTitle = ({ children, tint }: { children: string; tint: string }) => (
  <Torn over color={tint} className="px-6 pb-3 pt-4"><T accessibilityRole="header" className="text-[32px] font-bold leading-9" style={{ letterSpacing: -0.6 }}>{children}</T></Torn>
);

export function Logo({ size = 26, paper }: { size?: number; paper?: boolean }) { // paper: on the white receipt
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
        <Circle cx={49} cy={49} r={36} fill="none" stroke={paper ? colors["paper-ink"] : colors.text} strokeWidth={21} mask="url(#logo-cut)" />
        <Rect x={66} y={88} width={50} height={11} rx={5.5} fill={paper ? colors["pos-p"] : colors.accent} />
        <Rect x={66} y={104} width={50} height={11} rx={5.5} fill={paper ? colors["pos-p"] : colors.accent} />
      </Svg>
      <T className={`font-bold ${paper ? "text-paper-ink" : ""}`} style={{ fontSize: size * 0.85, letterSpacing: -size * 0.035 }}>quitz</T>
    </View>
  );
}

// A slip with round top corners and a torn zigzag bottom, in a thin outline. paper: white, as the Summary you share.
export function Receipt({ children, className = "", pad = "px-6 py-3", paper }: { children: ReactNode; className?: string; pad?: string; paper?: boolean }) {
  const { colors } = useTheme(), face = paper ? colors.paper : colors.surface, edge = paper ? colors.rule : colors["line-2"];
  const [w, setW] = useState(0);
  const D = 8, n = Math.max(1, Math.round(w / 14)), t = w / n;
  let d = "M0.5 0";
  for (let i = 0; i < n; i++) d += ` L${i * t + t / 2} ${D - 0.5} L${Math.min((i + 1) * t, w - 0.5)} 0`;
  return (
    <View className={className} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <View className={pad} style={{ backgroundColor: face, borderWidth: 1, borderBottomWidth: 0, borderColor: edge, borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>{children}</View>
      {w > 0 && (
        <Svg width={w} height={D} style={{ marginTop: -0.5 }}>
          <Path d={`${d} Z`} fill={face} />
          <Path d={d} fill="none" stroke={edge} strokeWidth={1} />
        </Svg>
      )}
    </View>
  );
}

// The app's own spinner: a coin splits into four, they go once around, and land as one coin again.
const smooth = (x: number, a: number, b: number) => { "worklet"; const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const apart = (t: number) => { "worklet"; return smooth(t, 0.06, 0.34) * (1 - smooth(t, 0.64, 0.9)); };
export function Splitting({ size = 120 }: { size?: number }) {
  const still = useReducedMotion();
  const t = useSharedValue(still ? 0.5 : 0);
  useEffect(() => { if (!still) t.set(withRepeat(withTiming(1, { duration: 1500, easing: Easing.linear }), -1)); }, [t, still]);
  const coin = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.36 * apart(t.value) + 0.16 * smooth(t.value, 0.84, 0.91) * (1 - smooth(t.value, 0.91, 1)) }] }));
  return (
    <View accessible accessibilityLabel="Loading" style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {[TINT.mint, TINT.lilac, TINT.amber, TINT.rose].map((color, i) => <Piece key={color} i={i} color={color} size={size} t={t} />)}
      <Reanimated.View style={[{ width: size * 0.5, height: size * 0.5, borderRadius: size, alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff" }, coin]}>
        <T className="font-black" style={{ fontSize: size * 0.26, lineHeight: size * 0.34, color: ON, includeFontPadding: false }}>₹</T>
      </Reanimated.View>
    </View>
  );
}
function Piece({ i, color, size, t }: { i: number; color: string; size: number; t: SharedValue<number> }) {
  const move = useAnimatedStyle(() => {
    const far = apart(t.value), turn = (i / 4 + 0.125 + smooth(t.value, 0.06, 0.9)) * 2 * Math.PI, r = size * 0.38 * far;
    return { transform: [{ translateX: Math.cos(turn) * r }, { translateY: Math.sin(turn) * r }, { scale: 0.5 + 0.5 * far }] };
  });
  return <Reanimated.View style={[{ position: "absolute", width: size * 0.24, height: size * 0.24, borderRadius: size, backgroundColor: color }, move]} />;
}

// Opening a trip or group: the coin on the header's own colour. Once it's loaded, `up` lifts the colour away to the header.
export function Opening({ up }: { up?: boolean }) {
  const { height } = useWindowDimensions();
  const [gone, setGone] = useState(false);
  const y = useSharedValue(0);
  useEffect(() => {
    if (!up) return;
    y.set(withTiming(1, { duration: 480, easing: Easing.bezier(0.6, 0, 0.2, 1) }));
    const end = setTimeout(() => setGone(true), 500);
    return () => clearTimeout(end);
  }, [up, y]);
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: -y.value * height }], borderBottomLeftRadius: 40 * Math.min(1, y.value * 5), borderBottomRightRadius: 40 * Math.min(1, y.value * 5) }));
  const fade = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, y.value * 3) }));
  if (gone) return null;
  return (
    <Reanimated.View pointerEvents={up ? "none" : "auto"} style={[StyleSheet.absoluteFill, { backgroundColor: deep(TINT.mint), alignItems: "center", justifyContent: "center" }, lift]}>
      <Reanimated.View style={[{ alignItems: "center", gap: 18 }, fade]}>
        <Splitting size={150} />
        <T className="text-base font-semibold" style={{ color: "#b9d2d0" }}>Adding it all up…</T>
      </Reanimated.View>
    </Reanimated.View>
  );
}

// Pull to refresh for a ScrollView: let go, and a badge with the coin drops in from the top, ticks when it's done and goes back up.
// Android's own circle can't be switched off, so it stays above the screen; iOS keeps the page pulled down meanwhile. Render `drop` after the page; it lies over a torn header, which has a layer of its own.
export function useRefresh(load: () => Promise<unknown>, top: number) {
  const { colors } = useTheme();
  const [state, setState] = useState<null | "busy" | "done">(null);
  const y = useSharedValue(0);
  const place = useAnimatedStyle(() => ({ opacity: Math.min(1, y.value * 2), transform: [{ translateY: (y.value - 1) * (top + 70) }, { scale: 0.6 + 0.4 * y.value }] }));
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const onRefresh = async () => {
    if (state) return;
    setState("busy");
    y.set(withSpring(1, { damping: 13, stiffness: 170 }));
    await Promise.all([load(), wait(1450)]); // one full turn of the coin
    setState("done");
    await wait(650);
    y.set(withTiming(0, { duration: 260, easing: Easing.in(Easing.cubic) }));
    await wait(280);
    setState(null);
  };
  const control = (
    <RefreshControl refreshing={Platform.OS === "ios" && state === "busy"} onRefresh={onRefresh} tintColor="transparent" progressViewOffset={-400} />
  );
  const drop = !!state && (
    <Reanimated.View pointerEvents="none" accessibilityLiveRegion="polite" accessibilityLabel={state === "done" ? "Up to date" : "Refreshing"}
      style={[{ position: "absolute", zIndex: 2, top: top + 6, alignSelf: "center", width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center", backgroundColor: state === "done" ? TINT.mint : colors["surface-3"],
        boxShadow: "0 4px 16px rgba(0,0,0,0.5)" }, place]}>
      {state === "done" ? <Reanimated.View entering={popIn}><Icon.Check color={ON} size={28} /></Reanimated.View> : <Splitting size={48} />}
    </Reanimated.View>
  );
  return { control, drop };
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
  return <View className="items-center justify-center rounded-full" style={{ width: size, height: size, backgroundColor: `${tint}24` }}>{icon({ color: tint, size: size * 0.48 })}</View>;
}

// A person as a round badge: initials on a colour that stays theirs, since it comes from the name.
export const initials = (name: string) => {
  const w = name.trim().split(/\s+/);
  return (w.length > 1 ? w[0].slice(0, 1).toUpperCase() + w[1].slice(0, 1).toUpperCase() : w[0].slice(0, 1).toUpperCase() + w[0].slice(1, 2)) || "?";
};
const PEOPLE = [TINT.amber, TINT.lilac, TINT.mint, TINT.rose, TINT.sky, TINT.lime];
export const tintOf = (name: string) => PEOPLE[[...name.trim().toLowerCase()].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) % PEOPLE.length];
// you: a ring instead of a colour, so your own badge never shares a colour with a friend's
export function Avatar({ name, size = 36, you }: { name: string; size?: number; you?: boolean }) {
  const { colors } = useTheme();
  return (
    <View className="items-center justify-center rounded-full" style={{ width: size, height: size, backgroundColor: you ? "#123b35" : tintOf(name), borderWidth: you ? 1.5 : 0, borderColor: colors.accent }}>
      <T className={`font-semibold ${you ? "text-accent" : "text-ink-text"}`} style={{ fontSize: size * 0.35 }}>{initials(name)}</T>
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
