// Test page: endue.images (apps/images) over the desk.* policies on the browser stub, with the
// image fixtures of file-viewers.ts as files, in the frame an app page gets. Never shipped.
import type { AppManifest } from "@endue-ai/bridge";
import imagesManifest from "../../../../apps/images/app.json";
import "../../src/desk.css";
import { browserCore } from "../../src/bridge/core";
import { createRuntime, ManualClock } from "../../src/index";
import { fileHandlers } from "./file-viewers";

const manifests = import.meta.glob<AppManifest>("../../../../apps/*/app.json", {
  eager: true,
  import: "default",
});
const policies = Object.values(manifests).filter(
  (m) => m.id.startsWith("desk.") && m.id !== "desk.shell" && m.kind === "policy",
);

const clock = new ManualClock();
const core = browserCore({
  manifests: [...policies, imagesManifest as AppManifest],
  handlers: fileHandlers,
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
