/**
 * Copied from relay/lib/a2ui.ts (the web app's renderer model), with the macOS app's materializer and
 * transcript helpers (A2UI.swift: A2UISurfaceSnapshot(update:), fromRawOutput, A2UIMaterializer,
 * A2UIMarkdownExtractor) added below the copy.
 *
 * Google A2UI v1.0 (+ v0.9 compatibility) surface model, RFC 6901 JSON Pointer data binding,
 * expression/validation evaluator, and URL safety helpers for Crok WebUI.
 */

export type A2uiComponent = {
  id: string;
  component: string;
  "@catalogId"?: string;
  "@accessibility"?: {
    label?: unknown;
    description?: unknown;
    live?: string;
    hidden?: unknown;
  };
  "@checks"?: Array<{
    condition: unknown;
    message?: string;
  }>;
  "@metadata"?: Record<string, unknown>;
  [prop: string]: unknown;
};

export type A2uiSurfaceSnapshot = {
  version: string;
  surfaceId: string;
  catalogId?: string;
  sendDataModel?: boolean;
  root: string;
  components: A2uiComponent[];
  dataModel: Record<string, unknown>;
  title?: string | null;
  deleted?: boolean;
};

export type A2uiActionPayload = {
  surfaceId: string;
  name: string;
  sourceComponentId: string;
  context: Record<string, unknown>;
  dataModel?: unknown;
};

function normalizePropValue(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(normalizePropValue);
  if (!val || typeof val !== "object") return val;
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length === 1) {
    if ("literalString" in obj) return obj.literalString;
    if ("literalNumber" in obj) return obj.literalNumber;
    if ("literalBoolean" in obj) return obj.literalBoolean;
    if ("literalArray" in obj) return normalizePropValue(obj.literalArray);
    if ("explicitList" in obj && Array.isArray(obj.explicitList)) {
      return normalizePropValue(obj.explicitList);
    }
    if ("template" in obj && obj.template && typeof obj.template === "object" && !Array.isArray(obj.template)) {
      const tpl = obj.template as Record<string, unknown>;
      return {
        ...(tpl.componentId !== undefined ? { componentId: tpl.componentId } : {}),
        ...(tpl.path !== undefined
          ? { path: tpl.path }
          : tpl.dataBinding !== undefined
            ? { path: tpl.dataBinding }
            : {}),
      };
    }
  }
  if (
    typeof obj.path === "string" &&
    ("literalString" in obj || "literalNumber" in obj || "literalBoolean" in obj || "literalArray" in obj)
  ) {
    return { "@path": obj.path };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = normalizePropValue(v);
  }
  return out;
}

export function normalizeComponent(raw: unknown): A2uiComponent | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== "string" || !obj.id.trim()) return null;
  let componentName: string;
  let merged: Record<string, unknown>;
  if (typeof obj.component === "string") {
    componentName = obj.component;
    merged = { ...obj };
    delete merged.id;
    delete merged.component;
  } else if (
    obj.component &&
    typeof obj.component === "object" &&
    !Array.isArray(obj.component) &&
    Object.keys(obj.component as Record<string, unknown>).length === 1
  ) {
    const wrapped = obj.component as Record<string, unknown>;
    const [name, inner] = Object.entries(wrapped)[0];
    componentName = name;
    merged = inner && typeof inner === "object" && !Array.isArray(inner) ? { ...(inner as Record<string, unknown>) } : {};
    for (const [k, v] of Object.entries(obj)) {
      if (k !== "id" && k !== "component" && !(k in merged)) merged[k] = v;
    }
  } else {
    return null;
  }
  if (componentName === "Surface") return null;
  const out: A2uiComponent = { id: obj.id, component: componentName };
  const hasVariant = "variant" in merged;
  for (const [k, v] of Object.entries(merged)) {
    const target = k === "usageHint" && !hasVariant ? "variant" : k;
    out[target] =
      target === "@catalogId" || target === "@accessibility" || target === "@checks" || target === "@metadata"
        ? v
        : normalizePropValue(v);
  }
  return out;
}

