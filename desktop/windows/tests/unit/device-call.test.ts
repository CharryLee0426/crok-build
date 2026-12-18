/**
 * Browser, computer and phone calls (device-call.ts), held to the Mac's DeviceCall (DeviceUse.swift)
 * with the cases of DeviceUseTests and PhoneUseTests, in English and the other interface languages.
 */
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage, t } from "@shared/l10n";
import { approvalDetail, deviceCall, deviceFamily, deviceIcon, devicePhrase, deviceTitle, type DeviceCall } from "@shared/device-call";

afterEach(() => setLanguage("en"));

function call(input: Record<string, unknown>): DeviceCall {
  const parsed = deviceCall(input);
  if (!parsed) throw new Error(`not a device call: ${JSON.stringify(input)}`);
  return parsed;
}
const phrase = (input: Record<string, unknown>) => devicePhrase(call(input));

describe("reading a call (DeviceCall(rawInput:))", () => {
  it("knows the tool by `variant`, and nothing else is a device call", () => {
    expect(call({ variant: "Browser", action: "left_click", ref: "ref_3" })).toMatchObject({ computer: false, action: "left_click", ref: "ref_3" });
    expect(call({ variant: "Computer", action: "screenshot" }).computer).toBe(true);
    expect(call({ variant: "Phone", action: "home", device: "android" })).toMatchObject({ computer: false, phone: true, device: "android" });
    expect(call({ variant: "Browser", action: "screenshot" }).phone).toBeUndefined();
    expect(deviceCall({ variant: "WebFetch", action: "fetch" })).toBeNull();
    expect(deviceCall({ variant: "Browser" })).toBeNull();
    // The model's own arguments do not name the tool.
    expect(deviceCall({ action: "screenshot" })).toBeNull();
    expect(deviceCall({ variant: "Browser", action: 3 })).toBeNull();
    expect(deviceCall(null)).toBeNull();
    expect(deviceCall("left_click")).toBeNull();
  });

  it("reads tab ids written as numbers, either direction field, numbers and file lists", () => {
    expect(call({ variant: "Browser", action: "switch_tab", tab_id: 7 }).tab).toBe("7");
    expect(call({ variant: "Browser", action: "scroll", scroll_direction: "up", direction: "down" }).direction).toBe("up");
    expect(call({ variant: "Phone", action: "swipe", direction: "left" }).direction).toBe("left");
    expect(call({ variant: "Computer", action: "left_click", coordinate: [1, "x", 2] }).coordinate).toEqual([1, 2]);
    expect(call({ variant: "Browser", action: "file_upload", paths: ["C:\\a.txt", 4, "/b.png"] }).paths).toEqual(["C:\\a.txt", "/b.png"]);
    expect(call({ variant: "Computer", action: "wait", duration: "2" }).duration).toBeUndefined();
  });
});

