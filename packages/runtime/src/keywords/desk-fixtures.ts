/**
 * The whole desk, mounted on the browser stub, and every command it defines. Only tests import
 * this; they run in jsdom and restore the mocks after each test.
 */
import { vi } from "vitest";
import { browserBridge } from "../bridge/browser";
import { browserCore } from "../bridge/core";
import { studioHandlers } from "../bridge/studio";
import { ManualClock } from "../clock";
import { type CommandSpec, Commands } from "../commands";
import { mountDesk } from "../shell/Desk";

/** Every command the mounted desk defines, by id; and the core it registers them with. */
export async function mounted() {
  const defined = new Map<string, CommandSpec>();
  const define = Commands.prototype.define;
  vi.spyOn(Commands.prototype, "define").mockImplementation(function (
    this: Commands,
    id: string,
    spec: CommandSpec,
  ) {
    defined.set(id, spec);
    return define.call(this, id, spec);
  });
  const core = browserCore({ manifests: [] });
  const root = document.createElement("div");
  document.body.append(root);
  const epoch = Date.parse("2026-12-12T09:00:00Z");
  const clock = new ManualClock();
  const desk = mountDesk({
    root,
    bridge: browserBridge({
      now: () => clock.now(),
      epoch,
      localAgents: { stepMs: 0 },
      studio: studioHandlers(),
    }),
    core: core.client,
    apps: { url: (id, path) => `/apps/${id}/${path}` },
    clock,
    epoch,
    platform: "mac",
    lang: "en",
  });
  await desk.ready;
  await desk.runtime.commands.settled();
  return { defined, core, desk };
}
