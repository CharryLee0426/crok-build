// The `/trace` export helpers shared by the main process and the renderer (macOS TraceExport).
import { describe, expect, it } from "vitest";
import { TRACE_EXPORT_TIMEOUT_MS, safeTraceName, traceErrorSummary, traceFileURL, traceViewArguments } from "@shared/trace";

describe("trace export arguments", () => {
  it("runs crok trace view on the session folder into an HTML file", () => {
    expect(traceViewArguments("/home/.crok/sessions/%2Fw/abc", "/tmp/t.html"))
      .toEqual(["trace", "view", "/home/.crok/sessions/%2Fw/abc", "--format", "html", "-o", "/tmp/t.html"]);
  });

  it("gives a long session's export the macOS three-minute allowance", () => {
    expect(TRACE_EXPORT_TIMEOUT_MS).toBe(180_000);
  });
});

describe("trace file names", () => {
  it("keeps letters, digits, dashes and underscores and replaces everything else", () => {
    expect(safeTraceName("../../evil id")).toBe("______evil_id");
    expect(safeTraceName("64382932-0bf2_4a25")).toBe("64382932-0bf2_4a25");
    expect(safeTraceName("")).toBe("trace");
    expect(safeTraceName("会话 1")).toBe("会话_1");
  });

  it("caps the name at 120 characters", () => {
    expect(safeTraceName("a".repeat(200))).toHaveLength(120);
  });
});

describe("trace error summary", () => {
  it("keeps the last meaningful lines of stderr", () => {
    expect(traceErrorSummary(1, "\nError: bad input\n  caused by: parse\nTrace saved to /x\n")).toBe("Error: bad input\ncaused by: parse");
    expect(traceErrorSummary(3, "")).toBe("crok trace view exited with status 3.");
    expect(traceErrorSummary(null, "\r\n")).toBe("crok trace view exited with status unknown.");
  });

  it("keeps at most six lines", () => {
    const stderr = ["one", "two", "three", "four", "five", "six", "seven"].join("\r\n");
    expect(traceErrorSummary(1, stderr)).toBe(["two", "three", "four", "five", "six", "seven"].join("\n"));
  });
});

describe("trace file URLs", () => {
  it("makes a file URL for Windows and POSIX paths", () => {
    expect(traceFileURL("C:\\Users\\me\\Crok\\trace 1.html")).toBe("file:///C:/Users/me/Crok/trace%201.html");
    expect(traceFileURL("/tmp/trace 1.html")).toBe("file:///tmp/trace%201.html");
  });
});