/** Parse a materialized A2UI surface snapshot stored in a transcript event's `text`. */
export function parseA2uiSnapshot(raw: string): A2uiSurfaceSnapshot | null {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const obj = parsed as Record<string, unknown>;
    const surfaceId = typeof obj.surfaceId === "string" ? obj.surfaceId : null;
    if (!surfaceId) return null;
    const components = Array.isArray(obj.components)
      ? obj.components.map(normalizeComponent).filter((c): c is A2uiComponent => c !== null)
      : [];
    const dataModel =
      obj.dataModel && typeof obj.dataModel === "object" && !Array.isArray(obj.dataModel)
        ? (obj.dataModel as Record<string, unknown>)
        : {};
    return {
      version: typeof obj.version === "string" ? obj.version : "1.0",
      surfaceId,
      catalogId: typeof obj.catalogId === "string" ? obj.catalogId : undefined,
      sendDataModel: typeof obj.sendDataModel === "boolean" ? obj.sendDataModel : true,
      root: typeof obj.root === "string" && obj.root ? obj.root : "root",
      components,
      dataModel,
      title: typeof obj.title === "string" ? obj.title : null,
      deleted: Boolean(obj.deleted),
    };
  } catch {
    return null;
  }
}

/** Resolve an RFC 6901 JSON Pointer against `root` (or relative path against `scope`). */
export function resolvePointer(root: unknown, pointer: string, scope?: unknown): unknown {
  if (!pointer || pointer === "/") return root;
  const isAbsolute = pointer.startsWith("/");
  let current: unknown = isAbsolute ? root : (scope ?? root);
  const trimmed = isAbsolute ? pointer.slice(1) : pointer;
  if (!trimmed) return current;
  for (const rawSeg of trimmed.split("/")) {
    const seg = rawSeg.replace(/~1/g, "/").replace(/~0/g, "~");
    if (Array.isArray(current)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) return undefined;
      current = current[idx];
    } else if (current && typeof current === "object") {
      current = (current as Record<string, unknown>)[seg];
    } else {
      return undefined;
    }
  }
  return current;
}

/** Immutably update a value at an RFC 6901 JSON Pointer inside a plain JSON object. */
export function setPointer(root: Record<string, unknown>, pointer: string, value: unknown): Record<string, unknown> {
  if (!pointer || pointer === "/") {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  }
  const trimmed = pointer.startsWith("/") ? pointer.slice(1) : pointer;
  const segments = trimmed.split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
  const clone = (node: unknown, idx: number): unknown => {
    if (idx === segments.length) return value;
    const key = segments[idx];
    const base = node && typeof node === "object" && !Array.isArray(node) ? { ...(node as Record<string, unknown>) } : {};
    base[key] = clone(base[key], idx + 1);
    return base;
  };
  return clone(root, 0) as Record<string, unknown>;
}

/** Extract the JSON Pointer string from a DataBinding (`{"@path": "..."}` or v0.9 `{"path": "..."}`). */
export function bindingPath(val: unknown): string | null {
  if (!val || typeof val !== "object" || Array.isArray(val)) return null;
  const obj = val as Record<string, unknown>;
  if (typeof obj["@path"] === "string") return obj["@path"];
  if (typeof obj.path === "string" && Object.keys(obj).length === 1) return obj.path;
  return null;
}

/** JSON equality as A2UIValue's `==` (A2UI.swift): by value, object keys in any order, a missing value as null. */
function jsonEqual(a: unknown, b: unknown): boolean {
  const x = a ?? null;
  const y = b ?? null;
  if (x === y) return true;
  if (typeof x !== "object" || typeof y !== "object" || x === null || y === null) return false;
  if (Array.isArray(x) || Array.isArray(y)) {
    return Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((item, i) => jsonEqual(item, y[i]));
  }
  const xo = x as Record<string, unknown>;
  const yo = y as Record<string, unknown>;
  const keys = Object.keys(xo);
  return keys.length === Object.keys(yo).length && keys.every((k) => k in yo && jsonEqual(xo[k], yo[k]));
}

