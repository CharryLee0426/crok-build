# Crok remote control — design

Status: first implementation, 2026-10-15 (branch `worktree-remote-relay`); new sessions from any device, slash commands
in every composer, and the model and thinking level from anywhere, 2026-10-16 (branch `worktree-relay-commands`).

Crok runs on your computers (the `crok` TUI and Crok Desktop). Remote control lets you follow and steer those sessions
from a phone, a browser or another of your computers: see every session on every computer, read the transcript as it
streams, send a prompt to any of them (open or not, as long as its computer runs crok), stop the running turn, answer
its permission requests, and look at the session's info (model, tokens, cost, context, plan). Every device is a peer:
a computer lists the other computers' sessions next to its own and works in them like in its own.

```
 computers                                   relay (Convex)                        viewers
┌──────────────────────────┐                ┌─────────────────────────┐          ┌──────────────────────┐
│ crok TUI  ─┐             │  device JWT    │ users  devices  hosts   │  Clerk   │ web app (Next.js,    │
│            ├─ bridge ────┼── WebSocket ──▶│ sessions  events        │◀─ JWT ───│   Vercel)            │
│ Crok Desktop task ─┐     │                │ commands  sessionViews  │          ├──────────────────────┤
│  (crok agent stdio)├ bridge               │ deviceLogins            │◀─ device ─│ iOS app  Android app │
└──────────────────────────┘                └─────────────────────────┘    JWT   └──────────────────────┘
```

- **Relay**: a Convex deployment (`relay/convex`). Realtime queries are the push channel in both directions: viewers
  subscribe to sessions and transcripts, computers subscribe to their command inbox.
- **Web app**: Next.js on Vercel (`relay/app`), sign-in with Clerk (GitHub or Google). It is also where devices are
  approved.
- **Bridge**: a task inside every signed-in crok process, next to the agent (`crates/codegen/crok-remote`,
  `xai-grok-shell/src/remote_control`). It mirrors that process's sessions and executes commands.
- **Phone apps**: `mobile/iOS` (SwiftUI) and `mobile/Android` (Kotlin, Jetpack Compose). Sign-in is required.

Remote sign-in is separate from LLM provider sign-in (`crok login <provider>`): it links a device to a person's relay
account and has nothing to do with model keys. It is optional on computers and required on phones (a phone app has
nothing to show without it).

## 1. Identity and sign-in

### People

People sign in only on the web app, through Clerk, with GitHub or Google. Convex validates Clerk's session JWT (the
Clerk "Convex integration", `aud: "convex"`) via `auth.config.ts`. `users.ensure` stores the person on first sign-in,
keyed by the identity's `tokenIdentifier`.

### Devices

A computer or a phone is a **device**, linked to a person through a device-code flow (RFC 8628 style), the same flow on
every platform:

1. The device calls `deviceAuth:start({ kind, name, platform, client })` and gets a secret `deviceCode`, a short
   `userCode` (`BCDF-GHJK`: 8 consonants, ten minutes) and `verificationUrlComplete` (`<web>/link?code=BCDF-GHJK`).
2. It shows the code and opens the link in a browser: the computer's own browser for crok (plus a QR code in the
   terminal), a system browser sheet for the phone apps (`ASWebAuthenticationSession`, Android Auth Tab / Custom Tab).
3. The person signs in on the web (Clerk) and sees *which* device is asking (name, platform, app, time), then approves
   (`deviceAuth:approve`). A signed-in phone can approve too, by scanning the computer's QR code — Telegram's QR login.
4. The device polls `deviceAuth:poll({ deviceCode })` every 2 s. Once approved it receives, exactly once, a
   **refresh token** (`crr_…`, 256 bits) and a first **access JWT**.
5. The device keeps the refresh token (computer: `~/.crok/remote/credentials.json`, mode 0600, like
   `provider-auth/*.json`; iOS: Keychain; Android: Keystore-encrypted). Only its SHA-256 is stored on the relay.
