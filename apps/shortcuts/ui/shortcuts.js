// endue.shortcuts (ADR 0640): the person's choice of their macOS Shortcuts for Eris. The core lists
// the shortcuts (desk.shortcuts.list) and registers one command for each chosen one; this page keeps
// the choice in the app's own setting `chosen`, which only the app can write, so no agent changes
// what it may run. Each chosen shortcut has a tier (ask: an agent's call waits for the person's yes;
// now: it runs at once) and the person's words for it, which run it from voice and the talk line. One
// may stand in for a setting macOS gives apps no way to change (ADR 0900): the System app runs it when
// that setting is asked for.

export const LIST = "desk.shortcuts.list";
export const CHOSEN = "chosen";
export const TIERS = /** @type {const} */ (["ask", "now"]);
/** The settings one may stand in for: the System app's commands, after `endue.system.`. */
export const CONTROLS = /** @type {const} */ ([
  "night-shift",
  "true-tone",
  "keyboard-backlight",
  "low-power",
  "bluetooth",
  "focus",
]);
/** What it does to that setting: turns it on, turns it off, or what its input says. */
export const DOES = /** @type {const} */ (["on", "off", "input"]);
/** The most words one shortcut keeps, and the longest. */
const MAX_PHRASES = 16;
const MAX_PHRASE = 80;

/**
 * @typedef {{ id: string, name: string }} Listed
 * @typedef {{ control?: string, does?: string }} StandsIn
 * @typedef {{ id: string, name: string, tier: "ask" | "now", phrases: string[] } & StandsIn} Chosen
 * @typedef {Listed & { on: boolean, tier: "ask" | "now", phrases: string[] } & StandsIn} Row
 * @typedef {(id: string, params?: Record<string, string | number>) => string} T
 * @typedef {{ run(name: string, args?: Record<string, unknown>): Promise<any> }} Commands
 * @typedef {{ get(key: string): Promise<unknown>, set(key: string, value: unknown): Promise<void> }} Settings
 * @typedef {{ rows(rows: Row[]): void, unsupported(): void, loading(on: boolean): void,
 *   status(text: string): void, failed(title: string, error: unknown, retry?: () => void): void }} View
 */

/** The command that runs the shortcut with identifier `id`, as the core names it. */
export const commandOf = (/** @type {string} */ id) =>
  `desk.shortcuts.run-${id.slice(0, 8).toLowerCase()}`;

/** The person's words in `text`: split at commas and new lines, trimmed, each once. */
export function phrasesIn(/** @type {string} */ text) {
  const words = text
    .split(/[,\n]/)
    .map((word) => word.trim())
    .filter((word) => word && word.length <= MAX_PHRASE);
  return [...new Set(words)].slice(0, MAX_PHRASES);
}

/** The setting `control` and what the shortcut does to it, when both are known here. */
function standsIn(/** @type {unknown} */ control, /** @type {unknown} */ does) {
  const known =
    CONTROLS.includes(/** @type {any} */ (control)) && DOES.includes(/** @type {any} */ (does));
  return known ? { control: String(control), does: String(does) } : {};
}

/** The setting's value as entries the page keeps: what does not fit is left out. */
function chosenFrom(/** @type {unknown} */ value) {
  if (!Array.isArray(value)) return /** @type {Chosen[]} */ ([]);
  return value
    .filter((entry) => entry && typeof entry.id === "string")
    .map((entry) => ({
      id: entry.id,
      name: typeof entry.name === "string" ? entry.name : entry.id,
      tier: entry.tier === "now" ? "now" : "ask",
      phrases: Array.isArray(entry.phrases)
        ? entry.phrases.filter((/** @type {unknown} */ p) => typeof p === "string")
        : [],
      ...standsIn(entry.control, entry.does),
    }));
}

/** Whether the desk runs on macOS, the one system with Shortcuts. */
export const onMac = (platform = globalThis.navigator?.platform ?? "") => /^Mac/.test(platform);

