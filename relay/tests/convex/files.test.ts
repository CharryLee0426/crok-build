/**
 * convex/files.ts: photos and files sent with prompts. Uploads are claimed for a session when a prompt names them
 * (type and size read from storage, never trusted from the client; another person's upload is refused), a computer can
 * ask which images the relay already holds for a session, and uploads nothing claimed or whose session is gone are
 * deleted.
 */
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  DAY,
  HOUR,
  connect,
  drain,
  failure,
  getDoc,
  linkDevice,
  mirror,
  newTest,
  signIn,
  upload,
  useRelayEnv,
} from "./helpers";
import type { TestConvex } from "./helpers";

useRelayEnv();

async function world() {
  const t = newTest();
  const ada = await signIn(t, "ada");
  const bob = await signIn(t, "bob");
  const mac = await linkDevice(t, ada, "computer", "Mac");
  const phone = await linkDevice(t, ada, "phone", "Phone");
  const hostId = await connect(mac.as);
  const sessionDocId = await mirror(mac.as, hostId, "s");
  return { t, ada, bob, mac, phone, hostId, sessionDocId };
}

async function stored(t: TestConvex) {
  return await t.run(async (ctx) => (await ctx.db.system.query("_storage").collect()).map((s) => s._id));
}

async function fileRows(t: TestConvex) {
  return await t.run(async (ctx) => ctx.db.query("files").collect());
}

