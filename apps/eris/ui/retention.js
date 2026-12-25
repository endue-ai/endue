// How long conversations are kept: the Eris app's setting `endue.eris.conversations.keep-days`
// (0, the default, keeps them until deleted), which Settings › Apps shows. A value the person sets
// there stays in the runtime and reaches the app's settings.get, never the core (ADR 0127), so the
// app applies it: before it lists, it deletes through the core what is older (ADR 0575).
import { t } from "./say.js";

export const KEEP_DAYS = "conversations.keep-days";
const ROW = `endue.eris.${KEEP_DAYS}`;

/**
 * @typedef {{ get(key: string): Promise<unknown>, onChange?(listener: (s: { key: string, value: unknown }) => void): () => void }} Settings
 * @param {{ doc: Document, settings: Settings, commands: { run(id: string, args?: unknown): Promise<unknown> }, store: ReturnType<typeof import("./store.js").conversationsOf>, now: () => number }} deps
 */
export function mountRetention({ doc, settings, commands, store, now }) {
  const text = /** @type {HTMLElement} */ (doc.getElementById("kept-text"));
  const change = /** @type {HTMLButtonElement} */ (doc.getElementById("keep-change"));
  let days = 0;
  const say = () => {
    text.textContent =
      days > 0
        ? days === 1
          ? t("conversations.keptOneDay")
          : t("conversations.keptDays", { days })
        : t("conversations.keptForever");
  };
  const read = (/** @type {unknown} */ value) => {
    days = typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
    say();
  };
  change.addEventListener("click", () => {
    void commands.run("desk.settings.open", { section: "apps", row: ROW }).catch(() => {});
  });
  settings.onChange?.((setting) => {
    if (setting.key === KEEP_DAYS) read(setting.value);
  });
  say();
  return {
    /** The desk's language changed. */
    words: say,
    /** Read the setting, say it, and delete what is older; the ids deleted. */
    async prune() {
      read(await settings.get(KEEP_DAYS).catch(() => undefined));
      return store.prune(days, now()).catch(() => []);
    },
  };
}
