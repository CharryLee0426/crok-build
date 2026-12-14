import { describe, expect, it } from "vitest";
import {
  daysApart,
  folderName,
  formatClock,
  formatCost,
  formatCount,
  formatCountdown,
  formatDateTime,
  formatDayHeader,
  formatListTime,
  formatPercent,
  formatRelative,
  projectHue,
  projectInitials,
  tildePath,
} from "@/lib/format";

/**
 * Dates, counts and paths as the web shows them (lib/format.ts): the list's Telegram-style time column, day headers,
 * relative times, token counts and costs, countdowns, and the folder names and avatars of projects. Times are built in
 * local time so the expectations hold in any time zone; whitespace inside formatted times is normalized because ICU
 * puts a narrow no-break space before AM/PM.
 */

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const plain = (text: string) => text.replace(/\s/g, " ");
const NOW = at(2026, 6, 17, 15, 30); // a Wednesday
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("daysApart", () => {
  it("counts calendar days in local time", () => {
    expect(daysApart(at(2026, 6, 17, 0, 1), at(2026, 6, 17, 23, 59))).toBe(0);
    expect(daysApart(at(2026, 6, 16, 23, 59), at(2026, 6, 17, 0, 1))).toBe(1);
    expect(daysApart(at(2026, 6, 17), at(2026, 6, 10))).toBe(-7);
    expect(daysApart(at(2025, 12, 31), at(2026, 1, 1))).toBe(1);
  });
});

describe("formatClock", () => {
  it("is the hour and minutes in the language's style", () => {
    expect(plain(formatClock(at(2026, 6, 17, 9, 5), "en"))).toBe("9:05 AM");
    expect(formatClock(at(2026, 6, 17, 21, 5), "de")).toBe("21:05");
  });
});

describe("formatListTime", () => {
  it("shows a clock time today", () => {
    expect(plain(formatListTime(NOW - 2 * HOUR, "en", NOW))).toBe("1:30 PM");
  });

  it("shows the clock time for a moment in the future, too", () => {
    expect(plain(formatListTime(NOW + 26 * HOUR, "en", NOW))).toBe("5:30 PM");
  });

  it("shows a weekday within the week", () => {
    expect(formatListTime(NOW - DAY, "en", NOW)).toBe("Tue");
    expect(formatListTime(at(2026, 6, 11), "en", NOW)).toBe("Thu");
  });

  it("shows a date before that, with the year only for another year", () => {
    expect(formatListTime(at(2026, 6, 10), "en", NOW)).toBe("Jun 10");
    expect(formatListTime(at(2025, 12, 24), "en", NOW)).toBe("12/24/25");
    expect(formatListTime(at(2026, 6, 10), "de", NOW)).toBe("10. Juni");
  });
});

describe("formatRelative", () => {
  it.each([
    [0, "now"],
    [-30_000, "now"],
    [-5 * MIN, "5 minutes ago"],
    [10 * MIN, "in 10 minutes"],
    [-3 * HOUR, "3 hours ago"],
    [-DAY, "yesterday"],
    [2 * DAY, "in 2 days"],
    [-14 * DAY, "2 weeks ago"],
    [-90 * DAY, "3 months ago"],
    [-400 * DAY, "last year"],
    [-800 * DAY, "2 years ago"],
  ])("%d ms → %j", (offset, text) => {
    expect(formatRelative(NOW + offset, "en", NOW)).toBe(text);
  });

  it("is localized", () => {
    expect(formatRelative(NOW - DAY, "de", NOW)).toBe("gestern");
    expect(formatRelative(NOW - DAY, "fr", NOW)).toBe("hier");
  });
});

describe("formatDayHeader", () => {
  const words = { today: "Today", yesterday: "Yesterday" };

  it("uses the dictionary's words for today and yesterday", () => {
    expect(formatDayHeader(NOW - HOUR, "en", NOW, words)).toBe("Today");
    expect(formatDayHeader(NOW - DAY, "en", NOW, words)).toBe("Yesterday");
  });

  it("writes out older days, with the year only for another year", () => {
    expect(formatDayHeader(at(2026, 6, 12), "en", NOW, words)).toBe("Friday, June 12");
    expect(formatDayHeader(at(2025, 3, 2), "en", NOW, words)).toBe("March 2, 2025");
  });
});

