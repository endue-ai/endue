// Test page: endue.memory (apps/memory) over the desk.* policies on the browser stub, with
// memory.* answered from the app's own fixtures (two facts and a conversation). Never shipped.
//   ?long=1   a conversation of about 260 words is the newest entry
import type { AppManifest } from "@endue-ai/bridge";
import memoryManifest from "../../../../apps/memory/app.json";
import { fixture, longEpisode, memoryHandlers } from "../../../../apps/memory/tests/fixtures";
import "../../src/desk.css";
import { browserCore } from "../../src/bridge/core";
import { createRuntime, ManualClock } from "../../src/index";

const params = new URLSearchParams(location.search);
const manifests = import.meta.glob<AppManifest>("../../../../apps/*/app.json", {
  eager: true,
  import: "default",
});
const policies = Object.values(manifests).filter(
  (m) => m.id.startsWith("desk.") && m.id !== "desk.shell" && m.kind === "policy",
);

const entries = params.has("long") ? [...fixture(), longEpisode()] : fixture();
const clock = new ManualClock();
const core = browserCore({
  manifests: [...policies, memoryManifest as AppManifest],
  handlers: memoryHandlers(entries),
  open: () => {},
});
const runtime = createRuntime({
  root: document.getElementById("desk") as HTMLElement,
  bridge: core.client,
  clock,
  platform: "other",
  apps: { url: (id, path, revision) => `/apps/${id}/${path}?v=${revision}` },
});

window.__desk = { clock, runtime, stub: core.stub, commands: [] };
