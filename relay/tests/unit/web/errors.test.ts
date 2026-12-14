import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { relayError } from "@/lib/errors";

/**
 * How the web reads a failed relay call (lib/errors.ts): the relay's `ConvexError<{ code, message }>`, a bare
 * ConvexError, an argument-validation failure (a malformed id in the URL reads as "not found"), and anything else.
 */

describe("relayError", () => {
  it("reads the code and message of a relay error", () => {
    expect(relayError(new ConvexError({ code: "OFFLINE", message: "MacBook Pro is offline" }))).toEqual({
      code: "OFFLINE",
      message: "MacBook Pro is offline",
    });
  });

  it("has no code when the data's code is not a string, and falls back to the error's message", () => {
    const error = new ConvexError({ code: 42, detail: "x" });
    const read = relayError(error);
    expect(read.code).toBeNull();
    expect(read.message).toBe(String(error.message));
  });

  it("reads a ConvexError carrying just a string", () => {
    expect(relayError(new ConvexError("Plain words"))).toEqual({ code: null, message: "Plain words" });
  });

  it.each([
    "ArgumentValidationError: Value does not match validator.",
    "Value does not match validator. Path: .id",
    'Invalid argument `id` for `sessions:get`: "abc" is not a valid ID',
  ])("reads a validation failure as NOT_FOUND: %s", (message) => {
    expect(relayError(new Error(message))).toEqual({ code: "NOT_FOUND", message });
  });

  it("passes other errors through without a code", () => {
    expect(relayError(new Error("Network down"))).toEqual({ code: null, message: "Network down" });
    expect(relayError(new TypeError("Failed to fetch"))).toEqual({ code: null, message: "Failed to fetch" });
  });

  it("stringifies anything that is not an Error", () => {
    expect(relayError("boom")).toEqual({ code: null, message: "boom" });
    expect(relayError(undefined)).toEqual({ code: null, message: "undefined" });
    expect(relayError({ code: "FORBIDDEN" })).toEqual({ code: null, message: "[object Object]" });
  });
});