describe("wording a call (DeviceCall.title / phrase)", () => {
  it("words browser and computer calls from their input (testCallsAreWordedFromTheirInput)", () => {
    const click = call({ variant: "Browser", action: "left_click", ref: "ref_3" });
    expect(deviceTitle(click)).toBe("Browser: Click ref_3");
    expect(deviceIcon(click)).toBe("globe");
    expect(approvalDetail(click)).toBe("");
    const at = call({ variant: "Computer", action: "double_click", coordinate: [640.4, 359.6] });
    expect(devicePhrase(at)).toBe("Double-click (640, 360)");
    expect(deviceIcon(at)).toBe("pointer");
    expect(phrase({ variant: "Computer", action: "left_click" })).toBe("Click");
    expect(phrase({ variant: "Browser", action: "navigate", url: "back" })).toBe("Go back");
    expect(phrase({ variant: "Browser", action: "scroll", scroll_direction: "down" })).toBe("Scroll down");
    expect(phrase({ variant: "Browser", action: "switch_tab", tab_id: "tab_2" })).toBe("Switch to tab_2");
    expect(phrase({ variant: "Computer", action: "wait", duration: 1.5 })).toBe("Wait 1.5 s");
    expect(phrase({ variant: "Computer", action: "wait", duration: 2 })).toBe("Wait 2 s");
    const typed = call({ variant: "Computer", action: "type", text: "hello\nworld" });
    expect(devicePhrase(typed)).toBe("Type “hello world”");
    expect(approvalDetail(typed)).toBe("hello\nworld");
    const long = "https://example.com/" + "a".repeat(120);
    const open = call({ variant: "Browser", action: "navigate", url: long });
    expect(devicePhrase(open)).toBe(`Open ${long.slice(0, 96)}…`);
    expect(approvalDetail(open)).toBe(long);
  });

  it("words phone calls from their input (testPhoneCallsAreWordedFromTheirInput)", () => {
    const tap = call({ variant: "Phone", action: "tap", text: "Weather" });
    expect(deviceTitle(tap)).toBe("Phone: Tap “Weather”");
    expect(deviceIcon(tap)).toBe("phone");
    const at = call({ variant: "Phone", device: "iphone", action: "tap", coordinate: [120.2, 399.7] });
    expect(deviceTitle(at)).toBe("iPhone: Tap (120, 400)");
    expect(deviceTitle(call({ variant: "Phone", device: "android", action: "scroll", direction: "down" }))).toBe("Android: Scroll down");
    expect(phrase({ variant: "Phone", action: "swipe", direction: "left" })).toBe("Swipe left");
    expect(phrase({ variant: "Phone", action: "open_app", text: "Settings" })).toBe("Open Settings");
    expect(phrase({ variant: "Phone", action: "screenshot" })).toBe("Take a screenshot");
    expect(phrase({ variant: "Phone", action: "read_screen" })).toBe("Read the screen");
    expect(phrase({ variant: "Phone", action: "home" })).toBe("Go to the Home Screen");
    const pair = call({ variant: "Phone", action: "pair_android", text: "123456" });
    expect(devicePhrase(pair)).toBe("Pair an Android phone");
    // The pairing code is the person's to read out, not a card to keep.
    expect(approvalDetail(pair)).toBe("");
    const typed = call({ variant: "Phone", action: "type", text: "hi\nthere" });
    expect(devicePhrase(typed)).toBe("Type “hi there”");
    expect(approvalDetail(typed)).toBe("hi\nthere");
    // Only a phone call touches text.
    expect(phrase({ variant: "Computer", action: "left_click", text: "shift" })).toBe("Click");
  });

  it.each([
    [{ action: "navigate", url: "forward" }, "Go forward"],
    [{ action: "navigate", url: " reload " }, "Reload page"],
    [{ action: "navigate", url: "https://example.com" }, "Open https://example.com"],
    [{ action: "navigate", url: "  " }, "Open a page"],
    [{ action: "navigate" }, "Open a page"],
    [{ action: "screenshot" }, "Take a screenshot"],
    [{ action: "zoom" }, "Zoom in"],
    [{ action: "right_click", ref: "ref_1" }, "Right-click ref_1"],
    [{ action: "middle_click" }, "Middle-click"],
    [{ action: "triple_click", coordinate: [1, 2] }, "Triple-click (1, 2)"],
    [{ action: "hover", ref: "ref_9" }, "Hover over ref_9"],
    [{ action: "hover" }, "Move the pointer"],
    [{ action: "mouse_move", coordinate: [10, 20] }, "Move the pointer to (10, 20)"],
    [{ action: "left_click_drag", coordinate: [5, 6] }, "Drag to (5, 6)"],
    [{ action: "left_click_drag" }, "Drag"],
    [{ action: "left_mouse_down" }, "Press the mouse button"],
    [{ action: "left_mouse_up" }, "Release the mouse button"],
    [{ action: "scroll", direction: "left" }, "Scroll left"],
    [{ action: "scroll", direction: "sideways" }, "Scroll the page"],
    [{ action: "scroll_to", ref: "ref_2" }, "Scroll to ref_2"],
    [{ action: "scroll_to" }, "Scroll the page"],
    [{ action: "key", text: "ctrl+s" }, "Press ctrl+s"],
    [{ action: "hold_key", text: "shift" }, "Hold shift"],
    [{ action: "wait" }, "Wait  s"],
    [{ action: "read_page" }, "Read the page"],
    [{ action: "find", query: "  sign up button " }, "Find “sign up button”"],
    [{ action: "get_page_text" }, "Read the page text"],
    [{ action: "form_input", ref: "ref_4", value: "abc" }, "Fill in ref_4"],
    [{ action: "form_input" }, "Fill in a field"],
    [{ action: "file_upload" }, "Upload files"],
    [{ action: "read_console" }, "Read the console"],
    [{ action: "read_network" }, "Read network requests"],
    [{ action: "javascript_exec", text: "1+1" }, "Run JavaScript"],
    [{ action: "new_tab" }, "Open a new tab"],
    [{ action: "list_tabs" }, "List tabs"],
    [{ action: "close_tab", tab_id: 3 }, "Close 3"],
    [{ action: "cursor_position" }, "Find the pointer"],
    [{ action: "teleport" }, "teleport"],
  ])("a browser call %j is “%s”", (input, expected) => {
    expect(phrase({ variant: "Browser", ...input })).toBe(expected);
  });

  it.each([
    [{ action: "status" }, "Check the phone connection"],
    [{ action: "connect" }, "Connect the phone"],
    [{ action: "tap" }, "Tap"],
    [{ action: "tap", ref: "ref_1", text: "Send" }, "Tap ref_1"],
    [{ action: "long_press", text: "Photo" }, "Long-press “Photo”"],
    [{ action: "long_press" }, "Long-press"],
    [{ action: "swipe" }, "Swipe"],
    [{ action: "swipe", direction: "up" }, "Swipe up"],
    [{ action: "scroll" }, "Scroll the screen"],
    [{ action: "scroll", direction: "right" }, "Scroll right"],
    [{ action: "drag", coordinate: [3, 4] }, "Drag to (3, 4)"],
    [{ action: "drag", text: "Icon" }, "Drag to “Icon”"],
    [{ action: "back" }, "Go back"],
    [{ action: "app_switcher" }, "Open the app switcher"],
    [{ action: "list_apps" }, "List apps"],
    [{ action: "key", text: "enter" }, "Press enter"],
    [{ action: "warp" }, "warp"],
  ])("a phone call %j is “%s”", (input, expected) => {
    expect(phrase({ variant: "Phone", ...input })).toBe(expected);
  });

  it("puts long or multi-line text on one short line", () => {
    const text = "x".repeat(60);
    expect(phrase({ variant: "Computer", action: "type", text })).toBe(`Type “${"x".repeat(48)}…”`);
    expect(phrase({ variant: "Computer", action: "type", text: "x".repeat(48) })).toBe(`Type “${"x".repeat(48)}”`);
    expect(phrase({ variant: "Phone", action: "tap", text: `  ${"y".repeat(50)}\n` })).toBe(`Tap “${"y".repeat(48)}…”`);
    // Cut by character, not by UTF-16 unit.
    expect(phrase({ variant: "Computer", action: "type", text: "😀".repeat(50) })).toBe(`Type “${"😀".repeat(48)}…”`);
  });

  it("names the family of each tool, and the phone it names", () => {
    expect(deviceFamily(call({ variant: "Phone", action: "home" }))).toBe("Phone");
    expect(deviceFamily(call({ variant: "Phone", action: "home", device: "iphone" }))).toBe("iPhone");
    expect(deviceFamily(call({ variant: "Phone", action: "home", device: "android" }))).toBe("Android");
    expect(deviceFamily(call({ variant: "Phone", action: "home", device: "pixel" }))).toBe("Phone");
    expect(deviceFamily(call({ variant: "Computer", action: "home" }))).toBe("Computer");
    expect(deviceFamily(call({ variant: "Browser", action: "home" }))).toBe("Browser");
  });

  it("reads tasks saved before phone use (testTasksSavedBeforePhoneUseKeepLoading)", () => {
    const old = JSON.parse('{"computer":true,"action":"screenshot"}') as DeviceCall;
    expect(deviceTitle(old)).toBe("Computer: Take a screenshot");
    expect(deviceIcon(old)).toBe("pointer");
    const phone = call({ variant: "Phone", device: "android", action: "home" });
    expect(JSON.parse(JSON.stringify(phone))).toStrictEqual({ computer: false, phone: true, device: "android", action: "home" });
    expect(deviceTitle(JSON.parse(JSON.stringify(phone)) as DeviceCall)).toBe("Android: Go to the Home Screen");
  });
});

