// The palette's providers without a DOM, so vitest can test them: what each provider is asked as the
// person types (contributes.paletteProviders, specs/app/v0), which answers count, how they follow
// the commands, and desk.palette's own provider, the items search.

/** How many results a group shows, and what each provider is asked for. */
export const LIMIT = 5;
/** The shortest query, trimmed, that the providers are asked. */
export const SHORTEST = 2;
const LONGEST = 500;
const COMMAND = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
const KIND = /^[a-z][a-z0-9-]*$/;

/**
 * @typedef {{ command: string, title: string, args?: Record<string, unknown> }} PaletteAction
 * @typedef {{ id: string, title: string, detail?: string, kind?: string, actions: PaletteAction[] }} PaletteResult
 * @typedef {{ query: string, limit: number }} PaletteQuery
 * @typedef {{ command: string, title: string, owner?: string }} Provider
 * @typedef {{ provider: string, title: string, results: PaletteResult[] }} Group
 * @typedef {{ type: "command", entry: unknown } |
 *   { type: "result", provider: string, group: string, result: PaletteResult }} Row
 */

/** What the providers are asked for a typed query, or undefined when it is too short. */
export function queryOf(/** @type {string} */ typed) {
  const query = typed.trim().slice(0, LONGEST);
  return query.length >= SHORTEST ? { query, limit: LIMIT } : undefined;
}

const text = (/** @type {unknown} */ v, min = 1) => typeof v === "string" && v.length >= min;
const object = (/** @type {unknown} */ v) =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** @returns {value is PaletteAction} */
function isAction(/** @type {any} */ value) {
  return (
    object(value) &&
    text(value.command) &&
    COMMAND.test(value.command) &&
    text(value.title) &&
    (value.args === undefined || object(value.args))
  );
}

/** @returns {value is PaletteResult} */
function isResult(/** @type {any} */ value) {
  return (
    object(value) &&
    text(value.id) &&
    text(value.title) &&
    (value.detail === undefined || typeof value.detail === "string") &&
    (value.kind === undefined || (text(value.kind) && KIND.test(value.kind))) &&
    Array.isArray(value.actions) &&
    value.actions.length >= 1 &&
    value.actions.length <= 8 &&
    value.actions.every(isAction)
  );
}

/** The providers whose results may run any command: the desk's own and the palette's. */
const ANY = new Set(["desk", "desk.palette"]);

/** A provider's app: as the desk names it, else its command's id less the last word. */
const ownerOf = (/** @type {Provider} */ provider) =>
  provider.owner ?? provider.command.slice(0, provider.command.lastIndexOf("."));

/**
 * `results` with only the actions their provider's app may offer: its own commands, any for the
 * desk's and the palette's providers (ADR 0432). The palette runs a result under its own grant on
 * the person's Enter, so a result never names another app's command; one left with no action
 * goes.
 * @param {PaletteResult[]} results
 * @param {string | undefined} owner
 * @returns {PaletteResult[]}
 */
export function ownResults(results, owner) {
  if (owner !== undefined && ANY.has(owner)) return results;
  const own = (/** @type {PaletteAction} */ a) => !!owner && a.command.startsWith(`${owner}.`);
  return results.flatMap((result) => {
    const actions = result.actions.filter(own);
    return actions.length > 0 ? [{ ...result, actions }] : [];
  });
}

/**
 * Whether a provider answered PaletteResults: at most 50 results, each with an id, a title and one
 * to eight actions.
 * @returns {value is { results: PaletteResult[] }}
 */
export function isResults(/** @type {any} */ value) {
  return (
    object(value) &&
    Array.isArray(value.results) &&
    value.results.length <= 50 &&
    value.results.every(isResult)
  );
}

const capital = (/** @type {string} */ word) => word.charAt(0).toUpperCase() + word.slice(1);

/**
 * An item as a result: Open in endue (desk.item through desk.views.open), then Open the original
 * when it has a deepLink.
 * @param {import("@endue-ai/bridge").Item} item
 * @param {import("./words.js").Say} t
 * @returns {PaletteResult}
 */
export function itemResult(item, t) {
  const { connector, instance } = item.source;
  /** @type {PaletteAction[]} */
  const actions = [
    {
      command: "desk.views.open",
      title: t("action.open"),
      args: { id: "desk.item", params: { connector, instance, id: item.id } },
    },
  ];
  if (item.deepLink)
    actions.push({
      command: "desk.views.open-original",
      title: t("action.original"),
      args: { url: item.deepLink },
    });
  return {
    id: `${connector}/${instance}/${item.id}`,
    title: item.title || item.id,
    detail: `${capital(item.kind)} · ${connector}`,
    kind: item.kind,
    actions,
  };
}

/**
 * desk.palette.items: a PaletteQuery answered from the index's full-text search.
 * @param {unknown} args
 * @param {(query: { text: string, limit: number }) => Promise<{ items: import("@endue-ai/bridge").Item[] }>} search
 * @param {import("./words.js").Say} t
 */