/**
 * @param {{ commands: Commands, settings: Settings, messages: { t: T } }} ctx
 * @param {View} view
 * @param {{ mac?: boolean }} [options]
 */
export function createShortcuts(ctx, view, options = {}) {
  const { commands, settings } = ctx;
  const t = ctx.messages.t;
  /** @type {Listed[]} */
  let listed = [];
  /** @type {Chosen[]} */
  let chosen = [];
  const rows = () =>
    listed.map((shortcut) => {
      const mine = chosen.find((c) => c.id === shortcut.id);
      return {
        ...shortcut,
        on: !!mine,
        tier: mine?.tier ?? "ask",
        phrases: mine?.phrases ?? [],
        ...standsIn(mine?.control, mine?.does),
      };
    });

  async function load() {
    if (!(options.mac ?? onMac())) {
      view.unsupported();
      return;
    }
    view.loading(true);
    try {
      const [answer, value] = await Promise.all([commands.run(LIST), settings.get(CHOSEN)]);
      listed = (answer?.shortcuts ?? []).map((/** @type {Listed} */ s) => ({
        id: s.id,
        name: s.name,
      }));
      chosen = chosenFrom(value);
      await renamed();
      view.rows(rows());
      view.status("");
    } catch (error) {
      view.failed(t("error.list"), error, () => void load());
    } finally {
      view.loading(false);
    }
  }

  /** A chosen shortcut renamed in Shortcuts takes its new name, so its command is titled with it. */
  async function renamed() {
    const named = chosen.map((c) => {
      const name = listed.find((s) => s.id === c.id)?.name;
      return name && name !== c.name ? { ...c, name } : c;
    });
    if (named.every((c, i) => c === chosen[i])) return;
    await settings.set(CHOSEN, named);
    chosen = named;
  }

  /** Keep `next` as the choice; the core registers what it holds at once. */
  async function save(/** @type {Chosen[]} */ next) {
    try {
      await settings.set(CHOSEN, next);
      chosen = next;
      view.rows(rows());
      view.status(t("status.saved"));
    } catch (error) {
      view.rows(rows());
      view.failed(t("error.save"), error);
    }
  }

  /** @param {string} id @param {(entry: Chosen) => Chosen} change */
  const changed = (id, change) => save(chosen.map((c) => (c.id === id ? change(c) : c)));

  return {
    load,
    rows,
    /** Let Eris run the shortcut, asking first, or take it off the choice. */
    async choose(/** @type {string} */ id, /** @type {boolean} */ on) {
      const shortcut = listed.find((s) => s.id === id);
      if (!shortcut) return;
      const others = chosen.filter((c) => c.id !== id);
      const added = { id, name: shortcut.name, tier: /** @type {const} */ ("ask"), phrases: [] };
      await save(on ? [...others, added] : others);
    },
    async tier(/** @type {string} */ id, /** @type {string} */ tier) {
      const next = tier === "now" ? "now" : "ask";
      await changed(id, (c) => ({ ...c, tier: next }));
    },
    async phrases(/** @type {string} */ id, /** @type {string} */ text) {
      await changed(id, (c) => ({ ...c, phrases: phrasesIn(text) }));
    },
    /**
     * Have it stand in for `control`, doing `does` to it; for none when `control` is no setting.
     * @param {string} id @param {string} control @param {string} does
     */
    async standsIn(id, control, does) {
      await changed(id, ({ control: _was, does: _did, ...c }) => ({
        ...c,
        ...standsIn(control, does),
      }));
    },
    /** Run it now, as the person: what it printed, or that it ran. */
    async try(/** @type {string} */ id) {
      const name = listed.find((s) => s.id === id)?.name ?? id;
      try {
        const done = await commands.run(commandOf(id));
        const output = typeof done?.output === "string" ? done.output : "";
        view.status(output ? t("status.printed", { name, output }) : t("status.ran", { name }));
      } catch (error) {
        view.failed(t("error.run", { name }), error);
      }
    },
  };
}
