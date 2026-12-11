"use client";

import { useMutation, usePaginatedQuery, useQueries, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { OutgoingAttachment } from "@/lib/attachments";
import { attachmentInput, attachmentViews, withLocalCopies } from "@/lib/attachments";
import { newClientId } from "@/lib/browser";
import { relayError } from "@/lib/errors";
import { dropHandedOver, handedOverPrompt, newSessionHref, queueNewSessionPrompt } from "@/lib/new-session";
import type { CommandId, ModelChoice, OutboxItem, PendingPrompt, SessionId, SessionInfoResult } from "@/lib/types";
import { relayUploader, rememberSent, sentCopies } from "@/lib/upload";
import { ErrorBoundary } from "../AccountGate";
import { useI18n } from "../I18nProvider";
import { ChatsIcon } from "../icons";
import { useErrorText, useSessionActions } from "../SessionList";
import { useToast } from "../Toast";
import { ButtonLink, Loading, Notice, useNow } from "../ui";
import { currentModel, currentValue, useBotCards } from "./BotCommands";
import type { ConfigKind } from "./BotCommands";
import { SessionView } from "./SessionView";
import type { ConfigChange, InfoState, SessionModel } from "./SessionView";

const WATCH_EVERY_MS = 60_000;
const INFO_TIMEOUT_MS = 15_000;
/** A model or thinking-level change a crok took but did not finish in this long (it may open the session first) failed. */
const CONFIG_TIMEOUT_MS = 60_000;
/** How long an answer the relay accepted waits for the computer to take it before the request can be answered again (as on the phones). */
const ANSWER_TIMEOUT_MS = 20_000;

/** `/sessions/[id]`: one session, live. A foreign, removed or malformed id lands on "Session not found". */
export function SessionScreen({ id }: { id: string }) {
  const { t } = useI18n();
  return (
    <ErrorBoundary
      resetKey={id}
      fallback={(error) => {
        // A malformed id fails argument validation, whose message production deployments redact: anything that
        // doesn't look like a Convex id is "not found" too.
        const code = relayError(error).code ?? (/^[0-9a-z]{20,40}$/.test(id) ? null : "NOT_FOUND");
        return (
          <div className="flex flex-1 items-center justify-center bg-canvas">
            <Notice
              icon={<ChatsIcon size={32} />}
              title={code === "NOT_FOUND" ? t("session_not_found_title") : t("error_title")}
              action={
                <ButtonLink href="/" tone="primary">
                  {t("back_to_sessions")}
                </ButtonLink>
              }
            >
              {code === "NOT_FOUND" ? t("session_not_found") : t("error_generic")}
            </Notice>
          </div>
        );
      }}
    >
      <LiveSession key={id} id={id as SessionId} />
    </ErrorBoundary>
  );
}

/**
 * Follows one `commands:setConfig` command and reports once the computer applied it or it failed. A command a crok
 * claimed and then never finished (it quit meanwhile) is reported failed after CONFIG_TIMEOUT_MS: the relay itself
 * only fails commands nobody picked up.
 */
function ConfigWatcher({
  commandId,
  onSettled,
}: {
  commandId: CommandId;
  onSettled: (status: "done" | "failed", error?: string) => void;
}) {
  const command = useQuery(api.commands.get, { commandId });
  const status = command?.status;
  const error = command?.error;
  useEffect(() => {
    if (status === "done" || status === "failed") onSettled(status, error ?? undefined);
    // onSettled is a fresh closure each render; the status is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, error]);
  useEffect(() => {
    if (status !== "delivered") return;
    const timer = window.setTimeout(() => onSettled("failed"), CONFIG_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
    // As above: the status is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);
  return null;
}

function LiveSession({ id }: { id: SessionId }) {
  const { t } = useI18n();
  const toast = useToast();
  const errorText = useErrorText();
  const now = useNow(30_000);
  const router = useRouter();

  const session = useQuery(api.sessions.get, { sessionDocId: id });
  const transcript = usePaginatedQuery(api.sessions.events, { sessionDocId: id }, { initialNumItems: 50 });
  const commands = useQuery(api.commands.forSession, { sessionDocId: id });
  const slash = useQuery(api.sessions.commands, { sessionDocId: id });

  const sendPrompt = useMutation(api.commands.sendPrompt);
  const stopTurn = useMutation(api.commands.stop);
  const retryCommand = useMutation(api.commands.retry);
  const discardCommand = useMutation(api.commands.discard);
  const requestInfo = useMutation(api.commands.requestInfo);
  const answerRequest = useMutation(api.commands.answer);
  const setConfig = useMutation(api.commands.setConfig);
  const sendA2uiAction = useMutation(api.commands.sendA2uiAction);
  const uploadUrl = useMutation(api.files.uploadUrl);
  const uploader = useMemo(() => relayUploader(() => uploadUrl({})), [uploadUrl]);
  // Pin and archive from the info panel move the row in the list at once, like the list's own menu.
  const sessionActions = useSessionActions();
  const watch = useMutation(api.sessions.watch);
  const markRead = useMutation(api.sessions.markRead);

  // A session just made on the new-session screen arrives with its first prompt, still on its way.
  const [outbox, setOutbox] = useState<OutboxItem[]>(() => {
    const first = handedOverPrompt(id);
    return first ? [first] : [];
  });
  const [stopping, setStopping] = useState(false);
  const [answering, setAnswering] = useState<string | null>(null);
  const [answerCommandId, setAnswerCommandId] = useState<CommandId | null>(null);
  const answerCommand = useQuery(api.commands.get, answerCommandId ? { commandId: answerCommandId } : "skip");
  const [infoCommandId, setInfoCommandId] = useState<CommandId | null>(null);
  const [infoLocal, setInfoLocal] = useState<InfoState["state"]>("idle");
  const infoCommand = useQuery(api.commands.get, infoCommandId ? { commandId: infoCommandId } : "skip");
  /** A model or thinking-level change from the pills or Session info, until the computer applied it. */
  const [config, setConfigState] = useState<(ConfigChange & { commandId?: CommandId; done?: boolean }) | null>(null);

  // The computer's own list (`devices:models`): what the pills, the model dialog and the bot cards offer. Its error is a
  // value here, so an older relay without the query falls back to `sessions:get`'s copy.
  const deviceId = session?.deviceId;
  // Memoized: useQueries resubscribes whenever it gets a new object.
  const modelQueries = useMemo(() => {
    const queries: Parameters<typeof useQueries>[0] = {};
    if (deviceId) queries.models = { query: api.devices.models, args: { deviceId } };
    return queries;
  }, [deviceId]);
  const queried = useQueries(modelQueries).models as
    | ModelChoice[]
    | null
    | undefined
    | Error;
  const models: readonly ModelChoice[] | null | undefined = queried instanceof Error ? (session?.models ?? null) : queried;
  const cardSession = useMemo(() => (session ? { ...session, models: models ?? null } : undefined), [session, models]);

  // "I'm watching": the computer streams finely while this is fresh. On open, every 60 s, and on returning to the tab.
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState === "visible") void watch({ sessionDocId: id }).catch(() => {});
    };
    ping();
    const timer = window.setInterval(ping, WATCH_EVERY_MS);
    document.addEventListener("visibilitychange", ping);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ping);
    };
  }, [id, watch]);

  // Read on open and whenever new replies arrive while the tab is visible.
  const unread = session?.unread ?? 0;
  useEffect(() => {
    const read = () => {
      if (document.visibilityState === "visible") void markRead({ sessionDocId: id }).catch(() => {});
    };
    if (unread > 0) read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [id, unread, markRead]);

  // "Stopping…" lasts until the turn actually ends.
  const running = session?.status === "running";
  useEffect(() => {
    if (!running) setStopping(false);
  }, [running]);

  // Drop optimistic bubbles once the relay holds their command (the command row carries the ticks from there).
  useEffect(() => {
    if (!commands) return;
    const known = new Set(commands.map((c) => c.clientId));
    setOutbox((items) => (items.some((i) => known.has(i.clientId)) ? items.filter((i) => !known.has(i.clientId)) : items));
    const first = handedOverPrompt(id);
    if (first && known.has(first.clientId)) dropHandedOver(id);
  }, [commands, id]);

  const events = transcript.results;
  const pending = useMemo<PendingPrompt[]>(() => {
    const inTranscript = new Set(events.filter((e) => e.commandId).map((e) => e.commandId as string));
    const oldestLoaded = events.length ? events[events.length - 1].at : 0;
    const exhausted = transcript.status === "Exhausted";
    const serverClientIds = new Set((commands ?? []).map((c) => c.clientId));
    const list: PendingPrompt[] = [];
    for (const item of outbox) {
      if (serverClientIds.has(item.clientId)) continue;
      list.push({
        key: item.clientId,
        text: item.text,
        createdAt: item.createdAt,
        tick: item.error ? "failed" : "sending",
        error: item.error,
        clientId: item.clientId,
        attachments: item.attachments,
        outgoing: item.attachments,
      });
    }
    for (const command of commands ?? []) {
      if (inTranscript.has(command._id)) continue;
      if (command.status === "done") continue;
      if (command.status === "failed" && !exhausted && command.createdAt < oldestLoaded) continue;
      list.push({
        key: command.clientId ?? command._id,
        text: command.text,
        createdAt: command.createdAt,
        tick: command.status,
        error: command.error,
        commandId: command._id,
        clientId: command.clientId,
        attachments: withLocalCopies(attachmentViews(command.attachments), sentCopies(command.clientId)),
      });
    }
    return list.sort((a, b) => a.createdAt - b.createdAt);
  }, [events, commands, outbox, transcript.status]);

  const send = useCallback(
    (text: string, attachments: OutgoingAttachment[] = [], clientId = newClientId()) => {
      rememberSent(clientId, attachments);
      setOutbox((items) => [
        ...items.filter((i) => i.clientId !== clientId),
        { clientId, text, createdAt: Date.now(), attachments: attachments.length ? attachments : undefined },
      ]);
      // `attachments` only when there are some: an older relay refuses the argument.
      const args = attachments.length
        ? { sessionDocId: id, text, clientId, attachments: attachments.map(attachmentInput) }
        : { sessionDocId: id, text, clientId };
      sendPrompt(args).catch((error) => {
        // The relay's own words for refused uploads ("Update crok on … to send photos and files there").
        const { code, message } = relayError(error);
        const shown = attachments.length && (code === "INVALID" || code === "FORBIDDEN") && message ? message : errorText(error);
        setOutbox((items) => items.map((i) => (i.clientId === clientId ? { ...i, error: shown } : i)));
      });
    },
    [id, sendPrompt, errorText],
  );

  // "Answering…" lasts until the computer takes the answer (the request goes from the session). When the computer
  // fails the command instead (its crok no longer waits on a request the relay still shows), or nothing happens for
  // ANSWER_TIMEOUT_MS, the controls come back, so a request that is still there can be answered again instead of
  // staying disabled for good. Quiet, like EXPIRED: mostly someone else was faster and the card is about to go.
  const pendingId = session?.pending?.id ?? null;
  const answerFailed = answerCommand?.status === "failed";
  useEffect(() => {
    if (!answering) return;
    if (answering !== pendingId || answerFailed) {
      setAnswering(null);
      setAnswerCommandId(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setAnswering(null);
      setAnswerCommandId(null);
    }, ANSWER_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [answering, pendingId, answerFailed]);

  // Info: ask the computer for fresh numbers when the panel opens. For a session nobody runs the relay answers at once
  // with what the computer last reported.
  const doRequestInfo = useCallback(() => {
    setInfoLocal("loading");
    requestInfo({ sessionDocId: id }).then(
      ({ commandId }) => setInfoCommandId(commandId),
      (error) => setInfoLocal(relayError(error).code === "OFFLINE" ? "offline" : "failed"),
    );
  }, [id, requestInfo]);

  useEffect(() => {
    if (infoLocal !== "loading") return;
    const timer = window.setTimeout(() => setInfoLocal("failed"), INFO_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [infoLocal, infoCommandId]);

  let info: InfoState = { state: infoLocal, result: null };
  if (infoCommand?.status === "done") {
    const result = (infoCommand.result ?? null) as (SessionInfoResult & { stored?: boolean }) | null;
    info = { state: result?.stored ? "offline" : "ready", result };
  } else if (infoCommand?.status === "failed") info = { state: "failed", result: null };
  else if (infoLocal === "loading" && !infoCommand) info = { state: "loading", result: null };

  // `/model` and `/think` answers. A refused change fails its card at once, in the relay's words for OFFLINE and
  // INVALID (no crok there, not a choice there, or a crok too old to change it: "update crok").
  const deviceName = session?.deviceName ?? "";
  const cards = useBotCards({
    session: cardSession,
    apply: (configId, value) =>
      setConfig({ sessionDocId: id, configId, value }).then(({ commandId }) => commandId),
    errorText: (error) => {
      const { code, message } = relayError(error);
      if (code === "OFFLINE") return message || t("card_err_offline", { computer: deviceName });
      if (code === "INVALID") return message || t("card_err_invalid");
      return errorText(error);
    },
  });

  const configErrorText = (error: unknown) => {
    const { code, message } = relayError(error);
    if (code === "OFFLINE") return message || t("card_err_offline", { computer: deviceName });
    if (code === "INVALID") return message || t("card_err_invalid");
    return errorText(error);
  };
  const configFailed = (kind: ConfigKind, error?: string) => {
    const title = t(kind === "model" ? "config_failed_model" : "config_failed_effort");
    toast.show(error ? `${title}: ${error}` : title, "error");
  };

  // Done on the computer: keep showing the new value until the session row has it (or a few seconds pass).
  const sessionModel = session?.model ?? null;
  const sessionEffort = session?.effort ?? null;
  useEffect(() => {
    if (!config?.done || !cardSession) return;
    const applied =
      config.kind === "model"
        ? (currentModel(cardSession.models, sessionModel)?.id ?? sessionModel) === config.value
        : currentValue(cardSession, "reasoning_effort") === config.value;
    if (applied) {
      setConfigState(null);
      return;
    }
    const timer = window.setTimeout(() => setConfigState(null), 5000);
    return () => window.clearTimeout(timer);
    // The session's model and effort are what change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, sessionModel, sessionEffort, models]);

  if (session === undefined) return <Loading />;

  const model: SessionModel = {
    session,
    models,
    config: config ? { kind: config.kind, value: config.value } : null,
    events,
    pagination: {
      canLoadMore: transcript.status === "CanLoadMore",
      loadingMore: transcript.status === "LoadingMore",
      isDone: transcript.status === "Exhausted",
      firstLoad: transcript.status === "LoadingFirstPage",
      loadMore: () => transcript.loadMore(50),
    },
    commands,
    pending,
    slashCommands: slash?.commands,
    cards: cards.cards,
    info,
    stopping,
    answering,
    now,
    uploader,
    actions: {
      send: (text, attachments) => send(text, attachments),
      answer: (interactionId, optionId, answers) => {
        setAnswering(interactionId);
        setAnswerCommandId(null);
        answerRequest({ sessionDocId: id, interactionId, optionId, ...(answers ? { answers } : {}) })
          .then(({ commandId }) => setAnswerCommandId(commandId))
          .catch((error) => {
            setAnswering(null);
            toast.show(errorText(error), "error");
          });
      },
      stop: () => {
        setStopping(true);
        stopTurn({ sessionDocId: id }).catch((error) => {
          setStopping(false);
          toast.show(errorText(error), "error");
        });
      },
      retry: (prompt) => {
        if (prompt.commandId) {
          retryCommand({ commandId: prompt.commandId }).catch((error) => toast.show(errorText(error), "error"));
        } else if (prompt.clientId) {
          send(prompt.text, prompt.outgoing, prompt.clientId);
        }
      },
      discard: (prompt) => {
        if (prompt.commandId) {
          discardCommand({ commandId: prompt.commandId }).catch((error) => toast.show(errorText(error), "error"));
        } else {
          setOutbox((items) => items.filter((i) => i.clientId !== prompt.clientId));
        }
      },
      requestInfo: doRequestInfo,
      setPinned: (pinned) => sessionActions.setPinned(id, pinned),
      setArchived: (archived) => sessionActions.setArchived(id, archived),
      newSession: (text) => {
        if (text) queueNewSessionPrompt(session.deviceId, session.projectPath, text);
        router.push(newSessionHref(session.deviceId, session.projectPath));
      },
      openCard: cards.open,
      chooseInCard: cards.choose,
      setConfig: (kind, value) => {
        if (config) return;
        setConfigState({ kind, value });
        setConfig({ sessionDocId: id, configId: kind, value }).then(
          ({ commandId }) => setConfigState((c) => (c && c.kind === kind && c.value === value ? { ...c, commandId } : c)),
          (error) => {
            setConfigState(null);
            configFailed(kind, configErrorText(error));
          },
        );
      },
      sendA2uiAction: (action) => {
        sendA2uiAction({
          sessionDocId: id,
          surfaceId: action.surfaceId,
          name: action.name,
          sourceComponentId: action.sourceComponentId,
          contextJson: JSON.stringify(action.context ?? {}),
          dataModelJson: action.dataModel !== undefined ? JSON.stringify(action.dataModel) : undefined,
          clientId: newClientId(),
        }).catch((error) => toast.show(errorText(error), "error"));
      },
    },
  };

  return (
    <>
      <SessionView model={model} />
      {config?.commandId && !config.done ? (
        <ConfigWatcher
          key={config.commandId}
          commandId={config.commandId}
          onSettled={(status, error) => {
            if (status === "done") setConfigState((c) => (c ? { ...c, done: true } : c));
            else {
              setConfigState(null);
              configFailed(config.kind, error);
            }
          }}
        />
      ) : null}
      {cards.cards.map((card) =>
        card.state === "applying" && card.commandId ? (
          <ConfigWatcher
            key={`${card.id}:${card.commandId}`}
            commandId={card.commandId}
            onSettled={(status, error) => cards.settle(card.id, status, error)}
          />
        ) : null,
      )}
    </>
  );
}