6. `deviceAuth:refresh({ refreshToken })` returns a new one-hour access JWT. Clients call it before expiry and on every
   reconnect (the Convex clients' auth callbacks do this).
7. `deviceAuth:logout({ refreshToken })` unlinks the device; `devices:revoke` signs out any device from another one.

No token ever travels in a URL. The browser only sees the user code; a phone's browser sheet ends on `crok://signed-in`
just to close itself, and the app then polls.

The access JWT is RS256, signed by the deployment itself inside the `refresh`/`poll` mutations (Web Crypto
RSASSA-PKCS1-v1_5; no randomness needed, so it is allowed in a mutation). `auth.config.ts` declares it as a custom JWT
provider: issuer = the deployment's site URL, audience `crok-device`, keys from `DEVICE_JWKS_DATA_URI`. Its subject is
the device id. Every function resolves the caller through `lib/auth.ts:getViewer`, which loads the device and refuses a
revoked one — so revocation takes effect on the next call, not when the JWT expires.

Why not Clerk on the devices? Clerk session tokens live 60 s and are refreshed only by Clerk's own SDKs; a Rust CLI and
two native apps would each need a Clerk integration. The device flow keeps Clerk on the web, gives every native client
the same tiny auth surface, and lets the person see and revoke every linked device.

### Threats considered

- **Stolen refresh token**: revoke the device from any other device (Devices screen, `devices:revoke`).
- **Device-code phishing** (an attacker gets someone to approve the attacker's code): the approval page names the
  device and when it asked, and says to approve only a sign-in you just started. Codes live ten minutes.
- **Brute-forcing user codes**: 20⁸ codes, ten-minute lifetime, approval requires a signed-in account; a guess links
  the attacker's account to someone else's device at worst, not the reverse.
- **Remote execution**: a prompt from another device runs on the computer with the session's own permission mode,
  also in a session nobody has open there (crok opens it). Permission requests are offered on the relay to every device
  of the person and, for a session the computer shows, on the computer too; the first answer counts. A computer can
  turn control off (`[remote] enabled = false`) or sign out.
- **Data at rest on the relay**: transcripts, and the photos and files sent with prompts, are stored in the person's
  own Convex deployment. End-to-end encryption is listed under future work. A storage URL is a capability (anyone
  holding it can read the file); the relay hands them only to the session's owner and its computer.

## 2. Data model (`relay/convex/schema.ts`)

| table | one row is | written by | notes |
|---|---|---|---|
| `users` | a person | `users.ensure` | `tokenIdentifier` from Clerk |
| `devices` | a linked computer or phone | `deviceAuth`, `devices`, `bridge` | `refreshTokenHash`, coarse `lastSeenAt`, `online`, `revokedAt` |
| `deviceLogins` | a sign-in in progress | `deviceAuth` | `deviceCodeHash`, `userCode`, `status` pending → approved → consumed |
| `hosts` | one running crok process | `bridge.connect/heartbeat` | heartbeat every 30 s touches only this row; `canAdopt`: it opens sessions nobody runs |
| `modelLists` | the models a computer's crok can run, with their thinking levels | `bridge.setModels` | one per computer, the latest from any of its processes (§2, "Model and thinking level") |
| `sessions` | a crok session on a computer: mirrored live, or listed from disk | `bridge.upsertSession`, `bridge.catalogBatch`, `bridge.catalogUpdate`, `bridge.setPending` | title, cwd, `projectPath`, model, status, `online`, preview, plan, usage, unread counters, `position`, `historyState`, `pending` (a permission request), `startedFrom` (the device that started it, `sessions:create`) |
| `projects` | a folder sessions are grouped under, per computer | `bridge`, `sessions.reorderProjects` | `path`, `position` (hand-placed order) |
| `catalogSyncs` | the last "list every session on disk" per computer | `bridge.beginCatalog/finishCatalog`, `bridge.connect/heartbeat`, the cron, `sessions.refresh` | one crok process per computer holds it (`hostId`) and keeps it current; `released` once that process is gone; `refreshAt` when someone last pressed Refresh |
| `events` | one transcript item | `bridge.pushEvents` | `seq` order, `key` for in-place updates (streaming text, tool status); a prompt's `attachments` |
| `commands` | a prompt / stop / info / answer / history / create / config request | viewers; `bridge.claim/complete` | `pending → delivered → done/failed`, `clientId` for idempotency; `interactionId` for an answer; `configId` for a config change; a prompt's `attachments` |
| `files` | an upload in the relay's file storage that a prompt or transcript item carries | `commands.sendPrompt`, `sessions.create`, `bridge.pushEvents` | owner, the session it belongs to, the storage's `sha256`; deleted with the session or its transcript (§2, "Photos and files") |
| `fileSweeps` | how far the hourly sweep of unclaimed uploads got | `files.sweep` | one row |
| `commandLists` | the slash commands a session (or, as a fallback, its computer) offers | `bridge.setCommands` | kept out of `sessions` so the list query does not re-send them |
| `sessionViews` | "someone has this session open" | `sessions.watch` | the bridge streams finely only while one is live |

Write-amplification rules (Convex re-runs a subscription whenever a document it read changes):

- Heartbeats touch `hosts`, which no viewer query reads. `devices.lastSeenAt` moves at most every 5 minutes.
  `online` flags flip only on change.
- Streaming text patches one `events` row; the `sessions` row changes only when an event is inserted (activity time,
  unread count) or a field actually changes (`upsertSession` diffs).
- The bridge flushes streamed text every ~0.75 s while someone watches the session and only at message boundaries
  otherwise.

A cron (`crons.ts`, every minute) marks hosts offline after 90 s without a heartbeat (their sessions go offline, the
device too if no other host is up), fails commands nobody picked up within 5 minutes, and drops expired sign-ins and
views. Daily, it drops the transcripts of sessions idle for 30 days (the sessions stay listed, and on the computer;
opening one reads the transcript again). A pinned session keeps its transcript however long it is idle.

### Projects and order

Every session belongs to a **project** on its computer: a crok worktree's source workspace, else the git root, else
the cwd (`projectPath`; the computer decides, the relay guesses the deepest known project holding the cwd until it
does). A project is named by its **key** `<deviceId>:<path>` and shown by its last path component.

Order, for projects in the list and for sessions in a project: items never placed by hand come first, most recently
active first; hand-placed ones follow by `position`. Pinned sessions lead their project. Reordering writes positions
for every item of that level (so later newcomers appear on top), and a subset reorder (one computer's projects) keeps
the others in place. "Sort by recent activity" clears the positions. The order lives on the relay, so the web and every
phone share it; Crok Desktop's own sidebar order is separate.

### Every session, not only running ones

A running crok (one per computer at a time) lists every session on disk — not hidden ones (subagents), headless runs,
unused husks, or sessions under the system's temp folder — and uploads that **catalog**: title, cwd, project, times,
model, last-turn summary. New ones arrive offline with `historyState: "none"`; sessions deleted on the computer are
dropped. When a viewer opens one (`sessions:watch`) while the computer is online, the relay queues a `history`
command; any crok there claims it, reads the transcript from disk (`x.ai/session/updates`, last 20 turns) and pushes
it (`historyState` → `requested` → `ready`). A request a crok claimed and did not finish within two minutes (it quit
meanwhile) is failed and asked again at the viewer's next `sessions:watch`.

The process whose upload went through **holds** the computer's catalog and keeps it current: every 30 s it lists the
sessions again (the listing is cached by file time, so this reads only what changed) and sends only what changed
since its last upload or update (`bridge:catalogUpdate`: sessions made, renamed or run elsewhere, and the ids of
deleted ones; nothing when nothing changed). So a session any crok on that computer made, ran or deleted, even one with
no bridge (a headless run, a crok signed out at the time), reaches every device within about half a minute, not at the
next upload. The holder lists everything again every 30 minutes, as a check. While it runs, no other process of that
computer lists the sessions; when it is gone (it quit, or stopped heartbeating), the relay marks the catalog
`released` and every crok there sees `catalogWanted` in its inbox: the first to ask (`bridge:beginCatalog`) uploads
the catalog and holds it from then on. A computer whose crok starts again therefore lists its sessions at once. An
older crok (without `catalog` in its `features`) uploads every 10 minutes and sends nothing in between; a current one
takes its catalog over after those 10 minutes.

**Refresh.** The web, the phones and Crok Desktop have a Refresh button for when a list looks stale.
`sessions:refresh` stamps `refreshAt` on the catalog of every online computer of the person; while `refreshAt` is
later than the last upload's start, every crok there sees `catalogWanted`, the holder too, and the first to ask
(`bridge:beginCatalog`, granted at once, however recently it listed, once an upload under way is done) lists every
session again: a full upload, which also drops sessions deleted there and corrects anything the relay missed. It
becomes the holder. `sessions:refreshState({since})` names the computers still listing; the button spins until none
is (at most 15 s: a crok that predates Refresh, alone on its computer, holds the catalog without answering it and lists
again only at its next check). Offline computers cannot list; the list keeps what they listed last.

### Prompts for sessions nobody runs

A session no crok process runs still takes prompts while its computer is online. `commands:sendPrompt` refuses only
when no crok on that computer can open sessions (`OFFLINE`: no online host with `canAdopt`). The inbox offers such a
prompt (`adopt: true`) to every crok of the computer; the first `claimCommand` makes that crok the session's runner at
once (`hostId`, `online`, `status: running`), so the next commands for the session (Stop, more prompts, answers) go to
it while it opens the session (§4, "Adopted sessions"). Stop for a session nobody runs fails the prompts no crok
picked up yet and is done at once; info is answered at once from the stored row (`result.stored: true`).

### Permission requests from any device

While a session waits on a permission request (run this command, edit that file), its runner publishes it as
`sessions.pending` (`{id, kind: "permission", title, detail?, toolKind?, options: [{optionId, name, kind}], at}`,
`bridge:setPending`) and sets the status to `waiting`. Any device answers with `commands:answer({sessionDocId,
interactionId, optionId})`; the first answer counts (an answer for a request that is no longer pending is `EXPIRED`).
For a session the computer shows, the computer asks too, and whichever answer comes first goes to the agent; the other
side drops its prompt (`x.ai/remote/permission_resolved {sessionId, toolCallId}` tells the TUI and Crok Desktop).

### Questions from any device

The agent's questions (`ask_user_question`: one or more questions, each with a few choices, single or multiple
choice, and room for the person's own words) are pending requests too: `kind: "question"`, with `questions:
[{question, multiSelect, options: [{label, description?}]}]` (at most 8 questions of at most 12 choices). `title` is
the first question (or "N questions from Crok"), `detail` lists every question with its choices, and `options` is the
single `{optionId: "skip", name: "Skip", kind: "reject_once"}`, so a client that predates questions still shows what
is asked and can let the agent go on. A current client shows each question with its choices (one pick, or several for
`multiSelect`) and a text field for an answer in the person's own words, then **Skip** and **Send**:

- `commands:answer({sessionDocId, interactionId, optionId: "answer", answers: [{question, selected: [label],
  text?}]})` answers. Every answer names one of the request's questions; `selected` holds labels of its choices (at
  most one unless `multiSelect`); `text` is the person's own words (at most 4,000 characters). An answer with neither
  is left out; a question left out counts as unanswered; at least one question must be answered (`INVALID`
  otherwise).
- `commands:answer({sessionDocId, interactionId, optionId: "skip"})` skips (the agent hears the person declined).

The first answer from any device counts, as for permissions; the computer's own question card goes away
(`x.ai/remote/permission_resolved` names the question's tool call). The command's `text` carries the answer as JSON
(`{"answers": […]}`, or `"skip"`). The agent hears it as if answered on the computer: the chosen labels, and the
person's words as their notes (a question answered in words only is "Other" plus the words).

### New sessions from any device

Any device starts a session in any project of any computer that runs crok: `sessions:create({deviceId, path, text?,
model?, effort?, clientId})`. `model` and `effort` pick from that computer's `devices:models` (its own providers and
models); they are checked there when the relay has the list and applied by its crok before the first prompt, so a
session started from a phone or the web need not run its first turn on the default model. The relay adds the session
at once — `sessionId: "pending:<clientId>"`, `starting: true` in rows and in `sessions:get`, `cwd` = `projectPath` =
`path`, title from the prompt's first line (else "New session"), its model and thinking level, status `running` with a
prompt and `idle` without, and `startedFrom` (`{kind: "phone" | "web" | "computer", name, at}`: the device that started
it) — and a `create` command carrying the prompt and those choices. `startedFrom` stays with the session: the
computer's own TUI and Crok Desktop list such sessions with theirs (§4, "Sessions on other computers", `here`). The caller opens the session
right away (its own prompt shows optimistically, ticks from `commands:forSession`, which lists `create` commands with
text like prompts).

The inbox offers a `create` command to every crok of that computer with `canAdopt` (like a prompt for a session nobody
runs). The first to claim it becomes the session's runner, opens a new crok session in `path` (`session/new`), hidden
from its front end like an adopted session, and swaps the placeholder id for the real one (`bridge:bindSession`); from
then on it is an ordinary adopted session: the prompt runs as `remote-<commandId>` and the command is `done` when the
turn ends (at once, with `result.sessionId`, without a prompt). If the computer cannot open it, the command fails, the
session gets status `error` and an error item, and a later prompt to it tries again (a prompt to an offline `pending:`
session becomes a `create`). Catalog uploads never drop `pending:` sessions.

`OFFLINE` when no crok there can open sessions; `INVALID` for a relative path.

Older crok processes (before 2026-10-16) cannot parse the new command types: a host lists what it handles in
`bridge:connect`'s `features` (`["create", "config"]`), and `create` / `config` commands go only to hosts that list
them. With only older crok running on a computer, `sessions:create` and `commands:setConfig` fail with a message
asking to update crok there, and `sessions:get`'s `models` stays null (older crok does not publish them). Any folder of that computer works, not
only listed projects (the clients offer the projects; the TUI and Crok Desktop also the folder of an open session).

### Model and thinking level

Each crok process publishes what it can run (`bridge:setModels`, on sign-in and when its catalog changes) into its
computer's `modelLists` row: `[{id, name, description?, efforts: [{id, name, value?, description?}], defaultEffort?}]`, the
computer's own choices (its providers, its sign-ins). The list is ordered for pickers: the computer's default model,
then its own providers' models, then OpenRouter's (crok lists those first; with OpenRouter signed in a computer has about
500 models). Up to 1,000 models (the first relay took 200 and refused longer lists, so such a computer offered no
choice at all); the relay drops descriptions, then the end of the list, to keep a row under 600 kB.

Clients read a computer's list from `devices:models({deviceId})`, a subscription of its own that changes only with the
list (null while the computer is offline or before its crok published one). `sessions:get` still embeds it as `models`
for clients from before, but only a list of at most 200 (`embeddedModels`): that query re-runs with every transcript
item, and a long list would go with each. Clients fall back to that copy only when `devices:models` fails (an older
relay). The session's current `model` and `effort` stay on `sessions:get`. The session's `model` is named as the
list names it: crok maps a session's model to its catalog key before it sends it (`bridge:upsertSession`,
`bridge:catalogBatch` and `catalogUpdate`; the way it resolves a resumed session's model), since sessions keep the
model as the provider calls it (`claude-sonnet-5-5` for `anthropic/claude-sonnet-5-5`). Crok before 2026-11-11 sent
the provider's name, which clients find by the list id without its provider (mobile/DESIGN.md "Model and thinking
level"). A model with an empty `efforts` has no thinking level. An effort's `id` is what `commands:setConfig` takes; its `value` is
the level it stands for (`low`, `high`, …), which is what the session's `effort` holds: the current choice is the one
whose `value ?? id` equals `effort`. `defaultEffort` is an `id`.

`commands:setConfig({sessionDocId, configId: "model" | "reasoning_effort", value})` changes it, as if picked on the
computer (`session/set_config_option`). For a session nobody runs, the first crok there to claim it opens it hidden
(as for a prompt) and applies it. The command's `result` is `{model, effort}` after the change; the session row follows
through the usual upsert. Values are checked against `models` when the relay has them (`INVALID`).

A session started from another device can carry the same choice (`sessions:create`'s `model` and `effort`, from
`devices:models`), which its crok applies after opening it and before its first prompt; `effort` is an option id or the
level it stands for, and the session row holds the level. `devices:models({deviceId})` returns a computer's list
before any session exists (the same shape as `sessions:get`'s `models`; null while it is offline).

Crok up to 2.0.0 handles `create` but ignores its `model` and `effort`: it starts the session on its own default. So a
`create` that carries a choice (from `sessions:create`, or a prompt or retry that reopens a failed `pending:` session)
goes only to hosts that apply it: those listing `setup` in `features`, or `git` (crok 2.0.1 and 2.0.2 apply the choice
without saying so, and are the first to list `git`). The inbox does not offer it to the others and they cannot claim
it, so with an old and a new crok on one computer the new one starts it. With only older crok there, the call fails
`OFFLINE` ("Update crok on … to start a session there with a chosen model or thinking level"), rather than starting
the session on the default; one on Default still starts on any crok that handles `create`.

### Photos and files

A prompt from any device can carry photos and files (at most 10, each at most 20 MB), and they show in every
device's transcript. They travel through Convex file storage:

1. The device asks `files:uploadUrl` for an upload URL and `POST`s the file's bytes there with its `Content-Type`
   (Convex answers `{storageId}`). An image also gets a small thumbnail upload (`thumbId`, §5 "Photos and files in
   prompts").
2. It names the uploads in `commands:sendPrompt` / `sessions:create` (`attachments: [{storageId, thumbId?, name,
   width?, height?}]`, in order; the text may then be empty). The relay **claims** each one for the session: it must
   exist, fit the limit and not belong to another person; its type and size are read from the stored file, not from
   the client. Each is recorded in `files` (owner, session, the storage's SHA-256) and the command carries the
   attachments: `{storageId?, thumbId?, name, mimeType, size, kind: "image" | "file", width?, height?}`. `kind` is
   `image` only for PNG, JPEG, GIF and WebP (what models read); anything else is a `file`.
3. The computer's inbox gives each attachment a download `url` (and `thumbUrl`). Its crok downloads them and passes
   images to the model as image content and files as files on its disk (§4, "Photos and files").
4. The prompt's transcript item (`kind: "user"`) carries the same `attachments`; every query that returns items
   (`sessions:transcript`, `sessions:events`) and `commands:forSession` adds `url` and `thumbUrl` (null once the
   upload is gone). A prompt typed on the computer with images (TUI, Crok Desktop) is mirrored the same way: its crok
   uploads the images and sends the item with them; a file attached there (a path on the computer) is listed by name
   without an upload (no `storageId`).

Only crok that passes them on gets such a prompt: hosts list `attachments` in `bridge:connect`'s `features`, the
inbox offers a prompt or `create` with attachments only to those, and with only older crok on the computer the call
fails `INVALID` ("Update crok on … to send photos and files there"). Text-only prompts are unchanged, and clients send
`attachments` only when there are some (an older relay refuses the unknown argument).

Lifetime: an upload no prompt claims within a day is deleted (`files:sweep`, hourly). A session's files are deleted
with the session (`sessions:remove`, a session deleted on its computer) and with its transcript after 30 idle days;
an item whose upload is gone keeps its name, with `url: null`. A crok re-reading a transcript from disk (history,
backfill) finds the images it uploaded before by SHA-256 (`files:known`) and links them again instead of uploading
them twice.

Storage URLs are unguessable capabilities: anyone holding one can read the file, so they are handed only to the
session's owner (viewers) and its computer (inbox). They are stable, so clients cache by `storageId`.

### Slash commands

A session's slash commands — crok's own (`compact`, `context`, `memory`, …), skills and workflows, as the agent
advertises them (ACP `available_commands_update`) — are published per session (`bridge:setCommands`, only when they
change) into `commandLists`, with a copy per computer as the fallback for sessions no crok runs. `sessions:commands`
returns `{commands: [{name, description, hint?}], source: "session" | "computer" | "none"}`. Such a command is sent as an
ordinary prompt (`/compact`, `/review-pr 42`); crok resolves it on the computer.

Clients add their own commands in front of them, handled on the device: `/new [prompt]` (a session in the same
project), `/model [name]`, `/think [level]`, `/stop`, `/info` (§5, "Commands in the composer").

## 3. API (the contract every client codes against)

All errors are `ConvexError<{ code, message }>` with `code` one of `UNAUTHENTICATED`, `REVOKED` (sign the device out
locally), `FORBIDDEN`, `NOT_FOUND`, `OFFLINE`, `INVALID`, `EXPIRED`, `NOT_CONFIGURED`. Numbers are JSON numbers
(`v.number()`, float64): native clients must send `Double`, not `Int`. Viewer functions take `sessionDocId` and
`commandId` as plain strings: a malformed or foreign id is `NOT_FOUND`.

### Sign-in (no auth needed for `start`, `poll`, `refresh`, `logout`)

| function | args | returns |
|---|---|---|
| `deviceAuth:start` (mutation) | `kind: "computer"\|"phone", name, platform, client` | `deviceCode, userCode, verificationUrl\|null, verificationUrlComplete\|null, expiresAt, interval` |
| `deviceAuth:poll` (mutation) | `deviceCode` | `{status:"pending"\|"denied"\|"expired"}` or `{status:"approved", deviceId, refreshToken, accessToken, accessTokenExpiresAt, user:{name,email,imageUrl}}` |
| `deviceAuth:refresh` (mutation) | `refreshToken` | `deviceId, accessToken, accessTokenExpiresAt` — throws `REVOKED` |
| `deviceAuth:logout` (mutation) | `refreshToken` | `null` |
| `deviceAuth:pendingLogin` (query, signed in) | `userCode` (any case/spacing) | `null` or `{userCode, kind, name, platform, client, createdAt, expiresAt, status: pending\|approved\|denied\|consumed\|expired}` |
| `deviceAuth:approve` / `deny` (mutation, signed in) | `userCode` | `{deviceId, kind, name}` / `null` |

Native clients may call these over Convex's HTTP API (`POST <deployment>/api/mutation` with
`{"path":"deviceAuth:refresh","args":{…},"format":"json"}` → `{"status":"success","value":…}` or
`{"status":"error","errorMessage","errorData"}`), which avoids re-entering the WebSocket client from its own auth
callback.

### Account and devices (signed in: web user or device)

| function | args | returns |
|---|---|---|
| `users:ensure` (mutation, web) | — | `{userId, name, email, imageUrl}` |
| `users:me` (query) | — | `null` or `{userId, name, email, imageUrl, device: null\|{deviceId, kind, name, platform, client}}` |
| `devices:list` (query) | — | `[{_id, kind, name, platform, client, createdAt, lastSeenAt, online, isCurrent, liveSessionCount}]` current first |
| `devices:models` (query) | `deviceId` | `null` or `[{id, name, description?, efforts, defaultEffort?}]` — what that computer can run (§2, "Model and thinking level"): the list every client's model and thinking pickers read, for new and open sessions alike; null while it is offline |
| `devices:rename` (mutation) | `deviceId, name` | `null` |
| `devices:revoke` (mutation) | `deviceId` | `null` |
| `devices:revokeOthers` (mutation) | — | `{count}` |

### Sessions and transcript (viewers)

| function | args | returns |
|---|---|---|
| `sessions:groups` (query) | — | `[{key, deviceId, deviceName, deviceOnline, deviceLastSeenAt, path, name, placed, lastActivityAt, sessions: [row]}]` (`deviceLastSeenAt` only while offline) — the main list: non-archived sessions grouped by project, both levels in list order (above) |
| `sessions:list` (query) | `archived?: boolean` | `[row]` flat, pinned first, then newest (the Archived tab) |
| `sessions:get` (query) | `sessionDocId` | `{…row fields, effort, gitBranch, devicePlatform, createdAt, plan:[{content,status}], usage: null\|{inputTokens, outputTokens, cachedTokens, reasoningTokens, costUsd, contextTokens, contextWindow, outputTokensPerSecond}, eventSeq, pending: null\|{id, kind: "permission"\|"question", title, detail?, toolKind?, options:[{optionId, name, kind}], questions?: [{question, multiSelect, options:[{label, description?}]}], at}, models: null\|[{id, name, description?, efforts:[{id, name, value?, description?}], defaultEffort?}]}` — `models` only for lists of at most 200 (older clients); current clients read `devices:models` |
| `sessions:create` (mutation) | `deviceId, path, text?, model?, effort?, clientId` (UUID), `attachments?` | `{sessionDocId, commandId}` — a new session in `path` on that computer, with its model/thinking level from `devices:models` (§2, "New sessions from any device"); same `clientId` → same session; `attachments` as for `commands:sendPrompt` (the first prompt may be photos and files alone); `OFFLINE`, `INVALID`, `NOT_FOUND` (not one of your computers), `FORBIDDEN` (a phone) |
| `sessions:commands` (query) | `sessionDocId` | `{commands:[{name, description, hint?}], source: "session"\|"computer"\|"none"}` — the agent's slash commands, without the leading `/` |
| `sessions:reorderProjects` (mutation) | `keys: string[]` | `null` — some project keys in their new order (all, or one computer's) |
| `sessions:reorderSessions` (mutation) | `projectKey, sessionDocIds: string[]` | `null` — some of the project's sessions in their new order |
| `sessions:resetOrder` (mutation) | `projectKey?` | `null` — with a key: that project's sessions back to newest first; without: the projects |
| `sessions:refresh` (mutation) | — | `{asked, offline, at}` — Refresh (§2, "Every session, not only running ones"): every online computer lists all its sessions again now; `asked` = those computers, `offline` = the ones that cannot (their sessions stay as last listed), `at` for `refreshState` |
| `sessions:refreshState` (query) | `since` (`refresh`'s `at`) | `{pending: [deviceId]}` — the online computers still listing for that refresh; empty = done. Clients stop waiting after 15 s |

A **row** is `{_id, sessionId, title, cwd, model, gitBranch, usage, status, online, app, deviceId, deviceName,
deviceOnline, preview, previewKind, lastActivityAt, pinned, archived, unread, plan: null|{done,total}, projectKey,
projectPath, projectName,
historyState: null|"none"|"requested"|"ready", starting, startedFrom: null|{kind, name, at}}`; `starting` = made by
`sessions:create` and not open on its computer yet; `startedFrom` = the device that started it there (`sessions:create`:
`kind` `phone`, `web` or `computer`, its `name`, and when), null for a session started on its computer. `historyState` `none`/`requested` with no events: the transcript is
still only on the computer — show "Loading from <computer>…" while `deviceOnline`, else "<computer> is offline; this
session's history shows once crok runs there".
| `sessions:events` (paginated query) | `sessionDocId, paginationOpts:{numItems, cursor}` | `{page:[event], isDone, continueCursor}` newest first — every field of every item (the web, crok's viewer) |
| `sessions:transcript` (query) | `sessionDocId, afterSeq?, throughSeq?, limit?` | `{events:[event], more}` newest first — the items with `afterSeq < seq <= throughSeq`, at most `limit` (default 40, ≤ 200) and about 400 000 characters; thoughts and tool calls without `text` (a tool without a title gets its detail's first line as `title`); `more`: older items in the range than returned. The phones' window (below, "Loading long transcripts") |
| `sessions:markRead` / `watch` (mutation) | `sessionDocId` | `null` — call `watch` on open and every 60 s (it also fetches a listed session's transcript) |
| `sessions:setPinned` / `setArchived` (mutation) | `sessionDocId, pinned\|archived` | `null` |
| `sessions:remove` (mutation) | `sessionDocId` | `null` (offline sessions only) |

An **event** is `{_id, seq, key, kind, text, title?, toolKind?, status?, origin?, commandId?, fromLabel?, attachments?,
at}`:

- `kind: "user"` — a prompt; `origin: "remote"`, `commandId` and `fromLabel` (the sender: a device name or "Web")
  when it came from a phone or the web. `attachments` (absent when none): the photos and files sent with it, in
  order, each `{storageId?, thumbId?, name, mimeType, size, kind: "image"|"file", width?, height?, url: string|null,
  thumbUrl: string|null}` (§2, "Photos and files"); `text` may be empty when there are attachments.
- `kind: "assistant"` — Markdown reply text (may still be streaming: same `key`, growing `text`).
- `kind: "thought"` — reasoning summary; show collapsed.
- `kind: "tool"` — `title` (e.g. `Run cargo test`), `toolKind` (`read`, `edit`, `delete`, `move`, `search`,
  `execute`, `think`, `fetch`, `other`), `status` (`pending`, `in_progress`, `completed`, `failed`), `text` = short
  detail (command, path, output tail).
- `kind: "system"` — a turn marker or notice (`status` carries the stop reason: `end_turn`, `cancelled`, `max_tokens`,
  `refusal`, …); `kind: "error"` — a failure line.

#### Loading long transcripts (iOS, Android)

A session mirrored for weeks holds thousands of turns, and one thought or tool output can be 32 000 characters.
Convex re-sends a query's whole answer whenever anything it read changes, so the phones keep the transcript as a
**window of seq ranges** over `sessions:transcript`, each range its own live query, sized so a change re-sends little:

- **Open:** `{limit: 40}` (the newest 40). On its first answer, with `L` its oldest `seq`: the **live end** becomes
  `{afterSeq: L − 1, limit: 200}` (everything from `L` on, growing as items arrive); keep showing the first answer
  until it answers, then drop that query. An empty session keeps `{limit: 40}` as its live end until items arrive.
- **Older:** reaching the top asks `{throughSeq: O − 1, limit: 60}`, `O` the oldest `seq` loaded; `more` false on
  the oldest part = the beginning of the session.
- **Split the live end** once it holds more than 80 items or more than 200 000 characters of text: with `S` the
  `seq` of its 40th newest item (or its middle item, by text), subscribe `{afterSeq: L − 1, throughSeq: S − 1,
  limit: 200}` (a fixed part) and `{afterSeq: S − 1, limit: 200}` (the new live end), and drop the old live end once
  both have answered. A streamed reply then re-sends only the live end, never the whole loaded transcript.
- **Start over** (from **Open**, keeping what shows until the new answer) when the live end answers `more: true`
  (more arrived than it holds, e.g. after the phone slept) or a part that had items answers none (the computer
  replaced the transcript: `bridge:pushEvents` with `replace`).
- Items are merged by `_id` (a part's newer answer wins); parts never overlap, gaps never appear (seq only grows).
- Thoughts and tool calls show their status only (mobile/DESIGN.md "Thinking and tool calls"), which is why
  `sessions:transcript` leaves their text out.

`sessions:transcript` reads only the items (each carries its session's `userId`), not the session row, so a part
nothing changes is never re-run; only the live end is, as items arrive or stream.

Session `status`: `idle`, `running` (a turn is in progress: show Stop), `waiting` (the agent asked a question or a
permission; `pending` holds the request any device can answer), `error`. `online: false` = no crok process
runs it now; it still takes prompts while `deviceOnline` (its computer opens it). Clients gate the composer on
`deviceOnline`.

### Commands (viewers)

| function | args | returns |
|---|---|---|
| `commands:sendPrompt` (mutation) | `sessionDocId, text, clientId` (UUID), `attachments?: [{storageId, thumbId?, name, width?, height?}]` (≤ 10, from `files:uploadUrl`) | `{commandId}`; same `clientId` → same command; `text` may be empty with attachments; throws `OFFLINE` only when no crok on its computer can take it, `INVALID` for an upload that is gone or too big, or a computer whose crok cannot take attachments yet, `FORBIDDEN` for someone else's upload |
| `commands:stop` (mutation) | `sessionDocId` | `{commandId}` (done at once for a session nobody runs) |
| `commands:requestInfo` (mutation) | `sessionDocId` | `{commandId}`; the answer arrives in `commands:get(...).result` (at once, `stored: true`, for a session nobody runs) |
| `commands:git` (mutation) | `sessionDocId, request` (JSON) | `{commandId}`; any crok on the computer that knows `git` runs `{op: "graph"\|"branches"\|"files"\|"diff"\|"workspace"\|"workspace_diff"\|"signature"\|"switch"\|"create", …}` in the session's folder and puts its answer in `result` (`INVALID` until crok there is updated; `OFFLINE`) |
| `commands:answer` (mutation) | `sessionDocId, interactionId, optionId, answers?: [{question, selected: [label], text?}]` | `{commandId}`; a permission takes one of its `options`; a question takes `"answer"` with `answers`, or `"skip"` (§2, "Questions from any device"); throws `EXPIRED` when that request is no longer pending, `INVALID` for an answer that does not fit the request |
| `commands:setConfig` (mutation) | `sessionDocId, configId: "model"\|"reasoning_effort", value` | `{commandId}`; `result` = `{model, effort}` once done; `INVALID` for a value not in `models`; `OFFLINE` |
| `commands:get` (query) | `commandId` | the command row or `null` |
| `commands:forSession` (query) | `sessionDocId` | recent prompts `[{_id, type, clientId, text, status, error, fromLabel, fromDeviceId, mine, attachments, createdAt, updatedAt}]` (`type` `prompt`, or `create` for the first prompt of a new session); `mine` = sent by this caller; `attachments` as on an event (with `url`/`thumbUrl`), `[]` when none |
| `commands:retry` / `discard` (mutation) | `commandId` | `null` |

An info `result` is `{ model, effort, cwd, gitBranch, title, createdAt, outputTokensPerSecond, usage: {inputTokens,
outputTokens, cachedTokens, reasoningTokens, costUsd}, context: {used, window}, messages, sessionId }` (fields may be
missing).

Prompt status ticks (Telegram's clock → ✓ → ✓✓ → red "!"): `pending` = not yet picked up; `delivered` = the
computer accepted it (it is in the transcript or queued behind the running turn); `done` = its turn finished;
`failed` = `error` says why (offline, busy, rejected). A viewer shows its own prompt optimistically from the moment
of sending (keyed by `clientId`) until the transcript holds the user event whose `commandId` matches.

### Files (signed in: web user or device)

| function | args | returns |
|---|---|---|
| `files:uploadUrl` (mutation) | — | `{url}` — `POST` one file's bytes there (header `Content-Type`, body the bytes); the answer is `{storageId}`. Valid for an hour; one URL per file |
| `files:known` (query, computers) | `sessionId` (crok's own id, a session of this computer), `sha256: string[]` (≤ 100, base64 SHA-256 as Convex stores it) | `{[sha256]: {storageId, thumbId: string\|null}}` — the session's uploads the relay still holds, so a transcript re-read from disk links its images (and their thumbnails) again |

### o11y (allowlisted viewers; the phones' o11y tab)

Added 2026-10-26 for the phones' dev builds (mobile/DESIGN.md "o11y"). The relay reads its owner's Grafana Cloud stack
with a read-only service-account token and hands the phones finished **pages**: the LLM Observability dashboards
(`observability/grafana-llm`), crok's evaluation and guards (`observability/agento11y`, `evals/`) and Agent
Observability. The phones never see the token, a query or a dashboard; they draw blocks.

| function | args | returns |
|---|---|---|
| `o11y:page` (query) | `page, range?, lang?` | `{state: "ok", page: Page\|null, builtAt\|null, refreshing, error\|null}`, or `{state: "forbidden"}` / `{state: "unconfigured"}` |
| `o11y:refresh` (action) | `page, range?, lang?, force?` | `{status: "built"\|"fresh"\|"busy"\|"failed", builtAt\|null, error\|null}` |

- **Access.** The Convex environment of the deployment holds `GRAFANA_URL` (the stack, e.g.
  `https://narrowgrotto289.grafana.net`), `GRAFANA_TOKEN` (a Viewer service-account token, `glsa_…`) and
  `O11Y_VIEWERS` (comma-separated: `users` ids, Clerk subjects or emails of the accounts allowed to see it). Without
  a token (or URL) every caller gets `unconfigured`; a caller not on the list gets `forbidden`, as does anyone when the
  list is empty. A page holds the stack's conversation titles and spend, so nobody else may read it.
  `relay/scripts/o11y-setup.sh dev|prod` makes the service account and token with gcx and sets the three variables.
- **Cache.** `o11yPages` keeps the last page per `page|range|lang` (`builtAt`, `refreshing` since, `error`). The
  query only reads it, so opening a screen is instant; `refresh` rebuilds it from Grafana when it is older than 90 s
  (`fresh` otherwise; `force` lowers that to 10 s), and only one refresh per key runs at a time (`busy`, for 60 s).
  A failed build keeps the old page and stores `error`. Pages are the same for every allowed viewer.
- **Arguments.** `page` is a page id; `range` one of the page's `ranges` (else its default); `lang` `en`, `zh`, `ja`,
  `es`, `fr` or `de` (else `en`). An unknown page is `NOT_FOUND`.

**Page** (JSON, at most ~200 kB):

```
{ id, title, subtitle?, range, ranges: ["1h","6h","24h"] | ["24h","7d","14d"] | [], url?, builtAt,
  sections: [{ title?, footer?, block }] }
block =
  { kind: "stats",   items: [{ label, value: number|null, unit, change?: number|null, better?: "up"|"down"|"none" }] }
| { kind: "chart",   style: "line"|"bars", stacked?, unit, step (ms),
                     series: [{ name, slot (0 = Other, 1–8), total: number|null, dashed?, points: [[ms, number|null]] }],
                     more? }
| { kind: "ranking", unit, rows: [{ label, value, slot?, detail?: chip[], change?, better? }], more?, empty }
| { kind: "list",    rows: [{ title, detail?: chip[], value?: {v, u}, time?: ms, status?: "ok"|"warn"|"bad"|"info",
                              page? }], empty }
| { kind: "links",   rows: [{ page, title, subtitle?, icon, color: "#RRGGBB", value?: {v, u} }] }
| { kind: "note",    text }
| { kind: "error",   message }
chip = { t: text } | { v: number, u: unit, s?: suffix }
unit = "usd" | "count" | "tokens" | "ratio" | "seconds" | "ms" | "bytes" | "perMin" | "tps"
```

Text is already in `lang`; numbers are raw (the phones format them). A chart keeps at most 6 series (the largest by
`total`) and folds the rest into "Other" (slot 0) for `bars`, or drops them (`more`) for `line`. Series that mean an
outcome keep one slot everywhere (passed, completed, pass: 3 aqua; warn, cancelled, interrupted: 4 yellow; failed,
error, deny: 8 red); the others take the free slots in alphabetical order, so a series keeps its colour as long as the
set does. Totals per step (spend, calls, tokens per step) are stacked `bars`; rates, durations and ratios are lines.
Charts carry ≤ 150 points.

**How a page is built** (`convex/lib/o11y/`): each page is a spec of blocks. A dashboard block names a panel of a
live Grafana dashboard by title; the relay fetches the dashboard (`/api/dashboards/uid/<uid>`), fills its variables
with their defaults, runs the panel's own queries through `/api/ds/query` (so the phone shows the numbers Grafana
shows, Claude's estimated spend and all) and reads them the way the panel does: totals over the range (stat panels
summing a range, ranked tables, pies), the last value (instant stats), the week-over-week pair (value and change), a
ratio of two totals (calculated fields), series after the panel's renames with same-named series added up
(time series), span rows (span tables). Chart queries get a round step of range / 120 for lines and range / 48 for
bars (30 s at least; a 24-hour bar chart has a bar per 30 minutes) instead of the dashboard's; a panel's fixed
interval ("1d") stays; totals keep the dashboard's step. An additive series (spend, counts, tokens) is filled with 0
on that step grid, since Tempo leaves out the steps without spans. Other blocks run their own PromQL (evaluation scores, guard outcomes,
judge cost, crok's harness metrics, SLO SLIs) or read the Agent Observability plugin
(`/api/plugins/grafana-agento11y-app/resources/query/agents`, `…/query/conversations`, `…/eval/experiments`), the
SLO plugin (`/api/plugins/grafana-slo-app/resources/v1/slo`) and the alert rules (`/api/prometheus/grafana/api/v1/rules`).
A block whose queries fail becomes an `error` block; the page still builds. Panels run 4 at a time.

| page | from | ranges (default) | what it shows |
|---|---|---|---|
| `home` | the pages below | `24h` only | spend, calls, tokens and failures today (LLM Overview's stats), spend per day for 14 days, then links: Dashboards, Evaluation, Agent Observability (its conversation count leaves out what `conversations` does) |
| `overview` | `llm-overview` | 1h 6h 24h (24h) | at a glance, week over week, spend per day by provider, requests per minute, latency p50/p95, spend and requests by model, latest calls |
| `claude` | `llm-claude-platform` | 1h 6h 24h | requests, estimated spend, tokens, cache hit rate, latency, errors, spend by model, token mix, stop reasons, latest requests |
| `openrouter` | `llm-openrouter` | 1h 6h 24h | requests, spend, cost per request, cached share, spend by model, upstream provider and API key, finish reasons, latest generations |
| `crok` | `llm-crok` | 1h 6h 24h | Codex, GLM and DeepSeek: at a glance, week over week, spend by model and provider, time to first token, failures, machines, latest calls |
| `harness` | `llm-crok-harness` | 1h 6h 24h | turns, completion, turn time, calls and tool runs per turn, turns by outcome and model, tools, latest and failed turns, failed tool runs |
| `history` | `llm-history` | 24h 7d 14d (14d) | recorded spend, requests, tokens and error rate, week over week, spend and requests per day (and 7 days earlier), spend by price group |
| `explorer` | `llm-request-explorer` | 1h 6h 24h | the saved searches: failed, slowest, expensive, cut off, huge prompts, cache misses |
| `evaluators` | Prometheus `agento11y_eval_*` | 24h 7d 14d (7d) | scores, pass rate, failed scores, judge spend, pass rate by evaluator, scores per day, failed scores by model, by rule |
| `guards` | Prometheus `agento11y_hook_*`, `crok_guard_checks_total` | 24h 7d 14d (7d) | checks, warns, warns by guard, checks per day, crok's own flagged checks |
| `experiments` | plugin `eval/experiments`, Prometheus `agento11y_tag_eval_run` | 24h 7d 14d (14d) | published experiment runs, and the eval runs seen in the traffic (calls, tokens, failures) |
| `agents` | plugin `query/agents`, Prometheus `gen_ai_client_*`, `agento11y_generation_cost_usd_total` | 24h 7d 14d (24h) | every agent (generations, versions, last seen), calls and cost by agent, calls per hour, time to first token; `claude-platform` counted without its copies of crok's calls (the annotations `observability/agento11y/stack.py duplicates --label` puts on them, summed from `query/conversations?has_annotations=true`) |
| `conversations` | plugin `query/conversations` | none | the 30 most recent titled conversations (title, generations, last activity); conversations titled by their id left out: lone calls, and Claude Platform's trace of one crok turn |
| `slos` | SLO plugin, `grafana_slo_*` | none | each SLO's 28-day SLI against its objective and the error budget left, per provider |
| `alerts` | alert rules | none | crok's alert rules and their state, the recording rule groups' health |

### Bridge (linked computers only)

| function | args | returns |
|---|---|---|
| `bridge:connect` | `instanceId, app: tui\|desktop\|cli, appVersion, pid?, canAdopt?, features?` | `{hostId, deviceId, serverTime, features}` — the answer's `features`: what this relay takes beyond the first one's (`attachments` on transcript items; crok sends none to a relay without it); the argument's `features`: command types beyond the first relay's it handles (`create`, `config`, `git`), `setup` when it applies a `create` command's model and thinking level (§2, "Model and thinking level"), `catalog` when, holding its computer's catalog, it sends what changes (`catalogUpdate`), and `attachments` when it passes a prompt's photos and files on (§2, "Photos and files") |
| `bridge:heartbeat` | `hostId` | `{serverTime}` (every 30 s) |
| `bridge:disconnect` | `hostId` | `null` |
| `bridge:upsertSession` | `hostId, sessionId, fields:{title?, cwd?, model?, effort?, gitBranch?, status?, preview?, previewKind?, plan?, usage?, createdAt?, lastActivityAt?, projectPath?}` | `{sessionDocId, eventSeq, created}` |
| `bridge:setBranch` | `hostId, sessionId, branch` | `null` — the branch a git command on that computer checked out, for a session another process may run (it does not mark the session open) |
| `bridge:closeSession` | `hostId, sessionId` | `null` |
| `bridge:pushEvents` | `hostId, sessionDocId, replace?, onlyExisting?, events:[{key, kind, text, title?, toolKind?, status?, origin?, commandId?, attachments?, at}]` (≤100), `preview?, previewKind?` | `{eventSeq}` — also for an offline session of this computer (history); `attachments` as stored (`{storageId?, thumbId?, name, mimeType, size, kind, width?, height?}`, no URLs): uploads are claimed for the session, files without `storageId` kept by name; `onlyExisting` updates items already there and adds none |
| `bridge:inbox` (query) | `hostId` | `{commands:[{_id, sessionDocId, sessionId, cwd, type, text, interactionId, configId, model, effort, adopt, fromLabel, fromKind, attachments, createdAt}], views:[{sessionDocId, sessionId, until}], hosted:[sessionId], serverTime}` — `attachments`: a prompt's or `create`'s photos and files with their download `url`/`thumbUrl` (`[]` when none; only hosts listing `attachments` get commands with some); `type: "history"` for offline sessions goes to every host of the computer; a prompt or config change for one (`adopt: true`) and every `create` (`cwd` = the folder, `text` the prompt or null, `model`/`effort` the chosen options or null) to every host with `canAdopt` (one with a choice only to hosts that apply it: `setup` or `git` in `features`); `hosted` = the sessions the relay has this host running; `catalogWanted`: no crok keeps this computer's catalog (the holder is gone, or there never was one), or someone pressed Refresh since the last listing began, so ask `beginCatalog` now (the holder too) |
| `bridge:setPending` | `hostId, sessionId, pending?` | `null` — the session's permission request, or none (absent) once answered or gone |
| `bridge:beginCatalog` | `hostId` | `{syncId}` or `null` (another running host holds the catalog and keeps it current, did it lately, or is doing it; the holder itself again after 30 min, an older one after 10; after a Refresh, any host at once unless an upload is under way) — a grant makes this host the holder |
| `bridge:catalogBatch` | `hostId, syncId, sessions:[{sessionId, title, cwd, projectPath, createdAt, lastActivityAt, model?, effort?, gitBranch?, preview?}]` (≤100) | `{added}` |
| `bridge:finishCatalog` | `hostId, syncId, sessionIds: string[]` (all listed) | `{removed}` — offline sessions of this computer not listed are dropped, at most 500 per upload (the rest at its next full listing) |
| `bridge:catalogUpdate` | `hostId, syncId, sessions:[catalog entry]` (≤100), `removed: string[]` (≤500) | `{added, removed}` — what changed on disk since the holder's last upload or update; `EXPIRED` once another host holds the catalog |
| `bridge:claimCommand` | `hostId, commandId` | `boolean` — claiming a prompt, config change or create for a session nobody runs makes this host its runner |
| `bridge:bindSession` | `hostId, sessionDocId, sessionId` | `{sessionDocId, eventSeq}` — the crok session this host opened for a claimed `create` replaces the `pending:` id |
| `bridge:setModels` | `hostId, models:[{id, name, description?, efforts:[{id, name, value?, description?}], defaultEffort?}]` (≤1,000, in picker order) | `null` — written only when it changed; descriptions, then the list's end, are dropped above 600 kB |
| `bridge:setCommands` | `hostId, sessionId, commands:[{name, description, hint?}]` (≤500) | `null` — the session's slash commands (and this computer's fallback copy) |
| `bridge:completeCommand` | `hostId, commandId, status: done\|failed, result?, error?` | `null` |

## 4. The bridge (computer side)

Both front ends host the same ACP agent, `MvpAgent` (`xai-grok-shell/src/agent/mvp_agent`):

- the TUI runs it in-process on its `acp-agent-worker` thread (`xai-grok-pager/src/acp/spawn.rs`);
- Crok Desktop runs one `crok agent stdio` process per open task (`xai-grok-shell/src/agent/app.rs`,
  `spawn_agent_local`).

The bridge is started right there, on the agent's `LocalSet`, holding an `Rc<MvpAgent>`. It needs no transport of its
own into the agent:

- **Outgoing** (agent → front end): the agent's gateway channel is wrapped by a tee that forwards every message
  unchanged and hands the bridge a copy of session notifications (`session/update`: message / thought chunks, tool
  calls and updates, plan; `_x.ai/session_notification`: turn completed, pending interaction, title generated, model
  changed, usage).
- **Incoming** (front end → agent): the agent handed to the connection is wrapped (like `RequestLog`) so the bridge sees
  `session/new`, `session/load`, `session/prompt` and `session/cancel` — the user's own prompts, which Crok Desktop does
  not ask the agent to echo.
- **Commands**: a phone's prompt becomes `MvpAgent::prompt` with prompt id `remote-<commandId>` (an ordinary user
  origin, so the TUI adopts the turn and shows it like a typed one); stop becomes `MvpAgent::cancel`; info calls the
  `x.ai/session/info` and `x.ai/session/usage` extension methods. Before running a remote prompt the bridge sends the
  front end `_x.ai/remote/prompt { sessionId, promptId, text, from }` so Crok Desktop can show the prompt and its
  running state; the TUI already gets the prompt through its user-message echo.
- A prompt that arrives during a running turn waits in the bridge and runs when the turn ends (status `delivered`).

Network I/O runs on its own thread with its own Tokio runtime (`crok-remote`: the Convex Rust client over WebSocket
for subscriptions and mutations, reqwest for the token endpoints). The agent side and the network side talk over
channels, so a slow network never stalls the agent.

Mirror writes go out one at a time, in order, each a round trip. A relay far away answers slower than a busy turn
changes (a tool call every few hundred milliseconds), so whatever waits is folded before each write: between two
writes that must keep their place (claims, completions, closes, a replaced transcript, permission requests), a
session's field updates become one upsert with each field's latest value, and its transcript items one push with each
item once, in its latest state. The newest status is then never more than a few writes away. Unfolded, the queue only
grew during a long turn, and its end reached the web and the phones long after the computer showed it (a 15 s turn of
60 tool calls over a 300 ms round trip: 24 s late). An upsert that fails is reported back (`FieldsLost`), and the
bridge sends all of the session's fields again 2 s later.

Mirrored live: sessions that have a prompt or were loaded with history, not subagent children, hidden sessions or Crok
Desktop's helper processes (`CROK_REMOTE_BRIDGE=0`). Listed: every session on disk (the catalog, §2), uploaded by the
bridge that holds the computer's catalog (the first to sign in, or the first to answer `catalogWanted` once the holder
is gone), which lists the sessions again every 30 s (`persistence::list_summaries`, cached by file time, so a re-list
reads only changed summaries) and sends only what changed (`bridge:catalogUpdate`); history requests for listed
sessions are answered by whichever bridge claims them. One-shot agents (`crok models`, `crok worktree`, headless `-p`)
never start a bridge. On first sight of a session whose relay copy is empty, the bridge backfills the tail of its
transcript from `updates.jsonl` (`x.ai/session/updates`).

Turn state survives sign-in at any time: the tee always passes on the once-per-turn `x.ai/session/prompt_complete`,
and on sign-in the bridge reads each session's running prompt from the agent instead of trusting what it saw before.

A turn also ends once nothing runs: no prompt call from the front end or from another device is out, and the agent's
session has no running prompt (`current_prompt_id`). Each tick the bridge checks the sessions it still shows as
running and ends such a turn after 750 ms. That covers turns whose end signals name another prompt than the one the
bridge waits for (a queued prompt that left the queue unrun or joined the running turn): they showed as working
everywhere else until the next turn, and phone prompts waited behind them. Updates that arrive once nothing runs (a
stopped turn's last tool update) do not start a turn, and a roster row saying idle does not end one the agent still
runs.

### Created sessions, config changes and slash commands

- `create` (§2, "New sessions from any device"): `session/new` in the folder, hidden from the front end, then
  `session/set_config_option` for the `model` and `effort` it carried (before any prompt), then
  `bridge:bindSession`, then the usual mirror and the prompt. The front end may still see the new session's first
  notifications (the id is known only once `session/new` returns); front ends ignore updates for sessions they did not
  open.
- `config`: `session/set_config_option` on the agent (after opening the session hidden, for a session nobody ran).
- Models: on sign-in, and after a config change or a roster change, the bridge lists `model_state` with each model's
  thinking levels (`acp_config_options` for that model) and sends `bridge:setModels` when it differs from the last.
- Slash commands: the tee copies `available_commands_update`; the bridge keeps each mirrored session's list (name,
  description, input hint) and sends `bridge:setCommands` when it changed.

### Photos and files

- A prompt or `create` with `attachments` (only hosts listing `attachments` get one): before the prompt runs, the
  bridge downloads each from its `url` (at most 20 MB). An image becomes ACP image content (base64, its type); any
  other file is saved as `$CROK_HOME/remote/attachments/<session id>/<command id>/<name>` (the name without folders,
  whitespace as `_`; `-2`, `-3` for repeats) and passed as a `resource_link` to that file, the way Crok Desktop
  attaches files (crok lists it for the model and inlines a small text file). Text first, then the attachments in
  order. A download that fails fails the prompt ("Could not download … from the relay"). The transcript item carries
  the command's attachments as they are; `x.ai/remote/prompt` gains `attachments: [{name, kind, mimeType, url}]`.
  Saved folders older than 30 days are deleted when a bridge starts.
- A prompt typed on the computer: its text blocks are the item's text (no more `[image]` / `@name` placeholders); its
  image blocks are listed at once by name (`photo-YYYYMMDD-HHMMSS.png` when they have none), then uploaded (with a
  480 px JPEG thumbnail the bridge makes) and the item goes out again with `storageId`, `thumbId` and the pixel size;
  its `resource_link`s (files and folders of the computer) are listed by name without an upload.
- A transcript read from disk (history, backfill): a prompt's image chunks and `resource_link`s join its item the same
  way. The transcript goes out first; its images follow: each is looked up by SHA-256 (`files:known`), linked again
  when the relay still has it and uploaded otherwise, then the items are sent again with `pushEvents`'
  `onlyExisting` (so a transcript replaced meanwhile is not added to).
- A relay whose `bridge:connect` answer does not list `attachments` (an older one) gets no `attachments` at all.
- A prompt from this computer into another computer's session (`relay:` ids, §4 "Sessions on other computers"): its
  images and files (not folders) are uploaded first and go as `commands:sendPrompt`'s `attachments`; the front end's
  echo carries the images. Items from the relay show their attachments as lines under the text (`🖼 photo.jpg`,
  `📎 notes.md`).
- A prompt of photos and files only has `🖼 name` / `📎 name` (`+N` for more) as the session list's preview.

### Adopted sessions

A prompt for a session nobody runs (`adopt: true`, §2) is claimed by whichever crok of the computer gets there first.
That bridge loads the session into its own agent (`load_session` with `_meta.noReplay`) and keeps it from its front
end: the tee drops the session's notifications, refuses its plan approvals, and hands its permission requests and
questions to the bridge, which offers them on the relay only. Once loaded, the mirror registers (with the usual
backfill, which leaves out the prompt that is starting) and the prompt runs. The bridge closes an adopted session after
ten minutes without a turn or a viewer, at once while signed out, and when another crok of the computer took the
session over (it is gone from the inbox's `hosted`), so two processes do not write one session. If the person opens
it in that same process (`/resume`, Crok Desktop), it is theirs from then on.

Crok Desktop keeps one harness of its own running while the Mac is signed in and sharing (the "remote host"), so a Mac
with no task open still takes prompts and lists the other computers' sessions.

### Sessions on other computers

A computer is a viewer too. `ObservedAgent` serves every session id `relay:<sessionDocId>` from the relay instead of
the agent (`remote_control/viewer.rs`), so the TUI and Crok Desktop open another computer's session like one of their
own:

- `session/load` reads the session (`sessions:get`) and the last 200 transcript items (`sessions:events`) and replays
  them as `session/update`s marked `isReplay`; then it watches the session, its newest 40 items and its prompts.
- New and growing items become `user_message_chunk` / `agent_message_chunk` / `agent_thought_chunk` deltas and
  `tool_call` / `tool_call_update`s. A transcript the computer re-sent under new keys (it read it from disk again) is
  matched by content and not shown twice. Turns started elsewhere come with `x.ai/remote/prompt` and end with
  `x.ai/session/prompt_complete`, as a phone's prompt does in a local session.
- `session/prompt` is `commands:sendPrompt`; it returns when the command is done and the session is idle (after a
  short settle, so the last transcript update lands first). `session/cancel` is `commands:stop`.
- The session's `pending` request becomes an ordinary `session/request_permission` to the front end (a question: an
  `x.ai/ask_user_question` request, as a local question is asked); its choice goes back as `commands:answer`, and a
  request answered elsewhere is withdrawn with `x.ai/remote/permission_resolved`.
- `x.ai/remote/sessions` (`{watch: true}` keeps `x.ai/remote/sessions_changed` coming for ten minutes) lists the other
  computers' sessions (`sessions:groups` without this computer), and `here: {deviceId, sessions}`: this computer's
  sessions that another device started (rows with `startedFrom`, once open on this computer: `{sessionId` (crok's
  own id), `relayId, title, cwd, projectPath, status, running, lastActivityAt, preview, startedFrom}`, newest first).
  Its crok opens such a session hidden from its front end (§4, "Created sessions"), so this is how the TUI and Crok
  Desktop learn of it. A change to the relay's list that leaves the payload as it was is not sent again.
  `x.ai/session/list` adds the other computers' sessions as rows with `source: relay` when asked
  (`otherComputers: true`, or any search).
- The load response carries `models` and `configOptions` (`model`, `reasoning_effort`) built from the computer's
  `devices:models` (watched while the session is open; `sessions:get`'s short copy only with an older relay) and the
  session's `model` and `effort`, so the front end's model and thinking pickers list that computer's choices.
  `session/set_model` and `session/set_config_option` become `commands:setConfig` and return once the computer applied
  it (with the new `configOptions`); a change made elsewhere arrives as `x.ai/session_notification` `model_changed` and
  a `config_option_update` (also sent when the computer's list changes).
- `x.ai/remote/models {deviceId}` returns what that computer can run before any session there is open: `{models}` in
  the relay's shape (null while it is offline) and `availableModels` in the agent's (`SessionModelState`'s, with each
  model's thinking levels in `_meta`), for the TUI's and Crok Desktop's new-session pickers.
- `x.ai/remote/new_session {deviceId, path, text?, model?, effort?}` starts a session there (`sessions:create`, with
  the model and thinking level picked from that list) and returns `{sessionId: "relay:<id>"}` for the front end to
  open.
- Setting a mode and forking are refused for such a session; they belong to its computer.

Not covered yet: the leader (`[cli] use_leader = true`, where the TUI talks to a shared `crok agent leader`), `crok agent
serve` and headless `crok -p` runs host no bridge, so their sessions are not mirrored.

Configuration (`~/.crok/config.toml`):

```toml
[remote]
enabled = true        # mirror and accept commands while signed in (default true)
# url = "https://<deployment>.convex.cloud"   # only for a relay of one's own (or CROK_REMOTE_URL)
```

Nobody types the relay's address: crok has it built in (`crok_remote::settings::BUILT_IN_URL`, overridable at build
time with `CROK_REMOTE_DEFAULT_URL`), and so do the phone apps (`CROK_RELAY_URL` in the iOS xcconfigs, `RELAY_URL` in
the Android build) and the web app (`NEXT_PUBLIC_CONVEX_URL`). `--server` (hidden), `[remote] url` and
`CROK_REMOTE_URL` remain for development against a local relay.

There are two relays, prod and dev (`relay/environments/*.env`, README "Two environments"). crok picks one at build
time (`CROK_RELAY_ENV`, prod unless a test build says dev, in `crok-remote/build.rs`), iOS by configuration (Release →
prod, Debug → dev), Android by build type (release → prod, debug → dev). Each crok environment keeps its sign-in in its
own file (`remote/credentials.json` for prod, `credentials-dev.json` for dev), so a release and a test build share one
`$CROK_HOME`; a sign-in to the other environment's relay is never used (crok moves it to that environment's file, the
phones forget it and show "This build uses a different relay. Sign in again.").

## 5. Clients

### crok (CLI and TUI)

- `crok remote login [--name NAME] [--json]` — device flow against the built-in relay; prints the code, the link and a QR code,
  opens the browser, waits. `--json` prints one JSON object per line for Crok Desktop
  (`{"event":"code",…}`, `{"event":"signed_in",…}`, `{"event":"error",…}`).
- `crok remote logout`, `crok remote status [--json]`.
- TUI: `/remote` shows status and signs in or out in place (`/remote login`, `/remote logout`); the footer shows a
  phone glyph while the bridge is connected; Settings has a "Remote control" row (`[remote] enabled`).
- TUI: `/resume` lists the other computers' sessions too ("Title · Computer", badge "other computer"); picking one opens
  it (§4, "Sessions on other computers"). A permission request answered on another device leaves the prompt queue with
  "Answered on another device".
- TUI: while its bridge is connected, the TUI watches the list (`x.ai/remote/sessions {watch: true}`, renewed every 4
  minutes) for sessions other devices start on this computer (`here`): each new one is announced in a toast ("iPhone
  started a session in app: … — /resume or /remote opens it"); `/resume` lists it (it is on this computer's disk), and
  the Remote panel lists them first, under "This computer" ("from iPhone"; Enter opens one here as `/resume` does; `n`
  there says to use `/new`).
- TUI: `/remote new` picks a project on another computer (computer · project, online ones) and opens a new session
  there; `/model` and the thinking level work in another computer's session with that computer's choices.
- TUI: **the Remote panel**, what Crok Desktop's "Other computers" sidebar is (signed in, `/remote` with no argument,
  or `/remote open`): a full-screen picker like `/resume`'s. Its header says the account, this computer and the
  connection state (`/remote status` keeps the old text). The body is a tree of the other computers (name, ● online or
  "last seen …", unread total), their projects in the relay's order (name, session count, the folder when it is not
  the name) and each project's sessions (title, time, "working…" / "needs approval" / "starting…", unread count),
  kept current with `x.ai/remote/sessions {watch: true}`. Online computers start expanded, offline ones folded.
  Keys: ↑/↓ move, → or Enter on a computer or project expands it, ← folds it (or moves to the parent), Enter on a
  session opens it here (as picking a `relay:` row in `/resume` does), `n` starts a new session in the selected
  project (or the selected session's project), `r` refreshes (every online computer lists its sessions again,
  `x.ai/remote/refresh`; the line under the header says so while it runs, then how it went: done, no computer online,
  some did not answer in time, or the error), typing filters (title, project, folder, computer), Esc clears the filter
  or closes. A new session asks, in the same panel, for the model (that computer's list from `x.ai/remote/models`:
  "Default" first, then each model with its description, filtered by typing) and then for the thinking level when the
  chosen model has levels ("Default" first); it then calls `x.ai/remote/new_session {deviceId, path, model?, effort?}`
  and opens the session, whose first prompt the person types. Nothing to start while the computer is offline (the
  panel says so). `/remote new` with no argument opens the panel at the project list; its text forms
  (`/remote new <number|name[@computer]> [prompt]`) stay.

### Crok Desktop

- Settings › Remote control: signed-out shows "Sign in…" (runs `crok remote login --json`, shows the code and opens
  the browser); signed-in shows the account, this computer's name, a "Let phones control this Mac" toggle and
  "Sign out".
- A remote prompt (`_x.ai/remote/prompt`) appears in the transcript with a small "from <phone>" label and the task
  shows as running, the same as a typed prompt.
- The sidebar has an "Other computers" section (from the remote host): each computer with its sessions; clicking one
  opens it as a task (`relay:` session id, kept under a hidden project whose folder is the app's own) that the other
  computer runs. An approval answered on another device leaves the task. The remote host asks for the list as soon as
  it is up, again whenever its relay link (re)connects, and every few seconds while the answer is still empty (not
  signed in yet), then renews the watch every 4 minutes. The section header's **Refresh** button (↻, a spinner while
  it runs) asks every online computer to list its sessions again (`x.ai/remote/refresh` through the remote host:
  `sessions:refresh`, then `sessions:refreshState` until none is pending or 15 s), then asks for the list anew; with
  no remote host running, it starts one now instead of at its next retry.
- A session another device started on this Mac (`here`) is one of the Mac's own tasks: it appears in its project as
  soon as the relay lists it (the project is added when the app has none for that folder), unread, titled as the relay
  has it until it is opened, working while a turn runs there (and unread when that turn ends), and opens like any task
  (its harness loads the session; the crok that ran it releases it once it is idle). A task removed from the sidebar
  does not come back.
- Each project of another computer has **New task** (a "+" on hover, and in its context menu): a new task whose first
  prompt starts the session on that computer in that folder (`x.ai/remote/new_session` through the remote host), then
  it is an ordinary remote task.
- The composer's model and thinking-level pickers work in a remote task, listing that computer's choices. A new
  task on another computer lists them before its session exists (`x.ai/remote/models`), and its first prompt starts
  the session with the model and thinking level picked there (`x.ai/remote/new_session`'s `model` / `effort`).
- The composer footer shows the session's branch, input/output tokens, cache rate and output speed from the relay's
  session row (its computer refreshes them at the end of each turn). **Git Graph** and the branch picker read that
  computer's repository through `commands:git`; switching and creating a branch run there, and the new branch goes
  back to the relay for every device.

### The session list (first design)

Superseded on the phones (2026-10-22) and on the web (2026-10-23) by mobile/DESIGN.md: computers as accounts, projects
as groups with topics. What follows is kept for the rules the new design still uses (reordering, search, offline
sessions, the permission card).

- Tabs as before: **All**, one per computer, **Archived**. All and computer tabs show `sessions:groups` (a computer tab
  keeps only its projects); Archived stays a flat `sessions:list({archived: true})`.
- One section per project, in the relay's order. Header: folder icon, project name, on the All tab the computer's name
  (muted, with its online dot), the session count, and a chevron that collapses it (remembered on the device per
  project key). A section shows its first 5 sessions, then "Show N more" / "Show less".
- Rows as before (avatar, title, time, preview or "working…", badges), but the second line shows the session's own
  folder only when it differs from the project's name (the header names project and computer).
- Sessions only on the computer's disk (`online: false`) look like any other row while their computer is online, and
  dimmed when it is not; opening one shows "Loading from <computer>…" until its history arrives, or "<computer> is
  offline…" (see `historyState` above). The composer works whenever the computer is online (a prompt opens the session
  there) and is blocked only while it is offline.
- A pending permission request shows as a card above the composer: "Crok on <computer> asks:", the request, its
  detail, and a button per choice (allow ones prominent); a tap answers it (`commands:answer`).
- A pending question shows as a card above the composer too: "Crok on <computer> asks:", then each question with its
  choices (one pick, or several for `multiSelect`; a choice's description under its label) and an "Other answer…"
  text field, then **Skip** and **Send**. Send is enabled once any question has a pick or words, and reads "Send (1 of
  2)" while some are left. The card scrolls inside itself when it is taller than about half the screen, so the
  composer and the card's buttons stay in sight.
- **Reorder projects**: drag a section header (web: pointer drag with a handle; iOS: Edit mode's move handles; Android:
  drag handle in Reorder mode), or a header menu's **Move up** / **Move down**, then `sessions:reorderProjects` with
  the keys visible in the current tab in their new order. **Reorder sessions** the same way within a section
  (`sessions:reorderSessions`); a session cannot leave its project. Both are optimistic.
- Menus: a section's menu has **Move up**, **Move down**, **Sort by recent activity** (`resetOrder({projectKey})`);
  the list's menu has **Sort projects by recent activity** (`resetOrder({})`).
- While searching, sections hold only matching rows (empty ones hide) and reordering is off.

### New sessions (web, iOS, Android alike)

- Each project section offers **New session** (a "+" in the header, and in the section menu); the list's toolbar has a
  compose button that first asks for the project (projects of online computers, grouped by computer, recent first).
- Both open a **new-session screen** shaped like a session (Telegram's new chat): header "New session" with the
  project and computer underneath, an empty transcript saying where it will run ("Starts in <path> on <computer>"),
  and the composer. Model and thinking-level pills above the composer list that computer's `devices:models`
  ("Default" until one is picked), and the choice goes with the first prompt; the same pills stay in the session's
  composer afterwards (mobile/DESIGN.md "Model and thinking level", which the web follows too). Sending calls
  `sessions:create` and turns the screen into that session (same navigation entry), with the prompt shown
  optimistically. `/new [prompt]` inside a session does the same for its project (with a prompt: at once).
- Rows with `starting` show "Starting…" as their preview.

### Commands in the composer (web, iOS, Android alike; Telegram's bot UI)

Built from Telegram's bot keyboard: the **Menu button** and the **command list** (iOS `ChatTextInputMenuButton`,
`CommandMenuChatInputContextPanelNode`; And `BotCommandsMenuView`, `MentionsAdapter` with `/` hints) and **inline
keyboards** under a bot message (iOS `ChatMessageInlineKeyboard…`; And `BotButtons`).

- A Menu button (a blue pill: ☰ icon, "Menu" while the field is empty, collapsing to the icon when typing) sits at the
  start of the composer. It opens the command list above the composer; so does typing `/` as the first character, then
  filtering by prefix as the person types (`/mo` → `/model`).
- The list: the device's own commands first, then the session's (`sessions:commands`), each row `/name` in bold and the
  description, the input hint greyed after the name. Tap: a command that takes arguments (a hint, or `/new` `/model`
  `/think`, which also work without) fills the field with `/name ` for the rest; others are sent at once.
- The device's own commands (localized descriptions):
  - `/new [prompt]` — Start a new session in this project
  - `/model [name]` — Change the model (on this session's computer)
  - `/think [level]` — Change the thinking level (hidden when the current model has none)
  - `/stop` — Stop the running turn (only while running)
  - `/info` — Session info
- `/model` and `/think` without an argument answer with a local **bot card** in the transcript (not stored on the
  relay): "Model for this session" and an inline keyboard, one button per choice (models one per row with the
  description under the name; thinking levels two per row), the current one marked ✓. A tap calls
  `commands:setConfig`; the button spins until the command is done, then the card says "Model: Grok 4 ✓" and its
  keyboard folds away; a failure shows in the card with the error. With an argument they match by id or name (case
  insensitive, unique prefix) and apply directly, answering with the same card in its done state. Without `models`
  (computer offline) the card says the computer is offline.
- Any other `/text` goes to the computer as a prompt: the session's commands (`/compact`) and unknown ones alike
  (crok answers "unknown command" there).

### Photos and files in prompts (web, iOS, Android alike; Telegram's attachment menu and media messages)

Relay side in §2, "Photos and files". Built from Telegram's attach button and media bubbles (iOS
`ChatTextInputAttachmentButton`, `AttachmentController`, `ChatMessageMediaBubbleContentNode`,
`ChatMessageFileBubbleContentNode`, `GalleryController`; And `ChatAttachAlert`, `ChatMessageCell` photo/document
layouts, `PhotoViewer`).

**The attach button.** A paperclip button sits in the composer row right after the Menu pill and before the text
field (Telegram's order: Menu, paperclip, field, Send). It is there in sessions and on the new-session screen, and
disabled with the rest of the composer while the computer is offline.

- iOS and Android: a tap opens a menu with **Photos** (the system photo picker, several at once, images only),
  **Camera** (take one photo; only where the device has a camera) and **Files** (the system document picker, several
  at once, any type).
- Web: a tap opens the browser's file dialog (several at once, any type). Pasting images or files into the
  composer (⌘V / Ctrl+V) and dropping files anywhere on the session screen attach them too; while dragging over it a
  drop overlay says "Drop to attach".

**The attachment strip.** What is attached shows in a row above the field, in order, scrolling sideways: images as
64 pt/dp/px square thumbnails with rounded corners, files as chips (a document icon, the name middle-truncated, the
size). Each has a small ✕ to remove it. An upload starts as soon as something is attached: a progress ring (or a
spinner) covers it until the upload is done; a failed one shows a red "!" and retries on tap. More than 10 attached:
the extra ones are not added and a short notice says "Up to 10 photos and files per message". A file over 20 MB is
not added ("Files are limited to 20 MB"). The strip belongs to the session's draft while the app runs (switching
sessions keeps it); it is not kept across a restart.

**Preparing an upload.**
- Every image except a GIF is re-encoded before upload: upright (EXIF orientation applied), at most 2048 px on its
  longer side, without metadata (no location), as JPEG quality 0.85 — or as PNG when the source is a PNG or has
  transparency. HEIC/HEIF, TIFF, BMP and other formats become JPEG. A GIF goes as it is when it is at most 10 MB
  (larger: its first frame, re-encoded as above). `width` and `height` are the uploaded pixels.
- Each image also uploads a **thumbnail**: at most 480 px on its longer side, JPEG quality 0.7, transparency on white
  (`thumbId`). If the thumbnail fails, the image still goes without one.
- Name: the picked file's own name, with its extension changed to the uploaded type; a photo without a name (photo
  library, camera, a pasted image) is `photo-YYYYMMDD-HHMMSS.jpg` (`-2`, `-3`, … for several in one pick), local time.
