// Ports SessionFeatureTests (/doctor) and DoctorSheet's desktop checks from the macOS app.
import { describe, it, expect } from "vitest";
import {
  DOCTOR_FIXES, DOCTOR_USAGE, fixCommand, humanize, microphoneCheck, notificationsCheck, parseDoctorReport, parseDoctorRequest,
  reportSummary, resolveFix, runtimeCheck, signInCheck,
} from "@shared/doctor";

// The report `crok doctor --json` printed on a Mac without a microphone (SessionFeatureTests.doctorSample).
const doctorSample = String.raw`{
  "schemaVersion": "1",
  "facts": {
    "terminal": { "name": "unknown", "xtversion": { "status": "unavailable", "value": null } },
    "multiplexer": { "kind": "undetected", "byobu": null },
    "ssh": false,
    "color": { "level": { "status": "unavailable", "value": null }, "availableThemes": [], "totalThemes": 5 },
    "keyboard": null,
    "newline": { "kind": "no_kitty_keyboard_protocol" },
    "clipboard": {
      "nativeRoute": true, "nativeTool": "pbcopy", "nativePreflight": "local_available", "tmuxRoute": false,
      "osc52Route": false, "osc52Capability": "unknown", "wrapSink": false, "displayServer": "quartz",
      "containerNoDisplay": false, "dataControl": "not_applicable", "delivery": "confirmed", "fix": null
    },
    "voice": { "status": "missing", "error": "mic device lookup did not start within 5s" }
  },
  "findings": [
    {
      "id": "terminal.newline-fallback", "disposition": "recommendation",
      "message": "Shift+Enter can't insert a newline because the keyboard protocol is unavailable",
      "remediation": null, "automaticRemediation": null,
      "note": "Use Alt+Enter to insert a newline. If your terminal supports the Kitty keyboard protocol, enable it and restart Crok."
    },
    {
      "id": "voice.no-input-device", "disposition": "issue",
      "message": "Voice dictation is unavailable: mic device lookup did not start within 5s",
      "remediation": null, "automaticRemediation": null,
      "note": "Connect or select a microphone in your system sound settings."
    }
  ],
  "probeNotes": [
    { "probe": "runtime.fullscreen-active", "status": "unavailable", "message": null },
    { "probe": "runtime.kitty-flags-pushed", "status": "unavailable", "message": null },
    { "probe": "runtime.xtversion", "status": "unavailable", "message": null },
    { "probe": "terminal.color", "status": "unavailable", "message": null }
  ],
  "counts": { "issues": 1, "recommendations": 1, "probeNotes": 4 }
}`;

const remediationSample = String.raw`{"schemaVersion":"1","facts":{"terminal":{"name":"iterm2","xtversion":{"status":"available","value":"iTerm2 3.5"}},
 "multiplexer":{"kind":"tmux","byobu":null},"ssh":true,"color":{"level":{"status":"available","value":"truecolor"},"availableThemes":["Crok Night"],"totalThemes":5},
 "keyboard":{"cmd":"delivered","opt":"meta","os":"macos"},"newline":{"kind":"vte","version":"7600"},"clipboard":{"nativeRoute":false,"nativeTool":"","nativePreflight":"not_applicable",
 "tmuxRoute":true,"osc52Route":true,"osc52Capability":"supported","wrapSink":false,"displayServer":"none","containerNoDisplay":false,"dataControl":"not_applicable","delivery":"unverified","fix":"set -g set-clipboard on"}},
 "findings":[{"id":"clipboard.delivery-unverified","disposition":"issue","message":"Copy may not reach your computer","remediation":{"fix":"set -g set-clipboard on","configPath":"~/.tmux.conf"},
  "automaticRemediation":{"fixId":"terminal.tmux-clipboard","command":"grok doctor fix terminal.tmux-clipboard"},"note":null}],
 "probeNotes":[],"counts":{"issues":1,"recommendations":0,"probeNotes":0},"futureField":{"ignored":true}}`;

const unreadable = "crok doctor returned a report this version of Crok Desktop cannot read.";

