// @vitest-environment jsdom
import { expect, it } from "vitest";
import { browserCore } from "../bridge/core";
import { createRuntime } from "../runtime";
import { invokeAsEris } from "./agent-tool-test";
import { CLIPBOARD_READ, CLIPBOARD_RESTORE, CLIPBOARD_WRITE } from "./clipboard";

async function desk() {
  const calls: Array<{ method: string; params: unknown }> = [];
  let text = "earlier";
  const core = browserCore({
    manifests: [],
    handlers: {
      "clipboard.read": (params) => {
        calls.push({ method: "clipboard.read", params });
        return { kind: "text", text };
      },
      "clipboard.write": (params) => {
        calls.push({ method: "clipboard.write", params });
        text = params.text;
        return { undo: "clip-1" };
      },
      "clipboard.restore": (params) => {
        calls.push({ method: "clipboard.restore", params });
        text = "earlier";
        return { restored: true };
      },
    },
  });
  const root = document.createElement("div");
  document.body.append(root);
  const runtime = createRuntime({ root, bridge: core.client });
  await runtime.ready;
  await runtime.commands.settled();
  return { core, runtime, calls, root, text: () => text };
}

it("reads the clipboard for Eris, marked as from the clipboard, and holds the read for the person", async () => {
  const { core, runtime, calls } = await desk();
  try {
    expect(runtime.commands.list().find((c) => c.id === CLIPBOARD_READ)?.irreversible).toBe(true);
    const answer = await invokeAsEris(core.client, CLIPBOARD_READ);
    expect(answer).toEqual({ kind: "text", text: "earlier", from: "clipboard" });
    expect(calls).toEqual([
      { method: "clipboard.read", params: { scope: { permission: "clipboard:read" } } },
    ]);
  } finally {
    runtime.dispose();
  }
});

it("an agent's write shows a notice whose Undo puts the earlier text back", async () => {
  const { core, runtime, calls, root, text } = await desk();
  try {
    expect(runtime.commands.list().find((c) => c.id === CLIPBOARD_WRITE)?.irreversible).toBeFalsy();
    const answer = await invokeAsEris(core.client, CLIPBOARD_WRITE, { text: "npm test" });
    expect(answer).toEqual({ copied: true });
    expect(text()).toBe("npm test");
    const undo = [...root.querySelectorAll<HTMLButtonElement>("button.desk-status-action")].find(
      (b) => b.textContent === "Undo",
    );
    expect(undo).toBeDefined();
    undo?.click();
    await expect.poll(() => calls.map((c) => c.method)).toContain("clipboard.restore");
    expect(calls.at(-1)?.params).toEqual({
      undo: "clip-1",
      scope: { permission: "clipboard:write" },
    });
    expect(text()).toBe("earlier");
  } finally {
    runtime.dispose();
  }
});

it("the person's own write shows no notice, and only the person restores", async () => {
  const { core, runtime, root } = await desk();
  try {
    await runtime.commands.run(CLIPBOARD_WRITE, { text: "by hand" });
    expect(root.querySelector("button.desk-status-action")).toBeNull();
    await expect(
      invokeAsEris(core.client, CLIPBOARD_RESTORE, { undo: "clip-1" }),
    ).rejects.toThrow();
  } finally {
    runtime.dispose();
  }
});
