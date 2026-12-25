// ctx.universal: universal views in an app's own surface (ADR 0087). `load` reads a source,
// `open` draws a view with `<desk-universal-view>` (from @endue-ai/ui, which the page loads) and keeps
// it current: an items source live over data.subscribe, the others again every `refresh` seconds.
// Its actions are commands: Enter on an entry runs the first offered there, an action's button or
// key runs it, a view key runs its command, a board's move runs `move`, the composer runs `send`,
// each with its args filled from the entry (and the rule that kept it and its seen mark). A view
// with `seen` keeps the marks of the entries an action marked seen in the app's store (ADR 0542).
import type {
  BridgeCallError,
  UniversalAction,
  UniversalData,
  UniversalEntry,
  UniversalPage,
  UniversalSource,
  UniversalView,
  ViewAction,
  ViewFor,
} from "@endue-ai/bridge";
import { fillArgs } from "./universal-args";
import { fillQuery } from "./universal-clock";
import { type FacetState, facetLoader, type Shown } from "./universal-facets";
import {
  loadUniversal,
  parseUniversal,
  type UniversalHost,
  type UniversalMade,
} from "./universal-load";
import { seenMarks } from "./universal-seen";

export { fillArgs } from "./universal-args";

/** The element `open` draws in, as far as the SDK uses it (`DeskUniversalView` of @endue-ai/ui). */
export interface UniversalViewElement extends HTMLElement {
  view: Omit<UniversalView, "source"> | null;
  data: UniversalData | null;
  draft: string;
  /** The ids of the entries the person has seen, for a view with `seen`. */
  seen?: ReadonlySet<string>;
  /** The view's params, which its rules and conditions read. */
  params?: Record<string, unknown>;
  /** The app's messages, which a view's valueMessage, titleMessage and emptyMessage read. */
  messages?: ((id: string, params?: Record<string, string | number>) => string | undefined) | null;
  /** What each entry's facets found, and which facets are off (ADR 0544). */
  facets?: FacetState | null;
}

/** What `desk-select` and `desk-action` carry, as far as the SDK reads them. */
interface ActDetail {
  entry: UniversalEntry;
  action?: UniversalAction;
  rule?: string;
  seen?: boolean;
  /** A facet's item the action runs on, which its args read as {item.<path>}. */
  item?: unknown;
}

export interface UniversalOpenOptions {
  /** Before the element is added: set attributes (time-zone, density) or listen to its events. */
  setup?(element: UniversalViewElement): void;
  /** Values for the view's `{params.<name>}` (ADR 0103). */
  params?: Record<string, unknown>;
  /** The clock an items query's `{today}`, `{tomorrow}` and `{now}` read; Date.now by default. */
  now?(): number;
  /** The zone they are read in; the system's when absent. */
  zone?: string;
  /** A load or command failed. A load includes its source and a retry of that section only. */
  onError?(error: unknown, source?: UniversalSource, retry?: () => Promise<void>): void;
  /**
   * The caller the view was opened for (an agent, another app): its command source and actions
   * run made for that caller (`ctx.commands.run`'s `onBehalfOf`), never on this app's grants
   * alone.
   */
  onBehalfOf?: string;
  /**
   * The view drawn, when a view engine draws one for another (ADR 0948): every load, action,
   * facet, move and send names it, and the core checks it against the app that supplies it.
   */
  view?: ViewFor;
  /** Hear each document drawn (a load, a move) and each change of the seen marks (ADR 0542). */
  onData?(data: UniversalData | null, seen: ReadonlySet<string>): void;
  /** Hear what the facets found each time it changes (ADR 0544). */
  onFacets?(state: FacetState): void;
}

/** An open universal view. */
export interface UniversalHandle {
  readonly element: UniversalViewElement;
  /** The document drawn now, after the last load and the moves since. */
  readonly data: UniversalData | null;
  /** Load the source again now. */
  reload(): Promise<void>;
  /** Mark an entry seen, as an action marked `seen` does; nothing for a view without `seen`. */
  markSeen(id: string): Promise<void>;
  /** What the facets found, by entry key; null for a view without facets. */
  readonly facets: FacetState | null;
  /** Entries the page shows itself (a detail), whose facets load as those in view do; null: none. */
  showFacets(entries: Shown[] | null): void;
  /** Stop reloading and listening, and take the element out. */
  close(): void;
}

/** Universal views for this app (ctx.universal). */
export interface AppUniversal {
  /** Parse universal data from YAML or JSON text; a bare list is its entries. */
  parse(text: string): UniversalData;
  /** The document a source answers, under the app's own grants, made for whom `made` names. */
  load(source: UniversalSource, made?: UniversalMade): Promise<UniversalData>;
  /**
   * Draw `view` into `host`, load its source and keep it current. A page (sections) draws each
   * section the same way, side by side in its columns; its handle's element holds them all.
   */
  open(
    host: Element,
    view: UniversalView | UniversalPage,
    options?: UniversalOpenOptions,
  ): UniversalHandle;
}

