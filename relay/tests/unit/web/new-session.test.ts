import { describe, expect, it, vi } from "vitest";
import {
  dropHandedOver,
  handedOverPrompt,
  handOverPrompt,
  newSessionHref,
  queueNewSessionPrompt,
  takeQueuedPrompt,
} from "@/lib/new-session";

/**
 * New sessions from the web (lib/new-session.ts): the new-session screen's address, `/new <prompt>` waiting for that
 * screen, and the first prompt handed to the session screen so it shows at once.
 */

describe("newSessionHref", () => {
  it("encodes the computer and the folder", () => {
    expect(newSessionHref("dev_mac", "/Users/me/code/web app")).toBe("/new?device=dev_mac&path=%2FUsers%2Fme%2Fcode%2Fweb%20app");
    expect(newSessionHref("a&b", "C:\\x?y#z")).toBe("/new?device=a%26b&path=C%3A%5Cx%3Fy%23z");
  });

  it("round-trips through URLSearchParams", () => {
    const href = newSessionHref("dev_box", "/home/me/ünïcödé & co");
    const params = new URL(href, "http://localhost").searchParams;
    expect(params.get("device")).toBe("dev_box");
    expect(params.get("path")).toBe("/home/me/ünïcödé & co");
  });
});

describe("queued /new prompts", () => {
  it("hands the prompt to that folder's screen once, with a client id fixed at queue time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T10:00:00Z"));
    queueNewSessionPrompt("dev_mac", "/p", "Add a test");
    vi.useRealTimers();
    const item = takeQueuedPrompt("dev_mac", "/p");
    expect(item).toEqual({ clientId: expect.any(String), text: "Add a test", createdAt: Date.parse("2026-03-01T10:00:00Z") });
    expect(item?.clientId).toMatch(/^[0-9a-f-]{36}$/);
    expect(takeQueuedPrompt("dev_mac", "/p")).toBeUndefined();
  });

  it("keeps folders and computers apart, and a newer prompt replaces an older one", () => {
    queueNewSessionPrompt("a", "/p", "one");
    queueNewSessionPrompt("b", "/p", "two");
    queueNewSessionPrompt("a", "/q", "three");
    queueNewSessionPrompt("a", "/p", "four");
    expect(takeQueuedPrompt("a", "/q")?.text).toBe("three");
    expect(takeQueuedPrompt("b", "/p")?.text).toBe("two");
    expect(takeQueuedPrompt("a", "/p")?.text).toBe("four");
    expect(takeQueuedPrompt("a", "/p")).toBeUndefined();
  });
});

describe("handed-over first prompts", () => {
  it("can be read any number of times until dropped", () => {
    const item = { clientId: "c1", text: "hello", createdAt: 1 };
    expect(handedOverPrompt("s1")).toBeUndefined();
    handOverPrompt("s1", item);
    expect(handedOverPrompt("s1")).toBe(item);
    expect(handedOverPrompt("s1")).toBe(item);
    expect(handedOverPrompt("s2")).toBeUndefined();
    dropHandedOver("s1");
    expect(handedOverPrompt("s1")).toBeUndefined();
    expect(() => dropHandedOver("never")).not.toThrow();
  });
});
