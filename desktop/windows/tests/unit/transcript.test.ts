/**
 * A task's transcript and how session updates change it (transcript.ts), held to the macOS
 * TranscriptReducer (Models.swift) through the cases of TranscriptReducerTests, ImageViewingTests,
 * SidePanelAndAttachmentTests, LongTaskPerformanceTests, A2UITests and DeviceUseTests.
 */
import { describe, expect, it } from "vitest";
import {
  applyUpdate,
  applyUpdates,
  attachmentFrom,
  fileUriPath,
  generatedImage,
  imageFrom,
  message,
  NEW_CALL_LOOKBACK,
  sameContent,
  statusKey,
  textFrom,
  turnNumber,
  upsertA2uiSurface,
  type Message,
} from "@shared/transcript";

type Update = Record<string, unknown>;
const text = (sessionUpdate: string, value: string): Update => ({ sessionUpdate, content: { type: "text", text: value } });
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const image = (uri?: string, data: string = PNG): Update => ({ type: "image", data, mimeType: "image/png", ...(uri ? { uri } : {}) });

function reduce(updates: Update[], messages: Message[] = []): Message[] {
  for (const update of updates) applyUpdate(update, messages);
  return messages;
}

describe("streaming text", () => {
  it("keeps role boundaries and Unicode (testStreamingPreservesRoleBoundariesAndUnicode)", () => {
    const messages = reduce([
      text("user_message_chunk", "Inspect this project."),
      text("agent_thought_chunk", "Checking "),
      text("agent_thought_chunk", "the files."),
      text("agent_message_chunk", "Hello "),
      text("agent_message_chunk", "世界 🦊"),
      text("user_message_chunk", "Continue."),
      text("agent_message_chunk", "Done."),
    ]);
    expect(messages.map((m) => m.kind)).toEqual(["user", "thought", "assistant", "user", "assistant"]);
    expect(messages.map((m) => m.text)).toEqual(["Inspect this project.", "Checking the files.", "Hello 世界 🦊", "Continue.", "Done."]);
  });

  it("dates a new message, not the chunks that grow it", () => {
    const messages: Message[] = [];
    applyUpdate(text("agent_message_chunk", "a"), messages, 1_000);
    applyUpdate(text("agent_message_chunk", "b"), messages, 2_000);
    expect(messages).toHaveLength(1);
    expect(messages[0].createdAt).toBe(1_000);
  });

  it("notes who sent a prompt from a phone", () => {
    const messages: Message[] = [];
    applyUpdate({ ...text("user_message_chunk", "From the phone"), _meta: { "x.ai/remoteFrom": "Charlie's iPhone" } }, messages);
    expect(messages[0].remoteFrom).toBe("Charlie's iPhone");
    // The relay may not say who: the prompt is still marked as remote.
    expect(reduce([{ ...text("user_message_chunk", "Anonymous"), _meta: { "x.ai/remoteFrom": "" } }])[0].remoteFrom).toBe("");
    const typed = reduce([text("user_message_chunk", "Typed here")]);
    expect("remoteFrom" in typed[0]).toBe(false);
  });
});

