// The colours and wording of reasoning and running tool calls: a port of the macOS app's
// ThinkingEffects.swift palettes and TranscriptToolRow tone rule, with the inline Markdown of a
// tool call's title (TranscriptParts.toolTitle).

/** The reasoning block's sweep: cool to warm and back, as in macOS `ThinkingPalette.nsColors`. */
export const THINKING_COLORS = ["#598cff", "#9e6bff", "#fa66b8", "#ff9e52", "#fa66b8", "#9e6bff", "#598cff"] as const;

/** A running tool call's sweep, in blues, ending where it starts (`ExecutingPalette.nsColors`). */
export const EXECUTING_COLORS = ["#3366ff", "#1a9eff", "#47dbfa", "#1a9eff", "#3366ff"] as const;

export type ToolTone = "idle" | "running" | "completed" | "failed";

/**
 * How a tool call is shown: green when it completed, red when it failed, blue while it runs; a
 * call that is unfinished after its turn stopped is idle. macOS `TranscriptToolRow.Tone`.
 */
export function toolTone(status: string | undefined, turnRunning: boolean): ToolTone {
  if (status === "completed") return "completed";
  if (status === "failed") return "failed";
  return turnRunning ? "running" : "idle";
}

export type ToolTitleKind = "text" | "code" | "strong" | "em";
export interface ToolTitleSegment {
  kind: ToolTitleKind;
  text: string;
}

/**
 * A tool call's title as inline Markdown, as macOS `TranscriptParts.toolTitle` renders it: code
 * spans in monospace on an inline-code background, bold and italics. A marker with no closing
 * partner is left as the text it is.
 */
export function toolTitleSegments(text: string): ToolTitleSegment[] {
  if (!text) return [];
  if (!text.includes("`") && !text.includes("*")) return [{ kind: "text", text }];
  const segments: ToolTitleSegment[] = [];
  let plain = "";
  const flush = () => {
    if (plain) {
      segments.push({ kind: "text", text: plain });
      plain = "";
    }
  };
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === "`") {
      let run = 1;
      while (text[index + run] === "`") run += 1;
      const fence = "`".repeat(run);
      const close = text.indexOf(fence, index + run);
      if (close >= 0) {
        flush();
        segments.push({ kind: "code", text: text.slice(index + run, close) });
        index = close + run;
      } else {
        plain += fence;
        index += run;
      }
      continue;
    }
    if (char === "*") {
      if (text[index + 1] === "*") {
        const close = text.indexOf("**", index + 2);
        if (close > index + 2) {
          flush();
          segments.push({ kind: "strong", text: text.slice(index + 2, close) });
          index = close + 2;
          continue;
        }
      } else if (text[index + 1] !== " ") {
        const close = text.indexOf("*", index + 1);
        if (close > index + 1) {
          flush();
          segments.push({ kind: "em", text: text.slice(index + 1, close) });
          index = close + 1;
          continue;
        }
      }
    }
    plain += char;
    index += 1;
  }
  flush();
  return segments.length ? segments : [{ kind: "text", text }];
}