function evalCall(fnName: string, args: Record<string, unknown>, dataModel: Record<string, unknown>, scope?: unknown): unknown {
  const resolveArg = (k: string) => resolveDynamicValue(args[k], dataModel, scope);
  switch (fnName) {
    case "required": {
      const v = resolveArg("value");
      if (v === null || v === undefined) return false;
      if (typeof v === "string") return v.trim().length > 0;
      if (Array.isArray(v)) return v.length > 0;
      return true;
    }
    case "email": {
      const v = String(resolveArg("value") ?? "").trim();
      return v.length === 0 || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
    }
    case "regex": {
      const v = String(resolveArg("value") ?? "");
      const pattern = String(resolveArg("pattern") ?? "");
      if (!pattern) return true;
      try {
        return new RegExp(pattern).test(v);
      } catch {
        return true;
      }
    }
    case "length": {
      const v = resolveArg("value");
      const len = typeof v === "string" || Array.isArray(v) ? v.length : 0;
      const min = typeof args.min === "number" ? args.min : undefined;
      const max = typeof args.max === "number" ? args.max : undefined;
      if (min !== undefined && len < min) return false;
      if (max !== undefined && len > max) return false;
      return true;
    }
    case "numeric": {
      const v = resolveArg("value");
      const num = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
      if (!Number.isFinite(num)) return false;
      const min = typeof args.min === "number" ? args.min : undefined;
      const max = typeof args.max === "number" ? args.max : undefined;
      if (min !== undefined && num < min) return false;
      if (max !== undefined && num > max) return false;
      return true;
    }
    case "formatString": {
      const template = String(resolveArg("value") ?? "");
      return template.replace(/\$\{([^}]+)\}/g, (_, expr: string) => {
        const resolved = resolvePointer(dataModel, expr.trim(), scope);
        return resolved === undefined || resolved === null ? "" : String(resolved);
      });
    }
    case "not":
      return !Boolean(resolveArg("value"));
    case "and": {
      const vals = Array.isArray(args.values) ? args.values : [];
      return vals.every((item) => Boolean(resolveDynamicValue(item, dataModel, scope)));
    }
    case "or": {
      const vals = Array.isArray(args.values) ? args.values : [];
      return vals.some((item) => Boolean(resolveDynamicValue(item, dataModel, scope)));
    }
    case "equal":
      return jsonEqual(resolveArg("a"), resolveArg("b"));
    default:
      return undefined;
  }
}

/** Resolve a literal, DataBinding (`@path` / `path`), or FunctionCall (`@call` / `call`). */
export function resolveDynamicValue(val: unknown, dataModel: Record<string, unknown>, scope?: unknown): unknown {
  if (val === null || val === undefined || typeof val !== "object") return val;
  if (Array.isArray(val)) return val.map((item) => resolveDynamicValue(item, dataModel, scope));
  const obj = val as Record<string, unknown>;
  const path = bindingPath(obj);
  if (path !== null) return resolvePointer(dataModel, path, scope);
  const fnName = typeof obj["@call"] === "string" ? obj["@call"] : typeof obj.call === "string" ? obj.call : null;
  if (fnName) {
    const args = obj.args && typeof obj.args === "object" && !Array.isArray(obj.args) ? (obj.args as Record<string, unknown>) : {};
    return evalCall(fnName, args, dataModel, scope);
  }
  const resolved: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    resolved[k] = resolveDynamicValue(v, dataModel, scope);
  }
  return resolved;
}

export function resolveString(val: unknown, dataModel: Record<string, unknown>, scope?: unknown): string {
  const r = resolveDynamicValue(val, dataModel, scope);
  if (r === undefined || r === null) return "";
  return String(r);
}