describe("which message an update changed (testAnUpdateSaysWhichMessageItChanged)", () => {
  it("returns the index it added or changed, and null when nothing changed", () => {
    const messages: Message[] = [];
    const apply = (update: Update) => applyUpdate(update, messages);
    expect(apply(text("agent_thought_chunk", "Checking "))).toBe(0);
    expect(apply(text("agent_thought_chunk", "the files."))).toBe(0);
    expect(apply({ sessionUpdate: "tool_call", toolCallId: "first", title: "first", status: "in_progress" })).toBe(1);
    expect(apply({ sessionUpdate: "tool_call", toolCallId: "second", title: "second", status: "in_progress" })).toBe(2);
    expect(apply(text("agent_message_chunk", "Both are running."))).toBe(3);
    // Commands that run together finish in their own order, each in its own message.
    expect(apply({ sessionUpdate: "tool_call_update", toolCallId: "first", status: "completed" })).toBe(1);
    expect(apply({ sessionUpdate: "tool_call_update", toolCallId: "second", content: [{ type: "content", content: { type: "text", text: "output" } }] })).toBe(2);
    expect(apply(text("agent_message_chunk", ""))).toBeNull();
    expect(apply({ sessionUpdate: "plan", entries: [] })).toBeNull();
    expect(messages).toHaveLength(4);
  });

  it("applyUpdates gives the first index any update changed, Infinity for none", () => {
    const messages = reduce([text("user_message_chunk", "Q"), text("agent_message_chunk", "A")]);
    expect(applyUpdates([text("agent_message_chunk", " more"), text("user_message_chunk", "Next")], messages)).toBe(1);
    expect(applyUpdates([{ sessionUpdate: "plan" }, text("agent_message_chunk", "")], messages)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("tool calls", () => {
  it("merges partial updates by identity without erasing what is known", () => {
    const messages: Message[] = [];
    applyUpdate({ sessionUpdate: "tool_call", toolCallId: "read-1", title: "Read README", status: "in_progress" }, messages);
    const originalId = messages[0].id;
    applyUpdate({ sessionUpdate: "tool_call_update", toolCallId: "read-1", content: [{ type: "content", content: { type: "text", text: "Project documentation" } }] }, messages);
    applyUpdate(text("agent_message_chunk", "Read complete."), messages);
    applyUpdate({ sessionUpdate: "tool_call_update", toolCallId: "read-1", status: "completed" }, messages);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({ id: originalId, text: "Read README", detail: "Project documentation", status: "completed" });
    expect(messages[1].text).toBe("Read complete.");
  });

  it("interleaved updates do not overwrite another call", () => {
    const messages = reduce([
      { sessionUpdate: "tool_call", toolCallId: "first", title: "first", status: "in_progress" },
      { sessionUpdate: "tool_call", toolCallId: "second", title: "second", status: "in_progress" },
      { sessionUpdate: "tool_call_update", toolCallId: "first", status: "failed" },
      { sessionUpdate: "tool_call_update", toolCallId: "second", title: "Second completed", status: "completed" },
    ]);
    expect(messages.map((m) => m.status)).toEqual(["failed", "completed"]);
    expect(messages.map((m) => m.text)).toEqual(["first", "Second completed"]);
  });

  it("an update can create the call when its first notification was missed, with a diff as detail", () => {
    const messages = reduce([
      { sessionUpdate: "tool_call_update", toolCallId: "replayed", status: "completed", content: [{ type: "diff", path: "Sources/App.swift", newText: 'let greeting = "hello"' }] },
    ]);
    expect(messages[0]).toMatchObject({ toolID: "replayed", kind: "tool", status: "completed", text: "Tool call" });
    expect(messages[0].detail).toBe('Sources/App.swift\nlet greeting = "hello"');
  });

  it("a new call without a status is pending, and a diff without a path is a File", () => {
    const messages = reduce([{ sessionUpdate: "tool_call", toolCallId: "t", content: [{ type: "diff", newText: "x" }, { type: "content", content: { type: "text", text: "y" } }] }]);
    expect(messages[0].status).toBe("pending");
    expect(messages[0].detail).toBe("File\nx\ny");
  });

  it("keeps the call's kind and raw input as the harness reported them", () => {
    const messages = reduce([
      { sessionUpdate: "tool_call", toolCallId: "e", title: "Run `ls`", kind: "execute", rawInput: { command: "ls" } },
      { sessionUpdate: "tool_call_update", toolCallId: "e", rawInput: { command: "ls -la" } },
    ]);
    expect(messages[0].toolKind).toBe("execute");
    expect(messages[0].rawInput).toEqual({ command: "ls -la" });
  });

  it("unknown, empty and malformed updates add no blank message", () => {
    const messages: Message[] = [message("assistant", "Existing response")];
    for (const update of [
      { sessionUpdate: "future_extension", content: { text: "Ignore" } },
      text("agent_message_chunk", ""),
      { sessionUpdate: "tool_call_update", status: "completed" },
      { sessionUpdate: "tool_call", toolCallId: 42, title: "not a string id" },
      { sessionUpdate: "plan", entries: [] },
      { content: { type: "text", text: "no kind" } },
      { sessionUpdate: "agent_message_chunk", content: "not an object" },
      { sessionUpdate: "agent_message_chunk" },
    ]) {
      expect(applyUpdate(update, messages)).toBeNull();
    }
    expect(messages).toHaveLength(1);
    expect(messages[0].text).toBe("Existing response");
  });

  it("an update still finds an old call, while a repeated new call looks back only so far (LongTaskPerformanceTests)", () => {
    const messages: Message[] = [];
    for (let round = 0; round < 200; round++) {
      applyUpdate(text("user_message_chunk", `Prompt ${round}`), messages);
      applyUpdate({ sessionUpdate: "tool_call", toolCallId: `long-tool-${round}`, title: `Tool ${round}`, status: "in_progress" }, messages);
      applyUpdate(text("agent_message_chunk", `Answer ${round}`), messages);
    }
    expect(messages).toHaveLength(600);
    applyUpdate({ sessionUpdate: "tool_call_update", toolCallId: "long-tool-3", status: "failed" }, messages);
    expect(messages.find((m) => m.toolID === "long-tool-3")?.status).toBe("failed");
    expect(messages).toHaveLength(600);
    // A repeated `tool_call` for a recent call updates it rather than adding a row.
    applyUpdate({ sessionUpdate: "tool_call", toolCallId: "long-tool-199", title: "Retitled" }, messages);
    expect(messages).toHaveLength(600);
    expect(messages.filter((m) => m.toolID === "long-tool-199").map((m) => m.text)).toEqual(["Retitled"]);
    // One older than the lookback is taken for a new call.
    expect(NEW_CALL_LOOKBACK).toBe(256);
    applyUpdate({ sessionUpdate: "tool_call", toolCallId: "long-tool-3", title: "Again" }, messages);
    expect(messages).toHaveLength(601);
    expect(messages[600]).toMatchObject({ toolID: "long-tool-3", text: "Again", status: "pending" });
  });
});

describe("embedded content as text (testEmbeddedResourcesHaveReadableTranscriptFallbacks)", () => {
  it("falls back to a resource's text, then its URI, then an image placeholder", () => {
    expect(textFrom({ type: "resource", resource: { uri: "file:///notes.md", text: "Design notes" } })).toBe("Design notes");
    expect(textFrom({ type: "resource", resource: { uri: "file:///attachment.bin" } })).toBe("file:///attachment.bin");
    expect(textFrom({ type: "resource", resource: {} })).toBe("");
    expect(textFrom({ type: "image", data: "unused" })).toBe("[Image]");
    expect(textFrom({ type: "audio" })).toBe("");
    expect(textFrom({ text: "plain" })).toBe("plain");
  });
});

describe("images and attachments", () => {
  it("a prompt image keeps its name, path and type", () => {
    const messages = reduce([{ sessionUpdate: "user_message_chunk", content: image("file:///tmp/shots/window.png") }]);
    const attachment = messages[0].attachments?.[0];
    expect(attachment).toMatchObject({ kind: "image", name: "window.png", path: "/tmp/shots/window.png", mimeType: "image/png", data: PNG });
    expect(messages[0].text).toBe("");
  });

  it("tool images become attachments instead of placeholder text (testToolImagesBecomeAttachmentsInsteadOfPlaceholderText)", () => {
    const messages = reduce([
      { sessionUpdate: "tool_call", toolCallId: "read", title: "Read `shot.png`", status: "in_progress" },
      {
        sessionUpdate: "tool_call_update", toolCallId: "read", status: "completed",
        content: [{ type: "content", content: { type: "text", text: "Read image file" } }, { type: "content", content: image("file:///tmp/shot.png") }],
      },
    ]);
    expect(messages).toHaveLength(1);
    expect(messages[0].detail).toBe("Read image file");
    expect(messages[0].attachments?.map((a) => [a.kind, a.origin, a.name])).toEqual([["image", "tool", "shot.png"]]);

    // PDF pages: several unnamed images, numbered.
    applyUpdate({ sessionUpdate: "tool_call", toolCallId: "pdf", title: "Read `a.pdf`", status: "completed",
      content: [{ type: "content", content: image() }, { type: "content", content: image() }] }, messages);
    expect(messages[1].attachments?.map((a) => a.name)).toEqual(["Image 1", "Image 2"]);
    expect(messages[1].detail).toBe("");
  });

  it("repeated tool updates keep the images shown (testRepeatedToolUpdatesKeepTheImagesShown)", () => {
    const update = { sessionUpdate: "tool_call_update", toolCallId: "shot", status: "completed", content: [{ type: "content", content: image() }] };
    const messages = reduce([{ sessionUpdate: "tool_call", toolCallId: "shot", title: "Screenshot", status: "in_progress" }, update]);
    const first = messages[0].attachments?.map((a) => a.id);
    applyUpdate(update, messages);
    expect(messages[0].attachments?.map((a) => a.id)).toEqual(first);
    applyUpdate({ sessionUpdate: "tool_call_update", toolCallId: "shot", status: "completed" }, messages);
    expect(messages[0].attachments).toHaveLength(1);
    const other = PNG.replace("A", "B") + "AAAA";
    applyUpdate({ sessionUpdate: "tool_call_update", toolCallId: "shot", content: [{ type: "content", content: image(undefined, other) }] }, messages);
    expect(messages[0].attachments?.map((a) => a.id)).not.toEqual(first);
    expect(messages[0].attachments?.[0].data).toBe(other);
  });

  it("a media tool's saved image is shown from its file; other tools' output is not an image", () => {
    const messages = reduce([
      { sessionUpdate: "tool_call", toolCallId: "gen", title: "Generate image", status: "in_progress" },
      {
        sessionUpdate: "tool_call_update", toolCallId: "gen", status: "completed",
        content: [{ type: "content", content: { type: "text", text: "Image generated and saved to /tmp/images/7.png." } }],
        rawOutput: { type: "ImageGen", path: "/tmp/images/7.png", filename: "7.png", session_folder: "images" },
      },
      { sessionUpdate: "tool_call", toolCallId: "bash", title: "Run", status: "completed", rawOutput: { type: "Bash", path: "/tmp/images/7.png" } },
    ]);
    expect(messages[0].attachments).toEqual([{ id: expect.any(String), kind: "image", name: "7.png", path: "/tmp/images/7.png", origin: "generated" }]);
    expect(messages[1].attachments).toBeUndefined();
  });

  it("a saved image is a Windows, UNC or absolute path; a relative one is not", () => {
    expect(generatedImage({ type: "ImageEdit", path: "C:\\Users\\me\\out.png" })).toMatchObject({ name: "out.png", path: "C:\\Users\\me\\out.png" });
    expect(generatedImage({ type: "ImageGen", path: "\\\\server\\share\\a.png", filename: "" })?.name).toBe("a.png");
    expect(generatedImage({ type: "ImageGen", path: "images/a.png" })).toBeNull();
    expect(generatedImage({ type: "ImageGen" })).toBeNull();
    expect(generatedImage("ImageGen")).toBeNull();
  });

  it("a saved image the tool also returned is shown once", () => {
    const messages = reduce([{
      sessionUpdate: "tool_call", toolCallId: "gen", status: "completed",
      content: [{ type: "content", content: image("file:///tmp/out.png") }],
      rawOutput: { type: "ImageGen", path: "/tmp/out.png" },
    }]);
    expect(messages[0].attachments?.map((a) => a.origin)).toEqual(["tool"]);
  });

  it("reply images attach to the reply (testReplyImagesAttachToTheReply)", () => {
    const messages = reduce([
      text("agent_message_chunk", "Here it is:"),
      { sessionUpdate: "agent_message_chunk", content: image() },
      text("agent_message_chunk", " done."),
    ]);
    expect(messages).toHaveLength(1);
    expect(messages[0].text).toBe("Here it is: done.");
    expect(messages[0].attachments?.[0].origin).toBe("reply");
  });

  it("a thought's image is not an attachment", () => {
    expect(reduce([{ sessionUpdate: "agent_thought_chunk", content: image() }]).map((m) => m.text)).toEqual(["[Image]"]);
  });

  it("replayed prompts show their attachments (testReplayedPromptsShowTheirAttachments)", () => {
    const messages = reduce([
      text("user_message_chunk", "What is in these?"),
      { sessionUpdate: "user_message_chunk", content: image() },
      { sessionUpdate: "user_message_chunk", content: { type: "resource_link", uri: "file:///tmp/project/Sources", name: "Sources", _meta: { "x.ai/kind": "directory" } } },
      { sessionUpdate: "user_message_chunk", content: { type: "resource_link", uri: "file:///tmp/project/main.swift", name: "main.swift" } },
    ]);
    expect(messages).toHaveLength(1);
    expect(messages[0].text).toBe("What is in these?");
    expect(messages[0].attachments?.map((a) => a.kind)).toEqual(["image", "folder", "file"]);
    expect(messages[0].attachments?.[2].path).toBe("/tmp/project/main.swift");

    applyUpdate(text("agent_message_chunk", "A gradient."), messages);
    applyUpdate({ sessionUpdate: "user_message_chunk", content: image() }, messages);
    expect(messages.map((m) => m.kind)).toEqual(["user", "assistant", "user"]);
    expect(messages[2].text).toBe("");
    expect(messages[2].attachments).toHaveLength(1);
  });

  it("a resource link is named from its block, else from its path, and keeps a non-file URI", () => {
    expect(attachmentFrom({ type: "resource_link", uri: "file:///C:/work/notes%20today.md" })).toMatchObject({ kind: "file", name: "notes today.md", path: "C:\\work\\notes today.md" });
    expect(attachmentFrom({ type: "resource_link", uri: "https://example.com/doc" })).toMatchObject({ kind: "file", name: "doc", path: "https://example.com/doc" });
    expect(attachmentFrom({ type: "resource_link" })).toBeNull();
    expect(attachmentFrom({ type: "text", text: "x" })).toBeNull();
  });

  it("an image needs bytes or a file to show", () => {
    expect(imageFrom({ type: "image", uri: "https://example.com/a.png" })).toBeNull();
    expect(imageFrom({ type: "image" })).toBeNull();
    expect(imageFrom({ type: "text", data: PNG })).toBeNull();
    expect(imageFrom({ type: "image", uri: "file:///tmp/a.png" })).toMatchObject({ name: "a.png", path: "/tmp/a.png" });
    // Line-wrapped base64 is joined; a web address gives the name but no path.
    const wrapped = imageFrom({ type: "image", data: `${PNG.slice(0, 20)}\n${PNG.slice(20)}`, uri: "https://example.com/pics/cat.png?size=2" });
    expect(wrapped).toMatchObject({ name: "cat.png", path: undefined, data: PNG });
    expect(imageFrom({ type: "image", data: PNG, uri: "file:///" }, "Fallback")?.name).toBe("Fallback");
  });

  it("reads file URIs as local paths, Windows drives and shares included", () => {
    expect(fileUriPath("file:///tmp/a%20b.png")).toBe("/tmp/a b.png");
    expect(fileUriPath("file:///C:/Users/me/a.png")).toBe("C:\\Users\\me\\a.png");
    expect(fileUriPath("FILE:///d:/x")).toBe("d:\\x");
    expect(fileUriPath("file://server/share/a.png")).toBe("\\\\server\\share\\a.png");
    expect(fileUriPath("https://example.com/a.png")).toBeUndefined();
    expect(fileUriPath(undefined)).toBeUndefined();
    expect(fileUriPath("file://%")).toBeUndefined();
  });
});

describe("turn numbers (testReplyTurnNumberCountsThePromptThatAskedForIt)", () => {
  it("counts the prompt that asked for a reply", () => {
    const messages = [
      message("user", "First"),
      message("assistant", "First answer"),
      message("user", "Second"),
      message("tool", "Read", { toolID: "t1" }),
      message("assistant", "Second answer"),
    ];
    expect(turnNumber(1, messages)).toBe(0);
    expect(turnNumber(4, messages)).toBe(1);
    expect(turnNumber(0, messages)).toBe(0);
    expect(turnNumber(-1, messages)).toBe(0);
    expect(turnNumber(9, messages)).toBe(0);
    expect(turnNumber(0, [message("assistant", "before any prompt")])).toBe(0);
  });
});

describe("comparing transcripts (testTranscriptContentComparisonIgnoresIDsAndTimes)", () => {
  it("ignores ids and times, not content", () => {
    const a = [message("user", "Q", { createdAt: 5 }), message("tool", "Run", { toolID: "t", status: "completed", detail: "out" })];
    const b = [message("user", "Q"), message("tool", "Run", { toolID: "t", status: "completed", detail: "out" })];
    expect(sameContent(a, b)).toBe(true);
    expect(sameContent(a, [b[0], { ...b[1], status: "failed" }])).toBe(false);
    expect(sameContent(a, [{ ...b[0], text: "R" }, b[1]])).toBe(false);
    expect(sameContent(a, [b[0], { ...b[1], detail: undefined }])).toBe(false);
    expect(sameContent(a, [b[0], { ...b[1], toolID: "u" }])).toBe(false);
    expect(sameContent(a, [b[0], { ...b[1], kind: "system" }])).toBe(false);
    expect(sameContent(a, b.slice(0, 1))).toBe(false);
  });

  it("a replay with images differs from one without", () => {
    const withImage = message("user", "", { attachments: [{ id: "1", kind: "image", name: "Image", blob: "a.png" }] });
    expect(sameContent([withImage], [withImage])).toBe(true);
    expect(sameContent([withImage], [message("user", "")])).toBe(false);
  });
});

describe("tool status in the interface language", () => {
  it("has a key for each status the harness sends, and words any other", () => {
    expect(statusKey(undefined)).toEqual({ key: "tool_status_pending", en: "pending" });
    expect(statusKey("in_progress")).toEqual({ key: "tool_status_in_progress", en: "in progress" });
    expect(statusKey("completed")).toEqual({ key: "tool_status_completed", en: "completed" });
    expect(statusKey("failed")).toEqual({ key: "tool_status_failed", en: "failed" });
    expect(statusKey("waiting_for_review")).toEqual({ key: "", en: "waiting for review" });
  });
});

describe("browser and computer calls (DeviceUseTests.testTheReducerKeepsTheCallSoItsTitleFollowsTheLanguage)", () => {
  it("keeps the call so its title can follow the language", () => {
    const messages = reduce([{ sessionUpdate: "tool_call", toolCallId: "b1", title: "browser", status: "pending", rawInput: { action: "screenshot" } }]);
    expect(messages[0].device).toBeUndefined();
    applyUpdate({ sessionUpdate: "tool_call_update", toolCallId: "b1", title: "Browser: Take a screenshot", rawInput: { variant: "Browser", action: "screenshot" } }, messages);
    expect(messages[0].device?.action).toBe("screenshot");
    expect(messages[0].text).toBe("Browser: Take a screenshot");
    applyUpdate({ sessionUpdate: "tool_call_update", toolCallId: "b1", status: "completed" }, messages);
    expect(messages[0].device?.action).toBe("screenshot");
    expect(messages[0].status).toBe("completed");
  });
});

describe("A2UI cards in the transcript (A2UITests)", () => {
  const snapshot = {
    version: "1.0",
    surfaceId: "deploy_card",
    root: "root",
    title: "Deploy",
    components: [{ id: "root", component: "Text", text: "Staging" }],
    dataModel: { env: "staging" },
    deleted: false,
  };

  it("adds a card once, keeps it through a repeated snapshot, and revises it in place", () => {
    const messages: Message[] = [];
    expect(applyUpdate({ sessionUpdate: "a2ui_surface", surface_id: "deploy_card", title: "Deploy", snapshot, deleted: false }, messages)).toBe(0);
    expect(messages[0]).toMatchObject({ kind: "a2ui", toolID: "a2ui:deploy_card", text: "Deploy", status: "active" });
    const firstRevision = messages[0].a2uiSurface?.revision ?? 0;

    // The tool call carrying the same snapshot neither duplicates nor revises the card.
    applyUpdate({
      sessionUpdate: "tool_call_update", toolCallId: "call-1", title: "Render UI", status: "completed",
      rawOutput: { type: "RenderA2ui", ok: true, surface_ids: ["deploy_card"], message: "Rendered", snapshots: [snapshot] },
    }, messages);
    expect(messages.filter((m) => m.kind === "a2ui")).toHaveLength(1);
    expect(messages[0].a2uiSurface?.revision ?? 0).toBe(firstRevision);

    // A changed data model revises the card where it is.
    applyUpdate({ sessionUpdate: "a2ui_surface", surface_id: "deploy_card", title: "Deploy", snapshot: { ...snapshot, dataModel: { env: "prod" } } }, messages);
    expect(messages.filter((m) => m.kind === "a2ui")).toHaveLength(1);
    expect(messages[0].a2uiSurface?.revision).toBe(firstRevision + 1);
    expect(messages[0].a2uiSurface?.dataModel).toEqual({ env: "prod" });
    applyUpdate({ sessionUpdate: "a2ui_surface", snapshot: { ...snapshot, dataModel: { env: "canary" } } }, messages);
    expect(messages[0].a2uiSurface?.revision).toBe(firstRevision + 2);

    // sameContent tells differing cards apart.
    const copy = messages.map((m) => ({ ...m }));
    expect(sameContent(messages, copy)).toBe(true);
    copy[0] = { ...copy[0], a2uiSurface: { ...copy[0].a2uiSurface!, dataModel: { env: "other" } } };
    expect(sameContent(messages, copy)).toBe(false);
  });

  it("a deleted surface leaves a closed card", () => {
    const messages: Message[] = [];
    applyUpdate({ sessionUpdate: "a2ui_surface", snapshot }, messages);
    applyUpdate({ sessionUpdate: "a2ui_surface", snapshot: { ...snapshot, deleted: true, components: [] } }, messages);
    expect(messages).toHaveLength(1);
    expect(messages[0].status).toBe("deleted");
    expect(applyUpdate({ sessionUpdate: "a2ui_surface", snapshot: { components: [] } }, messages)).toBeNull();
  });

  it("a card a tool rendered goes after its call, and the update reports the call", () => {
    const messages = reduce([text("user_message_chunk", "Show the card")]);
    const index = applyUpdate({ sessionUpdate: "tool_call", toolCallId: "r", title: "Render", rawOutput: { type: "RenderA2ui", ok: true, snapshots: [snapshot] } }, messages);
    expect(index).toBe(1);
    expect(messages.map((m) => m.kind)).toEqual(["user", "tool", "a2ui"]);
    applyUpdate({ sessionUpdate: "tool_call", toolCallId: "bad", rawOutput: { type: "RenderA2ui", ok: false, snapshots: [{ ...snapshot, surfaceId: "x" }] } }, messages);
    expect(messages.filter((m) => m.kind === "a2ui")).toHaveLength(1);
  });

  it("a reply that writes an ```a2ui fence gets its card once, however it streams", () => {
    const fence = '```a2ui\n{"version":"1.0","createSurface":{"surfaceId":"inline_card","title":"Quick Summary","components":[{"id":"root","component":"Text","text":"All checks green!"}]}}\n```';
    const messages: Message[] = [];
    applyUpdate(text("agent_message_chunk", "Here is a card:\n"), messages);
    applyUpdate(text("agent_message_chunk", fence.slice(0, 40)), messages);
    expect(messages).toHaveLength(1);
    expect(applyUpdate(text("agent_message_chunk", fence.slice(40)), messages)).toBe(0);
    expect(messages.map((m) => m.kind)).toEqual(["assistant", "a2ui"]);
    expect(messages[1]).toMatchObject({ toolID: "a2ui:inline_card", text: "Quick Summary" });
    applyUpdate(text("agent_message_chunk", "\nAnd ```more``` text"), messages);
    expect(messages.filter((m) => m.kind === "a2ui")).toHaveLength(1);
  });

  it("upsertA2uiSurface keys cards by surface and titles them by the surface id when untitled", () => {
    const messages: Message[] = [];
    const surface = { version: "1.0", surfaceId: "s", root: "root", components: [], dataModel: {} };
    expect(upsertA2uiSurface(surface, messages, 7)).toBe(0);
    expect(messages[0]).toMatchObject({ text: "s", toolID: "a2ui:s", createdAt: 7 });
    expect(upsertA2uiSurface({ ...surface, surfaceId: "t" }, messages)).toBe(1);
    expect(upsertA2uiSurface({ ...surface, title: "Now titled" }, messages)).toBe(0);
    expect(messages[0].text).toBe("Now titled");
  });
});
