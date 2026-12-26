// Sessions on other computers and the remote-control bridge (macOS RemoteSessions.swift,
// RemoteControl.swift; RemoteControlTests).
import { describe, expect, it } from "vitest";
import {
  accountTitle, combinedStatus, computerSessions, isWorking, needsInput, offlineMessage, parseBridgeStatus, parseRemoteCLIEvent, parseRemoteComputers,
  parseRemoteSession, parseRemoteUsage, parseStartedHere, remoteAttachments, remoteSender, remoteUsageCounts, samePrompt, startedHereIsWorking, text,
  type RemoteBridgeStatus,
} from "@shared/remote";

const OTHER_COMPUTERS = {
  signedIn: true,
  computers: [{
    deviceId: "d2", deviceName: "Office PC", online: true,
    projects: [{
      key: "d2:/w/api", name: "api", path: "/w/api",
      sessions: [
        { sessionId: "relay:k1", title: "Fix the login redirect", cwd: "/w/api", status: "running", running: true,
          lastActivityAt: 1_792_000_000_000, model: "grok-code-fast-1", gitBranch: "fix/login-redirect",
          usage: { inputTokens: 1_200, outputTokens: 300, cachedTokens: 800, outputTokensPerSecond: 42.5 } },
        { sessionId: "not-a-relay-id", title: "Ignored" },
      ],
    }],
  }],
};

describe("parseRemoteComputers", () => {
  it("parses other computers and keeps only relay sessions", () => {
    const computers = parseRemoteComputers(OTHER_COMPUTERS);
    expect(computers).toHaveLength(1);
    const [computer] = computers;
    expect(computer).toMatchObject({ deviceID: "d2", name: "Office PC", online: true });
    expect(computerSessions(computer).map((s) => s.sessionID), "only relay ids are sessions of another computer").toEqual(["relay:k1"]);
    const entry = computerSessions(computer)[0];
    expect(isWorking(entry)).toBe(true);
    expect(needsInput(entry)).toBe(false);
    expect(entry.lastActivityAt).toBe(1_792_000_000_000);
    expect(entry.gitBranch).toBe("fix/login-redirect");
    expect(entry.usage).toEqual({ inputTokens: 1_200, outputTokens: 300, cachedTokens: 800, tokensPerSecond: 42.5 });
    expect(computer.projects[0]).toMatchObject({ key: "d2:/w/api", name: "api", path: "/w/api" });
  });

  it("skips computers without an id and tolerates missing lists", () => {
    const computers = parseRemoteComputers({ computers: [{ deviceName: "No id" }, { deviceId: "  " }, { deviceId: "d3" }, "junk"] });
    expect(computers).toEqual([{ deviceID: "d3", name: "", online: false, projects: [] }]);
    expect(parseRemoteComputers({})).toEqual([]);
    expect(parseRemoteComputers({ computers: "nope" })).toEqual([]);
  });
});

describe("parseRemoteSession", () => {
  it("titles an untitled session by its folder and defaults its status", () => {
    const entry = parseRemoteSession({ sessionId: "relay:x", cwd: "C:\\work\\billing\\" });
    expect(entry).toMatchObject({ sessionID: "relay:x", title: "billing", status: "idle", running: false, lastActivityAt: 0 });
    expect(entry?.model).toBeUndefined();
    expect(entry?.usage).toBeUndefined();
    expect(parseRemoteSession({ sessionId: "relay:y", status: "waiting" })?.title).toBe("");
    expect(needsInput(parseRemoteSession({ sessionId: "relay:y", status: "waiting" })!), "offline").toBe(false);
    expect(needsInput(parseRemoteSession({ sessionId: "relay:y", status: "waiting", running: true })!)).toBe(true);
  });

  it("refuses ids that are not relay ids", () => {
    expect(parseRemoteSession({ sessionId: "local-1" })).toBeNull();
    expect(parseRemoteSession({})).toBeNull();
    expect(parseRemoteSession({ sessionId: 42 })).toBeNull();
  });
});

describe("usage", () => {
  it("keeps only a positive speed", () => {
    expect(parseRemoteUsage({ inputTokens: 10, outputTokens: "5", outputTokensPerSecond: 0 })).toEqual({ inputTokens: 10, outputTokens: 0, cachedTokens: 0 });
    expect(parseRemoteUsage({ outputTokensPerSecond: Number.NaN }).tokensPerSecond).toBeUndefined();
  });

  it("counts the uncached part of the prompt as input", () => {
    expect(remoteUsageCounts({ inputTokens: 1_200, outputTokens: 300, cachedTokens: 800 })).toEqual({ input: 400, output: 300, cacheRead: 800, cacheCreation: 0 });
    expect(remoteUsageCounts({ inputTokens: 100, outputTokens: 0, cachedTokens: 500 }).input, "never negative").toBe(0);
  });
});

