// endue.system put together (ADR 0470): its commands, each answered by createSystem, and the page,
// whose controls run the same functions as the person. The view is handed in, so the tests mount the
// app on the SDK's test host without a DOM.
import { createDevices, MEDIA, NO_WAY } from "./devices.js";
import { createMore } from "./more.js";
import { ACTS, CHANGES, createSystem, explain, PREFIX, worded } from "./system.js";

/**
 * @typedef {import("./system.js").State} State
 * @typedef {import("./system.js").From} From
 * @typedef {{ show(state: State): void, status(text: string): void }} View
 * @typedef {{ bridge: import("./system.js").Bridge,
 *   messages: { t: import("./system.js").T },
 *   commands: { on(name: string, handler: (args: unknown, from?: From) => unknown): () => void } }} Context
 */

/** The titles the registry shows before the catalogs load. */
const TITLES = /** @type {Record<string, string>} */ ({
  state: "System: Read the computer's state",
  volume: "System: Set the volume",
  mute: "System: Mute or unmute",
  appearance: "System: Set light or dark mode",
  restore: "System: Put the sound or appearance back",
  "sleep-display": "System: Turn the displays off",
  lock: "System: Lock the screen",
  sleep: "System: Put the computer to sleep",
  screenshot: "System: Take a screenshot",
  restart: "System: Restart the computer",
  "shut-down": "System: Shut the computer down",
  "log-out": "System: Log out",
  radios: "System: Read Wi-Fi and Bluetooth",
  wifi: "System: Turn Wi-Fi on or off",
  bluetooth: "System: Turn Bluetooth on or off",
  brightness: "System: Set the brightness",
  focus: "System: Turn do-not-disturb on or off",
  "keep-awake": "System: Keep the computer awake",
  "allow-sleep": "System: Let the computer sleep again",
  "open-settings": "System: Open a settings pane",
  output: "System: Play sound on another output",
  "input-source": "System: Type in another input source",
  "play-pause": "System: Play or pause what is playing",
  next: "System: Skip to the next track",
  previous: "System: Go back to the previous track",
  "keyboard-backlight": "System: Set the keyboard's backlight",
  "night-shift": "System: Turn Night Shift on or off",
  "true-tone": "System: Turn True Tone on or off",
  "low-power": "System: Turn Low Power Mode on or off",
});

/**
 * @param {Context} ctx
 * @param {View} view
 */
export function createApp(ctx, view) {
  const { bridge, commands } = ctx;
  const system = createSystem(bridge, ctx.messages.t, view.show);
  const more = createMore(bridge, ctx.messages.t, view.show);
  const devices = createDevices(bridge, ctx.messages.t);
  /** @type {Record<string, (args: unknown, from?: From) => Promise<unknown>>} */
  const handlers = {
    state: () => system.state(),
    volume: system.volume,
    mute: system.mute,
    appearance: system.appearance,
    restore: system.restore,
    radios: () => more.radios(),
    wifi: more.wifi,
    bluetooth: more.bluetooth,
    brightness: more.brightness,
    focus: more.focus,
    "keep-awake": more.keepAwake,
    "allow-sleep": more.allowSleep,
    "open-settings": more.openSettings,
    output: (args, from) => system.pick("output", args, from),
    "input-source": (args, from) => system.pick("inputSource", args, from),
  };
  for (const act of ACTS) handlers[act] = (args, from) => system.act(act, args, from);
  for (const key of /** @type {Array<keyof typeof MEDIA>} */ (Object.keys(MEDIA)))
    handlers[key] = async (_args, from) => devices.media(key, from);
  for (const name of /** @type {Array<keyof typeof NO_WAY>} */ (Object.keys(NO_WAY)))
    handlers[name] = async () => devices.noWay(name);
  for (const [name, run] of Object.entries(handlers)) {
    const id = `${PREFIX}${name}`;
    void bridge.call("cmd.register", { id, title: TITLES[name] ?? id }).catch(() => {});
    commands.on(id, async (args, from) => {
      try {
        return await run(args, from);
      } catch (error) {
        throw new Error(explain(error));
      }
    });
  }

  /** The page's own controls: the person, by name, with no invocation. */
  const page = {
    /** @param {string} name @param {unknown} [args] */
    async run(name, args = {}) {
      try {
        const done = /** @type {any} */ (await handlers[name]?.(args));
        // What the system has no way for, the person does in its pane.
        if (done?.unsupported) await more.openSettings({ pane: done.pane });
        if (!CHANGES.includes(name)) view.status("");
      } catch (error) {
        view.status(worded(error, ctx.messages.t));
      }
    },
  };
  const ready = more.radios().catch((/** @type {any} */ error) => {
    view.status(
      error?.code === "unsupported"
        ? ctx.messages.t("error.unread")
        : worded(error, ctx.messages.t),
    );
  });
  return { system, page, ready };
}
