import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NavSection } from "@/components/docs/DocsNav";
import { LANG_NAMES, LANGS } from "@/lib/i18n";

/**
 * The online docs' interactive parts (components/docs): the guide list with its filter, current page and "in English"
 * badges, the language menu that keeps the reader on the same guide, and a code block's Copy button. The router is
 * stood in for.
 */

const nav = vi.hoisted(() => ({ pathname: "/docs/en/10-hooks", push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname, useRouter: () => ({ push: nav.push }) }));

const { DocsNav } = await import("@/components/docs/DocsNav");
const { DocsLanguageSelect, swapDocsLang } = await import("@/components/docs/DocsLanguageSelect");
const { CopyButton } = await import("@/components/docs/CopyButton");

beforeEach(() => {
  nav.pathname = "/docs/en/10-hooks";
  nav.push.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

const SECTIONS: NavSection[] = [
  {
    id: "essentials",
    title: "Lo esencial",
    items: [
      { slug: "01-getting-started", title: "Primeros pasos", translated: true },
      { slug: "05-configuration", title: "Configuración", translated: true },
    ],
  },
  {
    id: "core",
    title: "Funciones principales",
    items: [
      { slug: "10-hooks", title: "Hooks", translated: true },
      { slug: "13-memory", title: "Cross-Session Memory", translated: false },
    ],
  },
];
const LABELS = { guides: "Guías", filter: "Filtrar guías", empty: "Ninguna guía coincide.", inEnglish: "Solo en inglés por ahora" };

function renderNav(lang = "es") {
  return render(<DocsNav lang={lang} homeTitle="Guía de usuario" sections={SECTIONS} labels={LABELS} />);
}

describe("DocsNav", () => {
  it("lists the overview and each tier's guides in the page's language", () => {
    renderNav();
    const list = screen.getByRole("navigation", { name: "Guías" });
    expect(within(list).getByRole("link", { name: "Guía de usuario" })).toHaveAttribute("href", "/docs/es");
    expect(within(list).getByRole("link", { name: "Configuración" })).toHaveAttribute("href", "/docs/es/05-configuration");
    expect(within(list).getAllByRole("heading").map((h) => h.textContent)).toEqual(["Lo esencial", "Funciones principales"]);
  });

  it("marks the current page", () => {
    nav.pathname = "/docs/es/10-hooks";
    renderNav();
    expect(screen.getByRole("link", { name: "Hooks" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Primeros pasos" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Guía de usuario" })).not.toHaveAttribute("aria-current");
  });

  it("marks the overview on the docs home", () => {
    nav.pathname = "/docs/es";
    renderNav();
    expect(screen.getByRole("link", { name: "Guía de usuario" })).toHaveAttribute("aria-current", "page");
  });

  it("badges a guide that is only in English", () => {
    renderNav();
    const memory = screen.getByRole("link", { name: /Cross-Session Memory/ });
    expect(within(memory).getByText("EN")).toHaveAttribute("title", "Solo en inglés por ahora");
    expect(within(screen.getByRole("link", { name: "Hooks" })).queryByText("EN")).toBeNull();
  });

  it("filters by title or slug, ignoring case and accents", async () => {
    const user = userEvent.setup();
    renderNav();
    const filter = screen.getByTestId("docs-nav-filter");
    await user.type(filter, "CONFIGURACION");
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["Configuración"]);
    // The overview and the tiers without a match step aside while filtering.
    expect(screen.queryByRole("link", { name: "Guía de usuario" })).toBeNull();
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Lo esencial"]);

    await user.clear(filter);
    await user.type(filter, "13 memory");
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["Cross-Session MemoryEN"]);

    await user.clear(filter);
    await user.type(filter, "zzz");
    expect(screen.queryAllByRole("link")).toEqual([]);
    expect(screen.getByText("Ninguna guía coincide.")).toBeInTheDocument();

    await user.clear(filter);
    expect(screen.getAllByRole("link")).toHaveLength(5);
  });

  it("folds behind a button on narrow screens and closes when the page changes", async () => {
    const user = userEvent.setup();
    const view = renderNav();
    const toggle = screen.getByRole("button", { name: "Guías" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", "docs-nav-list");
    expect(document.getElementById("docs-nav-list")).toHaveClass("hidden");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("docs-nav-list")).toHaveClass("block");

    nav.pathname = "/docs/es/01-getting-started";
    view.rerender(<DocsNav lang="es" homeTitle="Guía de usuario" sections={SECTIONS} labels={LABELS} />);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});

describe("swapDocsLang", () => {
  it.each([
    ["/docs/en/10-hooks", "ja", "/docs/ja/10-hooks"],
    ["/docs/zh-Hans", "de", "/docs/de"],
    ["/docs/fr/", "es", "/docs/es/"],
    ["/docs", "fr", "/docs/fr"],
    ["/", "ja", "/docs/ja"],
    ["/sessions/x", "en", "/docs/en"],
  ] as const)("%s in %s → %s", (path, lang, target) => {
    expect(swapDocsLang(path, lang)).toBe(target);
  });
});

describe("DocsLanguageSelect", () => {
  it("offers every language by its own name, the page's selected", () => {
    render(<DocsLanguageSelect lang="ja" label="言語" />);
    const select = screen.getByRole("combobox", { name: "言語" });
    expect(select).toHaveValue("ja");
    expect(within(select).getAllByRole("option").map((o) => [o.getAttribute("value"), o.textContent, o.getAttribute("lang")])).toEqual(
      LANGS.map((lang) => [lang, LANG_NAMES[lang], lang]),
    );
  });

  it("opens the same guide, search and section in the language picked", () => {
    nav.pathname = "/docs/en/10-hooks";
    window.history.replaceState(null, "", "/docs/en/10-hooks?q=matcher#matchers");
    render(<DocsLanguageSelect lang="en" label="Language" />);
    fireEvent.change(screen.getByTestId("docs-language"), { target: { value: "zh-Hans" } });
    expect(nav.push).toHaveBeenCalledWith("/docs/zh-Hans/10-hooks?q=matcher#matchers");
  });
});

describe("CopyButton", () => {
  function clipboard(writeText: (text: string) => Promise<void>) {
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  }

  it("copies the code and says so for a moment", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => {});
    clipboard(writeText);
    render(<CopyButton text={"crok --version"} label="Copier le code" copiedLabel="Copié" />);
    const button = screen.getByRole("button", { name: "Copier le code" });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(writeText).toHaveBeenCalledWith("crok --version");
    expect(button).toHaveAccessibleName("Copié");
    expect(button).toHaveTextContent("Copié");
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(button).toHaveAccessibleName("Copier le code");
  });

  it("stays as it was when the clipboard refuses", async () => {
    clipboard(vi.fn(async () => Promise.reject(new Error("denied"))));
    render(<CopyButton text="x" label="Copy code" copiedLabel="Copied" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    });
    expect(screen.getByRole("button")).toHaveAccessibleName("Copy code");
  });
});

describe("DocsLangSync", () => {
  it("keeps <html lang> on the docs page's language and gives it back on leaving", async () => {
    const { DocsLangSync } = await import("@/components/docs/DocsLangSync");
    document.documentElement.lang = "en";
    const view = render(<DocsLangSync lang="ja" />);
    expect(document.documentElement.lang).toBe("ja");
    view.rerender(<DocsLangSync lang="zh-Hans" />);
    expect(document.documentElement.lang).toBe("zh-Hans");
    view.unmount();
    expect(document.documentElement.lang).toBe("en");
  });
});
