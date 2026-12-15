/**
 * A browser, computer or phone tool call, worded in the interface language: the macOS app's
 * DeviceCall (DeviceUse.swift). The transcript row and the approval card show `title`; the card
 * also shows `approvalDetail` (what would be typed, run, uploaded or opened).
 */
import { t } from "./l10n";

export interface DeviceCall {
  computer: boolean;
  phone?: boolean;
  device?: string;
  action: string;
  ref?: string;
  coordinate?: number[];
  url?: string;
  text?: string;
  query?: string;
  tab?: string;
  direction?: string;
  duration?: number;
  paths?: string[];
}

const URL_LENGTH = 96;

const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** The call in a tool call's `rawInput`, which names its tool in `variant`; null for any other tool. */
export function deviceCall(rawInput: unknown): DeviceCall | null {
  if (!rawInput || typeof rawInput !== "object") return null;
  const input = rawInput as Record<string, unknown>;
  const action = str(input.action);
  if (!action) return null;
  let computer: boolean;
  let phone: boolean | undefined;
  switch (input.variant) {
    case "Browser":
      computer = false;
      break;
    case "Computer":
      computer = true;
      break;
    case "Phone":
      computer = false;
      phone = true;
      break;
    default:
      return null;
  }
  const coordinate = Array.isArray(input.coordinate) ? input.coordinate.filter((v): v is number => typeof v === "number") : undefined;
  const tab = str(input.tab_id) ?? (typeof input.tab_id === "number" ? String(input.tab_id) : undefined);
  return {
    computer,
    ...(phone ? { phone } : {}),
    device: str(input.device),
    action,
    ref: str(input.ref),
    coordinate,
    url: str(input.url),
    text: str(input.text),
    query: str(input.query),
    tab,
    direction: str(input.scroll_direction) ?? str(input.direction),
    duration: typeof input.duration === "number" ? input.duration : undefined,
    paths: Array.isArray(input.paths) ? input.paths.filter((p): p is string => typeof p === "string") : undefined,
  };
}

function trimmed(value: string | undefined): string | undefined {
  const text = value?.trim();
  return text ? text : undefined;
}

function short(text: string, length: number): string {
  const chars = [...text];
  return chars.length > length ? chars.slice(0, length).join("") + "…" : text;
}

export function deviceFamily(call: DeviceCall): string {
  if (call.phone) {
    if (call.device === "iphone") return "iPhone";
    if (call.device === "android") return "Android";
    return t("device_phone", "Phone");
  }
  return call.computer ? t("device_computer", "Computer") : t("device_browser", "Browser");
}

/** "Browser: Click ref_3". */
export function deviceTitle(call: DeviceCall): string {
  return t("device_title", "{family}: {action}", { family: deviceFamily(call), action: devicePhrase(call) });
}

/** The approval card's line under its title: what would be typed, run, uploaded, or opened. */
export function approvalDetail(call: DeviceCall): string {
  if (call.phone && call.action === "pair_android") return "";
  switch (call.action) {
    case "type":
    case "javascript_exec":
      return (call.text ?? "").split("\n").slice(0, 40).join("\n");
    case "file_upload":
      return (call.paths ?? []).join("\n");
    case "navigate":
      return (call.url?.length ?? 0) > URL_LENGTH ? (call.url ?? "") : "";
    default:
      return "";
  }
}

function target(call: DeviceCall): string | undefined {
  const ref = trimmed(call.ref);
  if (ref) return ref;
  if (call.coordinate?.length === 2) return `(${Math.round(call.coordinate[0])}, ${Math.round(call.coordinate[1])})`;
  if (!call.phone || !trimmed(call.text)) return undefined;
  return "“" + shortText(call) + "”";
}

function shortText(call: DeviceCall): string {
  return short((trimmed(call.text) ?? "").replaceAll("\n", " "), 48);
}

function seconds(call: DeviceCall): string {
  if (call.duration === undefined) return "";
  return Number.isInteger(call.duration) ? String(call.duration) : String(call.duration);
}

function scrollPhrase(direction: string | undefined, fallback: () => string): string {
  switch (trimmed(direction)) {
    case "up":
      return t("device_scroll_up", "Scroll up");
    case "down":
      return t("device_scroll_down", "Scroll down");
    case "left":
      return t("device_scroll_left", "Scroll left");
    case "right":
      return t("device_scroll_right", "Scroll right");
    default:
      return fallback();
  }
}

function withTarget(call: DeviceCall, key: string, en: string, bareKey: string, bareEn: string): string {
  const where = target(call);
  return where ? t(key, en, { target: where }) : t(bareKey, bareEn);
}

