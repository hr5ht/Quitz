// The app's own look since the 2026 overhaul: white pages, dark teal ink, coloured round icons. Light only.
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { Platform, View } from "react-native";
import { vars as cssVars } from "nativewind";

const colors = {
  bg: "#ffffff", ground: "#e9f0f0", surface: "#ffffff", "surface-2": "#f1f5f5", "surface-3": "#dce5e5", line: "#e4ebeb", "line-2": "#c9d6d6",
  text: "#06302f", muted: "#566869", dim: "#627374", accent: "#0b6460", "accent-text": "#ffffff",
  ink: "#06302f", "ink-text": "#ffffff", owe: "#bf3526", owed: "#0b7358",
  paper: "#ffffff", "paper-ink": "#06302f", "paper-2": "#566869", rule: "#c9d6d6", "pos-p": "#0b7358", "neg-p": "#bf3526",
};
// Round icons and people. Dark teal reads on all of them.
export const TINT = { mint: "#7adbc4", lilac: "#bfb0f2", amber: "#ffbe6b", rose: "#ffa9bc", sky: "#a5d3f5", grey: "#dce5e5" };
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
