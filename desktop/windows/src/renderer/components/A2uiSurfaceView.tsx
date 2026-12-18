// Copied from relay/components/session/A2uiSurfaceView.tsx (the web app's A2UI renderer) with local imports.
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  bindingPath,
  evaluateChecks,
  imageSource,
  isSafeUrl,
  parseA2uiSnapshot,
  resolveDynamicValue,
  resolvePointer,
  resolveString,
  setPointer,
} from "@shared/a2ui";
import type { A2uiActionPayload, A2uiComponent } from "@shared/a2ui";
import { t } from "@shared/l10n";
import { renderMarkdown } from "../markdown/markdown";
import { bridge, useStore } from "../store/store";
import { PhotoIcon as ImageIcon } from "./icons";
import { Spinner } from "./ui";

export type A2uiSurfaceViewProps = {
  rawText: string;
  title?: string | null;
  onAction?: (action: A2uiActionPayload) => void;
};

/** Native React + Tailwind renderer for Google A2UI v1.0 surfaces inside Crok WebUI. */
export const A2uiSurfaceView = memo(function A2uiSurfaceView({ rawText, title, onAction }: A2uiSurfaceViewProps) {
  const snapshot = useMemo(() => parseA2uiSnapshot(rawText), [rawText]);
  const [dataModel, setDataModel] = useState<Record<string, unknown>>(() => snapshot?.dataModel ?? {});
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [showValidation, setShowValidation] = useState(false);

  // Sync incoming agent dataModel updates into local interactive surface state.
  useEffect(() => {
    if (snapshot?.dataModel) {
      setDataModel(snapshot.dataModel);
    }
  }, [snapshot?.dataModel]);

  const componentMap = useMemo(() => {
    const map = new Map<string, A2uiComponent>();
    for (const comp of snapshot?.components ?? []) {
      map.set(comp.id, comp);
    }
    return map;
  }, [snapshot]);

  const updatePath = useCallback((path: string, value: unknown) => {
    setDataModel((prev) => setPointer(prev, path, value));
  }, []);

  const dispatchAction = useCallback(
    (sourceComponentId: string, actionDef: unknown, scope?: unknown) => {
      if (!snapshot) return;
      if (actionDef && typeof actionDef === "object") {
        const obj = actionDef as Record<string, unknown>;
        const fnObj = (obj.functionCall && typeof obj.functionCall === "object"
          ? obj.functionCall
          : typeof obj.call === "string" || typeof obj["@call"] === "string"
            ? obj
            : null) as Record<string, unknown> | null;
        const callName = fnObj ? String(fnObj.call ?? fnObj["@call"] ?? "") : "";
        if (callName === "openUrl") {
          const args = (fnObj?.args && typeof fnObj.args === "object" ? fnObj.args : {}) as Record<string, unknown>;
          const rawUrl = resolveString(args.url, dataModel, scope);
          if (isSafeUrl(rawUrl) && typeof window !== "undefined") {
            window.open(rawUrl, "_blank", "noopener,noreferrer");
            setSubmitted("openUrl");
          }
          return;
        }
      }
      if (!onAction) return;
      setShowValidation(true);
      // Validate all components with @checks before dispatching action.
      for (const comp of snapshot.components) {
        if (evaluateChecks(comp, dataModel, scope).length > 0) {
          return;
        }
      }
      let name = "click";
      let rawContext: Record<string, unknown> = {};
      if (actionDef && typeof actionDef === "object") {
        const obj = actionDef as Record<string, unknown>;
        const ev = (obj.event && typeof obj.event === "object" ? obj.event : obj) as Record<string, unknown>;
        if (typeof ev.name === "string") name = ev.name;
        if (ev.context && typeof ev.context === "object" && !Array.isArray(ev.context)) {
          rawContext = ev.context as Record<string, unknown>;
        }
      }
      const resolvedContext = (resolveDynamicValue(rawContext, dataModel, scope) ?? {}) as Record<string, unknown>;
      setSubmitted(name);
      onAction({
        surfaceId: snapshot.surfaceId,
        name,
        sourceComponentId,
        context: resolvedContext,
        dataModel: snapshot.sendDataModel === false ? undefined : dataModel,
      });
    },
    [snapshot, onAction, dataModel],
  );

  if (!snapshot) return null;
  if (snapshot.deleted) {
    return (
      <div className="rounded-xl border border-line bg-surface-2/60 px-3 py-2 text-xs text-muted">
        UI closed{snapshot.title || title ? `: ${snapshot.title || title}` : ""}
      </div>
    );
  }
  if (!componentMap.has(snapshot.root)) return null;

  const headerTitle = snapshot.title || title;

  return (
    <div
      className="min-w-0 w-full max-w-full rounded-2xl rounded-tl-md border border-line bg-surface px-4 py-3.5 text-[14.5px] text-fg shadow-xs sm:max-w-[92%]"
      data-a2ui-surface={snapshot.surfaceId}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-line/60 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center rounded-md bg-accent/15 px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-accent-text">
            A2UI
          </span>
          {headerTitle ? <span className="truncate text-[13px] font-medium text-fg">{headerTitle}</span> : null}
        </div>
        {submitted ? <span className="text-[11px] text-muted">Sent: {submitted}</span> : null}
      </div>
      <A2uiNode
        id={snapshot.root}
        componentMap={componentMap}
        dataModel={dataModel}
        updatePath={updatePath}
        dispatchAction={dispatchAction}
        showValidation={showValidation}
        depth={0}
      />
    </div>
  );
});

