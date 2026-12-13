/**
 * Backend end to end, after scripts/attachments-e2e.mjs: photos and files round trip. A phone uploads a photo (with its
 * thumbnail) and a PDF and sends them with a prompt; the computer's inbox carries them with download URLs, the
 * computer echoes the prompt into the transcript, every viewer reads them there; an image typed on the computer gets
 * its URL once uploaded, and `files:known` finds it again by SHA-256; another person's uploads and older crok are
 * refused; removing the session removes its files.
 */
import { describe, expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { CURRENT_FEATURES, drain, failure, newTest, signIn, useRelayEnv } from "./helpers";
import type { TestConvex } from "./helpers";
import { link } from "./e2e-harness";

useRelayEnv();

/** What a client's `POST` to an upload URL leaves in storage (convex-test cannot take the POST itself). */
async function upload(t: TestConvex, bytes: Uint8Array, type: string): Promise<Id<"_storage">> {
  return await t.run(async (ctx) => ctx.storage.store(new Blob([bytes as BlobPart], { type })));
}

async function download(t: TestConvex, storageId: Id<"_storage">): Promise<Uint8Array | null> {
  const bytes = await t.run(async (ctx) => {
    const found = await ctx.storage.get(storageId);
    return found ? await found.arrayBuffer() : null;
  });
  return bytes ? new Uint8Array(bytes) : null;
}

async function sha256Base64(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return btoa(String.fromCharCode(...digest));
}

/** A transcript item's attachments as viewers get them (`sessions:transcript` types them without their URLs). */
type Shown = { name: string; size: number; storageId?: string; url: string | null; thumbUrl: string | null };
const shown = (item: { attachments?: unknown }) => (item.attachments ?? []) as Shown[];

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const THUMB = new Uint8Array([0xff, 0xd8, 0xff, 9]);
const PDF = new TextEncoder().encode("%PDF-1.7 a very small document");

describe("e2e: photos and files", () => {
  test("a phone's photo and PDF reach the computer and every viewer, then go with the session", async () => {
    const t = newTest();
    const person = await signIn(t, "e2e-attach");
    const eve = await signIn(t, "eve");
    const computer = await link(t, person, "computer", "Mac");
    const phone = await link(t, person, "phone", "iPhone");
    const { hostId } = await computer.as.mutation(api.bridge.connect, {
      instanceId: "a",
      app: "tui",
      appVersion: "e2e",
      pid: 1,
      canAdopt: true,
      features: CURRENT_FEATURES,
    });
    const sessionId = "0199-attach";
    const { sessionDocId } = await computer.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId,
      fields: { title: "Photos", cwd: "/w", status: "idle" },
    });

    expect((await phone.as.mutation(api.files.uploadUrl, {})).url).toEqual(expect.any(String));
    const imageId = await upload(t, PNG, "image/png");
    const thumbId = await upload(t, THUMB, "image/jpeg");
    const pdfId = await upload(t, PDF, "application/pdf");
    const clientId = crypto.randomUUID();
    const send = () =>
      phone.as.mutation(api.commands.sendPrompt, {
        sessionDocId,
        text: "  What is in these?  ",
        clientId,
        attachments: [
          { storageId: imageId, thumbId, name: "DCIM/photo-20261027-120000.png", width: 3024, height: 4032 },
          { storageId: pdfId, name: "report.pdf", width: 10, height: 10 },
        ],
      });
    const { commandId } = await send();
    expect(await send()).toEqual({ commandId });

    const command = (await computer.as.query(api.bridge.inbox, { hostId })).commands.find((c) => c._id === commandId)!;
    expect(command.text).toBe("What is in these?");
    const [image, file] = command.attachments;
    expect(image).toMatchObject({
      name: "photo-20261027-120000.png",
      kind: "image",
      mimeType: "image/png",
      size: PNG.length,
      width: 3024,
      height: 4032,
      thumbId,
    });
    expect(image.url).toEqual(expect.any(String));
    expect(image.thumbUrl).toEqual(expect.any(String));
    expect(file).toMatchObject({ kind: "file", mimeType: "application/pdf", size: PDF.length, thumbUrl: null });
    expect(file.width).toBeUndefined();
    expect(await download(t, image.storageId!)).toEqual(PNG);
    expect(await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId })).toBe(true);

    // The computer echoes the prompt into the transcript with what it got.
    await computer.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [
        {
          key: "r:1",
          kind: "user",
          text: "What is in these?",
          origin: "remote",
          commandId,
          fromLabel: "iPhone",
          attachments: command.attachments.map(({ url: _url, thumbUrl: _thumbUrl, ...rest }) => rest),
          at: Date.now(),
        },
      ],
    });
    const item = (await phone.as.query(api.sessions.transcript, { sessionDocId })).events.find((e) => e.key === "r:1")!;
    expect(shown(item).map((a) => [a.name, typeof a.url, a.thumbUrl])).toEqual([
      ["photo-20261027-120000.png", "string", image.thumbUrl],
      ["report.pdf", "string", null],
    ]);
    const page = await person.as.query(api.sessions.events, {
      sessionDocId,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(typeof shown(page.page.find((e) => e.kind === "user")!)[1]?.url).toBe("string");
    expect(
      (await phone.as.query(api.commands.forSession, { sessionDocId })).find((p) => p._id === commandId)?.attachments,
    ).toHaveLength(2);

    // A prompt typed on the computer: the image first by name, then uploaded.
    const local = await upload(t, new Uint8Array([7, 7, 7]), "image/png");
    const typed = (attachments: Record<string, unknown>[]) =>
      computer.as.mutation(api.bridge.pushEvents, {
        hostId,
        sessionDocId,
        events: [
          { key: "t:p1", kind: "user", text: "", origin: "local", attachments: attachments as never, at: Date.now() },
        ],
      });
    await typed([
      { name: "Screenshot.png", mimeType: "image/png", size: 0, kind: "image" },
      { name: "notes.md", mimeType: "text/markdown", size: 12, kind: "file" },
    ]);
    let echoed = (await phone.as.query(api.sessions.transcript, { sessionDocId })).events.find(
      (e) => e.key === "t:p1",
    )!;
    expect([shown(echoed)[0].url, shown(echoed)[0].storageId]).toEqual([null, undefined]);
    await typed([
      { storageId: local, name: "Screenshot.png", mimeType: "image/png", size: 0, kind: "image", width: 1, height: 1 },
      { name: "notes.md", mimeType: "text/markdown", size: 12, kind: "file" },
    ]);
    echoed = (await phone.as.query(api.sessions.transcript, { sessionDocId })).events.find((e) => e.key === "t:p1")!;
    expect([typeof shown(echoed)[0].url, shown(echoed)[0].size]).toEqual(["string", 3]);
    expect([shown(echoed)[1].url, shown(echoed)[1].name]).toEqual([null, "notes.md"]);

    // Re-reading the transcript from disk, the computer finds the images the relay holds.
    const localHash = await sha256Base64(new Uint8Array([7, 7, 7]));
    const photoHash = await sha256Base64(PNG);
    expect(await computer.as.query(api.files.known, { sessionId, sha256: [localHash, photoHash, "nope"] })).toEqual({
      [localHash]: { storageId: local, thumbId: null },
      [photoHash]: { storageId: imageId, thumbId },
    });
    expect((await failure(phone.as.query(api.files.known, { sessionId, sha256: [localHash] }))).code).toBe("FORBIDDEN");

    // Refusals: someone else's session or upload, bogus ids, too many, and a crok that would drop them.
    const onlyPhoto = await upload(t, new Uint8Array([1]), "image/webp");
    await phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: "",
      clientId: "only-photo",
      attachments: [{ storageId: onlyPhoto, name: "a.webp" }],
    });
    const eveComputer = await link(t, eve, "computer", "Eve's Mac");
    const { hostId: eveHost } = await eveComputer.as.mutation(api.bridge.connect, {
      instanceId: "e",
      app: "tui",
      appVersion: "e2e",
      pid: 1,
      canAdopt: true,
      features: CURRENT_FEATURES,
    });
    const { sessionDocId: eveSession } = await eveComputer.as.mutation(api.bridge.upsertSession, {
      hostId: eveHost,
      sessionId: "eve-s",
      fields: { cwd: "/e" },
    });
    expect(
      (
        await failure(
          phone.as.mutation(api.commands.sendPrompt, { sessionDocId: eveSession, text: "hi", clientId: "x" }),
        )
      ).code,
    ).toBe("NOT_FOUND");
    expect(
      (
        await failure(
          eve.as.mutation(api.commands.sendPrompt, {
            sessionDocId: eveSession,
            text: "mine",
            clientId: "y",
            attachments: [{ storageId: imageId, name: "stolen.png" }],
          }),
        )
      ).code,
    ).toBe("FORBIDDEN");
    expect(
      (
        await failure(
          phone.as.mutation(api.commands.sendPrompt, {
            sessionDocId,
            text: "x",
            clientId: "z",
            attachments: [{ storageId: "bogus", name: "b" }],
          }),
        )
      ).code,
    ).toBe("INVALID");
    const eleven = Array.from({ length: 11 }, () => ({ storageId: imageId, name: "p.png" }));
    expect(
      (
        await failure(
          phone.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "x", clientId: "w", attachments: eleven }),
        )
      ).code,
    ).toBe("INVALID");
    const { hostId: oldHost } = await computer.as.mutation(api.bridge.connect, {
      instanceId: "old",
      app: "tui",
      appVersion: "crok 1",
      pid: 2,
      canAdopt: true,
      features: ["create", "config"],
    });
    const { sessionDocId: oldSession } = await computer.as.mutation(api.bridge.upsertSession, {
      hostId: oldHost,
      sessionId: "old-s",
      fields: { cwd: "/w" },
    });
    const refused = await failure(
      phone.as.mutation(api.commands.sendPrompt, {
        sessionDocId: oldSession,
        text: "x",
        clientId: "v",
        attachments: [{ storageId: imageId, name: "p.png" }],
      }),
    );
    expect([refused.code, refused.message]).toEqual(["INVALID", "Update crok on Mac to send photos and files there."]);

    // A session started from the phone with a file alone runs it.
    const started = await phone.as.mutation(api.sessions.create, {
      deviceId: computer.deviceId,
      path: "/w/new",
      clientId: "start",
      attachments: [{ storageId: pdfId, name: "spec.pdf" }],
    });
    expect((await phone.as.query(api.sessions.get, { sessionDocId: started.sessionDocId })).status).toBe("running");
    expect(
      (await phone.as.query(api.commands.forSession, { sessionDocId: started.sessionDocId }))[0].attachments[0].kind,
    ).toBe("file");

    // Removing the session removes its files: the photo's URL stops working.
    await computer.as.mutation(api.bridge.closeSession, { hostId, sessionId });
    await phone.as.mutation(api.sessions.remove, { sessionDocId });
    await drain(t);
    expect(await download(t, imageId)).toBeNull();
    expect(await download(t, local)).toBeNull();
    // The PDF also went with the session it was first sent into, though the new session named it too.
    expect(await download(t, pdfId)).toBeNull();
    expect(
      (await phone.as.query(api.commands.forSession, { sessionDocId: started.sessionDocId }))[0].attachments[0].url,
    ).toBeNull();
  });
});