- Files go as they are, with the system's type for them (else by extension, else `application/octet-stream`).
  Images picked through **Files** are treated as images (prepared as above).
- Upload: `files:uploadUrl` → `POST url` with `Content-Type: <type>` and the bytes as the body → `{storageId}`; a
  fresh URL for each file and each thumbnail.

**Sending.** Send is enabled when there is text or at least one attachment, and no attachment is still uploading or
failed. It calls `commands:sendPrompt` (in a new session `sessions:create`) with the text and `attachments: [{storageId,
thumbId?, name, width?, height?}]` in the strip's order — the key only when there are attachments — and clears the
field and the strip. With attachments in the strip, the text always goes as a prompt as it is (the device's own
commands, `/new`, `/model` …, work only without attachments). Errors show as for any prompt (red "!" with the relay's
message, e.g. "Update crok on … to send photos and files there"); Retry sends the same uploads again.

**In the transcript.** A user item's `attachments` (and the sender's own optimistic bubble, from the prepared local
data, until the item arrives) show inside its bubble above the text, like Telegram's media with a caption:
- Images: one image shows whole (aspect-fit from `width`/`height`, else square), as wide as the bubble allows (phones
  up to 260 pt/dp, web up to 320 px) and at most 320 tall; two or more form a grid of square crops, two per row (the
  last one full width when the count is odd), 2 pt/dp/px gaps, the bubble's corner radius on the outer corners. They
  load `thumbUrl ?? url`, with a tinted placeholder of the right shape while loading. A bubble with only images has no
  text line; its time and ticks sit on a dark pill over the last image's bottom-right corner.
