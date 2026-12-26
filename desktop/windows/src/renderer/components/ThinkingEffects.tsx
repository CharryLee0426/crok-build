// The live look of reasoning and running tool calls, a port of the macOS app's ThinkingEffects.swift:
// a band of colour sweeping across the block and back, drawn as a thin loading bar along reasoning's
// bottom edge, a liquid rim and glow around the block, a turning gradient sparkle on its title and a
// blue arc spinner on a tool call at work. CSS runs the sweeps and turns; Reduce Motion keeps the
// colours still.
import { useEffect, useId, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { THINKING_COLORS } from "@shared/thinking";

const REDUCE_MOTION = "(prefers-reduced-motion: reduce)";

function motionQuery(): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(REDUCE_MOTION) : null;
}

/** Whether the person asked for reduced motion; the effects keep their colours but stand still. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => Boolean(motionQuery()?.matches));
  useEffect(() => {
    const media = motionQuery();
    if (!media) return;
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

function gradient(colors: readonly string[]): string {
  return `linear-gradient(90deg, ${colors.join(", ")})`;
}

/**
 * The liquid rim, glow and wash behind a reasoning block or a running tool call. The effect reaches
 * 10 px past the card on every side; with `active` off the contents are left as they are.
 */
export function ThinkingLiquid({ active, cornerRadius, colors = THINKING_COLORS, kind = "thinking", animated, children }: {
  active: boolean;
  cornerRadius: number;
  colors?: readonly string[];
  kind?: "thinking" | "executing";
  animated?: boolean;
  children: ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  const moving = (animated ?? !reduced) && active;
  const style = {
    "--thinking-gradient": gradient(colors),
    "--thinking-radius": `${cornerRadius}px`,
  } as CSSProperties;
  return (
    <div className="thinking-host">
      {active ? (
        <div
          className={`thinking-liquid ${kind}`}
          aria-hidden="true"
          data-testid={kind === "executing" ? "executing-liquid" : "thinking-liquid"}
          data-kind={kind}
          data-animated={moving ? "true" : "false"}
          style={style}
        >
          <div className="thinking-liquid-layer thinking-liquid-wash" data-testid="thinking-liquid-wash" />
          <div className="thinking-liquid-layer thinking-liquid-glow" data-testid="thinking-liquid-glow" />
          <div className="thinking-liquid-layer thinking-liquid-rim" data-testid="thinking-liquid-rim" />
        </div>
      ) : null}
      {children}
    </div>
  );
}

/** The thin indeterminate bar along a reasoning block's bottom edge. */
export function ThinkingProgressBar({ height = 2, animated }: { height?: number; animated?: boolean }) {
  const reduced = usePrefersReducedMotion();
  const moving = animated ?? !reduced;
  const colors = THINKING_COLORS;
  const style = {
    height,
    "--thinking-gradient": gradient(colors),
    "--thinking-shadow": colors[Math.min(1, colors.length - 1)],
  } as CSSProperties;
  return (
    <div className="thinking-progress" aria-hidden="true" data-testid="thinking-progress-bar" data-animated={moving ? "true" : "false"} style={style}>
      <div className="thinking-progress-segment">
        <div className="thinking-progress-gradient" />
      </div>
    </div>
  );
}

/** A short arc turning over a faint ring, in place of a tool call's icon while it runs. */
export function SpinnerLayer({ size = 13, color = "var(--executing-tint)", animated, testID = "tool-spinner" }: {
  size?: number;
  color?: string;
  animated?: boolean;
  testID?: string;
}) {
  const reduced = usePrefersReducedMotion();
  const moving = animated ?? !reduced;
  return (
    <svg
      className={`thinking-spinner${moving ? " thinking-turn" : ""}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      data-testid={testID}
      data-animated={moving ? "true" : "false"}
      style={{ color }}
    >
      <circle cx="12" cy="12" r="9.2" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3.2" />
      <circle cx="12" cy="12" r="9.2" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" pathLength="100" strokeDasharray="68 32" />
    </svg>
  );
}

const SPARKLE_PATH = "M12 2.2Q13.4 9.2 21.8 12Q13.4 14.8 12 21.8Q10.6 14.8 2.2 12Q10.6 9.2 12 2.2Z";

/** The reasoning block's sparkle: muted, or filled with the thinking colours and turning while it streams. */
export function TurningSparkle({ turns, colored, size = 13, animated }: {
  turns: boolean;
  colored: boolean;
  size?: number;
  animated?: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const moving = turns && (animated ?? !reduced);
  const rawId = useId();
  const id = `sparkle-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <span
      className={`thinking-sparkle${moving ? " thinking-turn" : ""}`}
      data-testid="thinking-sparkle"
      data-turns={turns ? "true" : "false"}
      data-animated={moving ? "true" : "false"}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        {colored ? (
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
              {THINKING_COLORS.map((color, index) => (
                <stop key={index} offset={`${(index / (THINKING_COLORS.length - 1)) * 100}%`} stopColor={color} />
              ))}
            </linearGradient>
          </defs>
        ) : null}
        <path d={SPARKLE_PATH} fill={colored ? `url(#${id})` : "currentColor"} />
      </svg>
    </span>
  );
}
