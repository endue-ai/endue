// The launcher's behaviour: the list from app.list, the Recent row from its own store, what is
// typed, the selection, opening an app with desk.apps.open, and showing an official app to get in
// Settings › Market (ADR 0866). view.js holds the DOM, main.js the SDK.
import { failureNotice } from "@endue-ai/ui";
import { getPart, officialOf, searched, toGet } from "./get.js";
import { moved, opened, parts, recent, tiles, unlisted } from "./model.js";

const KEY = "recent";

/**
 * @typedef {import("./model.js").Tile} Tile
 * @typedef {{
 *   call: import("@endue-ai/app-sdk").AppBridge["call"],
 *   run(command: string, args: Record<string, unknown>): Promise<unknown>,
 *   show(): void,
 *   hide(): void,
 *   language?(): string,
 *   names?(): Promise<unknown>,
 *   official?(): Promise<unknown>,
 *   t: import("./words.js").Say,
 * }} Desk
 * @typedef {import("./get.js").GetTile} GetTile
 * @typedef {{ kind: import("./model.js").Kind | "get" | "found", tiles: Array<Tile | GetTile> }} Shown
 * @typedef {{
 *   draw(state: { recent: Tile[], parts: Shown[], selected: string | undefined,
 *     typed: string, more: boolean }): void,
 *   status(said: import("@endue-ai/ui").Status): void,
 *   failed(failure: { title: string, error: unknown } | null, retry: () => void): void,
 *   focus(): void,
 *   columns(): number,
 *   beside?(from: string | undefined, step: "up" | "down"): string | undefined,
 * }} View
 */

/**
 * desk.apps.names's answer as names by app id; anything else is none.
 * @param {unknown} said
 * @returns {Record<string, string>}
 */
export function namesOf(said) {
  const apps = /** @type {{ apps?: unknown } | undefined} */ (said)?.apps;
  if (!Array.isArray(apps)) return {};
  return Object.fromEntries(
    apps
      .filter((a) => typeof a?.id === "string" && typeof a?.name === "string")
      .map((a) => [a.id, a.name]),
  );
}

/**
 * @param {Desk} desk
 * @param {View} view
 */