describe("parseStartedHere", () => {
  const row = (id: string, title: string, project: string, status: string) => ({
    sessionId: id, relayId: `relay:${id}`, title, cwd: project, projectPath: project, status, running: true,
    lastActivityAt: 1_792_000_000_000, startedFrom: { kind: "phone", name: "iPhone", at: 1 },
  });

  it("lists this computer's sessions another device started", () => {
    const sessions = parseStartedHere({ signedIn: true, computers: [], here: { deviceId: "me", sessions: [
      row("s1", "Fix the login redirect", "/w/app", "running"), row("s2", "", "/w/api", "idle"),
      { sessionId: "relay:k9", title: "another computer's" }, { title: "no id" },
    ] } });
    expect(sessions?.map((s) => s.sessionID)).toEqual(["s1", "s2"]);
    expect(sessions?.[0]).toMatchObject({ title: "Fix the login redirect", projectPath: "/w/app", status: "running", from: "iPhone", lastActivityAt: 1_792_000_000_000 });
    expect(sessions?.[1].title, "an untitled session takes its project's name").toBe("api");
    expect(startedHereIsWorking(sessions![0])).toBe(true);
    expect(startedHereIsWorking(sessions![1])).toBe(false);
    expect(startedHereIsWorking({ ...sessions![1], status: "waiting" })).toBe(true);
  });

  it("is null for an older crok's list without `here`", () => {
    expect(parseStartedHere({ signedIn: true, computers: [] })).toBeNull();
    expect(parseStartedHere({ here: { sessions: "junk" } })).toEqual([]);
  });

  it("falls back to the cwd for the project and to nobody for the sender", () => {
    const [session] = parseStartedHere({ here: { sessions: [{ sessionId: "s", cwd: "/w/x", startedFrom: "phone" }] } })!;
    expect(session).toMatchObject({ projectPath: "/w/x", title: "x", from: "", status: "idle" });
  });
});

describe("bridge status", () => {
  it("parses the link and lets the best one win", () => {
    expect(parseBridgeStatus({ state: "connected", account: "Ada (ada@example.com)", device: "PC", server: "https://x" }))
      .toEqual({ state: "connected", account: "Ada (ada@example.com)", device: "PC", server: "https://x" });
    expect(parseBridgeStatus({ state: "off", account: null })?.account).toBeUndefined();
    expect(parseBridgeStatus({ state: "sleeping" })).toBeNull();
    const off: RemoteBridgeStatus = { state: "off" }, connecting: RemoteBridgeStatus = { state: "connecting" }, connected: RemoteBridgeStatus = { state: "connected" };
    expect(combinedStatus([])).toBeNull();
    expect(combinedStatus([off, connecting])?.state).toBe("connecting");
    expect(combinedStatus([off, connected, connecting])?.state).toBe("connected");
    expect(combinedStatus(new Map([["a", off]]).values())).toBe(off);
  });
});

describe("remote prompts", () => {
  it("names a remote prompt's photos and files", () => {
    const carried = remoteAttachments([
      { name: "photo.jpg", kind: "image", mimeType: "image/jpeg", url: "https://relay.example/api/storage/1" },
      { name: "notes.md", kind: "file", mimeType: "text/markdown" },
      { kind: "file" },
      { name: "odd", kind: "video" },
    ]);
    expect(carried.map((a) => a.name)).toEqual(["photo.jpg", "notes.md", "odd"]);
    expect(carried.map((a) => a.kind)).toEqual(["image", "file", "file"]);
    expect(carried[0].mimeType).toBe("image/jpeg");
    expect(carried[2].mimeType).toBeUndefined();
    expect(JSON.stringify(carried), "the relay's address is not kept").not.toContain("relay.example");
    expect(remoteAttachments(null)).toEqual([]);
  });

  it("says who sent it and matches the announced prompt", () => {
    expect(remoteSender({ fromKind: "web", from: "Chrome" })).toBe("Web");
    expect(remoteSender({ fromKind: "phone", from: " iPhone " })).toBe("iPhone");
    expect(remoteSender({})).toBe("");
    expect(samePrompt("  hi there\n", "hi there")).toBe(true);
    expect(samePrompt("hi", "hello")).toBe(false);
    expect(offlineMessage("Office PC")).toBe("Office PC is offline: start crok or Crok Desktop there.");
  });

  it("text trims and drops empty strings", () => {
    expect(text("  a ")).toBe("a");
    expect(text("   ")).toBeUndefined();
    expect(text(3)).toBeUndefined();
  });
});

