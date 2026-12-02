"use client";

/**
 * Dev-only gallery (`next dev` → /preview): every signed-in screen rendered from fixtures, without Clerk or Convex,
 * for screenshots in light and dark (`?theme=dark`), any language (`?lang=ja`), any session theme (`?stheme=classic`,
 * `photo`, with `&blur=1`) and any computer (`?computer=dev_box`). Not part of production builds.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { AppHeader } from "@/components/chrome";
import { DevicesView } from "@/components/Devices";
import { ChatLayout, ChooseSession, PageFrame } from "@/components/frames";
import { I18nProvider } from "@/components/I18nProvider";
import { Landing } from "@/components/Landing";
import { LeftColumnView } from "@/components/left/LeftColumn";
import type { LeftInitial } from "@/components/left/LeftColumn";
import type { LeftActions } from "@/components/left/types";
import { LinkApprovalView, LinkEntry } from "@/components/LinkDevice";
import type { LinkOutcome } from "@/components/LinkDevice";
import { useBotCards } from "@/components/session/BotCommands";
import type { BotCard } from "@/components/session/BotCommands";
import { MediaViewer } from "@/components/session/Attachments";
import { NewSessionView } from "@/components/session/NewSession";
import { SessionView } from "@/components/session/SessionView";
import type { ConfigChange, InfoState, SessionModel } from "@/components/session/SessionView";
import { SettingsProvider } from "@/components/Settings";
import type { ColorMode } from "@/components/Settings";
import { attachmentViews } from "@/lib/attachments";
import type { Lang } from "@/lib/i18n";
import { addSession, applyProjectOrder, applyResetOrder, applySessionOrder, patchSession, removeSession } from "@/lib/order";
import type {
  CommandId,
  EffortChoice,
  ModelChoice,
  PendingLogin,
  PendingPrompt,
  ProjectGroup,
  PromptCommand,
  SessionDetail,
  SessionRow,
  TranscriptEvent,
} from "@/lib/types";
import type { DraftAttachment, Uploader } from "@/lib/upload";
import {
  attachmentEvents,
  fakeAccount,
  fakeArchived,
  fakeAttachmentPending,
  fakeCards,
  fakeCatalogSession,
  fakeCommands,
  fakeDevices,
  fakeDraftAttachments,
  fakeEvents,
  fakeGroups,
  fakeLogin,
  fakePending,
  fakePhotoUrl,
  fakeQuestionRequest,
  fakeSession,
  fakeStartingCommands,
  fakeStartingSession,
  FAKE_MODELS,
  FAKE_SLASH_COMMANDS,
  markdownEvents,
} from "./fixtures";

export const SCREENS = [
  "landing",
  "dashboard",
  "dashboard-empty",
  "sessions-computer-empty",
  "sessions-search",
  "sessions-edit",
  "switcher",
  "project",
  "project-reorder",
  "archived",
  "profile",
  "profile-devices",
  "appearance",
  "language",
  "session",
  "session-info",
  "session-model-dialog",
  "session-config-applying",
  "session-no-models",
  "session-offline",
  "session-waiting",
  "session-permission",
  "session-question",
  "session-catalog",
  "session-catalog-offline",
  "session-commands",
  "session-commands-filter",
  "session-cards",
  "session-starting",
  "session-markdown",
  "session-markdown-streaming",
  "session-attachments",
  "session-attachments-composer",
  "session-attachments-viewer",
  "new-session",
  "new-session-attachments",
  "new-session-model-dialog",
  "new-session-sent",
  "new-session-failed",
  "new-session-offline",
  "new-session-picker",
  "link",
  "link-request",
  "link-approved",
  "link-approved-app",
  "link-denied",
  "link-expired",
  "link-used",
  "link-not-found",
  "devices",
] as const;

const noop = () => {};

/** Uploads nothing: a little progress, then a made-up storage id (attaching real files in the preview still works). */
const fakeUploader: Uploader = async (_blob, _type, onProgress) => {
  for (let step = 1; step <= 8; step++) {
    await new Promise((resolve) => window.setTimeout(resolve, 150));
    onProgress(step / 8);
  }
  return `st_fake_${Date.now()}`;
};

function FakeAccount() {
  return (
    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-fg">
      AR
    </span>
  );
}