/** Evaluate A2UI `@checks` validation rules on a component and return failing error messages. */
export function evaluateChecks(
  component: A2uiComponent,
  dataModel: Record<string, unknown>,
  scope?: unknown,
): string[] {
  const checks = component["@checks"];
  if (!Array.isArray(checks) || checks.length === 0) return [];
  const errors: string[] = [];
  for (const rule of checks) {
    if (!rule || typeof rule !== "object") continue;
    const ok = Boolean(resolveDynamicValue(rule.condition, dataModel, scope));
    if (!ok) {
      errors.push(rule.message || "Invalid value");
    }
  }
  return errors;
}

/** Guard media/link URLs against javascript: / vbscript: / data:text/html schemes. */
export function isSafeUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  if (!lower) return false;
  if (lower.startsWith("javascript:") || lower.startsWith("vbscript:") || lower.startsWith("data:text/html")) {
    return false;
  }
  return true;
}

/** How an A2UI `Image` is shown (macOS A2UIImageView). The model writes its address, and a page the
 * agent read can have the model write one: bytes written in the card and a file on this computer show
 * at once, and an image at a web address waits for the reader to click it, because the request tells
 * its server that the card was read, when, and from which address. Any other address (a relative
 * path, another scheme) cannot be shown. */
export type ImageSource =
  | { kind: "inline"; url: string }
  | { kind: "file"; path: string }
  | { kind: "web"; url: string; host: string }
  | { kind: "unavailable" };

export function imageSource(raw: string, platform: string): ImageSource {
  const text = raw.trim();
  let url: URL;
  try { url = new URL(text); } catch { return { kind: "unavailable" }; }
  const scheme = url.protocol.replace(/:$/, "").toLowerCase();
  if (scheme === "http" || scheme === "https") return { kind: "web", url: text, host: url.host || text };
  if (scheme === "data") return /^data:image\//i.test(text) ? { kind: "inline", url: text } : { kind: "unavailable" };
  if (scheme === "file") {
    let pathname: string;
    try { pathname = decodeURIComponent(url.pathname); } catch { return { kind: "unavailable" }; }
    if (platform !== "win32") return url.host && url.host !== "localhost" ? { kind: "unavailable" } : { kind: "file", path: pathname };
    const local = pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/\//g, "\\");
    return { kind: "file", path: url.host && url.host !== "localhost" ? `\\\\${url.host}${local}` : local };
  }
  return { kind: "unavailable" };
}

// ---- The macOS app's materializer and transcript helpers (A2UI.swift) ----

export const DEFAULT_CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const nonEmpty = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);

function plainDataModel(value: unknown): Record<string, unknown> {
  return isObject(value) ? (value as Record<string, unknown>) : {};
}

/** A surface from an `a2ui_surface` session update, a `render_a2ui` snapshot, or a wire-envelope list. */
export function snapshotFromUpdate(update: Raw): A2uiSurfaceSnapshot | null {
  const snap = isObject(update.snapshot) ? update.snapshot : update;
  const components = Array.isArray(snap.components) ? snap.components : [];
  const surfaceId = nonEmpty(snap.surfaceId) ?? nonEmpty(update.surface_id) ?? nonEmpty(update.surfaceId);
  if (!components.length && Array.isArray(update.messages) && update.messages.length) {
    const materialized = materializeA2ui(update.messages.filter(isObject), typeof update.title === "string" ? update.title : undefined);
    const last = materialized[materialized.length - 1];
    if (last) return last;
  }
  if (!surfaceId) return null;
  return {
    version: typeof snap.version === "string" ? snap.version : "1.0",
    surfaceId,
    catalogId: nonEmpty(snap.catalogId) ?? nonEmpty(update.catalog_id) ?? DEFAULT_CATALOG_ID,
    sendDataModel: typeof snap.sendDataModel === "boolean" ? snap.sendDataModel : true,
    root: nonEmpty(snap.root) ?? "root",
    title: (typeof snap.title === "string" ? snap.title : typeof update.title === "string" ? update.title : null) ?? null,
    deleted: Boolean(snap.deleted ?? update.deleted ?? false),
    components: components.map(normalizeComponent).filter((c): c is A2uiComponent => c !== null),
    dataModel: plainDataModel(snap.dataModel),
  };
}

