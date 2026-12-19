// Mount the real DOM view against the same scripted Git and SDK test host as the controller tests.
import { readFileSync } from "node:fs";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import type { Language } from "../../../packages/bridge/src/index";
import { createGit } from "../ui/git.js";
import { createView } from "../ui/view.js";
import { type Commands, catalogs, fakeGit, repository, type Script } from "./harness";

export async function mountDom(
  script: Script = repository(),
  logCount = 2,
  language?: Language,
  commands: Commands = {},
) {
  document.documentElement.innerHTML = readFileSync("apps/git/ui/index.html", "utf8");
  HTMLElement.prototype.scrollIntoView = () => {};
  const git = fakeGit(script);
  const host = createTestHost({
    appId: "endue.git",
    ...(language ? { language } : {}),
    messages: { folder: "messages", catalogs },
    handlers: {
      "store.get": () => ({}),
      "store.set": () => ({}),
      "init.get": () => ({ profile: "default", settings: { "endue.git.log-count": logCount } }),
      ...git.handlers,
    },
    commands: {
      "desk.buffers.open": () => "endue.git:1",
      "desk.buffers.update": () => true,
      ...commands,
    },
  });
  git.attach(host);
  let app: ReturnType<typeof createGit> | undefined;
  let view: ReturnType<typeof createView> | undefined;
  await defineUiApp(
    {
      mount: (ctx) => {
        view = createView(
          document,
          (action, ...args) => {
            const actions = app as unknown as Record<string, (...values: unknown[]) => unknown>;
            return actions[action]?.(...args);
          },
          ctx.messages,
        );
        app = createGit(ctx, view);
      },
    },
    host.transport,
  );
  if (!app || !view) throw new Error("the app did not mount");
  await app.ready;
  const settle = async () => {
    for (let i = 0; i < 12; i++) {
      await host.settle();
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  };
  return { host, git, view, settle };
}