type NodeProps = {
  id: string;
  componentMap: Map<string, A2uiComponent>;
  dataModel: Record<string, unknown>;
  updatePath: (path: string, value: unknown) => void;
  dispatchAction: (sourceComponentId: string, actionDef: unknown, scope?: unknown) => void;
  showValidation: boolean;
  scope?: unknown;
  depth: number;
};

function A2uiNode({
  id,
  componentMap,
  dataModel,
  updatePath,
  dispatchAction,
  showValidation,
  scope,
  depth,
}: NodeProps): ReactNode {
  if (depth > 24) return null;
  const comp = componentMap.get(id);
  if (!comp) return null;

  const accessibility = comp["@accessibility"];
  const ariaLabel = accessibility?.label ? resolveString(accessibility.label, dataModel, scope) : undefined;
  const hidden = accessibility?.hidden ? Boolean(resolveDynamicValue(accessibility.hidden, dataModel, scope)) : false;
  if (hidden) return null;

  const renderChild = (childId: unknown, childScope?: unknown, keySuffix?: string | number) => {
    if (typeof childId !== "string") return null;
    return (
      <A2uiNode
        key={`${childId}-${keySuffix ?? 0}`}
        id={childId}
        componentMap={componentMap}
        dataModel={dataModel}
        updatePath={updatePath}
        dispatchAction={dispatchAction}
        showValidation={showValidation}
        scope={childScope ?? scope}
        depth={depth + 1}
      />
    );
  };

  const renderChildren = (childrenProp: unknown): ReactNode[] => {
    if (Array.isArray(childrenProp)) {
      return childrenProp.map((cid, idx) => renderChild(cid, scope, idx));
    }
    if (childrenProp && typeof childrenProp === "object") {
      const tpl = childrenProp as Record<string, unknown>;
      const templateId = typeof tpl.componentId === "string" ? tpl.componentId : null;
      const listPath = typeof tpl.path === "string" ? tpl.path : bindingPath(tpl.path);
      if (templateId && listPath) {
        const listVal = resolvePointer(dataModel, listPath, scope);
        if (Array.isArray(listVal)) {
          return listVal.map((item, idx) => renderChild(templateId, item, idx));
        }
      }
    }
    return [];
  };

  const errors = showValidation ? evaluateChecks(comp, dataModel, scope) : [];

  switch (comp.component) {
    case "Column": {
      const align = comp.align === "center" ? "items-center" : comp.align === "end" ? "items-end" : "items-stretch";
      return (
        <div className={`flex flex-col gap-2.5 ${align}`} aria-label={ariaLabel}>
          {renderChildren(comp.children)}
        </div>
      );
    }

    case "Row": {
      const align = comp.align === "center" ? "items-center" : comp.align === "end" ? "items-end" : "items-start";
      const justify =
        comp.justify === "spaceBetween"
          ? "justify-between"
          : comp.justify === "center"
            ? "justify-center"
            : comp.justify === "end"
              ? "justify-end"
              : "justify-start";
      return (
        <div className={`flex flex-wrap gap-2.5 ${align} ${justify}`} aria-label={ariaLabel}>
          {renderChildren(comp.children)}
        </div>
      );
    }

    case "List": {
      return (
        <div className="flex flex-col gap-2 max-h-96 overflow-y-auto" aria-label={ariaLabel}>
          {renderChildren(comp.children)}
        </div>
      );
    }

    case "Card": {
      return (
        <div className="rounded-xl border border-line bg-surface-2/40 p-3.5" aria-label={ariaLabel}>
          {comp.child ? renderChild(comp.child) : renderChildren(comp.children)}
        </div>
      );
    }

    case "Divider": {
      const vertical = comp.axis === "vertical";
      return vertical ? (
        <div className="w-px self-stretch bg-line" role="separator" />
      ) : (
        <hr className="my-1 border-line" />
      );
    }

    case "Text": {
      const text = resolveString(comp.text, dataModel, scope);
      const variant = typeof comp.variant === "string" ? comp.variant : "body";
      if (variant === "h1") return <h1 className="text-xl font-semibold text-fg">{renderInlineMarkdown(text)}</h1>;
      if (variant === "h2") return <h2 className="text-lg font-semibold text-fg">{renderInlineMarkdown(text)}</h2>;
      if (variant === "h3") return <h3 className="text-base font-semibold text-fg">{renderInlineMarkdown(text)}</h3>;
      if (variant === "h4" || variant === "h5") return <h4 className="text-sm font-semibold text-fg">{renderInlineMarkdown(text)}</h4>;
      if (variant === "caption") return <p className="text-xs text-muted">{renderInlineMarkdown(text)}</p>;
      return <div className="md text-sm leading-relaxed text-fg">{renderMarkdown(text)}</div>;
    }

    case "Icon": {
      const name = resolveString(comp.name, dataModel, scope);
      return (
        <span
          className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-surface-2 text-xs font-medium text-muted"
          aria-label={ariaLabel || name}
          title={name}
        >
          {iconGlyph(name)}
        </span>
      );
    }

    case "Image": {
      const url = resolveString(comp.url, dataModel, scope);
      if (!isSafeUrl(url)) return null;
      const alt = resolveString(comp.alt ?? comp.description, dataModel, scope);
      // A new address is a new image: what the reader asked of the last one does not carry over.
      return <A2uiImage key={url} url={url} alt={alt} cover={resolveString(comp.fit, dataModel, scope) === "cover"} />;
    }

    case "Video": {
      const url = resolveString(comp.url, dataModel, scope);
      if (!isSafeUrl(url)) return null;
      return <video src={url} controls className="max-h-72 max-w-full rounded-xl border border-line" />;
    }

    case "AudioPlayer": {
      const url = resolveString(comp.url, dataModel, scope);
      if (!isSafeUrl(url)) return null;
      const desc = resolveString(comp.description, dataModel, scope);
      return (
        <div className="flex flex-col gap-1">
          {desc ? <span className="text-xs text-muted">{desc}</span> : null}
          <audio src={url} controls className="w-full" />
        </div>
      );
    }

    case "Button": {
      const variant = typeof comp.variant === "string" ? comp.variant : "secondary";
      const cls =
        variant === "primary"
          ? "bg-accent text-accent-fg hover:opacity-90"
          : variant === "borderless"
            ? "bg-transparent text-accent-text hover:bg-surface-2"
            : "border border-line bg-surface-2 text-fg hover:bg-surface-2/80";
      const label = comp.label ? resolveString(comp.label, dataModel, scope) : null;
      return (
        <button
          type="button"
          aria-label={ariaLabel}
          onClick={() => dispatchAction(comp.id, comp.action, scope)}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition ${cls}`}
        >
          {comp.child ? renderChild(comp.child) : label || t("a2ui_action", "Action")}
        </button>
      );
    }

    case "TextField": {
      const label = resolveString(comp.label, dataModel, scope);
      const placeholder = resolveString(comp.placeholder, dataModel, scope);
      const variant = typeof comp.variant === "string" ? comp.variant : "shortText";
      const path = bindingPath(comp.value) ?? bindingPath(comp.text);
      const currentVal = resolveString(comp.value ?? comp.text, dataModel, scope);
      const onChange = (next: string) => {
        if (path) updatePath(path, variant === "number" ? Number(next) : next);
      };
      return (
        <label className="flex flex-col gap-1 text-sm">
          {label ? <span className="text-xs font-medium text-muted">{label}</span> : null}
          {variant === "longText" ? (
            <textarea
              value={currentVal}
              placeholder={placeholder}
              rows={3}
              aria-label={ariaLabel || label}
              onChange={(e) => onChange(e.target.value)}
              className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
            />
          ) : (
            <input
              type={variant === "obscured" ? "password" : variant === "number" ? "number" : "text"}
              value={currentVal}
              placeholder={placeholder}
              aria-label={ariaLabel || label}
              onChange={(e) => onChange(e.target.value)}
              className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
            />
          )}
          {errors.map((err, i) => (
            <span key={i} className="text-xs text-red-500">
              {err}
            </span>
          ))}
        </label>
      );
    }

    case "CheckBox": {
      const label = resolveString(comp.label, dataModel, scope);
      const path = bindingPath(comp.value);
      const checked = Boolean(resolveDynamicValue(comp.value, dataModel, scope));
      return (
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-fg">
          <input
            type="checkbox"
            checked={checked}
            aria-label={ariaLabel || label}
            onChange={(e) => {
              if (path) updatePath(path, e.target.checked);
            }}
            className="h-4 w-4 rounded border-line accent-accent"
          />
          <span>{label}</span>
        </label>
      );
    }

    case "ChoicePicker": {
      const label = resolveString(comp.label, dataModel, scope);
      const path = bindingPath(comp.value);
      const multi = comp.variant === "multipleSelection";
      const rawVal = resolveDynamicValue(comp.value, dataModel, scope);
      const selected: string[] = Array.isArray(rawVal)
        ? rawVal.map(String)
        : rawVal !== undefined && rawVal !== null && String(rawVal) !== ""
          ? [String(rawVal)]
          : [];
      const options = Array.isArray(comp.options)
        ? (comp.options as Array<{ label?: unknown; value?: unknown }>)
        : [];
      const toggle = (optValue: string) => {
        if (!path) return;
        if (multi) {
          const next = selected.includes(optValue)
            ? selected.filter((v) => v !== optValue)
            : [...selected, optValue];
          updatePath(path, next);
        } else {
          updatePath(path, Array.isArray(rawVal) ? [optValue] : optValue);
        }
      };
      return (
        <div className="flex flex-col gap-1.5" aria-label={ariaLabel || label}>
          {label ? <span className="text-xs font-medium text-muted">{label}</span> : null}
          <div className="flex flex-wrap gap-1.5">
            {options.map((opt, idx) => {
              const optVal = String(opt.value ?? idx);
              const optLabel = resolveString(opt.label ?? optVal, dataModel, scope);
              const active = selected.includes(optVal);
              return (
                <button
                  key={optVal}
                  type="button"
                  onClick={() => toggle(optVal)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    active
                      ? "border-accent bg-accent text-accent-fg"
                      : "border-line bg-surface-2 text-fg hover:border-accent/60"
                  }`}
                >
                  {optLabel}
                </button>
              );
            })}
          </div>
          {errors.map((err, i) => (
            <span key={i} className="text-xs text-red-500">
              {err}
            </span>
          ))}
        </div>
      );
    }

    case "Slider": {
      const label = resolveString(comp.label, dataModel, scope);
      const path = bindingPath(comp.value);
      const min = typeof comp.min === "number" ? comp.min : 0;
      const max = typeof comp.max === "number" ? comp.max : 100;
      const step = typeof comp.step === "number" ? comp.step : 1;
      const raw = Number(resolveDynamicValue(comp.value, dataModel, scope) ?? min);
      const num = Number.isFinite(raw) ? raw : min;
      return (
        <label className="flex flex-col gap-1 text-sm">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>{label}</span>
            <span className="tabular-nums font-medium text-fg">{num}</span>
          </div>
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={num}
            aria-label={ariaLabel || label}
            onChange={(e) => {
              if (path) updatePath(path, Number(e.target.value));
            }}
            className="w-full accent-accent"
          />
        </label>
      );
    }

    case "DateTimeInput": {
      const label = resolveString(comp.label, dataModel, scope);
      const path = bindingPath(comp.value);
      const enableDate = comp.enableDate !== false;
      const enableTime = Boolean(comp.enableTime);
      const inputType = enableDate && enableTime ? "datetime-local" : enableTime ? "time" : "date";
      const val = resolveString(comp.value, dataModel, scope);
      return (
        <label className="flex flex-col gap-1 text-sm">
          {label ? <span className="text-xs font-medium text-muted">{label}</span> : null}
          <input
            type={inputType}
            value={val}
            aria-label={ariaLabel || label}
            onChange={(e) => {
              if (path) updatePath(path, e.target.value);
            }}
            className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
          />
        </label>
      );
    }

    case "Tabs": {
      return (
        <A2uiTabs
          comp={comp}
          dataModel={dataModel}
          scope={scope}
          renderChild={(cid) => renderChild(cid)}
        />
      );
    }

    case "Modal": {
      return (
        <A2uiModal
          trigger={renderChild(comp.trigger)}
          content={renderChild(comp.content)}
        />
      );
    }

    default:
      return null;
  }
}

