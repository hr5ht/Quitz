// The app's own look since the 2026 overhaul: dark teal pages, torn tops in deep colours, bright round icons. Dark only; a receipt stays white paper.
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { Platform, View } from "react-native";
import { vars as cssVars } from "nativewind";

const colors = {
  bg: "#09110f", ground: "#09110f", surface: "#121e1c", "surface-2": "#1a2927", "surface-3": "#273b38", line: "#1e2f2c", "line-2": "#304743",
  text: "#f0f7f5", muted: "#9bb1ad", dim: "#849c98", accent: "#7adbc4", "accent-text": "#06302f",
  ink: "#7adbc4", "ink-text": "#06302f", owe: "#ff9a8b", owed: "#6fdcb4", // ink: the main button, and what's picked
  paper: "#ffffff", "paper-ink": "#06302f", "paper-2": "#566869", rule: "#c9d6d6", "pos-p": "#0b7358", "neg-p": "#bf3526",
};
// Round icons and people. ON, dark teal, reads on all of them.
export const TINT = { mint: "#7adbc4", lilac: "#bfb0f2", amber: "#ffbe6b", rose: "#ffa9bc", sky: "#a5d3f5", lime: "#d6e07a", grey: "#dce5e5" };
export const ON = "#06302f";
// The same colours deep, for the big coloured areas: a torn top starts at the first and lights up to the second at its
// torn edge. The page behind it is the first, so the two meet without a line. Light text reads on both.
const DEEP: Record<string, [string, string]> = {
  [TINT.mint]: ["#0a3732", "#0f6157"], [TINT.lilac]: ["#251d4d", "#4a3a93"], [TINT.amber]: ["#43230d", "#8a4a16"], [TINT.rose]: ["#451428", "#8a2a4c"],
  [TINT.sky]: ["#0d2c4b", "#1a578c"], [TINT.lime]: ["#16361f", "#2b6a3a"], [TINT.grey]: ["#1a2927", "#2f4642"],
};
export const deep = (tint: string) => DEEP[tint]?.[0] ?? tint;
export const lit = (tint: string) => DEEP[tint]?.[1] ?? tint;
export const EDGE = "#506d69"; // round a field: 3 to 1 on the page, so you can see where to type
// Figtree for text, Alfa Slab One for the big amounts (loaded in _layout). MONO: figures inside text, in Figtree too.
export const MONO = "Figtree_500Medium";
export const FONTS = { serif: "Figtree_800ExtraBold", sans: "Figtree_400Regular", medium: "Figtree_500Medium", semibold: "Figtree_600SemiBold", num: "AlfaSlabOne_400Regular" };

// The colour variables as a style: on the app's root, and on each pop-up's root (they render in their own native window).
const vars = cssVars(Object.fromEntries(Object.entries(colors).map(([k, v]) => [`--${k}`, v])));

const ThemeContext = createContext({ colors, vars });
export const useTheme = () => useContext(ThemeContext);

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Web only: sheets render in a portal outside the themed view, so the colours also go on :root. Through a <style>
  // tag, not <html style>: NativeWind watches the html element and throws when its attributes change.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const tag = document.createElement("style");
    tag.textContent = `:root{${Object.entries(colors).map(([k, v]) => `--${k}:${v}`).join(";")}}`;
    document.head.appendChild(tag);
    return () => tag.remove();
  }, []);
  return (
    <ThemeContext.Provider value={{ colors, vars }}>
      <View style={[{ flex: 1 }, vars]}>{children}</View>
    </ThemeContext.Provider>
  );
}
