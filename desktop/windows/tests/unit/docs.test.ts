// `/docs` opens the online guides at crok.chenli.dev in the interface language (the terminal's `/docs web`).
import { describe, expect, it } from "vitest";
import { ONLINE_DOCS, onlineDocsURL } from "@shared/docs";

describe("online docs", () => {
  it("opens the docs home in the interface language", () => {
    expect(ONLINE_DOCS).toBe("https://crok.chenli.dev/docs");
    expect(onlineDocsURL("en")).toBe("https://crok.chenli.dev/docs/en");
    expect(onlineDocsURL("zh-Hans")).toBe("https://crok.chenli.dev/docs/zh-Hans");
    for (const arg of ["web", "Online", " guides ", "list"]) expect(onlineDocsURL("ja", arg)).toBe("https://crok.chenli.dev/docs/ja");
  });

  it("searches the docs for a topic", () => {
    expect(onlineDocsURL("de", "Plan Mode")).toBe("https://crok.chenli.dev/docs/de?q=Plan%20Mode");
    expect(onlineDocsURL("fr", "hooks & matchers")).toBe("https://crok.chenli.dev/docs/fr?q=hooks%20%26%20matchers");
  });
});