function A2uiTabs({
  comp,
  dataModel,
  scope,
  renderChild,
}: {
  comp: A2uiComponent;
  dataModel: Record<string, unknown>;
  scope?: unknown;
  renderChild: (id: unknown) => ReactNode;
}) {
  const tabs = Array.isArray(comp.tabs)
    ? (comp.tabs as Array<{ title?: unknown; child?: unknown }>)
    : [];
  const [active, setActive] = useState(0);
  if (tabs.length === 0) return null;
  const current = tabs[Math.min(active, tabs.length - 1)];
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex gap-1 border-b border-line pb-1.5">
        {tabs.map((tab, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => setActive(idx)}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              idx === active ? "bg-accent text-accent-fg" : "text-muted hover:bg-surface-2 hover:text-fg"
            }`}
          >
            {resolveString(tab.title ?? `Tab ${idx + 1}`, dataModel, scope)}
          </button>
        ))}
      </div>
      <div>{renderChild(current.child)}</div>
    </div>
  );
}

function A2uiModal({ trigger, content }: { trigger: ReactNode; content: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div onClick={() => setOpen(true)} className="inline-block cursor-pointer">
        {trigger}
      </div>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg px-2 py-1 text-xs text-muted hover:bg-surface-2 hover:text-fg"
              >
                Close
              </button>
            </div>
            {content}
          </div>
        </div>
      ) : null}
    </>
  );
}

function iconGlyph(name: string): string {
  const map: Record<string, string> = {
    mail: "✉",
    check: "✓",
    close: "✕",
    warning: "⚠",
    info: "ℹ",
    search: "🔍",
    settings: "⚙",
    star: "★",
    calendar: "📅",
    clock: "🕒",
    send: "➤",
    play: "▶",
    add: "+",
    delete: "🗑",
  };
  return map[name.toLowerCase()] ?? "◆";
}

function renderInlineMarkdown(text: string): ReactNode {
  if (!/[`*]/.test(text)) return text;
  const parts: ReactNode[] = [];
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*)/g;
  let last = 0;
  let idx = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    if (match[2] !== undefined) {
      parts.push(<strong key={idx++}>{match[2]}</strong>);
    } else if (match[3] !== undefined) {
      parts.push(
        <code key={idx++} className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[0.9em]">
          {match[3]}
        </code>,
      );
    } else if (match[4] !== undefined) {
      parts.push(<em key={idx++}>{match[4]}</em>);
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.length > 0 ? parts : text;
}


