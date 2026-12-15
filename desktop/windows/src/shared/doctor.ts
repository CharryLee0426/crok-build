// /doctor (macOS DoctorSheet): checks of the desktop app itself, then the terminal's environment report
// from `crok doctor --json` (schema 1, camelCase, every field optional). Fixes run in a terminal,
// where `crok doctor fix <handle>` previews the change and asks first.
import { PROVIDERS, providerName, type AccountStatus, type ProviderID } from "./accounts";

type Obj = Record<string, unknown>;

export interface DesktopCheck { id: string; title: string; value: string; detail?: string; status: "ok" | "warning" | "problem" | "info" }

export function runtimeCheck(path: string | null, version: string | null): DesktopCheck {
  if (!path) return { id: "runtime", title: "Crok runtime", value: "Missing", detail: "Reinstall Crok Desktop, or point CROK_DESKTOP_HARNESS at a crok executable.", status: "problem" };
  return { id: "runtime", title: "Crok runtime", value: version ? `Version ${version.replace(/^crok\s+/, "")}` : "Installed", detail: path, status: "ok" };
}

export function signInCheck(accounts: Partial<Record<ProviderID, AccountStatus>>): DesktopCheck {
  const connected = PROVIDERS.filter((id) => accounts[id]?.state === "connected");
  if (connected.length) {
    return { id: "sign-in", title: "Sign-in", value: `Signed in · ${connected.map(providerName).join(", ")}`, detail: accounts[connected[0]]?.identity, status: "ok" };
  }
  if (Object.values(accounts).some((a) => a?.state === "expired")) return { id: "sign-in", title: "Sign-in", value: "Session expired", detail: "Open Settings and sign in again.", status: "warning" };
  return {
    id: "sign-in", title: "Sign-in", value: "Not signed in", status: "problem",
    detail: "Open Settings and connect a provider under Accounts: OpenAI Codex, OpenRouter, DeepSeek, the Meta Model API, a GLM Coding Plan, or the Claude API.",
  };
}

export function notificationsCheck(enabled: boolean, supported: boolean): DesktopCheck {
  if (!supported) return { id: "notifications", title: "Notifications", value: "Unavailable", detail: "Windows notifications are not available on this system.", status: "info" };
  return enabled
    ? { id: "notifications", title: "Notifications", value: "On", status: "ok" }
    : { id: "notifications", title: "Notifications", value: "Off", detail: "Turn notifications on in Settings › General to hear when a task finishes or needs you.", status: "info" };
}

export function microphoneCheck(): DesktopCheck {
  return { id: "microphone", title: "Dictation", value: "Windows voice typing", detail: "Press Win+H in the prompt to dictate. Allow microphone access in Settings › Privacy & security › Microphone.", status: "info" };
}

export interface DoctorFix { handle: string; label: string }
export const DOCTOR_FIXES: DoctorFix[] = [
  { handle: "ssh-wrap", label: "Set up local SSH wrapping" },
  { handle: "tmux-clipboard", label: "Enable tmux clipboard forwarding" },
  { handle: "dcs-passthrough", label: "Enable tmux DCS passthrough" },
  { handle: "tmux-extended-keys", label: "Enable tmux extended keys" },
  { handle: "tmux-truecolor", label: "Enable tmux truecolor passthrough" },
];
export const fixCommand = (fix: DoctorFix) => `crok doctor fix ${fix.handle}`;
export const resolveFix = (value: string) => DOCTOR_FIXES.find((f) => value === f.handle || value === `terminal.${f.handle}`) ?? null;

/** `/doctor`, `/doctor fix` (every fix) or `/doctor fix <name>`. */
export type DoctorRequest = { kind: "report" } | { kind: "fixes" } | { kind: "fix"; fix: DoctorFix };
export const DOCTOR_USAGE = "Usage: /doctor [fix [ssh-wrap|tmux-clipboard|dcs-passthrough|tmux-extended-keys]]";
/** Anything else, extra words included, is answered with the usage line (macOS DoctorRequest.parse). */
export function parseDoctorRequest(args: string): DoctorRequest | string {
  const words = args.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { kind: "report" };
  if (words[0] !== "fix" || words.length > 2) return DOCTOR_USAGE;
  if (words.length === 1) return { kind: "fixes" };
  const fix = resolveFix(words[1]);
  return fix ? { kind: "fix", fix } : `\`${words[1]}\` is not an available Doctor fix. Run \`crok doctor fix\` to list available fixes.\n${DOCTOR_USAGE}`;
}

export interface Finding { id: string; disposition?: string; message?: string; fix?: string; configPath?: string; automaticFix: DoctorFix | null; note?: string; isIssue: boolean; area: string }
export interface DoctorReport { findings: Finding[]; issueCount: number; recommendationCount: number; factGroups: { title: string; rows: [string, string][] }[] }

const s = (v: unknown) => (typeof v === "string" ? v : undefined);
const o = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined);