describe("the approval card's detail (DeviceCall.approvalDetail)", () => {
  it("shows at most 40 lines of what would be typed or run", () => {
    const script = Array.from({ length: 45 }, (_, i) => `line ${i}`).join("\n");
    expect(approvalDetail(call({ variant: "Browser", action: "javascript_exec", text: script })).split("\n")).toHaveLength(40);
    expect(approvalDetail(call({ variant: "Computer", action: "type", text: "a\n\nb" }))).toBe("a\n\nb");
    expect(approvalDetail(call({ variant: "Computer", action: "type" }))).toBe("");
  });

  it("lists the files an upload sends, and a long address only", () => {
    expect(approvalDetail(call({ variant: "Browser", action: "file_upload", paths: ["C:\\Users\\me\\a.txt", "D:\\b.png"] }))).toBe("C:\\Users\\me\\a.txt\nD:\\b.png");
    expect(approvalDetail(call({ variant: "Browser", action: "navigate", url: "https://example.com/" + "a".repeat(76) }))).toBe("");
    expect(approvalDetail(call({ variant: "Browser", action: "navigate", url: "https://example.com/" + "a".repeat(77) }))).toHaveLength(97);
  });

  it("asks in the interface language (Approval.shownTitle)", () => {
    const click = call({ variant: "Browser", action: "left_click", ref: "ref_7" });
    const shownTitle = () => t("device_allow", "Allow {tool}?", { tool: deviceTitle(click) });
    expect(shownTitle()).toBe("Allow Browser: Click ref_7?");
    setLanguage("zh-Hans");
    expect(shownTitle()).toBe("允许 浏览器：点击 ref_7？");
    const phoneTap = call({ variant: "Phone", device: "iphone", action: "tap", text: "Send" });
    setLanguage("en");
    expect(t("device_allow", "Allow {tool}?", { tool: deviceTitle(phoneTap) })).toBe("Allow iPhone: Tap “Send”?");
  });
});

