// Small building blocks shared by the window's views: sheets (modal dialogs), popover menus, context
// menus, switches and list keyboard navigation. Plain React; colours come from the theme variables.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { t } from "@shared/l10n";
import { XIcon } from "./icons";

/** A modal sheet like the macOS app's `.sheet`: Esc or a click outside closes it. */
export function Sheet({ title, onClose, children, width = 560, footer, testID, bodyClassName }: {
  title: ReactNode; onClose: () => void; children: ReactNode; width?: number; footer?: ReactNode; testID?: string; bodyClassName?: string;
}) {
  useEscape(onClose);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined} style={{ width: `min(${width}px, 92vw)` }} data-testid={testID}>
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={t("close", "Close")}><XIcon size={16} /></button>
        </div>
        <div className={bodyClassName ?? "min-h-0 flex-1 overflow-y-auto px-4 py-3"}>{children}</div>
        {footer ? <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}

export function useEscape(onEscape: () => void, active = true): void {
  const ref = useRef(onEscape);
  ref.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const listener = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); ref.current(); }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [active]);
}

export function useOutsideClick(ref: React.RefObject<HTMLElement | null>, onOutside: () => void, active = true): void {
  const callback = useRef(onOutside);
  callback.current = onOutside;
  useEffect(() => {
    if (!active) return;
    const listener = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) callback.current();
    };
    window.addEventListener("mousedown", listener);
    return () => window.removeEventListener("mousedown", listener);
  }, [ref, active]);
}

export interface MenuEntry {
  id: string;
  label: ReactNode;
  detail?: ReactNode;
  icon?: ReactNode;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void;
}

/** A dropdown list anchored to its trigger. Arrow keys move, Enter picks, Esc closes. */
export function Popover({ open, onClose, anchor = "bottom-left", children, className = "", testID }: {
  open: boolean; onClose: () => void; anchor?: "bottom-left" | "bottom-right" | "top-left" | "top-right"; children: ReactNode; className?: string; testID?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useOutsideClick(ref, onClose, open);
  useEscape(onClose, open);
  if (!open) return null;
  const position = {
    "bottom-left": "top-full left-0 mt-1",
    "bottom-right": "top-full right-0 mt-1",
    "top-left": "bottom-full left-0 mb-1",
    "top-right": "bottom-full right-0 mb-1",
  }[anchor];
  return (
    <div ref={ref} className={`menu absolute z-40 ${position} ${className}`} role="menu" data-testid={testID}>
      {children}
    </div>
  );
}

export function MenuList({ entries, onDone }: { entries: MenuEntry[]; onDone: () => void }) {
  const [active, setActive] = useState(() => Math.max(0, entries.findIndex((e) => e.checked)));
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { listRef.current?.focus(); }, []);
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "ArrowDown") { event.preventDefault(); setActive((i) => nextEnabled(entries, i, 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => nextEnabled(entries, i, -1)); }
    else if (event.key === "Enter") {
      event.preventDefault();
      const entry = entries[active];
      if (entry && !entry.disabled) { entry.onSelect(); onDone(); }
    }
  };
  return (
    <div ref={listRef} tabIndex={-1} onKeyDown={onKeyDown} className="max-h-[60vh] overflow-y-auto outline-none">
      {entries.map((entry, index) => (
        <div key={entry.id}>
          {entry.separatorBefore ? <div className="my-1 border-t border-line" /> : null}
          <button
            role="menuitemradio"
            aria-checked={entry.checked ?? false}
            disabled={entry.disabled}
            className={`menu-item ${entry.danger ? "text-bad" : ""} ${entry.disabled ? "opacity-50" : ""}`}
            data-active={index === active}
            onMouseEnter={() => setActive(index)}
            onClick={() => { entry.onSelect(); onDone(); }}
          >
            <span className="flex w-4 shrink-0 justify-center text-muted">{entry.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{entry.label}</span>
              {entry.detail ? <span className="block truncate text-xs text-muted">{entry.detail}</span> : null}
            </span>
            {entry.checked ? <span className="text-accent">✓</span> : null}
          </button>
        </div>
      ))}
    </div>
  );
}

