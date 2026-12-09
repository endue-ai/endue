// Test page: the runtime with two UI apps, test.worker and example.hello-ui, on the browser bridge
// stub, for the app frames' CSP (frames.spec.ts, ADR 0048) and their per-surface origins (#36).
// `?surface=<id>` names both apps' surface. Never shipped.
import { type AppInfo, BridgeClient, browserStub } from "@endue-ai/bridge";
import "../../src/desk.css";
import { openApps } from "../../src/frames/testing";
import { createRuntime, ManualClock, surfaceHost } from "../../src/index";

const root = document.getElementById("desk");
if (!root) throw new Error("no #desk element");

const surface = new URLSearchParams(location.search).get("surface") ?? "main";
const info = (id: string, title: string): AppInfo => ({
  id,
  status: "ready",
  enabled: true,
  builtIn: false,
  revision: 1,
  manifest: {
    id,
    version: "0.1.0",
    kind: "ui",
    entry: "ui/index.html",
    surfaces: [{ id: surface, title, placement: "center" }],
  },
});

// Each surface on a host of its own, as the app's scheme serves it: <surface>.<app label>.localhost
// on this server's port. What names no surface stays on this page's host.
const url = (id: string, path: string, revision: number, named?: string) => {
  const host = named === undefined ? undefined : surfaceHost(id, named);
  const origin = host === undefined ? "" : `http://${host}.localhost:${location.port}`;
  return `${origin}/apps/${id}/${path}?v=${revision}`;
};

const clock = new ManualClock();
const stub = browserStub({
  "perm.query": () => ({ grants: [] }),
  "app.list": () => ({
    apps: [info("test.worker", "Worker"), info("example.hello-ui", "Hello")],
  }),
});
const runtime = createRuntime({
  root,
  bridge: new BridgeClient(stub),
  clock,
  platform: "other",
  apps: { url },
});

window.__desk = { clock, runtime, stub, commands: [] };
void openApps(runtime);
