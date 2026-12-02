// The agent's questions (ask_user_question) answered from any device (relay/DESIGN.md §2, "Questions from any
// device"), end to end: a real `crok agent stdio` signed in to the relay, a mock model that asks, a pretend phone.
//
//   python3 scripts/mock-llm.py 18799 &        # answers "ask me" with an ask_user_question call
//   CROK_BIN=…/xai-grok-pager CROK_HOME=/tmp/home E2E_PROJECT=~/e2e-project node scripts/questions-e2e.mjs
//
// CROK_HOME/config.toml points the default model at the mock (see bridge-e2e.mjs), and is not signed in yet. Run it
// against a local relay (`CONVEX_AGENT_MODE=anonymous npx convex dev` in a copy of relay/ without .env.local).
//
// Checks: the phone sees a question request (kind, questions, a skip for older clients) while the computer is asked
// too; a phone's answer reaches the agent (picks, words as notes) and the computer drops its card; the computer's
// own answer clears the request; a skip; answers that do not fit are refused; a session started from the phone (nobody
// shows it on the computer) is asked on the relay instead of refusing; another computer that shows the session is
// asked like for one of its own, and each side drops its card when the other answers.

import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createInterface } from "node:readline";
import { ConvexClient, ConvexHttpClient } from "convex/browser";

const CROK = process.env.CROK_BIN;
const HOME = process.env.CROK_HOME;
const PROJECT = process.env.E2E_PROJECT ?? process.cwd();
if (!CROK || !HOME) throw new Error("set CROK_BIN and CROK_HOME");

function envLocal(name) {
  if (process.env[name]) return process.env[name];
  try {
    const line = readFileSync(".env.local", "utf8")
      .split("\n")
      .find((l) => l.startsWith(`${name}=`));
    return line?.slice(name.length + 1).trim();
  } catch {
    return undefined;
  }
}
const url = envLocal("NEXT_PUBLIC_CONVEX_URL") ?? envLocal("CONVEX_URL");
const issuer = execFileSync("npx", ["convex", "env", "get", "CLERK_JWT_ISSUER_DOMAIN"], { encoding: "utf8" }).trim();
const person = JSON.stringify({ subject: `questions-e2e-${Date.now()}`, issuer, name: "Question Tester", email: "q@example.com" });
const env = { ...process.env, CROK_HOME: HOME, CROK_DISABLE_AUTOUPDATER: "1" };

let failures = 0;
function check(condition, label, detail) {
  if (condition) console.log(`  ok  ${label}`);
  else {
    failures++;
    console.log(`  FAIL ${label}${detail === undefined ? "" : `: ${JSON.stringify(detail).slice(0, 500)}`}`);
  }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(label, fn, timeoutMs = 30_000) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (error) {
      last = error;
    }
    await sleep(300);
  }
  check(false, `timed out: ${label}`, last instanceof Error ? last.message : last);
  return null;
}
function approve(userCode) {
  execFileSync("npx", ["convex", "run", "deviceAuth:approve", JSON.stringify({ userCode }), "--identity", person], {
    encoding: "utf8",
  });
}
async function errorCode(promise) {
  try {
    await promise;
    return null;
  } catch (error) {
    return error?.data?.code ?? String(error?.message ?? error);
  }
}

/** A `crok agent stdio` process driven like Crok Desktop; questions are held in `questions` for the test to answer. */
async function startAgent(agentEnv = env) {
  const agent = spawn(CROK, ["agent", "stdio"], { cwd: PROJECT, env: { ...agentEnv, GROK_CLIENT_VERSION: "e2e" } });
  const questions = [];
  const notifications = [];
  const chunks = new Map();
  let stderr = "";
  agent.stderr.on("data", (d) => (stderr += d));
  const exited = new Promise((resolve) => agent.on("exit", resolve));
  let nextId = 1;
  const pending = new Map();
  const write = (obj) => agent.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...obj })}\n`);
  const rpc = (method, params, timeoutMs = 120_000) => {
    const id = nextId++;
    write({ id, method, params });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${method} timed out`)), timeoutMs);
      pending.set(id, { resolve, reject, timer });
    });
  };
  createInterface({ input: agent.stdout }).on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.id !== undefined && !message.method) {
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      clearTimeout(waiter.timer);
      if (message.error) waiter.reject(new Error(JSON.stringify(message.error)));
      else waiter.resolve(message.result);
      return;
    }
    const method = message.method?.replace(/^_/, "");
    if (message.id !== undefined) {
      if (method === "x.ai/folder_trust/request") write({ id: message.id, result: { outcome: "trust" } });
      else if (method === "x.ai/ask_user_question") questions.push({ id: message.id, params: message.params });
      else write({ id: message.id, error: { code: -32601, message: `unsupported: ${method}` } });
      return;
    }
    if (!method) return;
    notifications.push({ method, params: message.params });
    const update = message.params?.update;
    if (method === "session/update" && update?.sessionUpdate === "agent_message_chunk") {
      const sid = message.params.sessionId;
      chunks.set(sid, (chunks.get(sid) ?? "") + (update.content?.text ?? ""));
    }
  });
  const answer = (question, result) => write({ id: question.id, result });
  const init = await rpc("initialize", {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    _meta: { clientType: "grok_desktop", clientIdentifier: "questions-e2e", clientVersion: "0" },
  });
  const methods = (init.authMethods ?? []).map((m) => m.id);
  if (methods.includes("xai.api_key")) await rpc("authenticate", { methodId: "xai.api_key", _meta: { headless: true } });
  return { agent, rpc, questions, notifications, answer, said: (sid) => chunks.get(sid) ?? "", exited, stderr: () => stderr };
}

