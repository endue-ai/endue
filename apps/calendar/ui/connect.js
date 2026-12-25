// The way in to the Calendar while nothing is open (ADR 1009), as Mail has one (ADR 0818). The
// page said "No calendar open. Open an .ics file, or run Open my calendar" and had nothing to
// press: a person had to know a command's name to go on. In its place are the ways to begin, each
// a card with one button: the Mac's own Calendar first, which one press connects (the desk's
// built-in `desk.calendar`, and macOS asks once), a calendar file to pick, and a new calendar of
// one's own. Nothing here reads an event: the cards only connect, pick and make. No DOM.
import { caught } from "@endue-ai/ui";

/** The desk's built-in connector over the Mac's Calendar, whose events the layer shows. */
export const MAC_CALENDAR = "desk.calendar";
/** The scope of every connector call the card makes. */
export const CONNECTORS = /** @type {const} */ ({ permission: "connector:manage" });

/**
 * @typedef {"connect" | "connected" | "absent"} Mac whether the Mac's Calendar can be connected,
 *   already is (and brought nothing), or is not on this computer
 * @typedef {{ mac: Mac, busy: boolean, failure: import("@endue-ai/ui").ErrorPanel | null }} ConnectModel
 * @typedef {{ id: string, instances?: unknown[] }} Listed
 * @typedef {(key: string, values?: Record<string, string | number>) => string} Say
 */

/** How the Mac's Calendar stands among the connectors the desk lists. @returns {Mac} */
export function macOf(/** @type {unknown} */ listed) {
  const all = /** @type {Listed[]} */ (Array.isArray(listed) ? listed : []);
  const mac = all.find((c) => c && c.id === MAC_CALENDAR);
  if (!mac) return "absent";
  return Array.isArray(mac.instances) && mac.instances.length > 0 ? "connected" : "connect";
}

/**
 * What a failed connect shows, in the person's words: macOS waits on the person to allow it.
 * @param {unknown} error @param {Say} t @returns {import("@endue-ai/ui").ErrorPanel}
 */
export function refusalOf(error, t) {
  const code = /** @type {{ code?: string } | null | undefined} */ (error)?.code;
  if (code === "permission_denied")
    return { text: t("connect.denied"), error, tone: "attention", icon: "lock" };
  return caught(error, t("connect.failed"));
}

/**
 * The card's flow: how the Mac's Calendar stands, connecting it, and saying why that failed.
 * @param {{
 *   bridge: { call(method: string, params: unknown): Promise<any> },
 *   commands: { run(id: string, args?: unknown): Promise<unknown> },
 *   t: Say,
 *   draw(model: ConnectModel): void,
 *   connected?(): unknown,
 *   make(): unknown,
 * }} deps `draw` shows the card again; `connected` hears that the Mac's Calendar was connected;
 *   `make` opens the calendar file the settings name, made when there is none
 */
export function createConnect({ bridge, commands, t, draw, connected, make }) {
  /** @type {Mac} */
  let mac = "absent";
  let busy = false;
  // Whether the page with nothing open shows: the ways are read anew each time it comes to.
  let showing = false;
  /** The error of the last connect, worded each time the card is drawn. @type {unknown} */
  let failed = null;
  /** @returns {ConnectModel} */
  const model = () => ({ mac, busy, failure: failed === null ? null : refusalOf(failed, t) });
  const again = () => draw(model());
  const read = async () => {
    const listed = await bridge
      .call("connector.list", { scope: CONNECTORS })
      .catch(() => ({ connectors: [] }));
    mac = macOf(listed?.connectors);
  };

  return {
    model,
    /** The page shows with nothing open, or shows something again. */
    async shown(/** @type {boolean} */ empty) {
      if (empty === showing) return;
      showing = empty;
      if (!empty) {
        failed = null;
        return;
      }
      await read();
      if (showing) again();
    },
    /** The language changed: the card says itself again. */
    speak: () => {
      if (showing) again();
    },
    /** Connect the Mac's Calendar; a second press while it connects does nothing. */
    async connect() {
      if (busy || mac !== "connect") return;
      busy = true;
      failed = null;
      again();
      try {
        await bridge.call("connector.connect", { connector: MAC_CALENDAR, scope: CONNECTORS });
        mac = "connected";
        await connected?.();
      } catch (error) {
        failed = error;
      } finally {
        busy = false;
        again();
      }
    },
    /** Pick a calendar file: the desk's own picker, and the file opens here. */
    pick: () => commands.run("desk.files.open").catch(() => {}),
    /** A calendar of one's own. */
    make: () => make(),
  };
}