function nextEnabled(entries: MenuEntry[], from: number, step: number): number {
  if (!entries.length) return 0;
  let index = from;
  for (let i = 0; i < entries.length; i++) {
    index = (index + step + entries.length) % entries.length;
    if (!entries[index].disabled) return index;
  }
  return from;
}

/** A right-click menu at the pointer. */
export function ContextMenu({ at, entries, onClose }: { at: { x: number; y: number } | null; entries: MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(at);
  useOutsideClick(ref, onClose, at !== null);
  useEscape(onClose, at !== null);
  useLayoutEffect(() => {
    if (!at || !ref.current) { setPosition(at); return; }
    const rect = ref.current.getBoundingClientRect();
    setPosition({ x: Math.min(at.x, window.innerWidth - rect.width - 8), y: Math.min(at.y, window.innerHeight - rect.height - 8) });
  }, [at]);
  if (!at) return null;
  return (
    <div ref={ref} className="menu fixed z-50 min-w-48" style={{ left: position?.x ?? at.x, top: position?.y ?? at.y }} role="menu">
      <MenuList entries={entries} onDone={onClose} />
    </div>
  );
}

export function Toggle({ checked, onChange, label, detail, testID }: { checked: boolean; onChange: (value: boolean) => void; label?: ReactNode; detail?: ReactNode; testID?: string }) {
  return (
    <label className={label === undefined ? "flex shrink-0 cursor-default items-center" : "flex cursor-default items-start gap-3 py-2"}>
      {label === undefined ? null : (
        <span className="min-w-0 flex-1">
          <span className="block text-[13px]">{label}</span>
          {detail ? <span className="block text-xs text-muted">{detail}</span> : null}
        </span>
      )}
      <button
        role="switch"
        aria-checked={checked}
        data-testid={testID}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? "bg-accent" : "bg-line"}`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? "left-[18px]" : "left-0.5"}`} />
      </button>
    </label>
  );
}

export function Select<T extends string>({ value, options, onChange, label, testID }: {
  value: T; options: { id: T; title: string }[]; onChange: (value: T) => void; label: ReactNode; testID?: string;
}) {
  return (
    <label className="flex items-center gap-3 py-2">
      <span className="min-w-0 flex-1 text-[13px]">{label}</span>
      <select className="field !w-auto min-w-44" value={value} data-testid={testID} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
      </select>
    </label>
  );
}

/** Up/Down/Enter over a filtered list, for palettes and pickers. */
export function useListNavigation<T>(items: T[], onPick: (item: T) => void) {
  const [index, setIndex] = useState(0);
  useEffect(() => { setIndex((i) => Math.min(i, Math.max(0, items.length - 1))); }, [items.length]);
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "ArrowDown") { event.preventDefault(); setIndex((i) => (items.length ? (i + 1) % items.length : 0)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0)); }
    else if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      const item = items[index];
      if (item !== undefined) { event.preventDefault(); onPick(item); }
    }
  };
  return { index, setIndex, onKeyDown };
}

export function Kbd({ keys }: { keys: string[] }) {
  return <span className="inline-flex gap-1">{keys.map((k) => <kbd key={k} className="kbd">{k}</kbd>)}</span>;
}

export function Spinner({ size = 14 }: { size?: number }) {
  return (
    <svg className="spin" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function Empty({ title, detail, action }: { title: ReactNode; detail?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
      <div className="text-[14px] font-medium">{title}</div>
      {detail ? <div className="max-w-sm text-[13px] text-muted">{detail}</div> : null}
      {action}
    </div>
  );
}

/** Copies text and briefly shows a check. */
export function useCopy(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return [copied, (text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1400);
    });
  }];
}