console.log(`Questions e2e: ${CROK}\n  relay ${url}\n  home ${HOME}\n  project ${PROJECT}`);

/** `crok remote login` for a computer, approved as the test person; returns the exit code. */
async function signIn(loginEnv, name) {
  const login = spawn(CROK, ["remote", "login", "--json", "--no-browser", "--server", url, "--name", name], { env: loginEnv });
  const done = new Promise((resolve) => login.on("exit", resolve));
  for await (const line of createInterface({ input: login.stdout })) {
    const event = JSON.parse(line);
    if (event.event === "code") approve(event.userCode);
  }
  return done;
}
check((await signIn(env, "Question Mac")) === 0, "the computer signs in");

const { rpc, questions, notifications, answer, said, agent, exited, stderr } = await startAgent();
const { sessionId } = await rpc("session/new", { cwd: PROJECT, mcpServers: [] });
const warm = await rpc("session/prompt", { sessionId, prompt: [{ type: "text", text: "hello" }], _meta: { promptId: "warm-1" } });
check(warm.stopReason === "end_turn", "a first prompt runs", warm);

// The phone.
const http = new ConvexHttpClient(url);
const started = await http.mutation("deviceAuth:start", { kind: "phone", name: "Question Phone", platform: "iOS", client: "e2e" });
approve(started.userCode);
const tokens = await http.mutation("deviceAuth:poll", { deviceCode: started.deviceCode });
const phone = new ConvexClient(url);
phone.setAuth(async ({ forceRefreshToken }) =>
  forceRefreshToken ? (await http.mutation("deviceAuth:refresh", { refreshToken: tokens.refreshToken })).accessToken : tokens.accessToken,
);
const row = await until("the session is listed", async () =>
  (await phone.query("sessions:list", {})).find((s) => s.sessionId === sessionId && s.online),
);
const sessionDocId = row?._id;
await phone.mutation("sessions:watch", { sessionDocId });
const pendingNow = async () => (await phone.query("sessions:get", { sessionDocId }))?.pending ?? null;

/** Sends "ask me" from the computer; returns the turn's promise, the relay's request, and the computer's question. */
async function ask(promptId) {
  const before = questions.length;
  const turn = rpc("session/prompt", { sessionId, prompt: [{ type: "text", text: "please ask me something" }], _meta: { promptId } }, 180_000);
  const pending = await until("the question reaches the relay", async () => {
    const p = await pendingNow();
    return p?.kind === "question" ? p : null;
  }, 60_000);
  const here = await until("the computer is asked too", async () => questions[before], 10_000);
  return { turn, pending, here };
}

// 1. Answered on the phone: picks and words reach the agent; the computer drops its card.
console.log("answered on the phone");
const first = await ask("q-1");
check(first.pending?.questions?.length === 2, "the phone sees both questions", first.pending);
check(first.pending?.questions?.[1]?.multiSelect === true && first.pending?.questions?.[0]?.multiSelect === false, "with single and multiple choice");
check(first.pending?.questions?.[0]?.options?.[0]?.description === "Warm", "with each choice's description");
check(first.pending?.title === "2 questions from Crok" && first.pending?.detail?.includes("Red (Recommended) · Blue"), "title and detail for older clients", first.pending);
check(first.pending?.options?.length === 1 && first.pending.options[0].optionId === "skip", "and a skip for older clients");
// The status goes out with the bridge's next field update, a moment after the request.
const status = await until("the session waits", async () => {
  const now = (await phone.query("sessions:get", { sessionDocId }))?.status;
  return now === "waiting" ? now : null;
}, 5_000);
check(status === "waiting", "the session waits", status);

