// Test page: the runtime with two UI apps on the browser bridge stub. Never shipped.
import { type AppInfo, BridgeClient, browserStub } from "@endue-ai/bridge";
import "../../src/desk.css";
import { openApps } from "../../src/frames/testing";
import { createRuntime, ManualClock } from "../../src/index";

const root = document.getElementById("desk");
if (!root) throw new Error("no #desk element");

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
    surfaces: [{ id: "main", title, placement: "center" }],
  },
});

const clock = new ManualClock();
const stub = browserStub({
  "perm.query": () => ({ grants: [] }),
  "app.list": () => ({
    apps: [info("example.hello-ui", "Hello"), info("test.counter", "Counter")],
  }),
});
const runtime = createRuntime({
  root,
  bridge: new BridgeClient(stub),
  clock,
  platform: "other",
  apps: { url: (id, path, revision) => `/apps/${id}/${path}?v=${revision}` },
});

window.__desk = { clock, runtime, stub, commands: [] };
void openApps(runtime);
