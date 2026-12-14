/**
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

function normalizeComponent(raw: unknown): A2uiComponent | null {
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