/** Fill a Universal view's item source using the same clock and params as its display. */
export function universalItems(
  view: Pick<UniversalView, "source" | "params">,
  options: Pick<UniversalOpenOptions, "now" | "zone" | "params"> = {},
): Extract<UniversalSource, { items: unknown }> | undefined {
  if (!("items" in view.source)) return undefined;
  return {
    items: fillQuery(view.source.items, {
      now: options.now?.() ?? Date.now(),
      ...(options.zone ? { zone: options.zone } : {}),
      params: universalParams(view.params, options.params),
    }),
  };
}

const NONE: ReadonlySet<string> = new Set();

const refused = (error: unknown) =>
  (error as Partial<BridgeCallError> | null)?.code === "permission_denied";

/** Who a view's loads and runs are made for, from its options; empty when for nobody else. */
const madeOf = ({ onBehalfOf, view }: UniversalOpenOptions): UniversalMade => ({
  ...(onBehalfOf ? { onBehalfOf } : {}),
  ...(view ? { view } : {}),
});

/** Run `command` made for `made`; a run made for nobody else stays a two-argument run. */
const runFor = (
  host: UniversalHost,
  command: string,
  args: Record<string, unknown>,
  made: UniversalMade,
) => (made.onBehalfOf || made.view ? host.run(command, args, made) : host.run(command, args));

export function universalFor(host: UniversalHost): AppUniversal {
  const run = (action: ViewAction, scope: Record<string, unknown>, made: UniversalMade) => {
    const args = fillArgs(action.args ?? {}, scope);
    const object = args !== null && typeof args === "object" && !Array.isArray(args);
    const given = object ? (args as Record<string, unknown>) : { value: args };
    return runFor(host, action.command, given, made);
  };
  const universal: AppUniversal = {
    parse: parseUniversal,
    load: (source, made) =>
      made ? loadUniversal(host, source, made) : loadUniversal(host, source),
    open: (target, given, options = {}) => {
      if ("sections" in given) return openPage(target, given, options, universal.open);
      const view = given;
      const element = document.createElement("desk-universal-view") as UniversalViewElement;
      const { source, ...shown } = view;
      element.view = shown;
      element.params = universalParams(view.params, options.params);
      element.messages = host.message ?? null;
      element.setAttribute("state", "loading");
      let data: UniversalData | null = null;
      let open = true;
      let timer: ReturnType<typeof setInterval> | undefined;
      let unsubscribe: (() => void) | undefined;
      const fail = (error: unknown) => {
        options.onError?.(error);
      };
      // Only the latest load draws: one that answers after a newer one began is dropped.
      let loads = 0;
      // An items query reads the clock and the params when it loads (ADR 0103).
      const filled = (): UniversalSource => universalItems(view, options) ?? source;
      const reload = async () => {
        const mine = ++loads;
        let input = source;
        try {
          input = filled();
          const made = madeOf(options);
          const loaded =
            made.onBehalfOf || made.view
              ? await loadUniversal(host, input, made)
              : await universal.load(input);
          if (!open || mine !== loads) return;
          data = loaded;
          element.data = loaded;
          options.onData?.(loaded, marks?.ids ?? NONE);
          element.setAttribute("state", "ready");
          element.removeAttribute("message");
        } catch (error) {
          if (!open || mine !== loads) return;
          element.setAttribute("state", refused(error) ? "denied" : "error");
          if (!refused(error) && error instanceof Error)
            element.setAttribute("message", error.message);
          options.onError?.(error, input, reload);
        }
      };
      const marks = view.seen ? seenMarks(host, view.id) : null;
      const marked = (ids: ReadonlySet<string>) => {
        if (!open) return;
        element.seen = ids;
        options.onData?.(data, ids);
      };
      marks?.load().then(marked).catch(fail);
      const markSeen = async (id: string) => {
        if (!marks) return;
        await marks.mark(id, data);
        marked(marks.ids);
      };
      const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
      const facets = view.facets?.length
        ? facetLoader(view.facets, {
            run: (command, args) => runFor(host, command, args, madeOf(options)),
            publish: (state) => {
              element.facets = state;
              options.onFacets?.(state);
            },
            now: options.now ?? Date.now,
            ...(options.zone ? { zone: options.zone } : {}),
            hidden,
          })
        : null;
      const wake = () => facets?.wake();
      const offEvents = facets ? host.events?.((e) => facets.event(e.event, e.data)) : undefined;
      const paged = facets !== null && typeof document !== "undefined";
      if (paged) document.addEventListener("visibilitychange", wake);
      element.addEventListener("desk-facets", (event) => {
        facets?.view((event as CustomEvent<{ entries: Shown[] }>).detail.entries);
      });
      const act = (action: UniversalAction, { entry, rule, seen, item }: ActDetail) => {
        const scope = {
          ...entry,
          seen: seen ?? false,
          ...(rule ? { rule } : {}),
          ...(item === undefined ? {} : { item }),
        };
        if (action.seen && entry.id !== undefined) markSeen(String(entry.id)).catch(fail);
        run(action, scope, madeOf(options)).catch(fail);
      };
      element.addEventListener("desk-select", (event) => {
        const detail = (event as CustomEvent<ActDetail>).detail;
        // The element names the first action offered on the entry; an older one does not.
        const first = "action" in detail ? detail.action : view.actions?.[0];
        if (first) act(first, detail);
      });
      element.addEventListener("desk-action", (event) => {
        const detail = (event as CustomEvent<ActDetail & { action: UniversalAction }>).detail;
        act(detail.action, detail);
      });
      element.addEventListener("desk-command", (event) => {
        const { command, args } = (event as CustomEvent<{ command: string; args?: unknown }>)
          .detail;
        run({ command, ...(args === undefined ? {} : { args }) }, {}, madeOf(options)).catch(fail);
      });
      element.addEventListener("desk-move", (event) => {
        const { entry, from, to } = (
          event as CustomEvent<{ entry: UniversalEntry; from: string; to: string }>
        ).detail;
        const before = element.data;
        queueMicrotask(() => {
          data = element.data;
        });
        if (!view.move) return;
        run(view.move, { ...entry, move: { from, to } }, madeOf(options)).catch((error) => {
          if (open && before) {
            element.data = before;
            data = before;
          }
          fail(error);
        });
      });
      element.addEventListener("desk-send", (event) => {
        const { text } = (event as CustomEvent<{ text: string }>).detail;
        if (!view.send) return;
        run(view.send, { send: { text } }, madeOf(options))
          .then(() => (open ? reload() : undefined))
          .catch((error) => {
            if (open && !element.draft) element.draft = text;
            fail(error);
          });
      });
      options.setup?.(element);
      target.append(element);
      void reload();
      if ("items" in source) {
        const items = (filled() as { items: typeof source.items }).items;
        const listen = () => void reload();
        const drawn = options.view ? { view: options.view } : undefined;
        (drawn ? host.subscribe?.(items, listen, drawn) : host.subscribe?.(items, listen))
          ?.then((off) => {
            if (open) unsubscribe = off;
            else off();
          })
          .catch(fail);
      } else if (view.refresh && !("data" in source)) {
        timer = setInterval(() => void reload(), view.refresh * 1000);
      }
      return {
        element,
        get data() {
          return data;
        },
        reload,
        markSeen,
        get facets() {
          return facets?.state() ?? null;
        },
        showFacets: (entries) => facets?.also(entries),
        close: () => {
          open = false;
          if (timer !== undefined) clearInterval(timer);
          unsubscribe?.();
          facets?.close();
          offEvents?.();
          if (paged) document.removeEventListener("visibilitychange", wake);
          element.remove();
        },
      };
    },
  };
  return universal;
}

