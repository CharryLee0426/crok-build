// The desktop themes (macOS ThemeCatalog.swift, Theme.swift; ExtrasFeatureTests).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@shared/l10n";
import {
  AUTO_DARK, AUTO_LIGHT, CONCRETE_THEMES, isDarkTheme, nextTheme, PALETTES, paletteVariables, parseTheme, resolvePalette, THEME_IDS, themeAppearance,
  themeName, themeSummary, unknownThemeMessage, type ThemeID,
} from "@shared/themes";

beforeAll(() => { setLanguage("en"); });
afterAll(() => { setLanguage("auto"); });

describe("parseTheme", () => {
  it("resolves names and aliases ignoring case and spaces", () => {
    const expected: Record<string, ThemeID> = {
      auto: "auto", SYSTEM: "auto",
      groknight: "groknight", "Grok-Night": "groknight", dark: "groknight",
      grokday: "grokday", "grok-day": "grokday", light: "grokday", Day: "grokday",
      tokyonight: "tokyonight", "tokyo-night": "tokyonight", tokyo: "tokyonight",
      "rosepine-moon": "rosepine-moon", rosepine: "rosepine-moon", "rose-pine": "rosepine-moon", "rose-pine-moon": "rosepine-moon",
      "oscura-midnight": "oscura-midnight", " oscura ": "oscura-midnight",
    };
    for (const [name, theme] of Object.entries(expected)) expect(parseTheme(name), name).toBe(theme);
    expect(parseTheme("terminal"), "the terminal-native theme has no window equivalent").toBeNull();
    expect(parseTheme("solarized")).toBeNull();
    expect(parseTheme("")).toBeNull();
    expect(parseTheme(null)).toBeNull();
    expect(unknownThemeMessage("solarized")).toBe("Unknown theme: solarized. Available: auto, groknight, grokday, tokyonight, rosepine-moon, oscura-midnight");
  });
});

describe("nextTheme", () => {
  it("cycles like the terminal, with auto as the theme it looks like", () => {
    expect(nextTheme("groknight", true)).toBe("grokday");
    expect(nextTheme("grokday", true)).toBe("tokyonight");
    expect(nextTheme("oscura-midnight", false)).toBe("groknight");
    expect(nextTheme("auto", true)).toBe("grokday");
    expect(nextTheme("auto", false)).toBe("tokyonight");
  });
});

describe("names and appearance", () => {
  it("names themes as the terminal does", () => {
    expect(THEME_IDS.map(themeName)).toEqual(["Auto", "Crok Night", "Crok Day", "Tokyo Night", "Rose Pine Moon", "Oscura Midnight"]);
    for (const id of THEME_IDS) expect(themeSummary(id).length, id).toBeGreaterThan(10);
    expect(themeSummary("auto")).toContain("Windows");
  });

  it("needs the window appearance each theme implies", () => {
    expect(themeAppearance("auto")).toBe("system");
    expect(themeAppearance("grokday")).toBe("light");
    for (const id of ["groknight", "tokyonight", "rosepine-moon", "oscura-midnight"] as const) expect(themeAppearance(id)).toBe("dark");
    expect(isDarkTheme("auto", true)).toBe(true);
    expect(isDarkTheme("auto", false)).toBe(false);
    expect(isDarkTheme("grokday", true)).toBe(false);
    expect(isDarkTheme("tokyonight", false)).toBe(true);
  });
});

describe("palettes", () => {
  it("use the pager's colours", () => {
    expect(PALETTES.groknight.canvas).toBe("#141414");
    expect(PALETTES.groknight.accent).toBe("#bb9af7");
    expect(PALETTES.grokday.canvas).toBe("#eeeeee");
    expect(PALETTES.grokday.accent).toBe("#7d4bc6");
    // Links take each theme's link_fg.
    expect(PALETTES.groknight.link).toBe("#7aa6da");
    expect(PALETTES.grokday.link).toBe("#2f64d2");
    expect(PALETTES.tokyonight.link).toBe("#7aa2f7");
    expect(PALETTES["rosepine-moon"].link).toBe("#9ccfd8");
    expect(PALETTES["oscura-midnight"].link).toBe("#7dcfdf");
  });

  it("are complete six-digit hex colours, zero-padded", () => {
    const keys = Object.keys(AUTO_LIGHT).sort();
    for (const palette of [AUTO_LIGHT, AUTO_DARK, ...CONCRETE_THEMES.map((id) => PALETTES[id])]) {
      expect(Object.keys(palette).sort()).toEqual(keys);
      for (const value of Object.values(palette)) expect(value).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(PALETTES["oscura-midnight"].canvas, "leading zeros are kept").toBe("#030304");
  });

  it("resolve auto by the system's appearance", () => {
    expect(resolvePalette("auto", true)).toBe(AUTO_DARK);
    expect(resolvePalette("auto", false)).toBe(AUTO_LIGHT);
    expect(resolvePalette("tokyonight", false)).toBe(PALETTES.tokyonight);
  });

  it("become CSS custom properties in kebab case", () => {
    const vars = paletteVariables(PALETTES.groknight);
    expect(vars["--c-canvas"]).toBe("#141414");
    expect(vars["--c-code-background"]).toBe("#1c1c1c");
    expect(vars["--c-inline-code"]).toBe("#242424");
    expect(vars["--c-table-stripe"]).toBe("#1c1c1c");
    expect(Object.keys(vars)).toHaveLength(Object.keys(PALETTES.groknight).length);
  });
});