/** The surfaces a `render_a2ui` tool call's `rawOutput` carries. */
export function surfacesFromRawOutput(rawOutput: unknown): A2uiSurfaceSnapshot[] {
  if (!isObject(rawOutput) || rawOutput.type !== "RenderA2ui" || rawOutput.ok !== true || !Array.isArray(rawOutput.snapshots)) return [];
  return rawOutput.snapshots.filter(isObject).map(snapshotFromUpdate).filter((s): s is A2uiSurfaceSnapshot => s !== null);
}

function normalizeV08Contents(contents: unknown[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const entry of contents) {
    if (!isObject(entry) || typeof entry.key !== "string") continue;
    if ("valueString" in entry) out[entry.key] = entry.valueString;
    else if ("valueNumber" in entry) out[entry.key] = entry.valueNumber;
    else if ("valueBoolean" in entry) out[entry.key] = entry.valueBoolean;
    else if (Array.isArray(entry.valueMap)) out[entry.key] = normalizeV08Contents(entry.valueMap);
    else if ("value" in entry) out[entry.key] = entry.value;
    else out[entry.key] = null;
  }
  return out;
}

interface SurfaceState {
  surfaceId: string;
  catalogId: string;
  sendDataModel: boolean;
  root: string;
  title: string | null;
  order: string[];
  components: Map<string, A2uiComponent>;
  dataModel: Record<string, unknown>;
  deleted: boolean;
}

function freshState(surfaceId: string, title?: string): SurfaceState {
  return { surfaceId, catalogId: DEFAULT_CATALOG_ID, sendDataModel: true, root: "root", title: title ?? null, order: [], components: new Map(), dataModel: {}, deleted: false };
}

function upsertComponent(state: SurfaceState, raw: unknown): void {
  const component = normalizeComponent(raw);
  if (!component) return;
  if (!state.components.has(component.id)) state.order.push(component.id);
  state.components.set(component.id, component);
}