/**
 * A page of universal views (ADR 0103): a grid of its sections in `columns`, each opened as a view of
 * its own under the page's params; the handle reloads and closes them all.
 */
function openPage(
  target: Element,
  page: UniversalPage,
  options: UniversalOpenOptions,
  open: (host: Element, view: UniversalView, options: UniversalOpenOptions) => UniversalHandle,
): UniversalHandle {
  const grid = document.createElement("div") as unknown as UniversalViewElement;
  grid.setAttribute("class", "desk-universal-page");
  grid.setAttribute("data-columns", String(page.columns ?? 1));
  grid.setAttribute(
    "style",
    `display:grid;gap:12px;grid-template-columns:repeat(${page.columns ?? 1},minmax(0,1fr))`,
  );
  if (page.title) {
    grid.setAttribute("aria-label", page.title);
    // The page's title over its sections, across every column: its first line, the briefing title.
    const heading = document.createElement("h2");
    heading.setAttribute("class", "desk-universal-page-title desk-brief");
    heading.setAttribute("style", "grid-column:1/-1;margin:0");
    heading.textContent = page.title;
    grid.append(heading);
  }
  target.append(grid);
  const params = universalParams(page.params, options.params);
  const handles = page.sections.map((section) => open(grid, section, { ...options, params }));
  return {
    element: grid,
    get data() {
      return null;
    },
    reload: async () => {
      await Promise.all(handles.map((handle) => handle.reload()));
    },
    markSeen: async (id) => {
      await Promise.all(handles.map((handle) => handle.markSeen(id)));
    },
    facets: null,
    showFacets: (entries) => {
      for (const handle of handles) handle.showFacets(entries);
    },
    close: () => {
      for (const handle of handles) handle.close();
      grid.remove();
    },
  };
}

/** The params a view reads: each declared one's default, then what the opener gave. */
export function universalParams(
  declared: UniversalView["params"],
  given: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const defaults = Object.fromEntries(
    Object.entries(declared ?? {}).flatMap(([name, param]) =>
      "default" in param && param.default !== undefined ? [[name, param.default]] : [],
    ),
  );
  return { ...defaults, ...(given ?? {}) };
}
