// The welcome page's greeting: its words for the time of day, and its size for the room the conversation
// has — macOS WelcomeGreeting and WelcomeMetrics, so the two apps scale it the same way.
import { t } from "./l10n";

/** The greeting's font size in pixels, from a narrow column beside the side panel to full screen. */
export const GREETING_RANGE = { min: 34, max: 72 } as const;
/** As on macOS (minimumScaleFactor 0.5): a greeting too wide for its column shrinks, but not below half. */
export const GREETING_MIN_SCALE = 0.5;

/** "Good morning", "Good afternoon", "Good evening" or "Good night", by this computer's clock. */
export function greeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return t("good_morning", "Good morning");
  if (hour >= 12 && hour < 17) return t("good_afternoon", "Good afternoon");
  if (hour >= 17 && hour < 22) return t("good_evening", "Good evening");
  return t("good_night", "Good night");
}

/** The greeting's size for a welcome page of this many pixels; the greeting sets the scale of the page. */
export function greetingSize(width: number, height: number): number {
  const wanted = Math.min(width * 0.105, height * 0.13);
  const size = Number.isFinite(wanted) ? wanted : GREETING_RANGE.min;
  return Math.round(Math.min(GREETING_RANGE.max, Math.max(GREETING_RANGE.min, size)));
}

/** How much to shrink a greeting `natural` pixels wide so it fits on one line `available` pixels wide. */
export function greetingFit(natural: number, available: number): number {
  if (!(natural > 0) || !(available > 0) || natural <= available) return 1;
  return Math.max(GREETING_MIN_SCALE, available / natural);
}
