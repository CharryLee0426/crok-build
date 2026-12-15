// The desktop themes, as the macOS app's ThemeCatalog.swift and Theme.swift define them. The
// palette values are the same hex colours; `auto` follows Windows' light or dark setting.
import { t } from "./l10n";

export type ThemeID = "auto" | "groknight" | "grokday" | "tokyonight" | "rosepine-moon" | "oscura-midnight";
export type ConcreteTheme = Exclude<ThemeID, "auto">;

export const THEME_IDS: ThemeID[] = ["auto", "groknight", "grokday", "tokyonight", "rosepine-moon", "oscura-midnight"];
export const CONCRETE_THEMES: ConcreteTheme[] = ["groknight", "grokday", "tokyonight", "rosepine-moon", "oscura-midnight"];

const ALIASES: Record<ThemeID, string[]> = {
  auto: ["system"],
  groknight: ["grok-night", "dark"],
  grokday: ["grok-day", "light", "day"],
  tokyonight: ["tokyo-night", "tokyo"],
  "rosepine-moon": ["rosepine", "rose-pine", "rose-pine-moon"],
  "oscura-midnight": ["oscura"],
};

export function parseTheme(name: string | null | undefined): ThemeID | null {
  const lower = (name ?? "").trim().toLowerCase();
  return THEME_IDS.find((id) => id === lower || ALIASES[id].includes(lower)) ?? null;
}

export function themeName(id: ThemeID): string {
  switch (id) {
    case "auto": return t("theme_auto", "Auto");
    case "groknight": return "Crok Night";
    case "grokday": return "Crok Day";
    case "tokyonight": return "Tokyo Night";
    case "rosepine-moon": return "Rose Pine Moon";
    case "oscura-midnight": return "Oscura Midnight";
  }
}

export function themeSummary(id: ThemeID): string {
  switch (id) {
    case "auto": return t("theme_summary_auto_windows", "Crok Desktop's own look, light or dark with Windows. The terminal stays dark.");
    case "groknight": return t("theme_summary_groknight", "Neutral dark base with a magenta accent. The terminal's default.");
    case "grokday": return t("theme_summary_grokday", "Light theme with deepened accents for bright rooms.");
    case "tokyonight": return t("theme_summary_tokyonight", "Dark, blue-tinted backgrounds from the Tokyo Night palette.");
    case "rosepine-moon": return t("theme_summary_rosepine_moon", "Muted dark palette with mauve accents, from the Rosé Pine family.");
    case "oscura-midnight": return t("theme_summary_oscura_midnight", "Deep near-black base with purple accents.");
  }
}

export function themeAppearance(id: ThemeID): "system" | "light" | "dark" {
  return id === "auto" ? "system" : id === "grokday" ? "light" : "dark";
}

/** `/theme` with no name: the next concrete theme after the current one. */
export function nextTheme(current: ThemeID, systemIsDark: boolean): ConcreteTheme {
  const resolved: ConcreteTheme = current === "auto" ? (systemIsDark ? "groknight" : "grokday") : current;
  const index = Math.max(0, CONCRETE_THEMES.indexOf(resolved));
  return CONCRETE_THEMES[(index + 1) % CONCRETE_THEMES.length];
}

export function unknownThemeMessage(name: string): string {
  return `Unknown theme: ${name}. Available: auto, ${CONCRETE_THEMES.join(", ")}`;
}

export interface Palette {
  canvas: string; sidebar: string; surface: string; input: string; hover: string; line: string;
  ink: string; muted: string; accent: string; link: string; green: string; red: string;
  codeBackground: string; inlineCode: string; tableHeader: string; tableStripe: string;
}

const hex = (value: number) => "#" + value.toString(16).padStart(6, "0");
function palette(values: Record<keyof Palette, number>): Palette {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, hex(v)])) as unknown as Palette;
}