describe("/doctor requests", () => {
  it("parses the report, the fix list and a named fix", () => {
    expect(parseDoctorRequest("")).toEqual({ kind: "report" });
    expect(parseDoctorRequest("   ")).toEqual({ kind: "report" });
    expect(parseDoctorRequest("fix")).toEqual({ kind: "fixes" });
    expect(parseDoctorRequest("fix tmux-clipboard")).toEqual({ kind: "fix", fix: resolveFix("tmux-clipboard") });
    expect(parseDoctorRequest("fix terminal.ssh-wrap")).toEqual({ kind: "fix", fix: resolveFix("ssh-wrap") });
    expect(parseDoctorRequest("  fix   tmux-truecolor ")).toEqual({ kind: "fix", fix: resolveFix("terminal.tmux-truecolor") });
  });

  it("answers anything else with the macOS messages", () => {
    expect(parseDoctorRequest("fix nope")).toBe(
      "`nope` is not an available Doctor fix. Run `crok doctor fix` to list available fixes.\n"
      + "Usage: /doctor [fix [ssh-wrap|tmux-clipboard|dcs-passthrough|tmux-extended-keys]]",
    );
    expect(parseDoctorRequest("status")).toBe(DOCTOR_USAGE);
    expect(parseDoctorRequest("fix a b"), "extra words are not ignored").toBe(DOCTOR_USAGE);
    expect(parseDoctorRequest("status fix")).toBe(DOCTOR_USAGE);
    expect(parseDoctorRequest("FIX ssh-wrap"), "the subcommand is case-sensitive").toBe(DOCTOR_USAGE);
  });

  it("resolves fixes by handle or full id and runs them through the CLI", () => {
    expect(DOCTOR_FIXES.map((f) => f.handle)).toEqual(["ssh-wrap", "tmux-clipboard", "dcs-passthrough", "tmux-extended-keys", "tmux-truecolor"]);
    expect(resolveFix("terminal.tmux-extended-keys")?.label).toBe("Enable tmux extended keys");
    expect(resolveFix("tmux.clipboard")).toBeNull();
    expect(resolveFix("")).toBeNull();
    expect(fixCommand(resolveFix("dcs-passthrough")!)).toBe("crok doctor fix dcs-passthrough");
  });
});

describe("crok doctor --json", () => {
  it("decodes the captured report", () => {
    const report = parseDoctorReport(doctorSample);
    expect(report.findings.map((f) => f.id)).toEqual(["terminal.newline-fallback", "voice.no-input-device"]);
    expect(report.findings.map((f) => f.area)).toEqual(["terminal", "voice"]);
    expect(report.findings.map((f) => f.isIssue)).toEqual([false, true]);
    expect(report.findings[0]!.automaticFix).toBeNull();
    expect(report.findings[0]!.note).toContain("Alt+Enter");
    expect(report.issueCount).toBe(1);
    expect(report.recommendationCount).toBe(1);
    expect(report.factGroups.map((g) => g.title)).toEqual(["Terminal", "Clipboard", "Voice"]);
    const terminal = report.factGroups[0]!.rows;
    expect(terminal).toEqual([
      ["Terminal", "Unknown"], ["XTVERSION", "Unavailable"], ["Multiplexer", "Undetected"], ["SSH", "No"], ["Color", "Unavailable"],
      ["Themes", "None of 5 available"], ["Shift+Enter", "No kitty keyboard protocol"],
    ]);
    expect(report.factGroups[1]!.rows).toEqual([
      ["Delivery", "Confirmed"], ["Native copy", "Yes · pbcopy"], ["Native check", "Local available"], ["OSC 52", "No"],
      ["OSC 52 support", "Unknown"], ["tmux buffer", "No"], ["Display server", "Quartz"],
    ]);
    expect(report.factGroups[2]!.rows).toEqual([["Input device", "Missing"], ["Error", "mic device lookup did not start within 5s"]]);
  });

  it("carries remediations and automatic fixes", () => {
    const report = parseDoctorReport(remediationSample);
    const finding = report.findings[0]!;
    expect(finding.configPath).toBe("~/.tmux.conf");
    expect(finding.fix).toBe("set -g set-clipboard on");
    expect(finding.automaticFix?.handle).toBe("tmux-clipboard");
    expect(finding.note, "a null note is no note").toBeUndefined();
    const terminal = report.factGroups[0]!.rows;
    expect(terminal).toContainEqual(["XTVERSION", "iTerm2 3.5"]);
    expect(terminal).toContainEqual(["Multiplexer", "Tmux"]);
    expect(terminal).toContainEqual(["SSH", "Yes"]);
    expect(terminal).toContainEqual(["Color", "Truecolor"]);
    expect(terminal).toContainEqual(["Themes", "1 of 5: Crok Night"]);
    expect(terminal).toContainEqual(["Cmd / Opt", "Delivered / Meta"]);
    expect(terminal).toContainEqual(["Shift+Enter", "Vte"]);
    const clipboard = report.factGroups[1]!.rows;
    expect(clipboard).toContainEqual(["Native copy", "No"]);
    expect(clipboard).toContainEqual(["Fix", "set -g set-clipboard on"]);
    expect(reportSummary(report)).toBe("1 issue · 0 recommendations");
  });

  it("refuses output it cannot read", () => {
    for (const text of ["not json", "", "[]", "null", "42", `"report"`]) expect(() => parseDoctorReport(text), text).toThrow(unreadable);
  });

  it("decodes a sparse or newer report", () => {
    const empty = parseDoctorReport("{}");
    expect(empty).toEqual({ findings: [], issueCount: 0, recommendationCount: 0, factGroups: [] });
    expect(reportSummary(empty)).toBe("No issues found");
    expect(reportSummary(null)).toBe("");

    const noCounts = parseDoctorReport(JSON.stringify({
      findings: [{ id: "a.b", disposition: "issue" }, { id: "c" }, { disposition: "issue" }, null, "x", { id: "d.e", disposition: "issue" }],
    }));
    expect(noCounts.findings.map((f) => f.id), "entries without an id are skipped").toEqual(["a.b", "c", "d.e"]);
    expect(noCounts.findings[1]!.area, "an id without a dot is its own area").toBe("c");
    expect(noCounts.issueCount, "counted from the findings without `counts`").toBe(2);
    expect(noCounts.recommendationCount).toBe(1);
    expect(reportSummary(noCounts)).toBe("2 issues · 1 recommendation");

    const unknownFix = parseDoctorReport(JSON.stringify({ findings: [{ id: "x.y", automaticRemediation: { fixId: "terminal.future-fix" } }] }));
    expect(unknownFix.findings[0]!.automaticFix, "a fix this version does not know is not offered").toBeNull();

    const voice = parseDoctorReport(JSON.stringify({ facts: { voice: { status: "available", name: "MacBook Pro Microphone", detail: "", error: "" } } }));
    expect(voice.factGroups).toEqual([{ title: "Voice", rows: [["Input device", "MacBook Pro Microphone"]] }]);
    const noName = parseDoctorReport(JSON.stringify({ facts: { voice: { status: "available", detail: "48 kHz" }, clipboard: {} } }));
    expect(noName.factGroups).toEqual([
      { title: "Clipboard", rows: [] },
      { title: "Voice", rows: [["Input device", "Available"], ["Detail", "48 kHz"]] },
    ]);
    const byobu = parseDoctorReport(JSON.stringify({ facts: { multiplexer: { kind: "tmux", byobu: "5.133" }, terminal: { xtversion: { status: "no_reply" } } } }));
    expect(byobu.factGroups[0]!.rows).toEqual([["XTVERSION", "No reply"], ["Multiplexer", "Tmux (byobu · 5.133)"]]);
    const keyboard = parseDoctorReport(JSON.stringify({ facts: { keyboard: {} } }));
    expect(keyboard.factGroups[0]!.rows).toEqual([["Cmd / Opt", "Unknown / Unknown"]]);
  });

  it("humanizes snake and kebab case", () => {
    expect(humanize("no_kitty_keyboard_protocol")).toBe("No kitty keyboard protocol");
    expect(humanize("tmux-clipboard")).toBe("Tmux clipboard");
    expect(humanize("OSC52")).toBe("OSC52");
    expect(humanize("")).toBe("");
  });
});

