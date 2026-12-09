// The website's dark palette (frontend/app.css :root.dark): a warm night table, dark receipt paper, one green.
// The app is dark only, like the site.
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { Platform, View } from "react-native";
import { vars as cssVars } from "nativewind";

const colors = {
  bg: "#12110e", surface: "#1c1a16", "surface-2": "#24221d", "surface-3": "#302d26", line: "#2a2721", "line-2": "#3d392f",
  text: "#f2ede2", muted: "#b3ab9b", dim: "#7d7667", accent: "#4cb282", "accent-text": "#0b140f",
  ink: "#4cb282", "ink-text": "#0b140f", edge: "#2a6e4d", owe: "#ef8a75", owed: "#4cb282",
  paper: "#1a1814", "paper-ink": "#f2ede2", "paper-2": "#9a9282", rule: "#3d392f", "pos-p": "#4cb282", "neg-p": "#ef8a75",
};
// The site's three fonts, loaded in _layout: Sora for titles and big amounts, Schibsted Grotesk for text, Fragment Mono for figures.
export const MONO = "FragmentMono_400Regular";
export const FONTS = { serif: "Sora_800ExtraBold", sans: "SchibstedGrotesk_400Regular", medium: "SchibstedGrotesk_500Medium", semibold: "SchibstedGrotesk_600SemiBold" };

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