export async function searchItems(args, search, t) {
  const { query, limit } = /** @type {{ query?: unknown, limit?: unknown }} */ (args ?? {});
  if (typeof query !== "string" || query.trim() === "")
    throw new Error("desk.palette.items needs a query");
  const n = typeof limit === "number" && Number.isInteger(limit) ? limit : LIMIT;
  const page = await search({ text: query.slice(0, LONGEST), limit: Math.min(Math.max(n, 1), 50) });
  return { results: page.items.map((item) => itemResult(item, t)) };
}

/** The action Enter runs on a result (the first), or Mod+Enter (the second, else the first). */
export function actionOf(/** @type {PaletteResult} */ result, /** @type {boolean} */ mod) {
  return (mod && result.actions[1]) || result.actions[0];
}

/**
 * Everything the palette lists, in order: the commands, then each group's results.
 * @param {unknown[]} commands
 * @param {Group[]} groups
 * @returns {Row[]}
 */
export function rows(commands, groups) {
  return [
    ...commands.map((entry) => /** @type {Row} */ ({ type: "command", entry })),
    ...groups.flatMap((group) =>
      group.results.map(
        (result) =>
          /** @type {Row} */ ({
            type: "result",
            provider: group.provider,
            group: group.title,
            result,
          }),
      ),
    ),
  ];
}

/**
 * Asks the providers of one opening at once whenever the trimmed query changes, two characters or
 * more; keeps each answer for the query still typed, and calls `changed` when the groups do. A
 * provider that fails or answers something that is not PaletteResults has no group.
 * @param {(command: string, query: PaletteQuery) => unknown} run
 * @param {() => void} changed
 */
export function createAsker(run, changed) {
  /** @type {Provider[]} */
  let providers = [];
  let asked = "";
  let turn = 0;
  let pending = 0;
  /** @type {Map<string, PaletteResult[]>} */
  let answers = new Map();
  /** Forget what was asked and answered; true when there were groups to forget. */
  const forget = () => {
    turn += 1;
    pending = 0;
    asked = "";
    const had = answers.size > 0;
    answers = new Map();
    return had;
  };

  return {
    /** A new opening: these providers, nothing asked yet. */
    reset(/** @type {Provider[]} */ next = []) {
      providers = [...next];
      forget();
    },
    /** The person typed: ask again if the trimmed query changed. */
    ask(/** @type {string} */ typed) {
      const query = queryOf(typed);
      if ((query?.query ?? "") === asked) return;
      if (forget()) changed();
      if (!query) return;
      asked = query.query;
      const mine = turn;
      pending = providers.length;
      for (const provider of providers) {
        /** @type {Promise<unknown>} */
        let answer;
        try {
          answer = Promise.resolve(run(provider.command, { ...query }));
        } catch (error) {
          answer = Promise.reject(error);
        }
        answer
          .then(
            (value) => {
              if (mine === turn && isResults(value))
                answers.set(
                  provider.command,
                  ownResults(value.results, ownerOf(provider)).slice(0, query.limit),
                );
            },
            () => {},
          )
          .then(() => {
            if (mine !== turn) return;
            pending -= 1;
            changed();
          });
      }
    },
    pending() {
      return pending > 0;
    },
    /** The groups with results, in the providers' order. @returns {Group[]} */
    groups() {
      return providers.flatMap((p) => {
        const results = answers.get(p.command) ?? [];
        return results.length > 0 ? [{ provider: p.command, title: p.title, results }] : [];
      });
    },
  };
}

/**
 * What a row is, whatever arrives around it: a provider's result, a search hit or a command. The
 * selection stays on it while the list changes.
 * @param {any} row
 */
export function rowIdentity(row) {
  if (!row) return null;
  if (row.type === "result") return JSON.stringify(["provider", row.provider, row.result.id]);
  const entry = row.entry;
  return entry.hit
    ? JSON.stringify(["search", entry.source, entry.hit.app ?? entry.hit.kind, entry.id])
    : JSON.stringify(["command", entry.provider ?? "", entry.id]);
}

/**
 * The list's nodes: each row's option, those of one provider or one section of the first list
 * inside a group under its title (a section's is an id of its words).
 * @param {any[]} shown
 * @param {(row: any, index: number) => HTMLElement} option
 * @param {import("./words.js").Say} t
 * @param {(tag: string, attributes?: Record<string, string>, text?: string) => HTMLElement} make
 */
export function grouped(shown, option, t, make) {
  /** @type {HTMLElement[]} */
  const children = [];
  /** The group the last row went into. @type {{ key: string, inner: HTMLElement } | null} */
  let group = null;
  shown.forEach((row, index) => {
    const item = option(row, index);
    const title = row.type === "result" ? row.group : row.entry.section && t(row.entry.section);
    if (!title) {
      group = null;
      children.push(item);
      return;
    }
    const key = row.type === "result" ? row.provider : row.entry.section;
    if (group?.key !== key) {
      const box = make("li", { role: "group", "aria-label": title });
      if (row.type === "result") box.dataset.provider = row.provider;
      const inner = make("ul", { role: "none" });
      box.append(make("span", { class: "desk-finder-group", "aria-hidden": "true" }, title), inner);
      children.push(box);
      group = { key, inner };
    }
    group.inner.append(item);
  });
  return children;
}