describe("files:uploadUrl", () => {
  test("for signed-in people and devices only", async () => {
    const { t, ada, phone } = await world();
    expect((await ada.as.mutation(api.files.uploadUrl, {})).url).toMatch(/^https:\/\/.+upload/);
    expect((await phone.as.mutation(api.files.uploadUrl, {})).url).toMatch(/^https:\/\//);
    expect((await failure(t.mutation(api.files.uploadUrl, {}))).code).toBe("UNAUTHENTICATED");
  });
});

describe("claiming uploads with a prompt", () => {
  const send = (
    w: Awaited<ReturnType<typeof world>>,
    attachments: { storageId: string; thumbId?: string; name: string; width?: number; height?: number }[],
    clientId = "c",
  ) =>
    w.phone.as.mutation(api.commands.sendPrompt, { sessionDocId: w.sessionDocId, text: "look", clientId, attachments });

  test("type, kind and size come from storage; names and sizes are cleaned", async () => {
    const w = await world();
    const { t, sessionDocId, ada } = w;
    const jpg = await upload(t, "jpeg bytes", "IMAGE/JPG; charset=binary");
    const thumb = await upload(t, "tiny", "image/webp");
    const pdf = await upload(t, "%PDF", "application/pdf");
    const unknown = await upload(t, "???");
    const { commandId } = await send(w, [
      { storageId: jpg, thumbId: thumb, name: "C:\\Users\\ada\\holiday.jpg", width: 4032.6, height: 200_000 },
      { storageId: pdf, name: "../../etc/report.pdf", width: 10, height: 10 },
      { storageId: unknown, name: "\u0000\u0007 ", height: -5 },
    ]);
    expect((await getDoc(t, commandId))?.attachments).toEqual([
      {
        storageId: jpg,
        thumbId: thumb,
        name: "holiday.jpg",
        mimeType: "image/jpeg",
        size: 10,
        kind: "image",
        width: 4033,
        height: 100_000,
      },
      { storageId: pdf, name: "report.pdf", mimeType: "application/pdf", size: 4, kind: "file" },
      { storageId: unknown, name: "file", mimeType: "application/octet-stream", size: 3, kind: "file" },
    ]);
    const rows = await fileRows(t);
    expect(rows.map((f) => [f.storageId, f.sessionDocId, f.userId, f.thumbId ?? null, f.size])).toEqual([
      [jpg, sessionDocId, ada.userId, thumb, 10],
      [thumb, sessionDocId, ada.userId, null, 4],
      [pdf, sessionDocId, ada.userId, null, 4],
      [unknown, sessionDocId, ada.userId, null, 3],
    ]);
    expect(rows[0].sha256).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  test("a thumbnail that is not an image is left out; a file gets none", async () => {
    const w = await world();
    const png = await upload(w.t, "png", "image/png");
    const notImage = await upload(w.t, "text", "text/plain");
    const txt = await upload(w.t, "txt", "text/plain");
    const thumb = await upload(w.t, "thumb", "image/jpeg");
    const { commandId } = await send(w, [
      { storageId: png, thumbId: notImage, name: "a.png" },
      { storageId: txt, thumbId: thumb, name: "b.txt" },
    ]);
    const attachments = (await getDoc(w.t, commandId))!.attachments!;
    expect(attachments.map((a) => a.thumbId ?? null)).toEqual([null, null]);
  });

  test("a resent prompt claims the same uploads again; another person's uploads are refused", async () => {
    const w = await world();
    const png = await upload(w.t, "png", "image/png");
    await send(w, [{ storageId: png, name: "a.png" }], "first");
    await send(w, [{ storageId: png, name: "a.png" }], "second");
    expect(await fileRows(w.t)).toHaveLength(1);
    const bobMac = await linkDevice(w.t, w.bob, "computer", "Bob's Mac");
    const bobHost = await connect(bobMac.as);
    const bobSession = await mirror(bobMac.as, bobHost, "bob-s");
    expect(
      await failure(
        w.bob.as.mutation(api.commands.sendPrompt, {
          sessionDocId: bobSession,
          text: "mine?",
          clientId: "b",
          attachments: [{ storageId: png, name: "a.png" }],
        }),
      ),
    ).toEqual({ code: "FORBIDDEN", message: "That upload belongs to someone else." });
  });

  test("gone, malformed, too big, or too many", async () => {
    const w = await world();
    const { t } = w;
    const gone = await upload(t, "x", "image/png");
    await t.run(async (ctx) => ctx.storage.delete(gone));
    expect(await failure(send(w, [{ storageId: gone, name: "x" }], "a"))).toEqual({
      code: "INVALID",
      message: "An attachment is no longer on the relay. Attach it again.",
    });
    expect((await failure(send(w, [{ storageId: "not-an-id", name: "x" }], "b"))).code).toBe("INVALID");
    const big = await upload(t, new Uint8Array(20 * 1024 * 1024 + 1), "application/zip");
    expect(await failure(send(w, [{ storageId: big, name: "big.zip" }], "c"))).toEqual({
      code: "INVALID",
      message: "Files are limited to 20 MB.",
    });
    const png = await upload(t, "png", "image/png");
    const bigThumb = await upload(t, new Uint8Array(512 * 1024 + 1), "image/jpeg");
    expect((await failure(send(w, [{ storageId: png, thumbId: bigThumb, name: "p.png" }], "d"))).code).toBe("INVALID");
    const eleven = Array.from({ length: 11 }, () => ({ storageId: png, name: "p.png" }));
    expect(await failure(send(w, eleven, "e"))).toEqual({
      code: "INVALID",
      message: "At most 10 photos and files per message.",
    });
    // Nothing of a refused prompt is claimed.
    expect(await fileRows(t)).toEqual([]);
  });
});

describe("files:known", () => {
  test("which images the relay holds for a session of the calling computer, by SHA-256", async () => {
    const w = await world();
    const { t, mac, phone, hostId } = w;
    const png = await upload(t, "png", "image/png");
    const thumb = await upload(t, "thumb", "image/jpeg");
    await w.phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId: w.sessionDocId,
      text: "x",
      clientId: "c",
      attachments: [{ storageId: png, thumbId: thumb, name: "p.png" }],
    });
    const [pngRow, thumbRow] = await fileRows(t);
    const ask = (sha256: string[], sessionId = "s") => mac.as.query(api.files.known, { sessionId, sha256 });
    expect(await ask([pngRow.sha256, thumbRow.sha256, "unknown"])).toEqual({
      [pngRow.sha256]: { storageId: png, thumbId: thumb },
      [thumbRow.sha256]: { storageId: thumb, thumbId: null },
    });
    await t.run(async (ctx) => ctx.storage.delete(thumb));
    expect(await ask([pngRow.sha256, thumbRow.sha256])).toEqual({ [pngRow.sha256]: { storageId: png, thumbId: null } });
    expect(await ask([pngRow.sha256], "other-session")).toEqual({});
    const pc = await linkDevice(t, w.ada, "computer", "PC");
    expect(await pc.as.query(api.files.known, { sessionId: "s", sha256: [pngRow.sha256] })).toEqual({});
    expect(await failure(phone.as.query(api.files.known, { sessionId: "s", sha256: [] }))).toEqual({
      code: "FORBIDDEN",
      message: "Only a linked computer can do this.",
    });
    void hostId;
  });
});

describe("files:deleteSessionFiles", () => {
  test("deletes a session's uploads and their rows, in batches", async () => {
    const w = await world();
    const { t, sessionDocId } = w;
    const ids: Id<"_storage">[] = [];
    for (let i = 0; i < 3; i++) ids.push(await upload(t, `file ${i}`, "text/plain"));
    await w.phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: "x",
      clientId: "c",
      attachments: ids.map((storageId) => ({ storageId, name: "f.txt" })),
    });
    const other = await mirror(w.mac.as, w.hostId, "other");
    const kept = await upload(t, "kept", "text/plain");
    await w.phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId: other,
      text: "y",
      clientId: "d",
      attachments: [{ storageId: kept, name: "k.txt" }],
    });
    await t.run(async (ctx) => ctx.storage.delete(ids[0]));
    await t.mutation(internal.files.deleteSessionFiles, { sessionDocId });
    expect(await stored(t)).toEqual([kept]);
    expect((await fileRows(t)).map((f) => f.storageId)).toEqual([kept]);
  });
});