- Files: one row each — a round accent-coloured icon (document glyph; a photo glyph for images without a preview),
  the name (middle-truncated) and "1.2 MB · PDF" (size, then the extension in capitals) under it.
- Tap an image: a full-screen viewer on black with the item's images (swipe between them, pinch and double-tap zoom,
  swipe down or ✕ to close), loading `url` (the thumbnail first). Its actions: iOS Share (the system share sheet) and
  Save to Photos; Android Share and Save (to Pictures/Crok); web Open original (a new tab) and Download.
- Tap a file: iOS downloads it to a temporary file and opens Quick Look (with Share); Android downloads it into the
  app's cache and opens it with the system (`ACTION_VIEW` through a FileProvider; Share when no app opens it); web
  opens `url` in a new tab. A progress indicator shows on the row while it downloads.
- `url: null`: the upload is gone (the transcript expired) or the file exists only on the computer (no `storageId`,
  attached there): the row or a placeholder tile shows the name, dimmed, not tappable, with "On <computer>" (no
  `storageId`) or "No longer available" under it.
- Images are fetched only from the relay's own `url`/`thumbUrl` (the Markdown rule that never fetches images is
  about what the agent writes). Clients cache them on disk keyed by `storageId` (`thumbId` for thumbnails).
- Pending prompts from `commands:forSession` (sent from another device, or before a restart) show their
  `attachments` the same way.

