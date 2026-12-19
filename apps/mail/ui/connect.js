// The way in to Mail when no account is connected (#1720, ADR 0818). In place of the three
// columns the page shows the ways to connect, the Mac's own Mail first: one press connects the
// desk's built-in `desk.apple-mail`, which opens Mail behind the windows and asks macOS once. Any
// other installed mail connector is connected in Settings › Connections, where its sign-in lives.
// Beside them, a faint list shows how the mailbox will look, and a line says what Today does with
// it. Nothing here reads mail: the card only connects.
import { CONNECTORS } from "./actions.js";
import { ENDUE_MAIL } from "./key.js";

/** The desk's built-in connector over the Mac's Mail. */
export const MAC_MAIL = "desk.apple-mail";

/**
 * @typedef {{ id: string, title: string, mac: boolean, endue: boolean }} Way
 * @typedef {{ ways: Way[], busy: string | null, said: string }} ConnectModel
 * @typedef {{ id: string, title?: string, resources?: Array<{ kind: string, actions?: string[] }>,
 *   instances?: unknown[] }} Listed
 * @typedef {(key: string, values?: Record<string, string | number>) => string} Say
 */

/** Whether a connector brings mail: it brings messages, and none of its actions is a chat's. */
const bringsMail = (/** @type {Listed} */ c) =>
  (c.resources ?? []).some(
    (r) => r.kind === "message" && !(r.actions ?? []).some((a) => a.includes(".chat.")),
  );

/** The mail connectors still to connect: the Mac's Mail, the endue account's mail, then by name. */
export function waysOf(/** @type {Listed[]} */ listed) {
  const rank = (/** @type {Way} */ w) => (w.mac ? 0 : w.endue ? 1 : 2);
  return listed
    .filter((c) => bringsMail(c) && (c.instances ?? []).length === 0)
    .map((c) => ({
      id: c.id,
      title: c.title ?? c.id,
      mac: c.id === MAC_MAIL,
      endue: c.id === ENDUE_MAIL,
    }))
    .sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
}

/** The sentence a failed connect shows, in the person's words. */
export function refusalOf(/** @type {unknown} */ error, /** @type {Say} */ t) {
  const code = /** @type {{ code?: string }} */ (error)?.code;
  if (code === "permission_denied") return t("connect.denied");
  if (code === "timeout") return t("connect.notOpened");
  const why = error instanceof Error ? error.message : String(error);
  return t("connect.failed", { why });
}

/**
 * The card's flow: which ways to show, connecting one, and saying why one failed.
 * @param {{ bridge: { call(method: string, params: unknown): Promise<any> },
 *   commands: { run(id: string, args?: unknown): Promise<unknown> }, t: Say,
 *   view: { connect?(model: ConnectModel | null): void }, connected(): Promise<unknown> }} deps
 */
export function createConnect({ bridge, commands, t, view, connected }) {
  /** @type {Way[]} */
  let ways = [];
  let wanted = false;
  // Whether a load of the mailbox began: before one ends, an empty list says nothing yet.
  let loaded = false;
  /** @type {string | null} */
  let busy = null;
  let said = "";
  const draw = () => view.connect?.(wanted ? { ways, busy, said } : null);

  return {
    /**
     * Show the card while no account is connected and the Inbox, loaded, holds no message; any
     * other mailbox says it is empty as it did. The ways are read anew each time it shows.
     * @param {{ accounts: string[], messages: unknown[], loading: boolean, mailboxId: string }} s
     */
    async update(s) {
      loaded ||= s.loading;
      const want =
        loaded &&
        !s.loading &&
        s.mailboxId === "inbox" &&
        s.accounts.length === 0 &&
        s.messages.length === 0;
      if (want === wanted && !want) return;
      wanted = want;
      if (want) {
        const listed = await bridge
          .call("connector.list", { scope: CONNECTORS })
          .catch(() => ({ connectors: [] }));
        ways = waysOf(listed.connectors ?? []);
      }
      draw();
    },
    /** Connect `id`: the Mac's Mail here, any other in Settings › Connections. */
    async connect(/** @type {string} */ id) {
      if (busy) return;
      if (id !== MAC_MAIL) {
        await commands.run("desk.settings.open", { section: "connections" }).catch(() => {});
        return;
      }
      busy = id;
      said = "";
      draw();
      try {
        await bridge.call("connector.connect", { connector: id, scope: CONNECTORS });
        await connected();
      } catch (error) {
        said = refusalOf(error, t);
      } finally {
        busy = null;
        draw();
      }
    },
    /** Settings › Connections, for a connector not installed yet. */
    settings: () => commands.run("desk.settings.open", { section: "connections" }).catch(() => {}),
  };
}