/** The default look, light and dark. macOS tints translucent glass; Windows draws these opaque. */
export const AUTO_LIGHT: Palette = palette({
  canvas: 0xfafafc, sidebar: 0xf4f4f7, surface: 0xffffff, input: 0xffffff, hover: 0xececf0, line: 0xdcdce0,
  ink: 0x1d1d1f, muted: 0x6e6e73, accent: 0x41634c, link: 0x0a64d8, green: 0x3b7751, red: 0xb3261e,
  codeBackground: 0xf1f1f4, inlineCode: 0xececef, tableHeader: 0xefeff2, tableStripe: 0xf6f6f8,
});
export const AUTO_DARK: Palette = palette({
  canvas: 0x1c1c1e, sidebar: 0x1e1e21, surface: 0x2c2c30, input: 0x26262a, hover: 0x323236, line: 0x3a3a3e,
  ink: 0xf2f2f7, muted: 0x9a9aa0, accent: 0xa1bfa8, link: 0x5ea8ff, green: 0x91c5a1, red: 0xf2877e,
  codeBackground: 0x242427, inlineCode: 0x2b2b2f, tableHeader: 0x29292d, tableStripe: 0x222225,
});

export const PALETTES: Record<ConcreteTheme, Palette> = {
  groknight: palette({
    canvas: 0x141414, sidebar: 0x111111, surface: 0x242424, input: 0x1c1c1c, hover: 0x2c2c2c, line: 0x323237,
    ink: 0xe1e1e1, muted: 0x787878, accent: 0xbb9af7, link: 0x7aa6da, green: 0x9ece6a, red: 0xf7768e,
    codeBackground: 0x1c1c1c, inlineCode: 0x242424, tableHeader: 0x242424, tableStripe: 0x1c1c1c,
  }),
  grokday: palette({
    canvas: 0xeeeeee, sidebar: 0xe4e4e4, surface: 0xf5f5f5, input: 0xeeeeee, hover: 0xdedede, line: 0xc8c8cd,
    ink: 0x262626, muted: 0x626262, accent: 0x7d4bc6, link: 0x2f64d2, green: 0x378e23, red: 0xcd3048,
    codeBackground: 0xe4e4e4, inlineCode: 0xdedede, tableHeader: 0xe4e4e4, tableStripe: 0xeaeaea,
  }),
  tokyonight: palette({
    canvas: 0x24283b, sidebar: 0x1f2335, surface: 0x292e42, input: 0x1f2335, hover: 0x283457, line: 0x3b4261,
    ink: 0xc0caf5, muted: 0x737aa2, accent: 0xbb9af7, link: 0x7aa2f7, green: 0x9ece6a, red: 0xf7768e,
    codeBackground: 0x292e42, inlineCode: 0x292e42, tableHeader: 0x292e42, tableStripe: 0x1f2335,
  }),
  "rosepine-moon": palette({
    canvas: 0x232136, sidebar: 0x2a273f, surface: 0x393552, input: 0x232136, hover: 0x44415a, line: 0x44415a,
    ink: 0xe0def4, muted: 0x908caa, accent: 0xc4a7e7, link: 0x9ccfd8, green: 0x9ccfd8, red: 0xeb6f92,
    codeBackground: 0x2a273f, inlineCode: 0x393552, tableHeader: 0x393552, tableStripe: 0x2a283e,
  }),
  "oscura-midnight": palette({
    canvas: 0x030304, sidebar: 0x0f1216, surface: 0x0f1216, input: 0x040507, hover: 0x242034, line: 0x343048,
    ink: 0xe4e4e4, muted: 0x81868f, accent: 0x9b7ece, link: 0x7dcfdf, green: 0x50b48c, red: 0xdc5a64,
    codeBackground: 0x26292f, inlineCode: 0x26292f, tableHeader: 0x0f1216, tableStripe: 0x12101c,
  }),
};

export function resolvePalette(id: ThemeID, systemIsDark: boolean): Palette {
  if (id === "auto") return systemIsDark ? AUTO_DARK : AUTO_LIGHT;
  return PALETTES[id];
}

export function isDarkTheme(id: ThemeID, systemIsDark: boolean): boolean {
  const appearance = themeAppearance(id);
  return appearance === "system" ? systemIsDark : appearance === "dark";
}

/** CSS custom properties for a palette, set on the document root. */
export function paletteVariables(p: Palette): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(p)) out[`--c-${key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}`] = value;
  return out;
}