function phonePhrase(call: DeviceCall): string | undefined {
  switch (call.action) {
    case "status":
      return t("device_phone_status", "Check the phone connection");
    case "connect":
      return t("device_phone_connect", "Connect the phone");
    case "read_screen":
      return t("device_phone_read", "Read the screen");
    case "tap":
      return withTarget(call, "device_phone_tap_target", "Tap {target}", "device_phone_tap", "Tap");
    case "long_press":
      return withTarget(call, "device_phone_long_press_target", "Long-press {target}", "device_phone_long_press", "Long-press");
    case "swipe":
      switch (trimmed(call.direction)) {
        case "up":
          return t("device_phone_swipe_up", "Swipe up");
        case "down":
          return t("device_phone_swipe_down", "Swipe down");
        case "left":
          return t("device_phone_swipe_left", "Swipe left");
        case "right":
          return t("device_phone_swipe_right", "Swipe right");
        default:
          return t("device_phone_swipe", "Swipe");
      }
    case "scroll":
      return scrollPhrase(call.direction, () => t("device_phone_scroll", "Scroll the screen"));
    case "drag":
      return withTarget(call, "device_drag_to", "Drag to {target}", "device_drag", "Drag");
    case "home":
      return t("device_phone_home", "Go to the Home Screen");
    case "back":
      return t("device_go_back", "Go back");
    case "app_switcher":
      return t("device_phone_app_switcher", "Open the app switcher");
    case "open_app":
      return t("device_phone_open_app", "Open {app}", { app: shortText(call) });
    case "list_apps":
      return t("device_phone_list_apps", "List apps");
    case "pair_android":
      return t("device_phone_pair", "Pair an Android phone");
    default:
      return undefined;
  }
}

/** What the call does: "Click ref_3", "Open https://example.com". */
export function devicePhrase(call: DeviceCall): string {
  if (call.phone) {
    const phrase = phonePhrase(call);
    if (phrase) return phrase;
  }
  switch (call.action) {
    case "navigate": {
      const url = trimmed(call.url);
      if (url === "back") return t("device_go_back", "Go back");
      if (url === "forward") return t("device_go_forward", "Go forward");
      if (url === "reload") return t("device_reload", "Reload page");
      if (url) return t("device_open_url", "Open {url}", { url: short(url, URL_LENGTH) });
      return t("device_open_page", "Open a page");
    }
    case "screenshot":
      return t("device_screenshot", "Take a screenshot");
    case "zoom":
      return t("device_zoom", "Zoom in");
    case "left_click":
      return withTarget(call, "device_click_target", "Click {target}", "device_click", "Click");
    case "right_click":
      return withTarget(call, "device_right_click_target", "Right-click {target}", "device_right_click", "Right-click");
    case "middle_click":
      return withTarget(call, "device_middle_click_target", "Middle-click {target}", "device_middle_click", "Middle-click");
    case "double_click":
      return withTarget(call, "device_double_click_target", "Double-click {target}", "device_double_click", "Double-click");
    case "triple_click":
      return withTarget(call, "device_triple_click_target", "Triple-click {target}", "device_triple_click", "Triple-click");
    case "hover":
      return withTarget(call, "device_hover_target", "Hover over {target}", "device_move_pointer", "Move the pointer");
    case "mouse_move":
      return withTarget(call, "device_move_pointer_to", "Move the pointer to {target}", "device_move_pointer", "Move the pointer");
    case "left_click_drag":
      return withTarget(call, "device_drag_to", "Drag to {target}", "device_drag", "Drag");
    case "left_mouse_down":
      return t("device_mouse_down", "Press the mouse button");
    case "left_mouse_up":
      return t("device_mouse_up", "Release the mouse button");
    case "scroll":
      return scrollPhrase(call.direction, () => t("device_scroll_page", "Scroll the page"));
    case "scroll_to":
      return withTarget(call, "device_scroll_to", "Scroll to {target}", "device_scroll_page", "Scroll the page");
    case "type":
      return t("device_type", "Type “{text}”", { text: shortText(call) });
    case "key":
      return t("device_press", "Press {keys}", { keys: shortText(call) });
    case "hold_key":
      return t("device_hold", "Hold {keys}", { keys: shortText(call) });
    case "wait":
      return t("device_wait", "Wait {seconds} s", { seconds: seconds(call) });
    case "read_page":
      return t("device_read_page", "Read the page");
    case "find":
      return t("device_find", "Find “{query}”", { query: short(trimmed(call.query) ?? "", 48) });
    case "get_page_text":
      return t("device_page_text", "Read the page text");
    case "form_input":
      return withTarget(call, "device_fill_target", "Fill in {target}", "device_fill_field", "Fill in a field");
    case "file_upload":
      return t("device_upload", "Upload files");
    case "read_console":
      return t("device_console", "Read the console");
    case "read_network":
      return t("device_network", "Read network requests");
    case "javascript_exec":
      return t("device_javascript", "Run JavaScript");
    case "new_tab":
      return t("device_new_tab", "Open a new tab");
    case "list_tabs":
      return t("device_list_tabs", "List tabs");
    case "switch_tab":
      return t("device_switch_tab", "Switch to {tab}", { tab: trimmed(call.tab) ?? "" });
    case "close_tab":
      return t("device_close_tab", "Close {tab}", { tab: trimmed(call.tab) ?? "" });
    case "cursor_position":
      return t("device_cursor", "Find the pointer");
    default:
      return call.action;
  }
}

export function deviceIcon(call: DeviceCall): "phone" | "pointer" | "globe" {
  return call.phone ? "phone" : call.computer ? "pointer" : "globe";
}
