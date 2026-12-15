// The welcome greeting's words and size — macOS WelcomeViewTests (testTheGreetingFollowsTheClock,
// testSizesFollowTheRoomAndStayInRange) for the same rules in shared/welcome.ts.
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "@shared/l10n";
import { greeting, greetingFit, greetingSize, GREETING_MIN_SCALE, GREETING_RANGE } from "@shared/welcome";

function at(hour: number, minute = 0): Date {
  return new Date(2026, 9, 8, hour, minute);
}

describe("the welcome greeting", () => {
  afterEach(() => setLanguage("auto"));

  it("follows the clock", () => {
    setLanguage("en");
    const expected: [number, number, string][] = [
      [5, 0, "Good morning"], [11, 59, "Good morning"],
      [12, 0, "Good afternoon"], [16, 59, "Good afternoon"],
      [17, 0, "Good evening"], [21, 59, "Good evening"],
      [22, 0, "Good night"], [0, 0, "Good night"], [4, 59, "Good night"],
    ];
    for (const [hour, minute, words] of expected) expect(greeting(at(hour, minute)), `at ${hour}:${minute}`).toBe(words);
  });

  it("is in the interface language", () => {
    setLanguage("zh-Hans");
    expect(greeting(at(23))).toBe("晚安");
  });

  it("is sized by the room and stays in range", () => {
    const narrow = greetingSize(300, 480);
    const wide = greetingSize(1_400, 900);
    const huge = greetingSize(3_000, 2_000);
    expect(narrow, "a narrow column keeps a legible greeting").toBe(GREETING_RANGE.min);
    expect(huge, "full screen does not blow it up").toBe(GREETING_RANGE.max);
    expect(narrow).toBeLessThan(wide);
    // A short window keeps it small, as on macOS.
    expect(greetingSize(1_000, 300)).toBeLessThanOrEqual(300 * 0.13 + 1);
    // Whole pixels, like the macOS metrics.
    expect(Number.isInteger(greetingSize(777, 555))).toBe(true);
    // Degenerate sizes while the window is first laid out.
    expect(greetingSize(0, 0)).toBe(GREETING_RANGE.min);
    expect(greetingSize(Number.NaN, Number.NaN)).toBe(GREETING_RANGE.min);
  });

  it("shrinks to fit one line, but not below half", () => {
    expect(greetingFit(300, 400)).toBe(1);
    expect(greetingFit(400, 400)).toBe(1);
    expect(greetingFit(500, 400)).toBeCloseTo(0.8);
    expect(greetingFit(2_000, 400)).toBe(GREETING_MIN_SCALE);
    // Nothing measured yet: leave it be.
    expect(greetingFit(0, 400)).toBe(1);
    expect(greetingFit(500, 0)).toBe(1);
  });
});
