/**
 * desk.display: where a new surface goes (its area or edge size, and whether it takes the
 * focus), the commands that move the focus between surfaces and bring one back, and bringing back
 * the surface of an app that opens one (ui.surface.opened).
 */
import type { SurfacePlacement } from "@endue-ai/bridge";
import { type DisplayDecision, decide } from "../display";
import { appOf } from "../instances";
import type { SurfaceSpec } from "../surfaces";
import { type DeskContext, disposer, type Installed } from "./context";
import { type PolicyKey, policyWords } from "./words";

export interface DisplayPolicy extends Installed {
  decide(spec: SurfaceSpec): DisplayDecision;
  /** Size an edge surface's bar as the decision says, once the surface sits on an edge. */
  sizeEdge(section: HTMLElement, decision: DisplayDecision): void;
}

/** What the runtime does for the display commands. */
export interface DisplayActions {
  /** Ask for surface or view `id` in use; settles once the window manager that holds it said. */
  focus(id: string): void | Promise<unknown>;
  /** Surfaces that can take the focus now, in reading order. */
  visible(): string[];
  focused(): string | null;
  /** Put away the views that cover the desk's windows. */
  uncover(): void;
}

export function installDisplay(ctx: DeskContext, actions: DisplayActions): DisplayPolicy {
  const { hub, surfaces, bridge } = ctx;
  const { commands } = hub;
  const say = policyWords(ctx);
  const offs = disposer();

  // Answered once the window manager put the next one in use (ADR 0230): whoever ran the command
  // reads the desk it made, and what is typed after its key goes to that window.
  const cycle = async (step: number) => {
    const ids = actions.visible();
    if (ids.length === 0) return null;
    const at = ids.indexOf(actions.focused() ?? "");
    const next = ids[(at + step + ids.length) % ids.length] ?? ids[0];
    if (next) await actions.focus(next);
    return next ?? null;
  };
  const define = (
    id: string,
    title: PolicyKey,
    run: (args: unknown) => unknown,
    keywords: string[],
  ) =>
    offs.add(
      commands.define(id, { title: () => say(title), keywords, owner: "desk.display", run }),
    );
  /** Show a running app's surface and give it the focus, which raises its window; false: none. */
  const bring = async (app: string) => {
    if (!surfaces.get(app)) return false;
    surfaces.show(app, true);
    await actions.focus(app);
    return true;
  };

  // An app opened one of its manifest's surfaces (ui.surface.opened). Its one frame draws every
  // surface it has, so that frame comes into view, from behind other windows, the drawer or another
  // desktop. The permissions app's prompt is a dialog in its frame: unseen, it kept the app
  // that asked waiting (#17).
  offs.add(
    bridge.onEvent((event) => {
      if (event.event === "ui.surface.opened") void bring(event.data.caller);
    }),
  );

  define("desk.display.focus-next", "displayNext", () => cycle(1), ["other-window"]);
  define("desk.display.focus-previous", "displayPrevious", () => cycle(-1), ["window"]);
  define(
    "desk.display.show",
    "displayShow",
    async (args) => {
      const app = (args as { app?: string } | undefined)?.app;
      if (!app) throw new Error("say which app: { app }");
      if (await bring(app)) return "shown";
      // Not running: turning it on mounts it where the rules say.
      actions.uncover();
      await bridge.call("app.setEnabled", {
        app,
        enabled: true,
        scope: { permission: "app:manage" },
      });
      return "opening";
    },
    ["show", "open", "surface"],
  );

  return {
    decide: (spec) =>
      decide(hub.policy.display, {
        app: appOf(spec.id),
        surface: spec.surface ?? "main",
        placement: spec.placement as SurfacePlacement | undefined,
      }),
    sizeEdge: (section, decision) => {
      const bar = section.parentElement;
      if (decision.pixels === undefined || !bar?.classList.contains("desk-edge")) return;
      const side = decision.area === "bottom" ? "height" : "width";
      bar.style.setProperty(side, `${decision.pixels}px`);
    },
    dispose: offs.dispose,
  };
}
