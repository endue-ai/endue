// The real Notes page and default themes, on the browser core with no personal files; ?answer opens
// the answer parts' example (examples/app-hello-answer) in its place.
import type { AppManifest } from "@endue-ai/bridge";
import "../../src/desk.css";
import notes from "../../../../apps/notes/app.json";
import theme from "../../../../apps/theme/app.json";
import answer from "../../../../examples/app-hello-answer/app.json";
import { browserCore, memoryStore } from "../../src/bridge/core";
import { openApps } from "../../src/frames/testing";
import { createRuntime, ManualClock } from "../../src/index";
import tiles from "../themes/test-theme/app.json";

const app = new URLSearchParams(location.search).has("answer") ? answer : notes;
const clock = new ManualClock();
const core = browserCore({
  manifests: [theme, app, tiles] as AppManifest[],
  store: memoryStore(),
  init: { settings: { "desk.theme.scheme": "dark", "desk.theme.motion": "full" } },
});
const runtime = createRuntime({
  root: document.getElementById("desk") as HTMLElement,
  bridge: core.client,
  clock,
  platform: "other",
  apps: { url: (id, path, revision) => `/apps/${id}/${path}?v=${revision}` },
});
window.__desk = { clock, runtime, stub: core.stub, commands: [] };
void openApps(runtime);