/** `no_kitty_keyboard_protocol` → "No kitty keyboard protocol". */
export function humanize(value: string): string {
  const spaced = value.replace(/[_-]/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function runtimeFact(value: unknown): string | null {
  const fact = o(value);
  if (!fact) return null;
  if (fact.status === "available") return s(fact.value) ?? "Available";
  return fact.status === "no_reply" ? "No reply" : "Unavailable";
}

export function parseDoctorReport(text: string): DoctorReport {
  let root: Obj;
  try {
    const parsed = JSON.parse(text);
    if (!o(parsed)) throw new Error();
    root = parsed;
  } catch { throw new Error("crok doctor returned a report this version of Crok Desktop cannot read."); }
  const findings: Finding[] = (Array.isArray(root.findings) ? (root.findings as unknown[]) : []).map(o).filter((f): f is Obj => typeof f?.id === "string").map((f) => {
    const id = f.id as string;
    const fixID = s(o(f.automaticRemediation)?.fixId);
    return {
      id, disposition: s(f.disposition), message: s(f.message), fix: s(o(f.remediation)?.fix), configPath: s(o(f.remediation)?.configPath),
      automaticFix: fixID ? resolveFix(fixID) : null, note: s(f.note), isIssue: f.disposition === "issue", area: id.split(".")[0] || id,
    };
  });
  const counts = o(root.counts);
  const facts = o(root.facts);
  const groups: DoctorReport["factGroups"] = [];
  if (facts) {
    const terminal: [string, string][] = [];
    const term = o(facts.terminal);
    if (s(term?.name)) terminal.push(["Terminal", humanize(term!.name as string)]);
    const xt = runtimeFact(term?.xtversion);
    if (xt) terminal.push(["XTVERSION", xt]);
    const mux = o(facts.multiplexer);
    if (s(mux?.kind)) terminal.push(["Multiplexer", humanize(mux!.kind as string) + (s(mux?.byobu) ? ` (byobu · ${mux!.byobu})` : "")]);
    if (typeof facts.ssh === "boolean") terminal.push(["SSH", facts.ssh ? "Yes" : "No"]);
    const color = o(facts.color);
    const level = runtimeFact(color?.level);
    if (level) terminal.push(["Color", humanize(level)]);
    if (Array.isArray(color?.availableThemes) && typeof color?.totalThemes === "number") {
      const themes = color!.availableThemes as string[];
      terminal.push(["Themes", themes.length ? `${themes.length} of ${color!.totalThemes}: ${themes.join(", ")}` : `None of ${color!.totalThemes} available`]);
    }
    const keyboard = o(facts.keyboard);
    if (keyboard) terminal.push(["Cmd / Opt", `${humanize(s(keyboard.cmd) ?? "unknown")} / ${humanize(s(keyboard.opt) ?? "unknown")}`]);
    if (s(o(facts.newline)?.kind)) terminal.push(["Shift+Enter", humanize(o(facts.newline)!.kind as string)]);
    if (terminal.length) groups.push({ title: "Terminal", rows: terminal });
    const clip = o(facts.clipboard);
    if (clip) {
      const rows: [string, string][] = [];
      if (s(clip.delivery)) rows.push(["Delivery", humanize(clip.delivery as string)]);
      if (typeof clip.nativeRoute === "boolean") rows.push(["Native copy", clip.nativeRoute ? (s(clip.nativeTool) ? `Yes · ${clip.nativeTool}` : "Yes") : "No"]);
      if (s(clip.nativePreflight)) rows.push(["Native check", humanize(clip.nativePreflight as string)]);
      if (typeof clip.osc52Route === "boolean") rows.push(["OSC 52", clip.osc52Route ? "Yes" : "No"]);
      if (s(clip.osc52Capability)) rows.push(["OSC 52 support", humanize(clip.osc52Capability as string)]);
      if (typeof clip.tmuxRoute === "boolean") rows.push(["tmux buffer", clip.tmuxRoute ? "Yes" : "No"]);
      if (s(clip.displayServer)) rows.push(["Display server", humanize(clip.displayServer as string)]);
      if (s(clip.fix)) rows.push(["Fix", clip.fix as string]);
      groups.push({ title: "Clipboard", rows });
    }
    const voice = o(facts.voice);
    if (voice) {
      const rows: [string, string][] = [["Input device", voice.status === "available" ? (s(voice.name) ?? "Available") : "Missing"]];
      if (s(voice.detail)) rows.push(["Detail", voice.detail as string]);
      if (s(voice.error)) rows.push(["Error", voice.error as string]);
      groups.push({ title: "Voice", rows });
    }
  }
  return {
    findings,
    issueCount: typeof counts?.issues === "number" ? counts.issues : findings.filter((f) => f.isIssue).length,
    recommendationCount: typeof counts?.recommendations === "number" ? counts.recommendations : findings.filter((f) => !f.isIssue).length,
    factGroups: groups,
  };
}

export function reportSummary(report: DoctorReport | null): string {
  if (!report) return "";
  const { issueCount: i, recommendationCount: r } = report;
  if (i + r === 0) return "No issues found";
  return `${i} issue${i === 1 ? "" : "s"} · ${r} recommendation${r === 1 ? "" : "s"}`;
}
