import { act, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, useI18n } from "@/components/I18nProvider";
import type { LangChoice } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";

/**
 * The language context (components/I18nProvider.tsx): the server's first guess, replaced on mount by the footer
 * choice in localStorage or the browser's languages; the cookie kept in step so the next server render matches;
 * `<html lang>`; and the t / tn / tx helpers every screen uses.
 */

function clearCookie() {
  document.cookie = "crok-lang=; path=/; max-age=0";
}

function setLanguages(languages: string[]) {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
}

function wrapper(initialLang: Lang, initialChoice: LangChoice, fixed = false) {
  return ({ children }: { children: ReactNode }) => (
    <I18nProvider initialLang={initialLang} initialChoice={initialChoice} fixed={fixed}>
      {children}
    </I18nProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  clearCookie();
  document.documentElement.lang = "";
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("I18nProvider", () => {
  it("throws for useI18n outside the provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useI18n())).toThrow("useI18n outside I18nProvider");
  });

  it("follows the browser's languages on auto", () => {
    setLanguages(["de-DE", "en"]);
    const { result } = renderHook(() => useI18n(), { wrapper: wrapper("en", "auto") });
    expect(result.current.lang).toBe("de");
    expect(result.current.choice).toBe("auto");
    expect(document.documentElement.lang).toBe("de");
    expect(localStorage.getItem("crok-lang")).toBeNull();
    expect(document.cookie).not.toContain("crok-lang=");
  });

  it("takes the stored choice over the cookie's and writes the cookie to match", () => {
    localStorage.setItem("crok-lang", "ja");
    setLanguages(["fr"]);
    const { result } = renderHook(() => useI18n(), { wrapper: wrapper("de", "de") });
    expect(result.current.lang).toBe("ja");
    expect(result.current.choice).toBe("ja");
    expect(document.cookie).toContain("crok-lang=ja");
  });

  it("stores the cookie's choice when storage was cleared", () => {
    setLanguages(["fr"]);
    const { result } = renderHook(() => useI18n(), { wrapper: wrapper("es", "es") });
    expect(result.current.lang).toBe("es");
    expect(localStorage.getItem("crok-lang")).toBe("es");
  });

  it("ignores junk in storage", () => {
    localStorage.setItem("crok-lang", "xx");
    setLanguages(["zh-CN"]);
    const { result } = renderHook(() => useI18n(), { wrapper: wrapper("en", "auto") });
    expect(result.current.lang).toBe("zh-Hans");
    expect(result.current.choice).toBe("auto");
  });

  it("keeps a fixed language whatever storage and the browser say", () => {
    localStorage.setItem("crok-lang", "ja");
    setLanguages(["de"]);
    const { result } = renderHook(() => useI18n(), { wrapper: wrapper("fr", "fr", true) });
    expect(result.current.lang).toBe("fr");
    expect(document.documentElement.lang).toBe("fr");
    expect(localStorage.getItem("crok-lang")).toBe("ja");
  });

  it("switches language from the footer, and back to auto", () => {
    setLanguages(["es-MX"]);
    const { result } = renderHook(() => useI18n(), { wrapper: wrapper("en", "auto") });
    act(() => result.current.setChoice("de"));
    expect(result.current.lang).toBe("de");
    expect(result.current.choice).toBe("de");
    expect(localStorage.getItem("crok-lang")).toBe("de");
    expect(document.cookie).toContain("crok-lang=de");
    expect(document.documentElement.lang).toBe("de");

    act(() => result.current.setChoice("auto"));
    expect(result.current.lang).toBe("es");
    expect(result.current.choice).toBe("auto");
    expect(localStorage.getItem("crok-lang")).toBeNull();
    expect(document.cookie).not.toContain("crok-lang=");
  });

  it("falls back to navigator.language when languages is missing", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(undefined as unknown as string[]);
    vi.spyOn(navigator, "language", "get").mockReturnValue("fr-FR");
    const { result } = renderHook(() => useI18n(), { wrapper: wrapper("en", "auto") });
    expect(result.current.lang).toBe("fr");
  });

  it("keeps working when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    setLanguages(["ja"]);
    const { result } = renderHook(() => useI18n(), { wrapper: wrapper("en", "auto") });
    expect(result.current.lang).toBe("ja");
    act(() => result.current.setChoice("de"));
    expect(result.current.lang).toBe("de");
  });
});

describe("t, tn, tx", () => {
  it("translates, pluralizes, and fills extra variables", () => {
    const { result } = renderHook(() => useI18n(), { wrapper: wrapper("en", "en", true) });
    expect(result.current.t("nav_sessions")).toBe("Sessions");
    expect(result.current.tn("tool_calls", 1)).toBe("1 tool call");
    expect(result.current.tn("tool_calls", 4)).toBe("4 tool calls");
  });

  it("puts React nodes into placeholders, leaving unknown ones as text", () => {
    function Probe() {
      const { tx } = useI18n();
      return <p data-testid="out">{tx("card_model_done", { name: <b>Grok 4</b> })}</p>;
    }
    render(
      <I18nProvider initialLang="en" initialChoice="en" fixed>
        <Probe />
      </I18nProvider>,
    );
    const out = screen.getByTestId("out");
    expect(out).toHaveTextContent("Model: Grok 4");
    expect(out.querySelector("b")).toHaveTextContent("Grok 4");

    function Unfilled() {
      const { tx } = useI18n();
      return <p data-testid="raw">{tx("card_model_done", {})}</p>;
    }
    render(
      <I18nProvider initialLang="en" initialChoice="en" fixed>
        <Unfilled />
      </I18nProvider>,
    );
    expect(screen.getByTestId("raw")).toHaveTextContent("Model: {name}");
  });
});
