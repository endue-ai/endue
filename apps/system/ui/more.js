// endue.system's radios, brightness, do-not-disturb, awake hold and settings panes (ADR 0471). A
// radio change names the agent's invocation, so the core gives it the agent's tier: it waits for the
// person once per turn unless their line named the radio. A change the system has no supported way
// to make answers { unsupported: true, pane }: the agent offers the person that pane, and nothing
// opens on its own; Bluetooth and do-not-disturb go through the person's shortcut for them where
// they linked one (`standin.js`). Joining a network and pairing a device stay the person's.
import { agentName, fromAgent } from "./system.js";

const READ = { permission: "system:read" };
/** @param {string[]} groups */
const control = (groups) => ({ permission: "system:control", groups });

/** Each pane's group (ADR 0471, ADR 0660). */
export const PANE_GROUP = /** @type {const} */ ({
  wifi: "radios",
  bluetooth: "radios",
  displays: "display",
  focus: "focus",
  sound: "sound",
  keyboard: "appearance",
  battery: "power",
});

/**
 * @typedef {import("./system.js").Bridge} Bridge
 * @typedef {import("./system.js").From} From
 * @typedef {import("./system.js").T} T
 * @typedef {keyof typeof PANE_GROUP} Pane
 */

/** @param {unknown} value */
const object = (value) =>
  value && typeof value === "object" ? /** @type {Record<string, any>} */ (value) : {};

/**
 * @param {Bridge} bridge
 * @param {T} t
 * @param {(state: any) => void} shown  hears every state read or set
 * @param {ReturnType<typeof import("./standin.js").createStandIns>} standIn
 */
export function createMore(bridge, t, shown, standIn) {
  /** Say on a notice what an agent changed. @param {string} what @param {From | undefined} from */
  async function tell(what, from) {
    if (!fromAgent(from)) return;
    await bridge
      .call("ui.notify", {
        title: t(what, { agent: agentName(from) }),
        level: "success",
        scope: { permission: "ui:notify" },
      })
      .catch(() => {});
  }

  /**
   * Set one field; unsupported answers the pane to offer.
   * @param {Record<string, unknown>} fields
   * @param {string} group
   * @param {Pane} pane
   * @param {string} what  the notice's message id
   * @param {From | undefined} from
   * @param {boolean} radio  whether the agent's invocation goes with it
   */
  async function set(fields, group, pane, what, from, radio) {
    const invocation = radio && from?.invocationId ? { invocationId: from.invocationId } : {};
    try {
      const after = await bridge.call("system.set", {
        ...fields,
        ...invocation,
        scope: control([group]),
      });
      shown(after);
      await tell(what, from);
      return { after };
    } catch (error) {
      if (object(error).code === "unsupported") return { unsupported: true, pane };
      throw error;
    }
  }

  /** Wi-Fi and Bluetooth, read now. */
  async function radios() {
    const now = await bridge.call("system.state", { scope: READ, radios: true });
    shown(now);
    return { wifi: now.wifi ?? null, bluetooth: now.bluetooth ?? null };
  }

  /** @param {From | undefined} from */
  const invocation = (from) => (from?.invocationId ? { invocationId: from.invocationId } : {});

  return {
    radios,

    /** @param {unknown} args @param {From} [from] */
    wifi(args, from) {
      const on = object(args).on === true;
      return set(
        { wifi: on },
        "radios",
        "wifi",
        on ? "notice.wifiOn" : "notice.wifiOff",
        from,
        true,
      );
    },

    /** @param {unknown} args @param {From} [from] */
    async bluetooth(args, from) {
      const on = object(args).on === true;
      const what = on ? "notice.bluetoothOn" : "notice.bluetoothOff";
      const done = await set({ bluetooth: on }, "radios", "bluetooth", what, from, true);
      if (!("unsupported" in done)) return done;
      const other = await standIn("bluetooth", on, from);
      // What the shortcut came to can be read, unlike the rest.
      return "ran" in other ? { ...other, bluetooth: (await radios()).bluetooth } : other;
    },

    /** @param {unknown} args @param {From} [from] */
    brightness(args, from) {
      const level = Math.max(0, Math.min(100, Math.round(Number(object(args).level ?? 0))));
      return set({ brightness: level }, "display", "displays", "notice.brightness", from, false);
    },

    /** @param {unknown} args @param {From} [from] */
    async focus(args, from) {
      const on = object(args).on === true;
      const what = on ? "notice.focusOn" : "notice.focusOff";
      const done = await set({ focus: on }, "focus", "focus", what, from, false);
      return "unsupported" in done ? standIn("focus", on, from) : done;
    },

    /** @param {unknown} args @param {From} [from] */
    async keepAwake(args, from) {
      const { reason, run, minutes } = object(args);
      if (typeof reason !== "string" || !reason.trim()) throw new Error("Say why, in reason.");
      return bridge.call("system.act", {
        act: "keep-awake",
        reason,
        ...(typeof run === "string" ? { run } : {}),
        ...(typeof minutes === "number" ? { minutes } : {}),
        ...invocation(from),
        scope: control(["power"]),
      });
    },

    /** @param {unknown} _args @param {From} [from] */
    async allowSleep(_args, from) {
      return bridge.call("system.act", {
        act: "allow-sleep",
        ...invocation(from),
        scope: control(["power"]),
      });
    },

    /** @param {unknown} args @param {From} [from] */
    async openSettings(args, from) {
      const pane = /** @type {Pane} */ (object(args).pane);
      if (!(pane in PANE_GROUP))
        throw new Error(`pane is one of ${Object.keys(PANE_GROUP).join(", ")}.`);
      return bridge.call("system.act", {
        act: "open-settings",
        pane,
        ...invocation(from),
        scope: control([PANE_GROUP[pane]]),
      });
    },
  };
}