const Q1 = "Which color do you like?";
const Q2 = "Which sizes?";
check((await errorCode(phone.mutation("commands:answer", { sessionDocId, interactionId: first.pending.id, optionId: "answer", answers: [{ question: Q1, selected: ["Purple"] }] }))) === "INVALID", "a choice that was not offered is refused");
check((await errorCode(phone.mutation("commands:answer", { sessionDocId, interactionId: first.pending.id, optionId: "answer", answers: [{ question: Q1, selected: ["Red (Recommended)", "Blue"] }] }))) === "INVALID", "two picks for a single-choice question are refused");
check((await errorCode(phone.mutation("commands:answer", { sessionDocId, interactionId: first.pending.id, optionId: "answer", answers: [{ question: Q1, selected: [], text: "  " }] }))) === "INVALID", "an empty answer is refused");
check((await errorCode(phone.mutation("commands:answer", { sessionDocId, interactionId: first.pending.id, optionId: "allow" }))) === "INVALID", "a permission-style answer is refused");
check((await errorCode(phone.mutation("commands:answer", { sessionDocId, interactionId: "nope#1", optionId: "skip" }))) === "EXPIRED", "an answer to another request is expired");

await phone.mutation("commands:answer", {
  sessionDocId,
  interactionId: first.pending.id,
  optionId: "answer",
  answers: [
    { question: Q2, selected: ["Large", "Small"] },
    { question: Q1, selected: [], text: "Green, please" },
  ],
});
const firstTurn = await first.turn;
check(firstTurn.stopReason === "end_turn", "the turn goes on", firstTurn);
const firstSaid = said(sessionId);
check(
  firstSaid.includes(`"${Q1}"="Other" user notes: Green, please`) && firstSaid.includes(`"${Q2}"="Small, Large"`),
  "the agent hears the phone's answer (words as notes, picks in the order offered)",
  firstSaid.slice(-400),
);
check(
  notifications.some((n) => n.method === "x.ai/remote/permission_resolved" && n.params?.toolCallId === first.here?.params?.toolCallId),
  "the computer is told to drop its question card",
);
check(await until("the request is cleared", async () => ((await pendingNow()) === null ? true : null)), "the request leaves the relay");
answer(first.here, { outcome: "cancelled" }); // the card here goes; whatever it says now is ignored

// 2. Answered on the computer: the relay's request goes away.
console.log("answered on the computer");
const second = await ask("q-2");
answer(second.here, { outcome: "accepted", answers: { [Q1]: ["Blue"] }, annotations: {} });
const secondTurn = await second.turn;
check(secondTurn.stopReason === "end_turn" && said(sessionId).includes(`"${Q1}"="Blue"`), "the computer's answer reaches the agent", said(sessionId).slice(-200));
check(await until("the request is cleared", async () => ((await pendingNow()) === null ? true : null)), "the relay's request goes away");
check((await errorCode(phone.mutation("commands:answer", { sessionDocId, interactionId: second.pending.id, optionId: "skip" }))) === "EXPIRED", "a late phone answer is expired");

// 3. Skipped on the phone.
console.log("skipped on the phone");
const third = await ask("q-3");
await phone.mutation("commands:answer", { sessionDocId, interactionId: third.pending.id, optionId: "skip" });
const thirdTurn = await third.turn;
check(thirdTurn.stopReason === "end_turn" && said(sessionId).includes("User declined to answer the questions"), "the agent hears the person skipped", said(sessionId).slice(-200));
answer(third.here, { outcome: "cancelled" });

