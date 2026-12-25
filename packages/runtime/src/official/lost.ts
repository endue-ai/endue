/**
 * The official apps a desk had and lost (ADR 0869, #1848), kept in the store from `app.list`'s
 * `lost` and offered back once per start on the status line, by their catalog names, after the
 * first run and not in safe mode. Before Get them it calls only `app.list`, `store.get` and
 * `store.set`; Get them opens one review of exactly those apps (`desk.market.get { apps }`), whose
 * Install is the only yes. Only the person answers `desk.apps.lost`.
 */
import { MANAGE_APPS } from "../apps-launch";
import { ENTRIES, someText } from "../briefing/words";
import { CommandError } from "../commands";
import { moduleText } from "../i18n/messages";
import type { NoticeInput } from "../notify";
import * as catalogs from "../policies/catalogs";
import type { DeskContext } from "../policies/context";
import { type OfficialApp, officialApps } from "./catalog";

/** The store's record: the official apps still to offer, and whether the person said never. */
export const LOST_KEY = "official.lost";
export const LOST_COMMAND = "desk.apps.lost";
/** The first run (`FIRST_RUN_APP` of eris/first-setup.ts, not imported: it is the shell's). */
export const FIRST_RUN = "endue.onboarding";
/** The notice's answers, by the words of their buttons. */
const LABELS = { get: "lostGet", later: "lostLater", never: "lostNever" } as const;
type Answer = keyof typeof LABELS;

const text = moduleText("policies", catalogs);

export interface LostDeps {
  notify(input: NoticeInput): void;
  /** This start runs in safe mode: the list is kept, nothing is posted. */
  safe?: boolean;
  /** The build's catalog; a test gives its own. */
  catalog?: readonly OfficialApp[];
}

type Kept = { apps: string[]; never: boolean };
const shapeOf = (record: Kept) => ({ apps: record.apps, ...(record.never ? { never: true } : {}) });

/** A stored value as the record it should be; any other shape is an empty list. */
function recordOf(value: unknown): Kept {
  const record: Record<string, unknown> = Object(value);
  const apps = Array.isArray(record.apps) ? record.apps.filter((id) => typeof id === "string") : [];
  return { apps, never: record.never === true };
}

export function installLost(
  ctx: Pick<DeskContext, "hub" | "bridge" | "surfaces" | "language">,
  deps: LostDeps,
): () => void {
  const { hub, bridge } = ctx;
  const catalog = deps.catalog ?? officialApps;
  const language = () => ctx.language?.() ?? "en";
  /** This start's list, read once: undefined while it is read, or where a read failed. */
  let kept: Kept | undefined;
  let reading: Promise<Kept | undefined> | undefined;
  let listed = false;
  let posted = false;
  let gotten = false;
  /** The first run: not listed on, its window not open yet, open, or gone. */
  let firstRun: "none" | "waiting" | "open" | "gone" = "none";

  /** Reads `app.list` and the store, and writes the list back when it changed. */
  async function load(): Promise<Kept> {
    const [{ apps, lost }, stored] = await Promise.all([
      bridge.call("app.list", { scope: MANAGE_APPS }),
      bridge.call("store.get", { key: LOST_KEY }),
    ]);
    const before = recordOf(stored.value);
    const held = new Set(apps.map(({ id }) => id));
    const named = new Set([...before.apps, ...(Array.isArray(lost) ? lost : [])]);
    const ids = catalog.filter(({ id }) => named.has(id) && !held.has(id)).map(({ id }) => id);
    const now: Kept = { apps: before.never ? [] : ids, never: before.never };
    // An answer that came first (Don't ask again) wins over what this start read.
    if (!kept && now.apps.join("\n") !== before.apps.join("\n"))
      await bridge.call("store.set", { key: LOST_KEY, value: shapeOf(now) });
    kept ??= now;
    return kept;
  }
  const read = () => (reading ??= load().catch(() => undefined));

  /** Posts the notice once this start has its list and the first run is out of the way. */
  const offer = () => {
    if (posted || gotten || deps.safe || !kept || kept.never || kept.apps.length === 0) return;
    if (firstRun === "waiting" || firstRun === "open") return;
    posted = true;
    const lang = language();
    const names = catalog
      .filter(({ id }) => kept?.apps.includes(id))
      .map((a) => a.names[lang] ?? a.names.en);
    deps.notify({
      caller: "desk",
      level: "info",
      title: text(lang, "lostTitle", { names: someText(lang, names, ENTRIES) }),
      body: text(lang, "lostBody"),
      actions: (Object.keys(LABELS) as Answer[]).map((answer) => ({
        label: text(lang, LABELS[answer]),
        command: LOST_COMMAND,
        args: { answer },
      })),
    });
  };

  /** The first run's window: opened in this start, then gone or hidden. */
  const watch = () => {
    const shown = ctx.surfaces.get(FIRST_RUN) !== undefined && ctx.surfaces.visible(FIRST_RUN);
    if (firstRun === "waiting" && shown) firstRun = "open";
    else if (firstRun === "open" && !shown) firstRun = "gone";
    offer();
  };

  const offs: Array<() => void> = [];
  offs.push(
    hub.onPolicy(() => {
      if (listed || hub.apps.length === 0) return;
      listed = true;
      if (hub.apps.some(({ id, enabled }) => id === FIRST_RUN && enabled)) {
        firstRun = "waiting";
        offs.push(ctx.surfaces.onChange(watch));
        watch();
      }
      void read().then(offer);
    }),
    hub.commands.define(LOST_COMMAND, {
      title: () => text(language(), "lostCommand"),
      owner: "desk",
      run: async (args, { caller }) => {
        if (caller !== undefined)
          throw new CommandError("failed", `${LOST_COMMAND} answers only the person`);
        // Without an answer (the palette's run of its title) it gets them.
        const answer = (args as { answer?: unknown } | undefined)?.answer ?? "get";
        if (typeof answer !== "string" || !Object.hasOwn(LABELS, answer))
          throw new CommandError("failed", "Answer get, later or never");
        if (answer === "later") return { answer };
        if (answer === "never") {
          kept = { apps: [], never: true };
          await bridge.call("store.set", { key: LOST_KEY, value: shapeOf(kept) });
          return { answer };
        }
        gotten = true;
        const apps = (await read())?.apps ?? [];
        if (apps.length === 0) await hub.commands.run("desk.market.open");
        else await hub.commands.run("desk.market.get", { apps });
        return { answer, apps };
      },
    }),
  );
  return () => {
    for (const off of offs.splice(0).reverse()) off();
  };
}