describe("parseRemoteCLIEvent", () => {
  it("parses the login lines", () => {
    const code = parseRemoteCLIEvent(JSON.stringify({
      event: "code", userCode: "BCDF-GHJK", verificationUrl: "https://crok.example/link",
      verificationUrlComplete: "https://crok.example/link?code=BCDF-GHJK", expiresAt: 1_760_500_600_000, server: "https://x.convex.cloud", deviceName: "PC",
    }));
    expect(code).toEqual({ event: "code", userCode: "BCDF-GHJK", page: "https://crok.example/link?code=BCDF-GHJK", expiresAt: 1_760_500_600_000, server: "https://x.convex.cloud", deviceName: "PC" });
    // A relay without a web address: the code is approved from a phone.
    const bare = parseRemoteCLIEvent('{"event":"code","userCode":"BCDF-GHJK","verificationUrl":null,"verificationUrlComplete":null,"expiresAt":1,"server":"s","deviceName":"d"}');
    expect(bare?.event === "code" && bare.page).toBeUndefined();
    const partial = parseRemoteCLIEvent('{"event":"code","userCode":"X","verificationUrl":"http://127.0.0.1:9/link"}');
    expect(partial?.event === "code" && partial.page, "the plain page when there is no complete one").toBe("http://127.0.0.1:9/link");
    // Only a web page is opened.
    const local = parseRemoteCLIEvent('{"event":"code","userCode":"X","verificationUrlComplete":"file:///etc/passwd"}');
    expect(local).toEqual({ event: "code", userCode: "X", page: undefined, expiresAt: undefined, server: "", deviceName: "" });
  });

  it("parses sign-in, sign-out, status and errors", () => {
    expect(parseRemoteCLIEvent('{"event":"signed_in","account":{"name":"Ada","email":"ada@example.com","imageUrl":null},"deviceName":"PC","deviceId":"d1","server":"s"}'))
      .toEqual({ event: "signed_in", account: { name: "Ada", email: "ada@example.com" }, deviceName: "PC", deviceID: "d1", server: "s" });
    expect(parseRemoteCLIEvent('{"event":"signed_out","wasSignedIn":true,"unlinked":false}')).toEqual({ event: "signed_out", wasSignedIn: true, unlinked: false });
    expect(parseRemoteCLIEvent('{"event":"signed_out","wasSignedIn":false}')).toEqual({ event: "signed_out", wasSignedIn: false, unlinked: false });
    expect(parseRemoteCLIEvent('{"event":"status","signedIn":true,"revoked":false,"reachable":false,"enabled":true}'))
      .toEqual({ event: "status", signedIn: true, revoked: false, reachable: false, enabled: true });
    expect(parseRemoteCLIEvent('{"event":"status"}'), "reachable and enabled unless said otherwise")
      .toEqual({ event: "status", signedIn: false, revoked: false, reachable: true, enabled: true });
    expect(parseRemoteCLIEvent('{"event":"status","signedIn":true,"account":{"email":"a@b.c"},"deviceName":"PC","server":" "}'))
      .toEqual({ event: "status", signedIn: true, revoked: false, reachable: true, enabled: true, account: { name: undefined, email: "a@b.c" }, deviceName: "PC" });
    expect(parseRemoteCLIEvent('{"event":"error","message":"No relay is configured."}')).toEqual({ event: "error", message: "No relay is configured." });
    expect(parseRemoteCLIEvent('{"event":"error"}')).toEqual({ event: "error", message: "Sign-in did not finish." });
  });

  it("ignores anything that is not an event", () => {
    expect(parseRemoteCLIEvent("Waiting for approval…")).toBeNull();
    expect(parseRemoteCLIEvent('{"event":"code"}'), "a code event without a code").toBeNull();
    expect(parseRemoteCLIEvent('{"event":"later"}')).toBeNull();
    expect(parseRemoteCLIEvent("[]")).toBeNull();
    expect(parseRemoteCLIEvent('  {"event":"signed_out"}  \n')?.event, "surrounding whitespace is fine").toBe("signed_out");
  });

  it("titles an account by its name, else its email", () => {
    expect(accountTitle({ name: "Ada", email: "ada@example.com" })).toBe("Ada");
    expect(accountTitle({ email: "ada@example.com" })).toBe("ada@example.com");
    expect(accountTitle(undefined)).toBeUndefined();
  });
});