**Demo and previews.** Each client's demo data has a session whose prompt carries two photos and a PDF, and one with a
single photo and no text, so screenshots and UI tests cover the layouts without a relay.

**Words** (in all six languages, with the platform's own words where it has them): Attach, Photos, Camera, Files,
Drop to attach, Up to 10 photos and files per message, Files are limited to 20 MB, Uploading…, Upload failed — tap to
retry, Remove, Share, Save to Photos / Save, Saved, Open original, Download, On <computer>, No longer available,
Photo, File.

### Replies in Markdown (web, iOS, Android alike)

Agent replies are GitHub-flavoured Markdown with LaTeX math. Every client renders the whole of it natively (no web
view on the phones) and the same way. Thoughts, tool output and the person's own prompts stay plain text.

**Parsing.** A real CommonMark + GFM parser: web `react-markdown` + `remark-gfm` + `remark-breaks`, iOS
`swift-markdown` (cmark-gfm), Android `commonmark-java` with its GFM tables, strikethrough, task-list and autolink
extensions. A single newline inside a paragraph stays a line break, as in the terminal and Crok Desktop. Half-streamed
text renders sensibly: an unclosed fence runs to the end, an unclosed `**` or `$` stays literal.

**What renders.** Headings 1–6; paragraphs; bold, italic, strikethrough, inline code; links and bare URLs (only
`http`, `https` and `mailto` open, in the system browser; anything else, often a path on the computer, is plain text);
blockquotes and lists nested to any depth and holding any blocks (ordered lists keep their start number); task items
as ☐ / ☑; rules; fenced and indented code; tables; math. Images are **not fetched** (an agent could leak data through
an image URL): `![alt](url)` shows as a link "🖼 alt" (the URL when there is no alt). Raw HTML shows as its literal
text, except `<br>` (any case, `<br/>`, `<br />`), which is a line break, as people write in table cells.

**Code blocks.** A slim header with the language as written (nothing when there is none) and a Copy button (localized
"Copy", "Copied" for 1.5 s); monospace body that never wraps. Highlighting applies when the fence names a language the
client knows (aliases below); an unknown or missing language is plain monospace, nothing is guessed. The web uses
highlight.js (via `rehype-highlight`); each phone has a small built-in highlighter of the same design (a list of regex
rules per language run as one alternation, identifiers classified by keyword sets), with the same languages, token
classes and colours. Languages and aliases the phones know: `swift`; `kotlin` `kt` `kts`; `java`; `rust` `rs`; `go` `golang`;
`c` `h`; `cpp` `c++` `cc` `cxx` `hpp` `objc` `objective-c` `m` `mm`; `csharp` `cs` `c#`; `javascript` `js` `jsx` `mjs`
`cjs`; `typescript` `ts` `tsx` `mts`; `python` `py` `python3`; `ruby` `rb`; `php`; `bash` `sh` `shell` `zsh` `console`
`shellsession`; `powershell` `ps1` `pwsh`; `json` `jsonc` `json5`; `yaml` `yml`; `toml`; `ini` `cfg` `conf` `properties`;
`sql`; `html` `xml` `svg` `plist` `xhtml` `vue`; `css` `scss` `less`; `diff` `patch`; `markdown` `md`;
`dockerfile` `docker`; `makefile` `make` `mk`; `lua`; `dart`; `scala`; `graphql` `gql`. The web additionally knows what
highlight.js "common" ships plus `dockerfile`, `powershell`, `dart`, `scala`, `graphql`.

Token classes (the web maps highlight.js classes onto them): comment, keyword, string, number, literal
(`true`/`false`/`nil`/`null`/`None`…), function (a name before `(`), type (built-in types and capitalized names in
languages that capitalize types), builtin, property / attribute, tag (markup tags), variable (`$x` in shells, PHP),
meta (preprocessor, decorators, annotations, shebangs), regex, inserted / deleted (diff `+` / `-` lines, with a faint
background), section (diff `@@` hunks, Markdown headings). Everything else is the code colour. Colours (GitHub's):

| token | light | dark |
|---|---|---|
| comment (italic) | `#6E7781` | `#8B949E` |
| keyword, meta | `#CF222E` | `#FF7B72` |
| string, regex | `#0A3069` | `#A5D6FF` |
| number, literal, property, variable | `#0550AE` | `#79C0FF` |
| function, section | `#8250DF` | `#D2A8FF` |
| type, builtin | `#953800` | `#FFA657` |
| tag | `#116329` | `#7EE787` |
| inserted (text / background) | `#116329` / `#DAFBE1` | `#AFF5B4` / `#033A16` |
| deleted (text / background) | `#82071E` / `#FFEBE9` | `#FFDCD7` / `#67060C` |

**Math.** Delimiters: `$…$` and `\(…\)` inline; `$$…$$` and `\[…\]` display. Math is found **before** Markdown parsing
(otherwise `\(` would lose its backslash and `_` / `*` in TeX would become emphasis) by one scanner every client
implements the same way:

1. Fenced code (a line whose content after leading spaces, `>` markers and a list marker starts with 3+ backticks or
   tildes, up to the matching closing fence or the end) and inline code spans (a run of N backticks to the next run of
   exactly N, not across a blank line) are copied untouched. A backslash escape (`\$`, `\\`, `` \` ``) is copied as is,
   except `\(` and `\[`, which open math.
2. `$$` opens display math up to the next `$$` (single newlines allowed, not a blank line). It is a display block when
   the `$$` starts its line (after spaces, `>` markers or a list marker) and only spaces follow the closing `$$`;
   otherwise it is inline math.
3. `\[` … `\]` is always display math, `\(` … `\)` always inline (same span rules as `$$`).
4. A single `$` (not part of `$$`) opens inline math only if the next character is not whitespace; it closes at the
   next `$` on the same line that has no whitespace before it, is not escaped and is not followed by a digit. If there
   is no such closer, the `$` is literal. The search for the closer stops at a backtick, so a closer is never taken
   from inside a later code span (``price $5, see `$x$` `` has no math). So `$x^2$` and `$x$-axis` are math; `$5 and $10`, `$HOME and $PATH`,
   `$ x $` are not. (The pandoc rule: dollars in prose about money or shells stay dollars.)
5. The TeX is the trimmed text between the delimiters. On continuation lines of a multi-line span inside a blockquote,
   as many leading `>` markers as the opening line had are dropped. Empty spans are not math.
6. Each span is replaced by a placeholder the Markdown parser treats as an ordinary word: inline
   `U+E000 <index> U+E001`, display `U+E002 <index> U+E003` (index in decimal). The renderer swaps them back: inline
   math flows in the text on the baseline; a display placeholder ends the line it is in and renders as its own centred
   block. Wherever a placeholder lands somewhere math cannot render (code, a link URL, raw HTML), the original source
   (with its delimiters) is put back.
7. TeX the renderer cannot handle shows as its source, monospaced and muted, never as an error.

Rendering: web KaTeX (`trust: false`; a thrown error falls back to rule 7); iOS SwiftMath; Android JLatexMath (`ru.noties`
`jlatexmath-android`). Math takes the text colour and the body font size (display slightly larger).

Test vectors (every client's unit tests check these; `I(x)` = inline math with TeX `x`, `D(x)` = display):

| input | math found |
|---|---|
| `Euler: $e^{i\pi}+1=0$.` | `I(e^{i\pi}+1=0)` |
| `costs $5 and $10` | none |
| `echo $HOME and $PATH` | none |
| `$ x $` · `$x$5` | none |
| ``price $5, see `$x$` `` | none |
| `the $x$-axis` | `I(x)` |
| `\$5 and \$6` | none (renders `$5 and $6`) |
| `` `$x$` `` and a fenced block containing `$y$` | none |
| `\(a^2\) and \[b^2\]` | `I(a^2)`, `D(b^2)` |
| `$$\n\int_0^1 x\,dx\n$$` | `D(\int_0^1 x\,dx)` |
| `a $$x$$ b` | `I(x)` |
| `> $$\n> a\n> $$` | `D(a)` inside the quote |
| the table row `\| $a\|b$ \| c \|` (pipes escaped here only for this table) | `I(a\|b)` in the first cell |
| `$$\n\frac{a}{` (still streaming) | none, text unchanged |

**Wide content never leaves the bubble.** Code blocks, tables and display math each sit in their own horizontal
scroller inside the bubble (left-aligned; display math centred when it fits). Table cells wrap at word boundaries up
to a cap (web 28em, phones 260 pt/dp per column) and the table scrolls beyond the bubble's width; header cells are
bold on a tinted row, columns keep the GFM alignment, cells have hairline borders. Long words and URLs in prose wrap
anywhere. Inline math wider than 60 % of the screen is shown as a display block instead; on the web the bubble itself
scrolls sideways as a last resort, so nothing can paint outside it.

### Look

- Accent: Telegram blue — light `#3390EC`, dark `#3E88F7` (links, buttons, switches, selection, unread badges, the Menu
  pill, ticks); the person's own prompt bubbles: light `#E1EFFD` with ordinary text, dark `#2B5278` with white text.
  Online dots stay green.
- iOS: on iOS 26 the system bars are Liquid Glass; the composer bar, the scroll-to-bottom button and floating buttons
  use `glassEffect` (on iOS 17–25, `.regularMaterial`).
- Android: the same Liquid Glass look — top bar, tab strip, composer and floating buttons are glass over the content
  scrolling beneath (backdrop blur, refraction at the edge, a light rim and highlight), rounded like iOS; on Android
  12 and older, where there is no backdrop shader, a translucent frosted surface.

### Staying connected (iOS, Android)

A phone's socket dies when the app is suspended or the network changes. The app does not wait for the person to kill
it: on returning to the foreground, on the network coming back, and whenever the connection has not synced for 20 s
while the network is up, it refreshes the access token and, if the socket still does not sync within 10 s, replaces
the Convex client (subscriptions start again on the new one; what is on screen stays meanwhile). `UNAUTHENTICATED`
from a query also triggers a token refresh and a new client. The title shows "Connecting…"/"Updating…" meanwhile.

### Web app (`relay/app`, Vercel)

- `/` — signed out: what remote control is and "Sign in with GitHub or Google"; signed in: the phone apps' design
  (mobile/DESIGN.md, "Web"): the selected computer's projects as groups with topics, Profile, session themes.
- `/link` and `/link?code=…` — approve a device (shows name, platform, app, time; Approve / Deny). With `&app=1` (phone
  sign-in) the page ends on `crok://signed-in`.
- `/sessions/[id]` — transcript, composer with Send / Stop, info panel.
- `/devices` — linked devices, sign out one or all others.

### Phone apps (iOS and Android)

Built from Telegram's patterns (structure and UX only; Telegram's code is GPL and none is copied). References are to
`TelegramMessenger/Telegram-iOS` (iOS) and `DrKLO/Telegram` (And, `TMessagesProj/src/main/java/org/telegram/`).

| pattern | crok | Telegram reference |
|---|---|---|
| Per-account context + engine facade, torn down on sign-out | `CrokEngine` owns the Convex client; screens use `engine.sessions`, `engine.commands`, `engine.devices` | iOS `AccountContext.swift`, `TelegramEngine.swift`; And `AccountInstance.java`, `NotificationCenter.appDidLogout` |
| Sign-in as a persisted state machine | welcome → waiting for approval (code shown, browser sheet) → signed in; resumes polling after the app is killed | iOS `AuthorizationSequenceController.updateState`; And `LoginActivity.setPage` + `logininfo2` |
| Connection state in the title, 0.3 s delayed | "Waiting for network" / "Connecting…" / "Updating…" replaces "Sessions"; same in the session header | iOS `ChatListController.swift` (~6876, 7215); And `LaunchActivity.updateCurrentConnectionState` |
| Chat-list row anatomy | avatar (project initials, online dot), title, time, computer · folder, preview or animated "working…", unread badge, pin, needs-approval badge | iOS `ChatListItem.swift`, `ChatListTypingNode.swift`, `ChatListBadgeNode.swift`; And `Cells/DialogCell.java` |
| Folders as tabs | "All" + one tab per computer + "Archived" | iOS `ChatListFilterTabContainerNode`; And `Components/FilterTabsView.java` |
| Swipe actions as data, semantic colours, list frozen during a swipe | Pin (constructive), Stop (destructive, while running), Archive (inactive) | iOS `ChatListItem.revealOptions`, `ItemListRevealOptionsNode.swift`; And `DialogsActivity.SwipeController`, `DialogsAdapter.setDialogsListFrozen` |
| Bottom-anchored windowed history | the newest 40 items, a live end that splits before it grows long, 60 older items per part on scroll (§3 "Loading long transcripts") | iOS `ChatHistoryListNode.swift` (`historyMessageCount = 44`); And `ChatActivity` reversed layout |
| Grouping + day headers | merge consecutive items of one author within 10 min; sticky day headers | iOS `ChatMessageMergeFingerprint.swift`, `ChatMessageDateHeader.swift`; And `pinnedTop/pinnedBottom` |
| Optimistic send with a client id and status ticks | clock → ✓ → ✓✓, red "!" with Retry / Delete | iOS `EnqueueMessage.swift`, `ChatMessageDateAndStatusNode.swift`, `ChatMessageDeliveryFailedNode`; And `SendMessagesHelper`, `ChatMessageCell.createStatusDrawableParams` |
| Send / Stop / Blocked button | Stop while `status == running`, blocked while offline | iOS `ChatTextInputPanelNode` `displayStop`, `TypingDraftStop.swift`; And `BotForumHelper.SteamingSendButtonState`, `ChatActivityEnterView.setBlockedByStreaming` |
| Smoothed streaming text | reveal speed from the observed chunk rate, finish within 0.3 s at turn end | iOS `StreamingTextReveal/Sources/TextRevealController.swift` |
| Pinned bar | the session's plan ("3/7 · Write tests"), tap to expand | Telegram's pinned-message bar |
| Scroll-to-bottom button with a counter | counts new items only while scrolled up; "at the bottom" is measured, not per item: the newest item's end near the visible bottom edge (24 pt/dp on the phones, 80 px on the web) (inside a reply taller than the screen, above its end, is scrolled up). At the bottom the transcript follows its end (new items, a growing reply, rows measured late) and never rests with a blank stretch under the last message (iOS checks the last row's real position: a lazy stack can rest on a stale height estimate); scrolling away stops following, coming back, the button or a send resumes it | iOS `ChatHistoryNavigationButtonNode.swift`; And `ChatActivityBlurredRoundPageDownButton.java` |
| Per-session composer draft | survives app kill | iOS `ChatInterfaceState.swift`; And `ChatActivity.saveDraft` |
| QR login | Settings › Link a computer: scan the QR `crok remote login` prints, confirm | iOS `AuthTransfer.swift`, `QrCodeScanScreen.swift`; And `SessionsActivity.ScanQRCodeView` |
| Active sessions | Settings › Devices: this device, computers, phones; online / last seen; sign out one; "Sign out all other devices" | iOS `RecentSessionsController.swift`, `RecentSessionScreen.swift`; And `SessionsActivity.java`, `SessionCell.java` |
| Semantic theme tokens, live theme and language switch | Crok palette (Telegram blue accent `#3390EC` / `#3E88F7`, Crok Night `#141414`, Crok Day `#EEEEEE`), six languages | iOS `PresentationTheme.swift`, `PresentationData.swift`; And `Theme.java`, `LocaleController.java` |

Screens: Sign-in → Sessions (tabs All / per computer / Archived, search) → Session (header, plan bar, transcript,
composer) → Session info sheet; Settings (account, Devices, Link a computer, appearance, language, about, sign out).

Platform choices: iOS 17+, SwiftUI, Observation, `ConvexMobile` 0.8.1 (`ConvexClientWithAuth` with a device
`AuthProvider`), Keychain, XcodeGen project. Android minSdk 26, Kotlin + Compose + Material 3,
`dev.convex:android-convexmobile` 0.8.0 (with JNA 5.19.1 for 16 KB pages), Keystore-encrypted credentials, Auth Tab /
Custom Tabs, Google code scanner for QR.

## 6. Languages

Every surface ships English, 简体中文, 日本語, Español, Français and Deutsch, like the TUI and Crok Desktop: new TUI
strings through `tl`/`tlf` and the catalog, desktop strings through `L10n.t` and a `L10nRemoteTables.swift`, iOS
through a String Catalog, Android through `values-*/strings.xml`, the web app through a small dictionary module.

## 7. Limits and cost

Convex free tier: 1 GB/month database bandwidth, 0.5 GB storage; file storage and file bandwidth have limits of their
own (check the plan). Photos are re-encoded to at most 2048 px before upload (typically 0.2–1 MB) and transcripts show 480 px thumbnails
(about 30 kB), so a session's photos cost little until one is opened full size; files cost what they weigh. Events are capped at 32 000 characters (the computer
keeps the full text), 100 per call; sessions keep their relay copy 30 days after their last activity. A busy streaming
session watched from a phone costs about one small mutation per 0.75 s; unwatched, one per message. The phones'
transcript window re-reads only its live end (at most 80 items) as a reply streams, and never a thought's or tool's
text: measured on a local deployment with 3,000 turns (15,000 items, `scripts/transcript-e2e.mjs`), opening the
session costs 19 kB instead of 118 kB with `sessions:events`, and walking it all back 6.8 MB instead of 35 MB.

## 8. Deployment

See `relay/README.md`: create the Convex project, `npm run keys -- --apply --prod`, set `CLERK_JWT_ISSUER_DOMAIN` and
`CROK_WEB_URL`, connect Clerk (GitHub and Google connections, Convex integration), import `relay/` to Vercel with build
command `npx convex deploy --cmd 'npm run build'`, then point crok and the apps at the deployment URL.

## 9. Future work

- Answer plan approvals from other devices (permission requests and questions already can be; an adopted session
  refuses plan approvals for now).
- Push notifications for "turn finished" and "needs approval" (APNs / FCM via a Convex action; per-session threads and
  Approve / Deny actions, as Telegram's notification service does).
- End-to-end encryption of transcripts with a key shared between the user's devices.