describe("formatDateTime", () => {
  it("is a medium date and a short time", () => {
    expect(plain(formatDateTime(at(2026, 6, 17, 9, 5), "en"))).toBe("Jun 17, 2026, 9:05 AM");
  });
});

describe("formatCount", () => {
  it.each([
    [0, "0"],
    [9_999, "9,999"],
    [10_000, "10K"],
    [12_345, "12.3K"],
    [1_284_311, "1.3M"],
  ])("%d → %j", (n, text) => {
    expect(formatCount(n, "en")).toBe(text);
  });

  it("uses the language's grouping", () => {
    expect(formatCount(9_999, "de")).toBe("9.999");
  });
});

describe("formatCost", () => {
  it.each([
    [0, "$0.00"],
    [0.4123, "$0.41"],
    [0.0123, "$0.0123"],
    [0.05, "$0.05"],
    [12.5, "$12.50"],
    [-0.01, "-$0.01"],
  ])("%d → %j", (usd, text) => {
    expect(formatCost(usd, "en")).toBe(text);
  });
});

describe("formatPercent", () => {
  it("rounds to whole percent", () => {
    expect(formatPercent(0.356, "en")).toBe("36%");
    expect(formatPercent(1, "en")).toBe("100%");
    expect(plain(formatPercent(0.5, "fr"))).toBe("50 %");
  });
});

describe("formatCountdown", () => {
  it.each([
    [0, "0:00"],
    [-5_000, "0:00"],
    [1, "0:01"],
    [59_000, "0:59"],
    [60_000, "1:00"],
    [531_000, "8:51"],
    [3_600_000, "60:00"],
  ])("%d ms → %j", (ms, text) => {
    expect(formatCountdown(ms)).toBe(text);
  });
});

describe("folderName", () => {
  it.each([
    ["/Users/me/code/crok-build", "crok-build"],
    ["/Users/me/code/crok-build/", "crok-build"],
    ["C:\\Users\\me\\proj\\", "proj"],
    ["relay", "relay"],
    ["/", "/"],
    ["", "~"],
  ])("%j → %j", (cwd, name) => {
    expect(folderName(cwd)).toBe(name);
  });
});

describe("tildePath", () => {
  it.each([
    ["/Users/me/code/app", "~/code/app"],
    ["/home/me", "~"],
    ["/home/me/", "~/"],
    ["/opt/work", "/opt/work"],
    ["/Users", "/Users"],
    ["/var/home/me/x", "/var/home/me/x"],
  ])("%j → %j", (cwd, path) => {
    expect(tildePath(cwd)).toBe(path);
  });
});

describe("projectInitials", () => {
  it.each([
    ["/Users/me/code/crok-build", "x", "CB"],
    ["/Users/me/relay", "x", "R"],
    ["/a/b/my_great app", "x", "MG"],
    ["/srv/---", "x", "·"],
    ["/srv/日本 語", "x", "日語"],
  ])("%j → %j", (cwd, fallback, initials) => {
    expect(projectInitials(cwd, fallback)).toBe(initials);
  });
});

describe("projectHue", () => {
  const HUES = [140, 200, 28, 265, 340, 175, 48, 300, 112, 225];

  it("is one of the palette's hues, stable per key", () => {
    for (const key of ["", "a", "/Users/me/code/crok-build", "日本"]) {
      expect(HUES).toContain(projectHue(key));
      expect(projectHue(key)).toBe(projectHue(key));
    }
    expect(projectHue("")).toBe(140);
  });

  it("spreads keys over the palette", () => {
    const hues = new Set(Array.from({ length: 100 }, (_, i) => projectHue(`/project/${i}`)));
    expect(hues.size).toBeGreaterThan(5);
  });
});
