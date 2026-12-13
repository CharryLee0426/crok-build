/**
 * convex/lib/auth.ts, the parts that need no database: the error every client branches on, and how a command's
 * sender is named. Resolving callers (people, devices, revoked devices) is covered against the backend in
 * tests/convex/auth.test.ts.
 */
import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import type { Viewer } from "../../../convex/lib/auth";
import { fail, viewerLabel } from "../../../convex/lib/auth";

describe("fail", () => {
  test("throws a ConvexError carrying the code and the message", () => {
    let thrown: unknown;
    try {
      fail("NOT_FOUND", "No such session.");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ConvexError);
    expect((thrown as ConvexError<{ code: string; message: string }>).data).toEqual({
      code: "NOT_FOUND",
      message: "No such session.",
    });
  });
});

describe("viewerLabel", () => {
  const user = { _id: "u1", tokenIdentifier: "x|y", createdAt: 0, _creationTime: 0 } as unknown as Viewer["user"];

  test("a device is named by its name", () => {
    const device = { name: "Ada's iPhone" } as Viewer["device"];
    expect(viewerLabel({ user, device })).toBe("Ada's iPhone");
  });

  test("a person on the web is 'Web'", () => {
    expect(viewerLabel({ user })).toBe("Web");
  });
});
