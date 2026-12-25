// Test page: endue.docs (apps/docs) over the desk.* policies on the browser stub, with the app's
// own fixture document at ~/Documents/rich.docx (headings, a comment, a table, a picture), read
// through ranged fs.read as base64 (the frame's CSP lets no data: URL be fetched). Every permission
// the app asks for is granted, as the person would. Never shipped.
import type { AppManifest, StubHandlers } from "@endue-ai/bridge";
import docsManifest from "../../../../apps/docs/app.json";
import "../../src/desk.css";
import { browserCore } from "../../src/bridge/core";
import { createRuntime, ManualClock } from "../../src/index";

const manifests = import.meta.glob<AppManifest>("../../../../apps/*/app.json", {
  eager: true,
  import: "default",
});
const policies = Object.values(manifests).filter(
  (m) => m.id.startsWith("desk.") && m.id !== "desk.shell" && m.kind === "policy",
);

// The fixture server serves the app's folder, its test fixtures too.
const rich = await fetch("/apps/endue.docs/tests/fixtures/rich.docx");
const bytes = new Uint8Array(await rich.arrayBuffer());
const files: Record<string, Uint8Array> = { "~/Documents/rich.docx": bytes };
const handlers: StubHandlers = {
  "fs.url": () => {
    throw new Error("no URL in this fixture");
  },
  "fs.read": ({ path, offset = 0, length }) => {
    const file = files[path];
    if (!file) throw new Error(`No fixture ${path}`);
    const part = file.subarray(offset, length === undefined ? undefined : offset + length);
    let text = "";
    for (const byte of part) text += String.fromCharCode(byte);
    return { content: btoa(text), encoding: "base64", size: file.length };
  },
  "fs.watch": ({ path }) => ({ watchId: `watch:${path}` }),
};

const clock = new ManualClock();
const core = browserCore({
  manifests: [...policies, docsManifest as AppManifest],
  handlers,
  open: () => {},
});
core.client.onEvent((event) => {
  if (event.event === "perm.prompt")
    void core.client.call("perm.answer", {
      promptId: event.data.promptId,
      granted: true,
      scope: { permission: "perm:manage" },
    });
});
const runtime = createRuntime({
  root: document.getElementById("desk") as HTMLElement,
  bridge: core.client,
  clock,
  platform: "other",
  apps: { url: (id, path, revision) => `/apps/${id}/${path}?v=${revision}` },
});

window.__desk = { clock, runtime, stub: core.stub, commands: [], client: core.client };