function Header() {
  return <AppHeader account={<FakeAccount />} />;
}

/** The left column with fake data that still moves: pin, archive, read and reorder apply locally, with the relay's rules. */
function FakeLeft({ empty = false, activeId, initial }: { empty?: boolean; activeId?: string; initial?: LeftInitial }) {
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const [groups, setGroups] = useState<ProjectGroup[]>(() => (empty ? [] : fakeGroups(now)));
  const [archived, setArchived] = useState<SessionRow[]>(() => (empty ? [] : fakeArchived(now)));
  const [refreshing, setRefreshing] = useState(false);
  const actions: LeftActions = {
    sessions: {
      setPinned: (id, pinned) => {
        setGroups((g) => patchSession(g, id, { pinned }));
        setArchived((rows) => rows.map((r) => (r._id === id ? { ...r, pinned } : r)));
      },
      setArchived: (id, archive) => {
        const row = [...groups.flatMap((g) => g.sessions), ...archived].find((r) => r._id === id);
        if (!row) return;
        const moved = { ...row, archived: archive, pinned: archive ? false : row.pinned };
        setGroups((g) => (archive ? removeSession(g, id) : addSession(g, moved)));
        setArchived((rows) => (archive ? [moved, ...rows] : rows.filter((r) => r._id !== id)));
      },
      stop: noop,
      markRead: (ids) => setGroups((g) => ids.reduce((acc, id) => patchSession(acc, id, { unread: 0 }), g)),
    },
    order: {
      reorderProjects: (keys) => setGroups((g) => applyProjectOrder(g, keys)),
      reorderSessions: (key, ids) => setGroups((g) => applySessionOrder(g, key, ids)),
      resetOrder: (key) => setGroups((g) => applyResetOrder(g, key)),
    },
    newSession: ({ deviceId, path }) =>
      router.push(`/preview/new-session?device=${encodeURIComponent(deviceId)}&path=${encodeURIComponent(path)}`),
    devices: { rename: async () => {}, revoke: async () => {}, revokeOthers: async () => 4 },
    refresh: () => {
      setRefreshing(true);
      window.setTimeout(() => setRefreshing(false), 1200);
    },
    signOut: noop,
  };
  return (
    <LeftColumnView
      data={{
        groups,
        archived,
        devices: empty ? [] : fakeDevices(now),
        account: fakeAccount(),
        connection: "live",
        now,
        version: "2.0.1 (preview)",
        refreshing,
      }}
      actions={actions}
      activeId={activeId}
      initial={initial}
    />
  );
}

/**
 * A session screen on fixtures. The composer's commands work: `/model` and `/think` cards apply after a short fake
 * delay (and the session follows), the pills too; `/new` opens the new-session preview, `/info` the panel.
 */
