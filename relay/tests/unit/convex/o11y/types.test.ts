/** convex/lib/o11y/types.ts: the languages and ranges the o11y pages take. */
import { expect, test } from "vitest";
import { LANGS, RANGE_MS } from "../../../../convex/lib/o11y/types";

test("six languages, English first", () => {
  expect(LANGS).toEqual(["en", "zh", "ja", "es", "fr", "de"]);
});

test("ranges in milliseconds", () => {
  expect(RANGE_MS).toEqual({
    "1h": 3_600_000,
    "6h": 21_600_000,
    "24h": 86_400_000,
    "7d": 604_800_000,
    "14d": 1_209_600_000,
  });
});
