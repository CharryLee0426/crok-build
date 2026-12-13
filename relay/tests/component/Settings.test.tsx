import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The browser's own settings (components/Settings.tsx): what is read back from localStorage on load, what each setter
 * writes (and clears), the color mode on <html data-theme>, the session photo (IndexedDB stood in for by a mock of
 * lib/photo), the preview's non-persisting mode, and the dark/light resolution that follows the system scheme.
 */

const photo = vi.hoisted(() => ({
  loadPhoto: vi.fn<() => Promise<Blob | null>>(async () => null),
  savePhoto: vi.fn<(file: Blob) => Promise<Blob | null>>(async () => null),
}));
vi.mock("@/lib/photo", () => photo);

const { SettingsProvider, applyColorMode, useResolvedDark, useSettings } = await import("@/components/Settings");
const { STORAGE } = await import("@/lib/settings");
const { THEME_NONE, THEME_PHOTO, THEMES } = await import("@/lib/themes");

let urls = 0;
const created: string[] = [];
const revoked: string[] = [];

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  photo.loadPhoto.mockReset().mockResolvedValue(null);
  photo.savePhoto.mockReset().mockResolvedValue(null);
  created.length = 0;
  revoked.length = 0;
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:test/${++urls}`;
    created.push(url);
    return url;
  });
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function settings(props: { persist?: boolean; initial?: Parameters<typeof SettingsProvider>[0]["initial"] } = {}) {
  return renderHook(() => useSettings(), {
    wrapper: ({ children }: { children: ReactNode }) => <SettingsProvider {...props}>{children}</SettingsProvider>,
  });
}

const otherTheme = THEMES.find((t) => t.id !== THEME_NONE && t.id !== THEME_PHOTO)!.id;

describe("SettingsProvider", () => {
  it("throws outside the provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useSettings())).toThrow("useSettings outside SettingsProvider");
  });

  it("starts from defaults with nothing stored", async () => {
    const { result } = settings();
    await waitFor(() => expect(photo.loadPhoto).toHaveBeenCalled());
    expect(result.current).toMatchObject({
      selectedComputer: null,
      sessionTheme: THEME_NONE,
      blur: false,
      colorMode: "system",
      photoUrl: null,
    });
  });

  it("reads what this browser stored", async () => {
    localStorage.setItem(STORAGE.selectedComputer, "dev_mac");
    localStorage.setItem(STORAGE.sessionTheme, otherTheme);
    localStorage.setItem(STORAGE.sessionThemeBlur, "true");
    localStorage.setItem(STORAGE.colorMode, "dark");
    const { result } = settings();
    await waitFor(() => expect(result.current.selectedComputer).toBe("dev_mac"));
    expect(result.current.sessionTheme).toBe(otherTheme);
    expect(result.current.blur).toBe(true);
    expect(result.current.colorMode).toBe("dark");
  });

  it("ignores a stored theme or color mode it does not know", async () => {
    localStorage.setItem(STORAGE.sessionTheme, "no-such-theme");
    localStorage.setItem(STORAGE.colorMode, "sepia");
    localStorage.setItem(STORAGE.sessionThemeBlur, "yes");
    const { result } = settings({ initial: { sessionTheme: otherTheme } });
    await waitFor(() => expect(photo.loadPhoto).toHaveBeenCalled());
    expect(result.current.sessionTheme).toBe(otherTheme);
    expect(result.current.colorMode).toBe("system");
    expect(result.current.blur).toBe(false);
  });

  it("writes each change, clearing the key for a default", () => {
    const { result } = settings();
    act(() => result.current.setSelectedComputer("dev_box"));
    expect(localStorage.getItem(STORAGE.selectedComputer)).toBe("dev_box");

    act(() => result.current.setSessionTheme(otherTheme));
    expect(localStorage.getItem(STORAGE.sessionTheme)).toBe(otherTheme);
    act(() => result.current.setSessionTheme(THEME_NONE));
    expect(localStorage.getItem(STORAGE.sessionTheme)).toBeNull();

    act(() => result.current.setBlur(true));
    expect(localStorage.getItem(STORAGE.sessionThemeBlur)).toBe("true");
    act(() => result.current.setBlur(false));
    expect(localStorage.getItem(STORAGE.sessionThemeBlur)).toBeNull();
  });

  it("applies the color mode to <html> and remembers it", () => {
    const { result } = settings();
    act(() => result.current.setColorMode("light"));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem(STORAGE.colorMode)).toBe("light");
    act(() => result.current.setColorMode("system"));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem(STORAGE.colorMode)).toBeNull();
    expect(result.current.colorMode).toBe("system");
  });

  it("neither reads nor writes storage in the preview", async () => {
    localStorage.setItem(STORAGE.colorMode, "dark");
    const { result } = settings({ persist: false, initial: { colorMode: "light", blur: true, photoUrl: "data:x" } });
    expect(result.current.colorMode).toBe("light");
    expect(result.current.blur).toBe(true);
    expect(result.current.photoUrl).toBe("data:x");
    act(() => result.current.setSelectedComputer("dev_x"));
    act(() => result.current.setColorMode("dark"));
    expect(localStorage.getItem(STORAGE.selectedComputer)).toBeNull();
    expect(localStorage.getItem(STORAGE.colorMode)).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(photo.loadPhoto).not.toHaveBeenCalled();
  });

  it("shows the stored photo and frees its URL on unmount", async () => {
    photo.loadPhoto.mockResolvedValue(new Blob(["jpeg"], { type: "image/jpeg" }));
    const { result, unmount } = settings();
    await waitFor(() => expect(result.current.photoUrl).toMatch(/^blob:test\//));
    const url = result.current.photoUrl;
    unmount();
    expect(revoked).toContain(url);
  });

  it("makes a chosen photo the theme, replacing the previous one's URL", async () => {
    photo.loadPhoto.mockResolvedValue(new Blob(["old"]));
    const { result } = settings();
    await waitFor(() => expect(result.current.photoUrl).not.toBeNull());
    const first = result.current.photoUrl;

    photo.savePhoto.mockResolvedValue(new Blob(["new"], { type: "image/jpeg" }));
    let ok = false;
    await act(async () => {
      ok = await result.current.choosePhoto(new Blob(["picked"]));
    });
    expect(ok).toBe(true);
    expect(result.current.sessionTheme).toBe(THEME_PHOTO);
    expect(localStorage.getItem(STORAGE.sessionTheme)).toBe(THEME_PHOTO);
    expect(result.current.photoUrl).not.toBe(first);
    expect(revoked).toContain(first);
  });

  it("keeps the theme when the picked file is not a usable image", async () => {
    const { result } = settings();
    let ok = true;
    await act(async () => {
      ok = await result.current.choosePhoto(new Blob(["not an image"]));
    });
    expect(ok).toBe(false);
    expect(result.current.sessionTheme).toBe(THEME_NONE);
    expect(result.current.photoUrl).toBeNull();
  });
});

describe("applyColorMode", () => {
  it("sets or clears data-theme", () => {
    applyColorMode("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    applyColorMode("system");
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });
});

describe("useResolvedDark", () => {
  function fakeScheme(initiallyDark: boolean) {
    const listeners = new Set<() => void>();
    const query = {
      matches: initiallyDark,
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    };
    vi.spyOn(window, "matchMedia").mockReturnValue(query as unknown as MediaQueryList);
    return {
      set(dark: boolean) {
        query.matches = dark;
        for (const fn of listeners) fn();
      },
      listeners,
    };
  }

  it("follows the system scheme", () => {
    const scheme = fakeScheme(false);
    const { result, unmount } = renderHook(() => useResolvedDark());
    expect(result.current).toBe(false);
    act(() => scheme.set(true));
    expect(result.current).toBe(true);
    unmount();
    expect(scheme.listeners.size).toBe(0);
  });

  it("follows a forced data-theme over the system", async () => {
    fakeScheme(true);
    const { result } = renderHook(() => useResolvedDark());
    expect(result.current).toBe(true);
    act(() => {
      document.documentElement.dataset.theme = "light";
    });
    await waitFor(() => expect(result.current).toBe(false));
    act(() => {
      delete document.documentElement.dataset.theme;
    });
    await waitFor(() => expect(result.current).toBe(true));
  });
});
