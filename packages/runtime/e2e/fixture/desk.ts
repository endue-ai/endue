/// <reference types="vite/client" />
// Test page: the runtime with the built-in desk.* policy plugins (their real plugin.json files) and
// test UI plugins (one of them autoload), on the browser bridge stub. Never shipped.
//   ?init={"desk.theme.scheme":"light"}  init.yaml settings    ?off=desk.keys,desk.theme  disabled
//   ?platform=mac                        the keymap's platform  ?profile=focus             start profile
//   ?rules=[{"match":{...},"area":...}]  display rules test.echo contributes
//   ?store={"session":{...}}             what the core's store holds for the runtime at start
//   ?initProblem=why                     init.get reports init.yaml as not in force
//   ?account=1 | ?account=signedout      account.* from the sample endue account, or signed out
import type { PluginManifest } from "@endue-ai/bridge";
import "../../src/desk.css";
import { accountStub } from "../../src/bridge/account-stub";
import { browserCore, memoryStore } from "../../src/bridge/core";
import { createRuntime, ManualClock } from "../../src/index";

const params = new URLSearchParams(location.search);
const off = new Set((params.get("off") ?? "").split(",").filter(Boolean));
const manifests = import.meta.glob<PluginManifest>("../../../../plugins/*/plugin.json", {
  eager: true,
  import: "default",
});
const echo: PluginManifest = {
  id: "test.echo",
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  permissions: [
    { permission: "ui:notify" },
    { permission: "fs:write", paths: ["~/**"] },
    { permission: "cmd:invoke", ids: ["desk.*"] },
  ],
  surfaces: [{ id: "main", title: "Echo", placement: "center" }],
  contributes: {
    commands: [{ id: "test.echo.say", title: "Say it back" }],
    // A setting the page shows as settings.get and settings.changed tell it (#570).
    settings: { "test.echo.loud": { kind: "boolean", default: false, description: "Say it loud" } },
    display: JSON.parse(params.get("rules") ?? "[]"),
    files: [{ pattern: "*.txt", plugin: "test.echo" }],
  },
};
const counter: PluginManifest = {
  id: "test.counter",
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  surfaces: [{ id: "main", title: "Counter", placement: "center" }],
};
// An autoload opener (ADR 0046): off at start, on for a *.lazy file, off again after its last one.
const lazy: PluginManifest = {
  id: "test.lazy",
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  autoload: true,
  surfaces: [{ id: "main", title: "Lazy", placement: "center" }],
  contributes: { files: [{ pattern: "*.lazy", plugin: "test.lazy" }] },
};
let notices = 0;
// The core's store (per caller) and the files plugins wrote, kept in memory for the tests.
const store: Record<string, unknown> = JSON.parse(params.get("store") ?? "{}");
const written: Array<{ path: string; content: string }> = [];
const clock = new ManualClock();
// ?account=1: account.* answers from the sample endue account (ADR 0130); ?account=signedout.
const account = params.has("account")
  ? accountStub((event) => stub.emit(event), { signedIn: params.get("account") !== "signedout" })
  : undefined;
const { client, stub, folder } = browserCore({
  // The bare desk: every desk.* policy but the shell's own (views.html has the view engine and the
  // view plugins).
  manifests: params.has("core")
    ? []
    : [
        ...Object.values(manifests).filter(
          (m) =>
            m.id.startsWith("desk.") &&
            m.id !== "desk.shell" &&
            m.id !== "desk.views" &&
            m.kind !== "view" &&
            m.kind !== "pack",
        ),
        ...Object.values(manifests).filter(
          (m) => params.has("astronomy") && m.id === "endue.astronomy",
        ),
        echo,
        counter,
        lazy,
      ],
  off,
  store: memoryStore(store),
  init: {
    profile: params.get("profile") ?? "default",
    settings: JSON.parse(params.get("init") ?? "{}"),
    ...(params.has("initProblem") ? { problem: params.get("initProblem") ?? "" } : {}),
  },
  handlers: {
    "fs.write": ({ path, content }) => {
      written.push({ path, content });
      return { bytesWritten: content.length };
    },
    // The core's ui.notify: an id, and the ui.notified event the runtime shows.
    "ui.notify": ({ title, body, level }) => {
      const notificationId = `n-${++notices}`;
      queueMicrotask(() =>
        stub.emit({
          event: "ui.notified",
          data: {
            notificationId,
            caller: "test.echo",
            title,
            level: level ?? "info",
            ...(body ? { body } : {}),
          },
        }),
      );
      return { notificationId };
    },
    ...account?.handlers,
  },
});
const runtime = createRuntime({
  root: document.getElementById("desk") as HTMLElement,
  bridge: client,
  clock,
  platform: params.get("platform") === "mac" ? "mac" : "other",
  // The OS's language as this page names it (desk.language's `system`, ADR 0250): Korean, as the
  // specs read the desk, unless ?lang=en; never the headless browser's own en-US.
  language: params.get("lang") === "en" ? "en" : "ko",
  plugins: { url: (id, path, revision) => `/plugins/${id}/${path}?v=${revision}` },
});

window.__desk = { clock, runtime, stub, commands: [] };
window.__deskStore = store;
window.__deskWritten = written;
window.__deskFolder = folder;
