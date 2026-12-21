// `/trace`: the selected task's trace explorer (macOS TraceWindow). The main process exports the
// self-contained report with `crok trace view --format html`, and this sheet shows it in a webview.
// It follows the selected task while open, stops a superseded export, and removes its temporary
// page when it is no longer shown. Long sessions stay whole in the page: nothing is read through
// the renderer or limited in size here.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { TraceExportResult } from "@shared/ipc";
import { t } from "@shared/l10n";
import { safeTraceName } from "@shared/trace";
import { bridge, errorText, projectOf, setBanner, useStore } from "../store/store";
import { DownloadIcon, ExternalIcon, RefreshIcon, WarningIcon } from "./icons";
import { Empty, Sheet as SheetFrame, Spinner } from "./ui";

type TraceState =
  | { kind: "loading"; directory: string }
  | { kind: "loaded"; file: string; url: string; directory: string; sessionID: string }
  | { kind: "failed"; directory: string; error: string }
  | { kind: "unavailable"; message: string };

type WebviewElement = HTMLElement & {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
};

function TraceWebview({ url }: { url: string }) {
  const view = useRef<WebviewElement | null>(null);
  useEffect(() => {
    const element = view.current;
    if (!element) return;
    // Links in the page open in the browser, not in the trace view (macOS TraceWebView).
    const onWillNavigate = (event: Event) => {
      const target = (event as Event & { url?: string }).url ?? "";
      if (/^https?:/i.test(target)) { event.preventDefault(); void bridge().shell.openExternal(target); }
    };
    element.addEventListener("will-navigate", onWillNavigate);
    return () => element.removeEventListener("will-navigate", onWillNavigate);
  }, [url]);
  return (
    // eslint-disable-next-line react/no-unknown-property
    <webview ref={view as unknown as React.Ref<HTMLElement>} src={url} className="h-full w-full" partition="crok-trace" data-testid="trace-webview" />
  );
}

function TraceStatus({ testID, children }: { testID: string; children: ReactNode }) {
  return <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 p-10 text-center" data-testid={testID}>{children}</div>;
}