// 4. A session started from the phone, which nobody shows on the computer: asked on the relay, not refused.
console.log("a session started from the phone");
const { sessionDocId: newDocId } = await phone.mutation("sessions:create", {
  deviceId: row.deviceId,
  path: PROJECT,
  text: "ask me about the release",
  clientId: crypto.randomUUID(),
});
const adoptedAsk = await until("its question reaches the relay", async () => {
  const p = (await phone.query("sessions:get", { sessionDocId: newDocId }))?.pending;
  return p?.kind === "question" ? p : null;
}, 90_000);
if (!adoptedAsk) {
  const detail = await phone.query("sessions:get", { sessionDocId: newDocId });
  const page = (await phone.query("sessions:events", { sessionDocId: newDocId, paginationOpts: { numItems: 50, cursor: null } })).page;
  console.log("    session:", JSON.stringify({ status: detail?.status, online: detail?.online, sessionId: detail?.sessionId, pending: detail?.pending }));
  console.log("    events:", JSON.stringify(page.map((e) => [e.kind, e.title ?? "", (e.text ?? "").slice(0, 120)])));
  if (process.env.E2E_STDERR) (await import("node:fs")).writeFileSync(process.env.E2E_STDERR, stderr());
}
const shownHere = questions.length;
await phone.mutation("commands:answer", {
  sessionDocId: newDocId,
  interactionId: adoptedAsk?.id ?? "",
  optionId: "answer",
  answers: [{ question: Q1, selected: ["Red (Recommended)"] }],
});
const adoptedReply = await until("the agent answers with it", async () => {
  const page = (await phone.query("sessions:events", { sessionDocId: newDocId, paginationOpts: { numItems: 50, cursor: null } })).page;
  return page.find((e) => e.kind === "assistant" && e.text.includes(`"${Q1}"="Red (Recommended)"`));
}, 60_000);
check(Boolean(adoptedReply), "the phone's answer reaches the session's agent");
check(questions.length === shownHere, "the computer's front end is not asked for a session it does not show");

// 5. Another computer of the person shows the session (`relay:<id>`): its front end is asked like for its own session.
console.log("another computer");
const home2 = `${HOME}-second`;
rmSync(home2, { recursive: true, force: true });
mkdirSync(home2, { recursive: true });
cpSync(`${HOME}/config.toml`, `${home2}/config.toml`);
const env2 = { ...env, CROK_HOME: home2 };
check((await signIn(env2, "Question Mac 2")) === 0, "a second computer signs in");
const other = await startAgent(env2);
const remoteId = `relay:${sessionDocId}`;
await until("the first computer's session is listed there", async () => {
  const list = await other.rpc("_x.ai/remote/sessions", { watch: true });
  return list.computers?.some((c) => c.projects.some((p) => p.sessions.some((x) => x.sessionId === remoteId))) || null;
}, 30_000);
await other.rpc("session/load", { sessionId: remoteId, cwd: PROJECT, mcpServers: [] });
const fourth = await ask("q-4");
const askedThere = await until("the second computer is asked", async () => other.questions.find((q) => q.params?.sessionId === remoteId), 30_000);
check(
  askedThere?.params?.toolCallId === fourth.here?.params?.toolCallId && askedThere?.params?.questions?.length === 2 && askedThere.params.questions[1].multiSelect === true,
  "as an x.ai/ask_user_question request for the same tool call, with both questions",
  askedThere?.params,
);
other.answer(askedThere, { outcome: "accepted", answers: { [Q1]: ["Other"], [Q2]: ["Large"] }, annotations: { [Q1]: { notes: "Teal" } } });
const fourthTurn = await fourth.turn;
check(
  fourthTurn.stopReason === "end_turn" && said(sessionId).includes(`"${Q1}"="Other" user notes: Teal`) && said(sessionId).includes(`"${Q2}"="Large"`),
  "the second computer's answer reaches the agent",
  said(sessionId).slice(-300),
);
check(
  notifications.some((n) => n.method === "x.ai/remote/permission_resolved" && n.params?.toolCallId === fourth.here?.params?.toolCallId),
  "the first computer drops its card",
);
answer(fourth.here, { outcome: "cancelled" });

// 6. Answered on the first computer while the second shows it: the second computer's card is withdrawn.
const fifth = await ask("q-5");
await until("the second computer is asked again", async () => other.questions.find((q) => q.params?.toolCallId === fifth.here?.params?.toolCallId), 30_000);
answer(fifth.here, { outcome: "accepted", answers: { [Q1]: ["Blue"] }, annotations: {} });
await fifth.turn;
check(
  await until("the second computer is told", async () =>
    other.notifications.some((n) => n.method === "x.ai/remote/permission_resolved" && n.params?.sessionId === remoteId && n.params?.toolCallId === fifth.here?.params?.toolCallId) || null,
  ),
  "the second computer drops its card when the first answers",
);
other.agent.stdin.end();
execFileSync(CROK, ["remote", "logout"], { env: env2, stdio: "ignore" });

agent.stdin.end();
await Promise.race([exited, sleep(10_000)]);
await phone.close();
execFileSync(CROK, ["remote", "logout"], { env, stdio: "ignore" });
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