describe("files:sweep", () => {
  test("deletes uploads nothing claimed within a day, and remembers how far it looked", async () => {
    const w = await world();
    const { t } = w;
    const claimed = await upload(t, "claimed", "image/png");
    const orphan = await upload(t, "orphan", "image/png");
    await w.phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId: w.sessionDocId,
      text: "x",
      clientId: "c",
      attachments: [{ storageId: claimed, name: "c.png" }],
    });
    vi.advanceTimersByTime(23 * HOUR);
    const recent = await upload(t, "recent", "image/png");
    expect(await t.mutation(internal.files.sweep, {})).toEqual({ scanned: 0, deleted: 0 });
    vi.advanceTimersByTime(2 * HOUR);
    expect(await t.mutation(internal.files.sweep, {})).toEqual({ scanned: 2, deleted: 1 });
    expect((await stored(t)).sort()).toEqual([claimed, recent].sort());
    const state = await t.run(async (ctx) => ctx.db.query("fileSweeps").unique());
    // Already looked through: not scanned again.
    expect(await t.mutation(internal.files.sweep, {})).toEqual({ scanned: 0, deleted: 0 });
    expect((await t.run(async (ctx) => ctx.db.query("fileSweeps").unique()))?.scannedThrough).toBe(
      state?.scannedThrough,
    );
    vi.advanceTimersByTime(DAY);
    expect(await t.mutation(internal.files.sweep, {})).toEqual({ scanned: 1, deleted: 1 });
    expect(await stored(t)).toEqual([claimed]);
  });

  test("a long backlog is worked through in batches of 200", async () => {
    const { t } = await world();
    await t.run(async (ctx) => {
      for (let i = 0; i < 205; i++) await ctx.storage.store(new Blob([`orphan ${i}`]));
    });
    vi.advanceTimersByTime(2 * DAY);
    expect(await t.mutation(internal.files.sweep, {})).toEqual({ scanned: 200, deleted: 200 });
    await drain(t);
    expect(await stored(t)).toEqual([]);
  });
});
