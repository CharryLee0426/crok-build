// Crok Desktop's model calls reach Agent Observability (the Grafana dashboards) with their token usage,
// also when the app quits right after an answer. Every process is the real one: the app, crok, and the
// Node bridge crok reports through. Only the model and the Grafana stack are stand-ins on 127.0.0.1.
//
// The offline ACP fixture reports nothing, so this needs a built crok: CROK_E2E_CROK names it
// (target/debug/xai-grok-pager, .exe on Windows). Skipped without it.
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { removeTree } from "../remove-tree";
import { launch, sendPrompt, waitForIdle } from "./app";

const CROK = process.env.CROK_E2E_CROK;

interface Request { path: string; body: any }
interface Server { url: string; requests: Request[]; close(): void }

async function serve(answer: (request: Request, response: http.ServerResponse) => void): Promise<Server> {
  const requests: Request[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const text = (req.headers["content-encoding"] === "gzip" ? gunzipSync(raw) : raw).toString("utf8");
      const request: Request = { path: req.url ?? "", body: text ? JSON.parse(text) : {} };
      requests.push(request);
      answer(request, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests,
    close() { server.closeAllConnections(); server.close(); },
  };
}

function json(response: http.ServerResponse, body: unknown): void {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

const USAGE = { prompt_tokens: 1200, completion_tokens: 34, total_tokens: 1234 };

/** An OpenAI-compatible model that answers the conversation's turns "Answer 1.", "Answer 2.", … with the same
 * usage each, and the calls beside them (the task's title) with other words. */
const startModel = () => { let turns = 0; return serve((request, response) => {
  if (request.path.endsWith("/models")) { json(response, { object: "list", data: [{ id: "smoke-model", object: "model" }] }); return; }
  const chunk = (choices: unknown[], usage?: unknown) =>
    `data: ${JSON.stringify({ id: "chatcmpl-e2e", object: "chat.completion.chunk", created: 1, model: "smoke-model", choices, usage })}\n\n`;
  const isTurn = (request.body.tools ?? []).some((tool: any) => tool.function?.name !== "session_title");
  const content = isTurn ? `Answer ${++turns}.` : "Mock title";
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(chunk([{ index: 0, delta: { role: "assistant", content }, finish_reason: "stop" }]) + chunk([], USAGE) + "data: [DONE]\n\n");
}); };

const startStack = () => serve((request, response) =>
  json(response, { results: (request.body.generations ?? []).map((g: any) => ({ generationId: g.id, accepted: true })) }));

test("model usage is reported to Grafana, and quitting the app loses none of it", async () => {
  test.skip(!CROK, "CROK_E2E_CROK names no built crok");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "crok-usage-"));
  const crokHome = path.join(home, "crokhome");
  const model = await startModel();
  const stack = await startStack();
  try {
    fs.mkdirSync(crokHome, { recursive: true });
    fs.writeFileSync(path.join(crokHome, "config.toml"), [
      "[models]", 'default = "mock"', "", "[model.mock]", 'model = "smoke-model"', `base_url = "${model.url}/v1"`, 'name = "E2E Mock"',
      'api_key = "e2e-test-key"', 'api_backend = "chat_completions"', "context_window = 128000", "",
    ].join("\n"));
    fs.writeFileSync(path.join(crokHome, "agento11y.env"),
      `AGENTO11Y_ENDPOINT=${stack.url}\nOTEL_EXPORTER_OTLP_ENDPOINT=${stack.url}\n`, { mode: 0o600 });
    const log = () => {
      try { return fs.readFileSync(path.join(crokHome, "logs", "agento11y.log"), "utf8"); } catch { return ""; }
    };
    const crok = await launch({
      home,
      env: {
        CROK_DESKTOP_HARNESS: path.resolve(CROK!), CROK_DISABLE_AUTOUPDATER: "1", CROK_REMOTE_BRIDGE: "0",
        GROK_TELEMETRY_ENABLED: "false", GROK_TELEMETRY_TRACE_UPLOAD: "false", DISABLE_ERROR_REPORTING: "1",
        NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
      },
    });
    try {
      // Not openProject: it waits for the welcome greeting to go, which a real crok's empty task keeps.
      await crok.page.getByTestId("open-first-project").click();
      await crok.page.getByTestId("project-group").first().waitFor();
      // Enter does nothing until crok has opened the session: press it again until the prompt is sent.
      await expect(async () => {
        await sendPrompt(crok.page, "count this");
        await expect(crok.page.getByTestId("welcome")).toHaveCount(0, { timeout: 2_000 });
      }).toPass({ timeout: 45_000 });
      await expect(crok.page.getByText("Answer 1.").first()).toBeVisible({ timeout: 30_000 });
      await waitForIdle(crok.page);
      await expect.poll(log, { message: "crok found Node and started the bridge", timeout: 30_000 }).toContain("INFO started: pid ");
      await sendPrompt(crok.page, "and this");
      await expect(crok.page.getByText("Answer 2.").first()).toBeVisible({ timeout: 30_000 });
      await waitForIdle(crok.page);
    } finally {
      await crok.close();
    }
    // Every bridge outlives the app only to send what it holds.
    const count = (text: string) => log().split(text).length - 1;
    await expect.poll(() => count("INFO started: pid ") - count("INFO stopped"), { message: "bridges still running or killed", timeout: 45_000 }).toBe(0);

    const turns = stack.requests.filter((r) => r.path.endsWith("/generations:export"))
      .flatMap((r) => r.body.generations ?? []).filter((g: any) => g.tags?.call_kind === "turn");
    expect(turns, log()).toHaveLength(2);
    for (const turn of turns) {
      expect(turn.tags.surface).toBe("desktop");
      expect(turn.model.name).toBe("smoke-model");
      expect(Number(turn.usage.input_tokens)).toBe(USAGE.prompt_tokens);
      expect(Number(turn.usage.output_tokens)).toBe(USAGE.completion_tokens);
    }
    // The spans and token metrics the dashboards are drawn from.
    expect(stack.requests.some((r) => r.path.endsWith("/v1/traces"))).toBe(true);
    expect(JSON.stringify(stack.requests.filter((r) => r.path.endsWith("/v1/metrics")))).toContain("gen_ai.client.token.usage");
  } finally {
    model.close();
    stack.close();
    removeTree(home);
  }
});
