// What the dock's tests share: the dock on the made-up servers and computer, taking its readings as
// the surface "dock" on the injected clock, with frames that run only when the test runs them, and
// the desk's commands as stand-ins that record what the app asks of them.
import { dockActions } from "../ui/dock/actions.js";
import { createDock } from "../ui/dock/dock.js";
import { createMotion } from "../ui/live/motion.js";
import { frameQueue } from "./inside-harness.js";
import { type Mounted, mountLive, words } from "./live-harness.js";

/** The computer's memory the dock measures against: 32 GiB. */
export const TOTAL = 32 * 1024 ** 3;

export type Ran = { name: string; args?: Record<string, unknown> };

/** The pressure level the made-up sysctl prints, as macOS numbers it (1 normal, 2 warning, 4 critical). */
export function sysctlAt(level: 1 | 2 | 4, text: string) {
  return text.replace(
    /kern\.memorystatus_vm_pressure_level: \d/,
    `kern.memorystatus_vm_pressure_level: ${level}`,
  );
}

/**
 * The dock on the made-up servers. `motion` is "full" (the token's time) or "reduce".
 * @param options what mountLive takes, and the motion the page asks for.
 */
export async function mountDock(
  options: Parameters<typeof mountLive>[0] & { motion?: "full" | "reduce"; motionMs?: number } = {},
) {
  const mounted: Mounted = await mountLive({ surface: "dock", ...options });
  const { app, clock, live } = mounted;
  const root = document.createElement("div");
  root.dataset.motion = options.motion ?? "reduce";
  root.style.setProperty("--desk-motion-base", `${options.motionMs ?? 200}ms`);
  document.body.append(root);
  const frames = frameQueue();
  const ran: Ran[] = [];
  const run = async (name: string, args?: Record<string, unknown>) => {
    ran.push({ name, args });
    return undefined;
  };
  const motion = createMotion({ clock, root, frame: frames.frame });
  const rows: number[] = [];
  const dock = createDock({
    live,
    messages: await words(),
    total: () => TOTAL,
    ...dockActions(app, { run, refresh: () => app.reloadServers() }),
    motion,
    rows: (n) => rows.push(n),
  });
  root.append(dock.el);
  const row = (key: string) =>
    dock.el.querySelector<HTMLElement>(`.lm-dock-row[data-model="${key}"]`);
  const rowKeys = () =>
    [...dock.el.querySelectorAll<HTMLElement>(".lm-dock-row")].map((r) => r.dataset.model);
  return {
    ...mounted,
    dock,
    frames,
    ran,
    rows,
    row,
    rowKeys,
    async close() {
      dock.close();
      root.remove();
      await mounted.close();
    },
  };
}

export type MountedDock = Awaited<ReturnType<typeof mountDock>>;

/** The key the made-up Ollama's loaded model has, and the made-up llama.cpp server's. */
export const OLLAMA_KEY = "127.0.0.1:11434|qwen3:8b";
