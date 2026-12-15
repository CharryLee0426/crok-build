// The ACP client's transport in the window: harness processes run in the main process, and their
// messages arrive here over IPC already decoded and batched.
import type { HarnessLaunch, RpcMessage, Transport } from "@shared/acp-client";
import type { DesktopBridge } from "@shared/ipc";

type Handlers = { messages?: (m: RpcMessage[]) => void; stderr?: (t: string) => void; close?: (reason: string) => void };

const routes = new Map<string, Handlers>();
let subscribed = false;

function subscribe(bridge: DesktopBridge) {
  if (subscribed) return;
  subscribed = true;
  bridge.harness.onMessages((id, messages) => routes.get(id)?.messages?.(messages));
  bridge.harness.onStderr((id, text) => routes.get(id)?.stderr?.(text));
  bridge.harness.onClose((id, code, error) => {
    const route = routes.get(id);
    routes.delete(id);
    route?.close?.(error ? `The Crok harness stopped: ${error}` : code === 0 || code === null ? "The Crok harness exited." : `The Crok harness exited with code ${code}.`);
  });
}

export class IpcTransport implements Transport {
  private id: string | null = null;
  private handlers: Handlers = {};

  constructor(private readonly bridge: DesktopBridge) { subscribe(bridge); }

  async start(options: HarnessLaunch): Promise<{ pid: number }> {
    const { id, pid } = await this.bridge.harness.start(options);
    this.id = id;
    routes.set(id, this.handlers);
    return { pid };
  }

  send(message: RpcMessage): void {
    if (!this.id) throw new Error("The Crok harness is not running.");
    this.bridge.harness.send(this.id, JSON.stringify(message));
  }

  stop(): void {
    if (!this.id) return;
    routes.delete(this.id);
    this.bridge.harness.stop(this.id);
    this.id = null;
  }

  onMessages(listener: (messages: RpcMessage[]) => void): void { this.handlers.messages = listener; }
  onStderr(listener: (text: string) => void): void { this.handlers.stderr = listener; }
  onClose(listener: (reason: string) => void): void { this.handlers.close = listener; }
}