describe("desktop checks", () => {
  it("describes sign-in in the provider order", () => {
    const none = signInCheck({});
    expect(none.value).toBe("Not signed in");
    expect(none.status).toBe("problem");
    expect(none.detail).toBe("Open Settings and connect a provider under Accounts: OpenAI Codex, OpenRouter, DeepSeek, the Meta Model API, a GLM Coding Plan, or the Claude API.");
    expect(signInCheck({ deepseek: { state: "connected", detail: "" }, glm: { state: "connected", detail: "" } }).value).toBe("Signed in · DeepSeek, GLM Coding Plan");
    const codex = signInCheck({ "openai-codex": { state: "connected", identity: "dev@example.com", detail: "Signed in" } });
    expect(codex).toMatchObject({ value: "Signed in · OpenAI Codex", detail: "dev@example.com", status: "ok" });
    expect(signInCheck({ openrouter: { state: "connected", detail: "" }, "openai-codex": { state: "connected", detail: "" } }).value)
      .toBe("Signed in · OpenRouter, OpenAI Codex");
    expect(signInCheck({ "openai-codex": { state: "expired", detail: "" } })).toMatchObject({ value: "Session expired", status: "warning" });
    expect(signInCheck({ "openai-codex": { state: "expired", detail: "" }, glm: { state: "connected", detail: "" } }).value, "a connected provider wins")
      .toBe("Signed in · GLM Coding Plan");
  });

  it("describes the runtime, notifications and dictation", () => {
    expect(runtimeCheck(null, null)).toMatchObject({ value: "Missing", status: "problem" });
    expect(runtimeCheck("C:\\crok\\crok.exe", "crok 1.0.45")).toMatchObject({ value: "Version 1.0.45", detail: "C:\\crok\\crok.exe", status: "ok" });
    expect(runtimeCheck("/usr/bin/crok", null).value).toBe("Installed");
    expect(notificationsCheck(false, true)).toMatchObject({ value: "Off", status: "info" });
    expect(notificationsCheck(true, true)).toMatchObject({ value: "On", status: "ok" });
    expect(notificationsCheck(true, false)).toMatchObject({ value: "Unavailable", status: "info" });
    expect(microphoneCheck().detail).toContain("Win+H");
  });
});
