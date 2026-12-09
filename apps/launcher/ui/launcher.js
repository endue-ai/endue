// The launcher's behaviour: the list from app.list, the Recent row from its own store, what is
// typed, the selection, and opening an app with desk.apps.open. view.js holds the DOM,
// main.js the SDK.
import { matching, moved, opened, recent, tiles } from "./model.js";

const KEY = "recent";

/**
 * @typedef {import("./model.js").Tile} Tile
 * @typedef {{
 *   call: import("@endue-ai/app-sdk").AppBridge["call"],
 *   run(command: string, args: Record<string, unknown>): Promise<unknown>,
 *   show(): void,
 *   hide(): void,
 *   language?(): string,
 *   t: import("./words.js").Say,
 * }} Desk
 * @typedef {{
 *   draw(state: { recent: Tile[], all: Tile[], selected: string | undefined, typed: string }): void,
 *   status(text: string): void,
 *   failed(text: string | null, retry?: () => void): void,
 *   focus(): void,
 *   columns(): number,
 * }} View
 */

/**
 * @param {Desk} desk
 * @param {View} view
 */
export function createLauncher(desk, view) {
  const { t } = desk;
  /** An error's reason in words, without a trailing full stop. */
  const reasonOf = (/** @type {unknown} */ error) =>
    (error instanceof Error ? error.message : String(error ?? t("reason.none"))).replace(
      /\.$/u,
      "",
    );
  /** @type {Tile[]} */
  let all = [];
  /** @type {unknown} */
  let kept = [];
  let typed = "";
  /** @type {string | undefined} */
  let selected;
  let shown = false;
  /** What the person was told and why the list is missing, worded again on a change of language. */
  /** @type {(() => string) | undefined} */
  let note;
  /** @type {(() => string) | undefined} */
  let failure;
  const retry = () => {
    void open();
  };

  /** The tiles in the order the arrows walk them: the Recent row, then the rest. */
  const walk = () => {
    const found = matching(all, typed);
    const first = typed.trim() === "" ? recent(all, kept) : [];
    return { first, found, order: [...first, ...found] };
  };

  function draw() {
    const { first, found, order } = walk();
    if (!order.some((t) => t.id === selected)) selected = order[0]?.id;
    view.draw({ recent: first, all: found, selected, typed });
  }

  async function open() {
    typed = "";
    selected = undefined;
    /** @type {unknown} */
    let error;
    const [listed, stored] = await Promise.all([
      desk.call("app.list", { scope: { permission: "app:manage" } }).catch((reason) => {
        error = reason;
        return undefined;
      }),
      desk.call("store.get", { key: KEY }).catch(() => undefined),
    ]);
    all = tiles(listed?.apps ?? [], undefined, desk.language?.() ?? "en");
    kept = stored?.value;
    note = undefined;
    view.status("");
    // A list that could not be read says why and can be asked for again (SH-05).
    failure = listed ? undefined : () => t("failed.list", { reason: reasonOf(error) });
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
      if (!tile) return;
      if (!tile.available) {
        const words = () =>
          t("status.cannot", { name: tile.name, reason: tile.reason ?? t("reason.failed") });
        note = words;
        view.status(words());
        return;
      }
      close();
      kept = opened(kept, tile.id);
      void desk.call("store.set", { key: KEY, value: kept }).catch(() => {});
      // The grid is gone by now: a failure is said on the desk, with what failed (SH-05).
      await desk.run("desk.apps.open", { app: tile.id }).catch((error) =>
        desk
          .call("ui.notify", {
            title: t("notify.title", { name: tile.name }),
            body: t("notify.body", { reason: reasonOf(error) }),
            level: "error",
            scope: { permission: "ui:notify" },
          })
          .catch(() => {}),
      );
    },
    /** Whether the grid shows. */
    shown: () => shown,
  };
}
