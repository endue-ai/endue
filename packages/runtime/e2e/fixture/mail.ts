// Test page: endue.mail (apps/mail) over the desk.* policies on the browser stub, with the stub's
// own fixture index and no mail account connected, as the desk is before a connector is set up.
// `?connect=mac` lists the Mac's Mail instead, with an empty index (mail-connect.ts). Never shipped.
import type { AppManifest } from "@endue-ai/bridge";
import mailManifest from "../../../../apps/mail/app.json";
import "../../src/desk.css";
import { browserCore } from "../../src/bridge/core";
import { openApps } from "../../src/frames/testing";
import { createRuntime, ManualClock } from "../../src/index";
import { macMailHandlers } from "./mail-connect";

const manifests = import.meta.glob<AppManifest>("../../../../apps/*/app.json", {
  eager: true,
  import: "default",
});
const policies = Object.values(manifests).filter(
  (m) => m.id.startsWith("desk.") && m.id !== "desk.shell" && m.kind === "policy",
);

const clock = new ManualClock();
const mac = new URLSearchParams(location.search).get("connect") === "mac";
const core = browserCore({
  manifests: [...policies, mailManifest as AppManifest],
  open: () => {},
  ...(mac ? { handlers: macMailHandlers(() => Date.now()) } : {}),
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
