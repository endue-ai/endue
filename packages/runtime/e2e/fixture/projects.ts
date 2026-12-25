// Test page: endue.projects (apps/projects) over the desk.* policies on the browser stub, with the
// index answering from the app's own fixtures (apps/projects/tests/fixtures.ts: Jira, Linear,
// Asana and one more connector's tasks, due around 30 October 2026). Never shipped.
//   ?empty=1   nothing connected: GitHub is installed and brings tasks, the index holds none
import type { AppManifest, StubHandlers, TaskItem } from "@endue-ai/bridge";
import projectsManifest from "../../../../apps/projects/app.json";
import { sample } from "../../../../apps/projects/tests/fixtures";
import "../../src/desk.css";
import { browserCore } from "../../src/bridge/core";
import { openApps } from "../../src/frames/testing";
import { createRuntime, ManualClock } from "../../src/index";

const params = new URLSearchParams(location.search);
const manifests = import.meta.glob<AppManifest>("../../../../apps/*/app.json", {
  eager: true,
  import: "default",
});
const policies = Object.values(manifests).filter(
  (m) => m.id.startsWith("desk.") && m.id !== "desk.shell" && m.kind === "policy",
);

const items: TaskItem[] = params.has("empty") ? [] : sample();
const connectors = [...new Set(items.map((i) => i.source.connector))];
/** The index and the connectors as the app's data:read and connector:manage grants see them. */
const handlers: StubHandlers = {
  "data.query": () => ({ items: structuredClone(items) }),
  "data.subscribe": () => ({ subscriptionId: "projects-fixture" }),
  "catalog.get": () => ({
    components: [],
    commands: [],
    connectors: connectors.map((id) => ({
      id,
      instances: [
        ...new Set(items.filter((i) => i.source.connector === id).map((i) => i.source.instance)),
      ],
      kinds: [{ kind: "task" as const, fields: [] }],
    })),
  }),
  "connector.list": () => ({
    connectors: [
      { id: "desk.github", title: "GitHub", instances: [], resources: [{ kind: "task" }] },
    ],
  }),
};

const clock = new ManualClock();
const core = browserCore({
  manifests: [...policies, projectsManifest as AppManifest],
  handlers,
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
void openApps(runtime);