function SessionScreenPreview({
  session: initialSession,
  infoOpen,
  info = { state: "idle", result: null },
  events,
  commands,
  pending,
  cards: initialCards,
  draft,
  models: listed = FAKE_MODELS,
  modelsLoading = false,
  config: initialConfig = null,
  modelDialog = false,
  draftAttachments,
}: {
  session: SessionDetail;
  infoOpen?: boolean;
  info?: InfoState;
  events?: TranscriptEvent[];
  commands?: PromptCommand[];
  pending?: PendingPrompt[];
  cards?: BotCard[];
  draft?: string;
  /** The computer's list; null: an older crok without one. */
  models?: ModelChoice[] | null;
  /** The list still on its way (`devices:models` has not answered). */
  modelsLoading?: boolean;
  config?: ConfigChange | null;
  modelDialog?: boolean;
  draftAttachments?: DraftAttachment[];
}) {
  const models = modelsLoading ? undefined : listed;
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const [session, setSession] = useState(initialSession);
  /** Prompts "sent" here: their optimistic bubbles stay. */
  const [sent, setSent] = useState<PendingPrompt[]>([]);
  const [config, setConfig] = useState<ConfigChange | null>(initialConfig);
  const [answering, setAnswering] = useState<string | null>(null);
  const cardSession = { ...session, models: models ?? null };
  const cards = useBotCards({
    session: cardSession,
    apply: async () => `cmd_fake_${Date.now()}` as CommandId,
    errorText: () => "",
    initial: initialCards,
  });
  const apply = (kind: ConfigChange["kind"], value: string | null) =>
    setSession((s) => {
      if (kind === "model") return { ...s, model: value, effort: null };
      const effort = models?.find((m) => m.id === s.model)?.efforts.find((e) => e.id === value);
      return { ...s, effort: effort?.value ?? value };
    });
  // The fake computer applies each change after a moment.
  useEffect(() => {
    const timers = cards.cards
      .filter((card) => card.state === "applying" && card.commandId)
      .map((card) =>
        window.setTimeout(() => {
          cards.settle(card.id, "done");
          apply(card.kind, card.value ?? null);
        }, 1400),
      );
    return () => timers.forEach((id) => window.clearTimeout(id));
    // Re-armed whenever a card changes state; settled cards drop out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards.cards]);
  // A pill's change: kept spinning in the "applying" preview, applied after a moment otherwise.
  useEffect(() => {
    if (!config || config === initialConfig) return;
    const timer = window.setTimeout(() => {
      apply(config.kind, config.value);
      setConfig(null);
    }, 1400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  const model: SessionModel = {
    session,
    models,
    config,
    events: events ?? fakeEvents(now),
    pagination: { canLoadMore: false, loadingMore: false, isDone: true, firstLoad: false, loadMore: noop },
    commands: commands ?? (events ? [] : fakeCommands(now)),
    pending: [...(pending ?? (session.online && !events ? fakePending(now) : [])), ...sent],
    slashCommands: FAKE_SLASH_COMMANDS,
    cards: cards.cards,
    info,
    stopping: false,
    answering,
    now,
    uploader: fakeUploader,
    draftAttachments,
    actions: {
      send: (text, attachments = []) =>
        setSent((list) => [
          ...list,
          { key: `sent_${Date.now()}`, text, createdAt: Date.now(), tick: "sending", attachments },
        ]),
      stop: noop,
      // The fake computer takes the answer after a moment and goes on (the card goes).
      answer: (interactionId, optionId, answers) => {
        (window as unknown as { __crokLastAnswer?: unknown }).__crokLastAnswer = { interactionId, optionId, answers };
        setAnswering(interactionId);
        window.setTimeout(() => {
          setSession((s) => ({ ...s, pending: null, status: "running" }));
          setAnswering(null);
        }, 1400);
      },
      retry: noop,
      discard: noop,
      requestInfo: noop,
      setPinned: noop,
      setArchived: noop,
      newSession: () =>
        router.push(
          `/preview/new-session?device=${encodeURIComponent(session.deviceId)}&path=${encodeURIComponent(session.projectPath)}`,
        ),
      openCard: cards.open,
      chooseInCard: cards.choose,
      setConfig: (kind, value) => {
        if (!config) setConfig({ kind, value });
      },
    },
  };
  return (
    <ChatLayout left={<FakeLeft activeId={session._id} />} inSession gate={false}>
      <SessionView model={model} initialInfoOpen={infoOpen} initialDraft={draft} initialModelDialog={modelDialog} />
    </ChatLayout>
  );
}

/** The new-session screen on fixtures: sending shows the prompt, then (after a moment) the starting session. */
function NewSessionPreview({
  target,
  state = "empty",
  modelDialog = false,
  draftAttachments,
}: {
  target?: { deviceId: string; path: string };
  state?: "empty" | "sent" | "failed";
  modelDialog?: boolean;
  draftAttachments?: DraftAttachment[];
}) {
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const groups = fakeGroups(now);
  const group = (target && groups.find((g) => g.deviceId === target.deviceId && g.path === target.path)) ?? groups[0];
  const text = "Add a /health endpoint that also checks the database connection, with a test.";
  const [prompt, setPrompt] = useState<PendingPrompt | null>(() =>
    state === "empty"
      ? null
      : {
          key: "c_new",
          text,
          createdAt: now,
          tick: state === "failed" ? "failed" : "sending",
          error: state === "failed" ? "No crok on MacBook Pro can start sessions right now. Start crok or Crok Desktop there." : null,
          clientId: "c_new",
        },
  );
  const [model, setModel] = useState<ModelChoice | null>(null);
  const [effort, setEffort] = useState<EffortChoice | null>(null);
  return (
    <ChatLayout left={<FakeLeft />} inSession gate={false}>
      <NewSessionView
        deviceId={group.deviceId}
        path={group.path}
        computer={group.deviceName}
        online={group.deviceOnline}
        prompt={prompt}
        now={now}
        models={group.deviceOnline ? FAKE_MODELS : null}
        model={model}
        effort={effort}
        onPickModel={setModel}
        onPickEffort={setEffort}
        onSend={(value, attachments) => {
          setPrompt({ key: "c_new", text: value, createdAt: Date.now(), tick: "sending", clientId: "c_new", attachments });
          if (!attachments.length) window.setTimeout(() => router.replace("/preview/session-starting"), 1500);
        }}
        onRetry={(p) => setPrompt({ ...p, tick: "sending", error: null })}
        onDiscard={() => setPrompt(null)}
        initialModelDialog={modelDialog}
        uploader={fakeUploader}
        draftAttachments={draftAttachments}
      />
    </ChatLayout>
  );
}

function LinkPreview({ login, outcome, app = false }: { login: PendingLogin | null; outcome?: LinkOutcome; app?: boolean }) {
  return (
    <PageFrame header={<Header />} gate={false}>
      <LinkApprovalView
        code="BCDF-GHJK"
        login={login}
        outcome={outcome ?? null}
        busy={null}
        app={app}
        now={Date.now()}
        onApprove={noop}
        onDeny={noop}
      />
    </PageFrame>
  );
}

/** The frame with the left column on a page and nothing open in the middle. */
function Frame({ initial, empty }: { initial?: LeftInitial; empty?: boolean }) {
  return (
    <ChatLayout left={<FakeLeft empty={empty} initial={initial} />} inSession={false} gate={false}>
      <ChooseSession />
    </ChatLayout>
  );
}

const CROK_PROJECT = "dev_mac:/Users/me/code/crok-build";

function Screen({
  name,
  target,
  showcase,
}: {
  name: string;
  target?: { deviceId: string; path: string };
  showcase?: string;
}) {
  const now = Date.now();
  switch (name) {
    case "landing":
      return <Landing />;
    case "dashboard":
    case "sessions-computer-empty":
      return <Frame />;
    case "dashboard-empty":
      return <Frame empty />;
    case "sessions-search":
      return <Frame initial={{ query: "test" }} />;
    case "sessions-edit":
      return <Frame initial={{ editing: true }} />;
    case "switcher":
      return <Frame initial={{ switcherOpen: true }} />;
    case "project":
      return (
        <ChatLayout
          left={<FakeLeft activeId="s_relay" initial={{ stack: [{ kind: "sessions" }, { kind: "project", key: CROK_PROJECT }] }} />}
          inSession={false}
          gate={false}
        >
          <ChooseSession />
        </ChatLayout>
      );
    case "project-reorder":
      return <Frame initial={{ stack: [{ kind: "sessions" }, { kind: "project", key: CROK_PROJECT }], reorder: true }} />;
    case "archived":
      return <Frame initial={{ stack: [{ kind: "sessions" }, { kind: "archived" }] }} />;
    case "profile":
      return <Frame initial={{ stack: [{ kind: "sessions" }, { kind: "profile" }] }} />;
    case "profile-devices":
      return <Frame initial={{ stack: [{ kind: "sessions" }, { kind: "profile" }, { kind: "devices" }] }} />;
    case "appearance":
      return <Frame initial={{ stack: [{ kind: "sessions" }, { kind: "profile" }, { kind: "appearance" }] }} />;
    case "language":
      return <Frame initial={{ stack: [{ kind: "sessions" }, { kind: "profile" }, { kind: "language" }] }} />;
    case "session":
      return <SessionScreenPreview session={fakeSession(now)} />;
    case "session-info":
      return (
        <SessionScreenPreview
          session={fakeSession(now)}
          infoOpen
          info={{
            state: "ready",
            result: { model: "grok-code-fast-1", effort: "high", messages: 34, context: { used: 91_200, window: 256_000 } },
          }}
        />
      );
    case "session-model-dialog":
      return <SessionScreenPreview session={fakeSession(now, { model: "anthropic/claude-sonnet-4-5", effort: "medium" })} modelDialog />;
    case "session-config-applying":
      return (
        <SessionScreenPreview
          session={fakeSession(now, { model: "grok-4", effort: "high", status: "idle" })}
          config={{ kind: "reasoning_effort", value: "xhigh" }}
        />
      );
    case "session-no-models":
      return <SessionScreenPreview session={fakeSession(now, { status: "idle" })} models={null} />;
    case "session-provider-model":
      // Older crok names the model as its provider does (the list says `anthropic/claude-sonnet-4-5`).
      return <SessionScreenPreview session={fakeSession(now, { model: "claude-sonnet-4-5", effort: "medium", status: "idle" })} />;
    case "session-models-loading":
      return <SessionScreenPreview session={fakeSession(now, { model: "grok-4", effort: "xhigh", status: "idle" })} modelsLoading />;
    case "session-unknown-model":
      return <SessionScreenPreview session={fakeSession(now, { model: "grok-3-retired", effort: "high", status: "idle" })} />;
    case "session-offline":
      return (
        <SessionScreenPreview
          session={fakeSession(now, { online: false, status: "idle", deviceOnline: false, lastActivityAt: now - 3 * 3_600_000 })}
          models={null}
        />
      );
    case "session-waiting":
      return <SessionScreenPreview session={fakeSession(now, { status: "waiting", plan: [] })} />;
    case "session-permission":
      return (
        <SessionScreenPreview
          session={fakeSession(now, {
            status: "waiting",
            plan: [],
            pending: {
              id: "call_7#1",
              kind: "permission",
              title: "Run npm test -- auth --runInBand",
              detail: "npm test -- auth --runInBand",
              toolKind: "execute",
              options: [
                { optionId: "allow-once", name: "Allow once", kind: "allow_once" },
                { optionId: "allow-always", name: "Always allow npm test", kind: "allow_always" },
                { optionId: "reject-once", name: "Deny", kind: "reject_once" },
              ],
              at: now,
            },
          })}
        />
      );
    case "session-question":
      return (
        <SessionScreenPreview session={fakeSession(now, { status: "waiting", plan: [], pending: fakeQuestionRequest(now) })} />
      );
    case "session-catalog":
      return <SessionScreenPreview session={fakeCatalogSession(now, true)} events={[]} />;
    case "session-catalog-offline":
      return <SessionScreenPreview session={fakeCatalogSession(now, false)} events={[]} models={null} />;
    case "session-commands":
      return <SessionScreenPreview session={fakeSession(now)} draft="/" />;
    case "session-commands-filter":
      return <SessionScreenPreview session={fakeSession(now)} draft="/re" />;
    case "session-cards":
      return (
        <SessionScreenPreview
          session={fakeSession(now, { model: "grok-4", effort: "high", status: "idle", plan: [] })}
          pending={[]}
          commands={[]}
          cards={fakeCards(now)}
        />
      );
    case "session-starting":
      return (
        <SessionScreenPreview
          session={fakeStartingSession(now)}
          events={[]}
          commands={fakeStartingCommands(now)}
          pending={fakeStartingCommands(now).map((c) => ({
            key: c.clientId ?? c._id,
            text: c.text,
            createdAt: c.createdAt,
            tick: "delivered" as const,
            commandId: c._id,
            clientId: c.clientId,
          }))}
        />
      );
    case "session-markdown":
      return <SessionScreenPreview session={fakeSession(now)} events={markdownEvents(now, showcase ?? "")} />;
    case "session-markdown-streaming":
      return (
        <SessionScreenPreview
          session={fakeSession(now, { status: "running" })}
          events={markdownEvents(now, showcase ?? "", true)}
        />
      );
    case "session-attachments":
      return (
        <SessionScreenPreview
          session={fakeSession(now, { status: "idle", plan: [] })}
          events={attachmentEvents(now)}
          pending={fakeAttachmentPending(now)}
        />
      );
    case "session-attachments-composer":
      return (
        <SessionScreenPreview
          session={fakeSession(now, { status: "idle", plan: [] })}
          events={attachmentEvents(now)}
          pending={[]}
          draft="Which one is closer to the mockup?"
          draftAttachments={fakeDraftAttachments()}
        />
      );
    case "session-attachments-viewer": {
      const events = attachmentEvents(now);
      const images = attachmentViews(events[events.length - 1].attachments).filter((a) => a.kind === "image");
      return (
        <>
          <SessionScreenPreview session={fakeSession(now, { status: "idle", plan: [] })} events={events} pending={[]} />
          <MediaViewer images={images} index={1} onClose={noop} />
        </>
      );
    }
    case "new-session":
      return <NewSessionPreview target={target} />;
    case "new-session-attachments":
      return <NewSessionPreview target={target} draftAttachments={fakeDraftAttachments().slice(0, 3)} />;
    case "new-session-model-dialog":
      return <NewSessionPreview target={target} modelDialog />;
    case "new-session-sent":
      return <NewSessionPreview target={target} state="sent" />;
    case "new-session-failed":
      return <NewSessionPreview target={target} state="failed" />;
    case "new-session-offline":
      return <NewSessionPreview target={{ deviceId: "dev_box", path: "/home/me/billing-service" }} />;
    case "new-session-picker":
      return <Frame initial={{ pickerOpen: true }} />;
    case "link":
      return (
        <PageFrame header={<Header />} gate={false}>
          <LinkEntry />
        </PageFrame>
      );
    case "link-request":
      return <LinkPreview login={fakeLogin(now)} />;
    case "link-approved":
      return <LinkPreview login={fakeLogin(now)} outcome={{ kind: "approved", name: "MacBook Pro" }} />;
    case "link-approved-app":
      return <LinkPreview login={fakeLogin(now, { kind: "phone", name: "iPhone 17" })} outcome={{ kind: "approved", name: "iPhone 17" }} app />;
    case "link-denied":
      return <LinkPreview login={fakeLogin(now, { status: "denied" })} />;
    case "link-expired":
      return <LinkPreview login={fakeLogin(now, { status: "expired" })} />;
    case "link-used":
      return <LinkPreview login={fakeLogin(now, { status: "consumed" })} />;
    case "link-not-found":
      return <LinkPreview login={null} />;
    case "devices":
      return (
        <PageFrame header={<Header />} gate={false}>
          <DevicesView
            devices={fakeDevices(now)}
            browserLabel="Chrome · macOS"
            now={now}
            actions={{ rename: async () => {}, revoke: async () => {}, revokeOthers: async () => 4 }}
          />
        </PageFrame>
      );
    default:
      return <Index />;
  }
}

function Index() {
  return (
    <div className="mx-auto max-w-xl px-6 py-12">
      <h1 className="text-2xl font-semibold">Preview</h1>
      <p className="mt-1 text-sm text-muted">
        Dev-only screens with fake data. Add <code>?theme=dark</code>, <code>?lang=ja</code>, <code>?stheme=classic</code>{" "}
        (a session theme; <code>photo&amp;blur=1</code>) or <code>?computer=dev_box</code>.
      </p>
      <ul className="mt-6 grid grid-cols-2 gap-2">
        {SCREENS.map((name) => (
          <li key={name}>
            <Link className="text-accent-text underline" href={`/preview/${name}`}>
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Renders after mount only: fixtures use the current time, which would differ between server and client. `target` is
 * the new-session preview's project (`?device=…&path=…`, as the list's New Session passes it).
 */
export function Preview({
  screen,
  lang,
  target,
  showcase,
  colorMode,
  sessionTheme,
  blur = false,
  computer,
}: {
  screen: string;
  lang: Lang | null;
  target?: { deviceId: string; path: string };
  /** relay/scripts/markdown-showcase.md, for the session-markdown screens. */
  showcase?: string;
  colorMode?: ColorMode;
  sessionTheme?: string;
  blur?: boolean;
  computer?: string;
}) {
  const [mounted, setMounted] = useState<{ photo: string | null } | null>(null);
  useEffect(() => setMounted({ photo: sessionTheme === "photo" ? fakePhotoUrl() : null }), [sessionTheme]);
  if (!mounted) return null;
  const selected = computer ?? (screen === "sessions-computer-empty" ? "dev_studio" : null);
  let content: ReactNode = (
    <SettingsProvider
      key={screen}
      persist={false}
      initial={{ sessionTheme, blur, colorMode: colorMode ?? "system", selectedComputer: selected, photoUrl: mounted.photo }}
    >
      <Screen name={screen} target={target} showcase={showcase} />
    </SettingsProvider>
  );
  if (lang) {
    content = (
      <I18nProvider initialLang={lang} initialChoice={lang} fixed>
        {content}
      </I18nProvider>
    );
  }
  return content;
}