/** A2UI v1.0 / v0.9 / v0.8 wire envelopes as surface snapshots, in the order the surfaces first appeared. */
export function materializeA2ui(messages: Raw[], title?: string): A2uiSurfaceSnapshot[] {
  const states = new Map<string, SurfaceState>();
  const order: string[] = [];
  const touch = (id: string) => {
    if (!order.includes(id)) order.push(id);
  };
  for (const message of messages) {
    const create = (isObject(message.createSurface) ? message.createSurface : isObject(message.beginRendering) ? message.beginRendering : null) as Raw | null;
    const update = (isObject(message.updateComponents) ? message.updateComponents : isObject(message.surfaceUpdate) ? message.surfaceUpdate : null) as Raw | null;
    const data = (isObject(message.updateDataModel) ? message.updateDataModel : isObject(message.dataModelUpdate) ? message.dataModelUpdate : null) as Raw | null;
    const remove = isObject(message.deleteSurface) ? (message.deleteSurface as Raw) : null;
    if (create && nonEmpty(create.surfaceId)) {
      const id = create.surfaceId as string;
      const previous = states.get(id);
      const state = previous && !previous.deleted ? previous : freshState(id);
      state.deleted = false;
      if (nonEmpty(create.catalogId)) state.catalogId = create.catalogId as string;
      if (typeof create.sendDataModel === "boolean") state.sendDataModel = create.sendDataModel;
      const root = nonEmpty(create.root) ?? nonEmpty(create.rootId);
      if (root) state.root = root.trim();
      const shown = title ?? (typeof create.title === "string" ? create.title : undefined);
      if (shown) state.title = shown;
      const components = Array.isArray(create.components) ? create.components : [];
      if (components.length) {
        state.order = [];
        state.components = new Map();
        for (const raw of components) upsertComponent(state, raw);
      }
      if ("dataModel" in create) state.dataModel = plainDataModel(create.dataModel);
      states.set(id, state);
      touch(id);
    } else if (update && nonEmpty(update.surfaceId)) {
      const id = update.surfaceId as string;
      const state = states.get(id) ?? freshState(id, title);
      state.deleted = false;
      if (title) state.title = title;
      for (const raw of Array.isArray(update.components) ? update.components : []) upsertComponent(state, raw);
      states.set(id, state);
      touch(id);
    } else if (data && nonEmpty(data.surfaceId)) {
      const id = data.surfaceId as string;
      const state = states.get(id) ?? freshState(id, title);
      if (title) state.title = title;
      const path = typeof data.path === "string" ? data.path : "/";
      const value = "value" in data ? data.value : Array.isArray(data.contents) ? normalizeV08Contents(data.contents) : null;
      if (path === "/" || path === "") state.dataModel = plainDataModel(value);
      else state.dataModel = setPointer(state.dataModel, path, value);
      states.set(id, state);
      touch(id);
    } else if (remove && nonEmpty(remove.surfaceId)) {
      const id = remove.surfaceId as string;
      const state = states.get(id) ?? freshState(id, title);
      state.deleted = true;
      state.order = [];
      state.components = new Map();
      states.set(id, state);
      touch(id);
    }
  }
  const out: A2uiSurfaceSnapshot[] = [];
  for (const id of order) {
    const state = states.get(id);
    if (!state) continue;
    if (!state.deleted && state.components.size && !state.components.has(state.root)) continue;
    out.push({
      version: "1.0",
      surfaceId: state.surfaceId,
      catalogId: state.catalogId,
      sendDataModel: state.sendDataModel,
      root: state.root,
      title: state.title,
      deleted: state.deleted,
      components: state.order.map((c) => state.components.get(c)).filter((c): c is A2uiComponent => Boolean(c)),
      dataModel: state.dataModel,
    });
  }
  return out;
}

const FENCE = /```(?:a2ui|application\/a2ui\+json)[ \t]*\r?\n([\s\S]*?)\r?\n```/gi;

/** Closed ```a2ui fenced blocks in a reply, as surfaces: a model that writes A2UI directly gets interactive cards. */
export function extractA2uiSurfaces(markdown: string): A2uiSurfaceSnapshot[] {
  if (!markdown.includes("```")) return [];
  const envelopes: Raw[] = [];
  for (const match of markdown.matchAll(FENCE)) {
    const body = match[1].trim();
    if (!body) continue;
    try {
      const json = JSON.parse(body);
      if (Array.isArray(json)) envelopes.push(...json.filter(isObject));
      else if (isObject(json)) envelopes.push(json);
      continue;
    } catch {
      /* JSONL below */
    }
    for (const line of body.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{")) continue;
      try {
        const json = JSON.parse(trimmed);
        if (isObject(json)) envelopes.push(json);
      } catch {
        /* not an envelope */
      }
    }
  }
  return envelopes.length ? materializeA2ui(envelopes) : [];
}

/** Whether two snapshots show the same surface, so a repeated update does not redraw its card. */
export function sameSurfacePayload(a: A2uiSurfaceSnapshot, b: A2uiSurfaceSnapshot): boolean {
  return (
    a.surfaceId === b.surfaceId &&
    a.catalogId === b.catalogId &&
    a.sendDataModel === b.sendDataModel &&
    a.root === b.root &&
    (a.title ?? null) === (b.title ?? null) &&
    Boolean(a.deleted) === Boolean(b.deleted) &&
    JSON.stringify(a.components) === JSON.stringify(b.components) &&
    JSON.stringify(a.dataModel) === JSON.stringify(b.dataModel)
  );
}
