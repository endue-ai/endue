import { readFileSync } from "node:fs";
import { vi } from "vitest";
import { REDUCED } from "../ui/soul-text.js";
import { Talk } from "../ui/talk.js";
import { type CoreOptions, fakeCore } from "./fake-core";
import "./english";

export function mounted(
  options: {
    saved?: unknown;
    files?: Array<{ path?: string; name?: string; modified?: boolean }>;
    pick?: string | null;
    /** What the host's open dialog answers: the paths chosen, null when cancelled, or
     * "unsupported" for a desk without a window to show one in. */
    open?: string[] | null | "unsupported";
    read?: (params: Record<string, unknown>) => unknown;
    granted?: boolean;
    failSend?: boolean;
    /** What the core keeps of the conversations (fake-core.ts). */
    core?: CoreOptions;
  } = {},
) {
  const doc = document;
  doc.documentElement.innerHTML = readFileSync("apps/eris/ui/index.html", "utf8");
  Element.prototype.animate = vi.fn(() => ({}) as Animation);
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  let listen = (_event: unknown) => {};
  let saved = options.saved;
  let turn = 0;
  const core = fakeCore(options.core);
  const bridge = {
    onEvent: (fn: typeof listen) => {
      listen = fn;
      return () => {};
    },
    call: async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params });
      if (method.startsWith("brain.conversations.") || method === "search.replace")
        return core.bridge.call(method, params);
      if (method === "brain.say") {
        if (options.failSend) throw new Error("offline");
        return { turnId: `t${++turn}` };
      }
      if (method === "perm.request") return { granted: options.granted ?? true };
      if (method === "dialog.open") {
        if (options.open === "unsupported")
          throw Object.assign(new Error("no window"), { code: "unsupported" });
        const paths = options.open === undefined ? ["~/notes.txt"] : options.open;
        return paths ? { cancelled: false, paths } : { cancelled: true, paths: [] };
      }
      if (method === "fs.read")
        return (
          options.read?.(params) ?? {
            content: "hello from the file",
            encoding: "utf8",
            size: 19,
          }
        );
      throw new Error(`Unexpected call ${method}`);
    },
  };
  const commands = {
    run: vi.fn(async (name: string) => {
      if (name !== "desk.files.attach" || options.pick === null || options.pick?.endsWith(".pdf"))
        return null;
      const path = options.pick ?? "~/notes.txt";
      return (options.files ?? [{ path }]).find((file) => file.path === path) ?? null;
    }),
  };
  const state = {
    get: () => saved,
    set: (value: unknown) => {
      saved = value;
    },
  };
  const app = new Talk({
    doc,
    bridge,
    commands,
    state,
    show: vi.fn(),
    reduced: true,
    style: REDUCED,
    timeline: { time: 0, add: vi.fn(), at: vi.fn() },
  });
  app.start();
  const settle = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  const emit = (kind: string, text?: string) =>
    listen({
      event: "brain.turn",
      data: { turnId: `t${turn}`, kind, ...(text === undefined ? {} : { text }) },
    });
  const input = doc.getElementById("say-text") as HTMLInputElement;
  const send = async (text: string) => {
    input.value = text;
    await app.send(text);
  };
  const click = async (id: string) => {
    const button = doc.getElementById(id);
    if (!button) throw new Error(`Missing control: ${id}`);
    button.click();
    await settle();
  };
  const text = () => doc.getElementById("conversation")?.textContent ?? "";
  return { app, doc, input, calls, commands, send, emit, click, text, settle, saved: () => saved };
}
