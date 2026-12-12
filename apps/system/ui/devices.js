// endue.system's media keys and what the system offers no supported way for (ADR 0660). A media key
// acts on whatever app is playing now, never waits for the person, and, pressed by an agent, is
// told on a notice whose Undo presses the key that takes it back. The keyboard's backlight, Night
// Shift, True Tone and Low Power Mode have no supported way on any system the desk runs on: their
// commands answer { unsupported: true, pane } and the agent offers the person that pane.
import { agentName, fromAgent, PREFIX } from "./system.js";

/** @param {string[]} groups */
const control = (groups) => ({ permission: "system:control", groups });

/** The media keys, each with the key that takes it back. */
export const MEDIA = /** @type {const} */ ({
  "play-pause": "play-pause",
  next: "previous",
  previous: "next",
});

/** What a notice says of each key. */
const SAID = { "play-pause": "notice.playPause", next: "notice.next", previous: "notice.previous" };

/** The controls with no supported way, each with its pane. */
export const NO_WAY = /** @type {const} */ ({
  "keyboard-backlight": "keyboard",
  "night-shift": "displays",
  "true-tone": "displays",
  "low-power": "battery",
});

/**
 * @typedef {import("./system.js").Bridge} Bridge
 * @typedef {import("./system.js").From} From
 * @typedef {import("./system.js").T} T
 */

/**
 * @param {Bridge} bridge
 * @param {T} t
 */
export function createDevices(bridge, t) {
  return {
    /**
     * Press a media key; where the system has no way, the sound pane to offer.
     * @param {keyof typeof MEDIA} key
     * @param {From} [from]
     */
    async media(key, from) {
      try {
        await bridge.call("system.act", { act: key, scope: control(["sound"]) });
      } catch (error) {
        if (/** @type {any} */ (error)?.code === "unsupported")
          return { unsupported: true, pane: "sound" };
        throw error;
      }
      if (fromAgent(from)) {
        await bridge
          .call("ui.notify", {
            title: t(SAID[key], { agent: agentName(from) }),
            level: "success",
            action: { label: t("undo"), command: `${PREFIX}${MEDIA[key]}`, args: {} },
            scope: { permission: "ui:notify" },
          })
          .catch(() => {});
      }
      return { done: true };
    },

    /** @param {keyof typeof NO_WAY} name */
    noWay(name) {
      return { unsupported: true, pane: NO_WAY[name] };
    },
  };
}