describe("in other languages", () => {
  it("words browser and computer calls (testCallsAreWordedFromTheirInput, testToolRowsFollowTheLanguage)", () => {
    const click = call({ variant: "Browser", action: "left_click", ref: "ref_3" });
    const typed = call({ variant: "Computer", action: "type", text: "hello\nworld" });
    setLanguage("zh-Hans");
    expect(deviceTitle(click)).toBe("浏览器：点击 ref_3");
    setLanguage("de");
    expect(deviceTitle(typed)).toBe("Computer: „hello world“ eingeben");
    setLanguage("es");
    expect(deviceTitle(click)).toBe("Navegador: Hacer clic en ref_3");
  });

  it("words a screenshot in Japanese (testTheReducerKeepsTheCallSoItsTitleFollowsTheLanguage)", () => {
    setLanguage("ja");
    expect(deviceTitle(call({ variant: "Browser", action: "screenshot" }))).toBe("ブラウザ：スクリーンショットを撮る");
  });

  it("words phone calls (testPhoneCallsAreWordedFromTheirInput)", () => {
    const tap = call({ variant: "Phone", action: "tap", text: "Weather" });
    const at = call({ variant: "Phone", device: "iphone", action: "tap", coordinate: [120.2, 399.7] });
    setLanguage("zh-Hans");
    expect(deviceTitle(tap)).toBe("手机：轻点 “Weather”");
    setLanguage("ja");
    expect(deviceTitle(at)).toBe("iPhone：(120, 400) をタップ");
  });

  it("keeps an action it does not know as the harness named it", () => {
    setLanguage("fr");
    expect(phrase({ variant: "Browser", action: "teleport" })).toBe("teleport");
    expect(deviceFamily(call({ variant: "Phone", action: "home", device: "iphone" }))).toBe("iPhone");
  });
});