export function TraceSheet() {
  const selectedID = useStore((s) => s.state.selectedConversationID);
  const title = useStore((s) => s.state.conversations.find((c) => c.id === s.state.selectedConversationID)?.title ?? "");
  const [state, setState] = useState<TraceState | null>(null);
  const [revision, setRevision] = useState(0);
  const requestRef = useRef(0);
  const activeExportRef = useRef<string | null>(null);
  const fileRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  const clearFile = useCallback(() => {
    if (fileRef.current) { bridge().trace.discard(fileRef.current); fileRef.current = null; }
  }, []);

  const loadTrace = useCallback(async () => {
    if (!mountedRef.current) return;
    const request = ++requestRef.current;
    if (activeExportRef.current) { bridge().trace.cancel(activeExportRef.current); activeExportRef.current = null; }
    const current = () => mountedRef.current && request === requestRef.current;
    const store = useStore.getState();
    const task = store.state.conversations.find((c) => c.id === store.state.selectedConversationID) ?? null;
    const project = task ? projectOf(task, store) : null;
    if (!task || !task.sessionID || !project) {
      clearFile();
      setState({ kind: "unavailable", message: "No active session to trace" });
      return;
    }
    let directory: string | null;
    try {
      directory = await bridge().trace.locate(project.path, task.sessionID);
    } catch (error) {
      if (current()) { clearFile(); setState({ kind: "failed", directory: "", error: errorText(error) }); }
      return;
    }
    if (!current()) return;
    if (!directory) {
      clearFile();
      setState({ kind: "unavailable", message: "This session has not been recorded yet" });
      return;
    }
    setState({ kind: "loading", directory });
    const requestID = `${Date.now().toString(36)}-${request}-${Math.random().toString(36).slice(2, 10)}`;
    activeExportRef.current = requestID;
    let result: TraceExportResult;
    try {
      result = await bridge().trace.export({ requestID, directory, sessionID: task.sessionID, cwd: project.path });
    } catch (error) {
      if (activeExportRef.current === requestID) activeExportRef.current = null;
      if (current()) { clearFile(); setState({ kind: "failed", directory, error: errorText(error) }); }
      return;
    }
    if (activeExportRef.current === requestID) activeExportRef.current = null;
    if (!result.ok) {
      if (result.cancelled) return;
      if (current()) { clearFile(); setState({ kind: "failed", directory, error: result.error ?? "Could not read the trace for this session." }); }
      return;
    }
    if (!current()) { bridge().trace.discard(result.file); return; }
    if (fileRef.current && fileRef.current !== result.file) bridge().trace.discard(fileRef.current);
    fileRef.current = result.file;
    setRevision((count) => count + 1);
    setState({ kind: "loaded", file: result.file, url: result.url, directory, sessionID: task.sessionID });
  }, [clearFile]);

  useEffect(() => {
    mountedRef.current = true;
    void loadTrace();
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
      if (activeExportRef.current) { bridge().trace.cancel(activeExportRef.current); activeExportRef.current = null; }
      clearFile();
    };
  }, [selectedID, loadTrace, clearFile]);

  const close = () => useStore.setState({ sheet: null });
  const loading = state?.kind === "loading";
  const loaded = state?.kind === "loaded";
  const openInBrowser = () => {
    if (state?.kind !== "loaded") return;
    void bridge().shell.openPath(state.file).then((failure) => { if (failure) setBanner(failure, "error"); });
  };
  const save = async () => {
    if (state?.kind !== "loaded") return;
    try {
      const saved = await bridge().trace.save(state.file, `${safeTraceName(state.sessionID)}.html`);
      if (saved) setBanner(`✓ Saved trace to ${saved}`, "success");
    } catch (error) { setBanner(`Could not save the trace: ${errorText(error)}`, "error"); }
  };

  let content: ReactNode = null;
  if (state?.kind === "loading") {
    content = (
      <TraceStatus testID="trace-loading">
        <Spinner size={22} />
        <div className="text-[14px] font-medium">Reading the session trace…</div>
        <div className="mono select-text break-all text-[12px] text-muted" data-testid="trace-directory">{state.directory}</div>
      </TraceStatus>
    );
  } else if (state?.kind === "unavailable") {
    content = (
      <div data-testid="trace-unavailable">
        <Empty title={state.message} detail="Traces are recorded as Crok works in a task." />
      </div>
    );
  } else if (state?.kind === "failed") {
    content = (
      <TraceStatus testID="trace-failed">
        <WarningIcon size={26} className="text-[color:var(--c-red)]" />
        <div className="text-[14px] font-medium">Could not read the trace for this session.</div>
        {state.directory ? <div className="mono select-text break-all text-[12px] text-muted" data-testid="trace-directory">{state.directory}</div> : null}
        <pre className="mono max-w-[560px] select-text overflow-auto whitespace-pre-wrap break-words rounded-lg bg-code p-3 text-left text-[12px]" data-testid="trace-error">{state.error}</pre>
        <button className="btn" onClick={() => void loadTrace()} data-testid="trace-retry">{t("retry", "Retry")}</button>
      </TraceStatus>
    );
  } else if (state?.kind === "loaded") {
    content = (
      <div className="h-[62vh] min-h-[360px] w-full overflow-hidden rounded-md border border-line">
        <TraceWebview key={`${state.file}-${revision}`} url={state.url} />
      </div>
    );
  }

  return (
    <SheetFrame
      title={<span>Trace <span className="text-[12.5px] font-normal text-muted" data-testid="trace-title">{title || "No task selected"}</span></span>}
      onClose={close} width={1180} testID="trace-sheet" bodyClassName="min-h-0 flex-1 overflow-hidden"
      footer={<>
        {state && state.kind !== "unavailable" && state.directory ? <span className="mono mr-auto min-w-0 truncate text-[11.5px] text-muted" title={state.directory}>{state.directory}</span> : null}
        <button className="btn" disabled={!state || loading || state.kind === "unavailable"} onClick={() => void loadTrace()} data-testid="trace-reload">
          <RefreshIcon size={14} />{t("reload", "Reload")}
        </button>
        <button className="btn" disabled={!loaded} onClick={openInBrowser} data-testid="trace-open-browser">
          <ExternalIcon size={14} />{t("open_in_browser", "Open in your browser")}
        </button>
        <button className="btn" disabled={!loaded} onClick={() => void save()} data-testid="trace-save">
          <DownloadIcon size={14} />Save As…
        </button>
        <button className="btn btn-primary" onClick={close} data-testid="trace-done">{t("done", "Done")}</button>
      </>}
    >
      {content}
    </SheetFrame>
  );
}