export function createLauncher(desk, view) {
  const { t } = desk;
  /** @type {Tile[]} */
  let all = [];
  /**
   * The official apps to get, from the build's catalog; none on a desk that does not say them.
   * @type {import("./get.js").Offer | undefined}
   */
  let offer;
  const language = () => desk.language?.() ?? "en";
  /** @type {unknown} */
  let kept = [];
  let typed = "";
  /** @type {string | undefined} */
  let selected;
  let shown = false;
  /** What the person was told and why the list is missing, worded again on a change of language. */
  /** @type {(() => import("@endue-ai/ui").ErrorPanel) | undefined} */
  let note;
  /** @type {(() => { title: string, error: unknown }) | undefined} */
  let failure;
  const retry = () => {
    void open();
  };

  /**
   * The tiles in the order the arrows walk them: the Recent row, then the grid's parts, then "Get
   * more apps"; what was typed finds every app, the ones without a tile and the official ones to
   * get too, in one list instead (ADR 0829, ADR 0866).
   */
  const walk = () => {
    const searching = typed.trim() !== "";
    const first = searching ? [] : recent(all, kept);
    /** @type {Shown[]} */
    const shown = searching
      ? [{ kind: "found", tiles: searched(all, offer, typed, language()) }]
      : [...parts(all), { kind: "get", tiles: getPart(offer, all, t("get.browse"), language()) }];
    return { first, shown, order: [...first, ...shown.flatMap((part) => part.tiles)] };
  };

  /** Something did not open: said on the desk, with what failed (SH-05). */
  const notify = (/** @type {string} */ title, /** @type {unknown} */ error) =>
    desk
      .call("ui.notify", {
        title,
        body: failureNotice(error),
        level: "error",
        scope: { permission: "ui:notify" },
      })
      .catch(() => {});

  /**
   * A tile of "Get more apps" pressed: Settings › Market at the app's detail or the group's row,
   * or the market itself. Nothing installs from here, and nothing is kept in Recent.
   * @param {GetTile} tile
   */
  async function get(tile) {
    close();
    const [command, args] =
      tile.get === "app"
        ? ["desk.market.get", { app: tile.id }]
        : tile.get === "group"
          ? ["desk.market.get", { group: tile.group }]
          : ["desk.market.open", {}];
    await desk.run(command, args).catch((error) => notify(t("notify.get"), error));
  }

  function draw() {
    const { first, shown, order } = walk();
    if (!order.some((t) => t.id === selected)) selected = order[0]?.id;
    // Some apps have no tile: the page says a name finds them, while nothing is typed.
    const more = typed.trim() === "" && unlisted(all) > 0;
    view.draw({ recent: first, parts: shown, selected, typed, more });
  }

  async function open() {
    typed = "";
    selected = undefined;
    /** @type {unknown} */
    let error;
    const [listed, stored, said, official] = await Promise.all([
      desk.call("app.list", { scope: { permission: "app:manage" } }).catch((reason) => {
        error = reason;
        return undefined;
      }),
      desk.call("store.get", { key: KEY }).catch(() => undefined),
      // The names the apps' windows carry in the desk's language; without them, as written.
      desk.names?.().catch(() => undefined),
      // The official apps to get; a desk without the command has none, and says nothing of it.
      desk.official?.().catch(() => undefined),
    ]);
    all = tiles(listed?.apps ?? [], undefined, language(), namesOf(said));
    offer = officialOf(official);
    kept = stored?.value;
    note = undefined;
    view.status("");
    // A list that could not be read says why and can be asked for again (SH-05).
    failure = listed ? undefined : () => ({ title: t("failed.list"), error });
    view.failed(failure?.() ?? null, retry);
    draw();
    shown = true;
    desk.show();
    view.focus();
  }

  function close() {
    shown = false;
    desk.hide();
  }

  return {
    /** The desk's language changed: say what is on the page again. */
    speak() {
      view.status(note?.() ?? "");
      view.failed(failure?.() ?? null, retry);
      draw();
    },
    /** Show the grid, or put it away when it shows. */
    toggle: () => (shown ? close() : open()),
    close,
    /** What the person typed into the field. */
    type(/** @type {string} */ text) {
      typed = text;
      selected = undefined;
      draw();
    },
    /** An arrow key. */
    move(/** @type {"left" | "right" | "up" | "down"} */ step) {
      const { order } = walk();
      // Up and down go by what the person sees, across the parts' titles, when it is laid out.
      const seen = step === "up" || step === "down" ? view.beside?.(selected, step) : undefined;
      if (seen !== undefined) {
        selected = seen;
        draw();
        return;
      }
      const at = Math.max(
        0,
        order.findIndex((t) => t.id === selected),
      );
      selected = order[moved(order.length, at, step, view.columns())]?.id;
      draw();
    },
    /** Open app `id`, the selected one when none is named, and put the grid away. */
    async launch(id = selected) {
      const tile = all.find((t) => t.id === id);
      if (!tile) {
        const lang = language();
        const offered = [...getPart(offer, all, "", lang), ...toGet(offer, all, lang)];
        const found = offered.find((t) => t.id === id);
        if (found) await get(found);
        return;
      }
      if (!tile.available) {
        note = () => ({
          title: t("status.cannot", { name: tile.name }),
          ...(tile.reason && {
            error: tile.reason,
            cause: t("status.cause"),
            fix: t("status.fix"),
          }),
        });
        view.status(note());
        return;
      }
      close();
      kept = opened(kept, tile.id);
      void desk.call("store.set", { key: KEY, value: kept }).catch(() => {});
      // The grid is gone by now: a failure is said on the desk, with what failed (SH-05).
      await desk
        .run("desk.apps.open", { app: tile.id })
        .catch((error) => notify(t("notify.title", { name: tile.name }), error));
    },
    /** Whether the grid shows. */
    shown: () => shown,
  };
}
