// Test page: a whole desk on the browser bridge stub, with the built-in sidebar (left), Eris and the
// toolbar (right), the dock (bottom) and two apps on the grid. Manifests are read from the app
// folders, so the page shows what `just dev` installs. Never shipped.
//   ?broken=<id>    app.list reports that app as failed
//   ?lang=en        the desk's language, Korean by default
//   ?roles=1        test.dock is installed too: another provider of role:dock (ADR 0104), the
//                   counter under that id on the bottom edge
import {
  type AppInfo,
  type AppManifest,
  BridgeClient,
  browserStub,
  resolveLanguage,
} from "@endue-ai/bridge";
import "../../src/desk.css";
import { openApps } from "../../src/frames/testing";
import { createRuntime, ManualClock } from "../../src/index";

const root = document.getElementById("desk");
if (!root) throw new Error("no #desk element");
const query = new URLSearchParams(window.location.search);

// Install order, as the core installs a folder of apps: by folder name.
const ids = [
  "endue.dock",
  "endue.eris",
  "endue.sidebar",
  "endue.toolbar",
  "example.hello-ui",
  "test.counter",
  ...(query.has("roles") ? ["test.dock"] : []),
];
const manifest = async (id: string): Promise<AppManifest> =>
  id === "test.dock"
    ? {
        id,
        name: "Test dock",
        version: "0.1.0",
        kind: "ui",
        entry: "ui/index.html",
        provides: ["role:dock"],
        surfaces: [{ id: "main", title: "Test dock", placement: "bottom" }],
      }
    : id === "test.counter"
      ? {
          id,
          name: "Counter",
          version: "0.1.0",
          kind: "ui",
          entry: "ui/index.html",
          surfaces: [{ id: "main", title: "Counter", placement: "center" }],
        }
      : ((await (await fetch(`/apps/${id}/app.json`)).json()) as AppManifest);

const apps: AppInfo[] = await Promise.all(
  ids.map(async (id) => ({
    id,
    status: "ready" as const,
    enabled: true,
    builtIn: id.startsWith("endue."),
    revision: 1,
    manifest: await manifest(id),
  })),
);
const broken = apps.find((p) => p.id === query.get("broken"));
if (broken) Object.assign(broken, { status: "failed", error: "entry is missing" });

const clock = new ManualClock();
const stub = browserStub({
  "perm.query": () => ({ grants: [] }),
  "app.list": () => ({ apps: structuredClone(apps) }),
  "app.setEnabled": ({ app, enabled }) => {
    const info = apps.find((p) => p.id === app);
    if (!info) throw new Error(`no app ${app}`);
    info.enabled = enabled;
    // The core answers first, then tells everyone that manages apps.
    setTimeout(() =>
      stub.emit({
        event: "app.changed",
        data: { app, change: enabled ? "enabled" : "disabled", revision: info.revision },
      }),
    );
    return { app: structuredClone(info) };
  },
  "store.get": () => ({}),
  "store.set": () => ({}),
});
const runtime = createRuntime({
  root,
  bridge: new BridgeClient(stub),
  clock,
  platform: "other",
  // desk.language's `system` as this page names it (ADR 0250): ?lang=en, Korean by default.
  language: resolveLanguage(query.get("lang") ?? "ko", []),
  apps: { url: (id, path, revision) => `/apps/${id}/${path}?v=${revision}` },
});

window.__desk = { clock, runtime, stub, commands: [] };
void openApps(runtime);
window.__deskApps = apps;
