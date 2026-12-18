// Small, comment-preserving edits to crok's config.toml, as GrokConfig.swift makes them: set or read one
// string key in one table, leaving every other line as it was.

const header = (line: string): string | null => {
  const match = line.trim().match(/^\[([^\[\]]+)\]\s*(#.*)?$/);
  return match ? match[1].trim().replace(/^"|"$/g, "") : null;
};

function keyValue(line: string): [string, string] | null {
  const match = line.match(/^\s*("?)([A-Za-z0-9_.-]+)\1\s*=\s*(.*?)\s*$/);
  return match ? [match[2], match[3]] : null;
}

/** A value and the comment after it (with the spaces before it); a `#` inside a quoted string is part of the value. */
function splitComment(raw: string): [string, string] {
  let quote: string | null = null;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quote) {
      if (c === "\\" && quote === '"') i += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "#") {
      let start = i;
      while (start > 0 && (raw[start - 1] === " " || raw[start - 1] === "\t")) start -= 1;
      return [raw.slice(0, start), raw.slice(start)];
    }
  }
  return [raw, ""];
}

export function unquote(value: string): string {
  const v = splitComment(value)[0].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  return v;
}

const quote = (value: string) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** A string value of `key` in `[table]` (or at the top level when table is ""). */
export function readString(text: string, key: string, table = ""): string | null {
  let current = "";
  for (const line of text.split(/\r?\n/)) {
    const name = header(line);
    if (name !== null) { current = name; continue; }
    if (line.trim().startsWith("[[")) { current = "\u0000"; continue; }
    if (current !== table) continue;
    const kv = keyValue(line);
    if (kv && kv[0] === key) return unquote(kv[1]);
  }
  return null;
}

/** Returns the text with `key = "value"` set in `[table]`, adding the table at the end if it is missing. */
export function setString(text: string, key: string, value: string, table: string): string {
  return setValue(text, key, quote(value), table);
}

/** Returns the text with `key = true|false` set in `[table]`. */
export function setBool(text: string, key: string, value: boolean, table: string): string {
  return setValue(text, key, value ? "true" : "false", table);
}

function setValue(text: string, key: string, literal: string, table: string): string {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.length ? text.split(/\r?\n/) : [];
  let current = "";
  let tableEnd = -1;
  let indent = "";
  for (let i = 0; i < lines.length; i++) {
    const name = header(lines[i]);
    if (name !== null || lines[i].trim().startsWith("[[")) {
      if (current === table && tableEnd >= 0) break;
      current = name ?? "\u0000";
      if (current === table) tableEnd = i + 1;
      continue;
    }
    if (current !== table) continue;
    const kv = keyValue(lines[i]);
    if (kv && kv[0] === key) {
      const comment = splitComment(kv[1])[1];
      lines[i] = `${key} = ${literal}${comment}`;
      return lines.join(newline);
    }
    // After the table's last statement, lined up with it; a comment (often the next table's) is not one.
    const trimmed = lines[i].trim();
    if (trimmed && !trimmed.startsWith("#")) {
      tableEnd = i + 1;
      if (kv) indent = lines[i].match(/^[ \t]*/)![0];
    }
  }
  if (tableEnd >= 0) {
    lines.splice(tableEnd, 0, `${indent}${key} = ${literal}`);
    return lines.join(newline);
  }
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (lines.length) lines.push("");
  lines.push(`[${table}]`, `${key} = ${literal}`, "");
  return lines.join(newline);
}

/** A boolean value of `key` in `[table]`; null when it is missing or not a boolean. */
export function readBool(text: string, key: string, table = ""): boolean | null {
  const value = readString(text, key, table);
  return value === "true" ? true : value === "false" ? false : null;
}

/** The permission modes of the composer's Permissions menu (`[ui] permission_mode`). */
export type PermissionMode = "default" | "ask" | "auto" | "always-approve";
export const PERMISSION_MODES: PermissionMode[] = ["default", "ask", "auto", "always-approve"];

/** `[ui]` keys in the harness's precedence: `permission_mode`, then `approval_mode`, then legacy `yolo`. Null when none is set. */
export function configuredPermissionMode(text: string): PermissionMode | null {
  const raw = readString(text, "permission_mode", "ui");
  if (raw !== null) return (PERMISSION_MODES as string[]).includes(raw) ? (raw as PermissionMode) : "ask";
  const approval = readString(text, "approval_mode", "ui");
  if (approval !== null) return approval === "always-approve" ? "always-approve" : "ask";
  const yolo = readBool(text, "yolo", "ui");
  if (yolo !== null) return yolo ? "always-approve" : "ask";
  return null;
}

/** `_x.ai/yolo_mode_changed`'s parameters for a mode. */
export function permissionNotification(mode: PermissionMode): Record<string, unknown> {
  return { yolo_mode: mode === "always-approve", auto_mode: mode === "auto", permission_mode: mode };
}