/** Web images the reader asked for, kept for the session: they show again without a request. */
const keptImages = new Map<string, string>();

/** An A2UI `Image`, loaded as `imageSource` says: at once from the card or this computer, and from the
 * web only on a click (again after a failure). */
function A2uiImage({ url, alt, cover }: { url: string; alt: string; cover: boolean }) {
  const platform = useStore((s) => s.info?.platform ?? "win32");
  const source = useMemo(() => imageSource(url, platform), [url, platform]);
  const [shown, setShown] = useState<string | null>(() =>
    source.kind === "inline" ? source.url : source.kind === "web" ? keptImages.get(source.url) ?? null : null);
  const [failed, setFailed] = useState(false);
  const [fetching, setFetching] = useState(source.kind === "file");
  useEffect(() => {
    if (source.kind !== "file") return;
    let live = true;
    void bridge().fs.readImage(source.path).catch(() => null).then((image) => {
      if (!live) return;
      setFetching(false);
      if (image) setShown(`data:${image.mimeType};base64,${image.data}`);
      else setFailed(true);
    });
    return () => { live = false; };
  }, [source]);
  const load = async () => {
    if (source.kind !== "web" || fetching) return;
    setFetching(true);
    const image = await bridge().web.image(source.url).catch(() => null);
    setFetching(false);
    if (!image) { setFailed(true); return; }
    const data = `data:${image.mimeType};base64,${image.data}`;
    keptImages.set(source.url, data);
    setFailed(false);
    setShown(data);
  };
  const label = alt || t("a2ui_image", "Image");
  if (shown) {
    return (
      <img src={shown} alt={label} data-testid="a2ui-image"
        className={cover ? "max-h-60 w-full rounded-xl border border-line object-cover" : "max-h-60 max-w-full rounded-xl border border-line object-contain"}
        onError={() => { setShown(null); setFailed(true); if (source.kind === "web") keptImages.delete(source.url); }} />
    );
  }
  if (fetching) return <div className="flex h-12 items-center" aria-label={label}><Spinner size={14} /></div>;
  if (source.kind === "web") {
    const hint = t("image_load_hint", "Click to load this image from {host}", { host: source.host });
    return (
      <button className="flex items-center gap-2.5 rounded-xl border border-line bg-sidebar/60 p-2.5 text-left" title={hint} aria-label={label}
        onClick={() => void load()} data-testid="a2ui-image-load" data-failed={failed ? "true" : undefined}>
        <ImageIcon size={16} className={failed ? "text-bad" : "text-accent"} />
        <span className="min-w-0">
          {alt ? <span className="block text-[13px] font-medium">{alt}</span> : null}
          <span className="block text-[11px] text-muted">{hint}</span>
        </span>
      </button>
    );
  }
  // A file that is not there, bytes that are no image, or an address of some other kind.
  return (
    <div className="inline-flex items-center gap-2 rounded-lg bg-sidebar/60 p-2.5 text-[12px] text-muted" aria-label={label} data-testid="a2ui-image-unavailable">
      <ImageIcon size={14} />{alt || t("a2ui_image_unavailable", "Image unavailable")}
    </div>
  );
}
