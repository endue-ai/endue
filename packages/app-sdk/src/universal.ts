// ctx.universal: universal views in an app's own surface (ADR 0087). `load` reads a source,
// `open` draws a view with `<desk-universal-view>` (from @endue-ai/ui, which the page loads) and keeps
// it current: an items source live over data.subscribe, the others again every `refresh` seconds.
// Its actions are commands: Enter on an entry runs the first, a board's move runs `move`, the
// composer runs `send`, each with its args filled from the entry.
import type {
  BridgeCallError,
  UniversalData,
  UniversalEntry,
  UniversalPage,
  UniversalSource,
  UniversalView,
  ViewAction,
} from "@endue-ai/bridge";
import { fillQuery } from "./universal-clock";
import { loadUniversal, parseUniversal, type UniversalHost } from "./universal-load";

/** The element `open` draws in, as far as the SDK uses it (`DeskUniversalView` of @endue-ai/ui). */
export interface UniversalViewElement extends HTMLElement {
  view: Omit<UniversalView, "source"> | null;
  data: UniversalData | null;
  draft: string;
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
}

/** An open universal view. */
export interface UniversalHandle {
  readonly element: UniversalViewElement;
  /** The document drawn now, after the last load and the moves since. */
  readonly data: UniversalData | null;
  /** Load the source again now. */
  reload(): Promise<void>;
  /** Stop reloading and listening, and take the element out. */
  close(): void;
}

/** Universal views for this app (ctx.universal). */
export interface AppUniversal {
  /** Parse universal data from YAML or JSON text; a bare list is its entries. */
  parse(text: string): UniversalData;
  /** The document a source answers, under the app's own grants. */
  load(source: UniversalSource): Promise<UniversalData>;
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

const PLACEHOLDER = /\{\{|\}\}|\{([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}/g;
const ALONE = /^\{([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}$/;

function at(scope: Record<string, unknown>, path: string): unknown {
  let value: unknown = scope;
  for (const part of path.split(".")) {
    if (value === null || typeof value !== "object") return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}

/**
 * An action's args with every string a template over `scope` (the entry, plus `move` or `send`):
 * `{path}` is the value there, `{{` and `}}` are braces, and a string that is one placeholder keeps
 * the value's type.
 */
export function fillArgs(value: unknown, scope: Record<string, unknown>): unknown {
  if (typeof value === "string") {
    const alone = ALONE.exec(value);
    if (alone) return at(scope, alone[1] ?? "") ?? "";
    return value.replace(PLACEHOLDER, (match, path: string | undefined) => {
      if (!path) return match === "{{" ? "{" : "}";
      const found = at(scope, path);
      return found === undefined || found === null
        ? ""
        : typeof found === "object"
          ? JSON.stringify(found)
          : String(found);
    });
  }
  if (Array.isArray(value)) return value.map((each) => fillArgs(each, scope));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillArgs(v, scope)]));
  return value;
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

const refused = (error: unknown) =>
  (error as Partial<BridgeCallError> | null)?.code === "permission_denied";

export function universalFor(host: UniversalHost): AppUniversal {
  const run = (action: ViewAction, scope: Record<string, unknown>, made?: string) => {
    const args = fillArgs(action.args ?? {}, scope);
    const object = args !== null && typeof args === "object" && !Array.isArray(args);
    const given = object ? (args as Record<string, unknown>) : { value: args };
    return made
      ? host.run(action.command, given, { onBehalfOf: made })
      : host.run(action.command, given);
  };
  const universal: AppUniversal = {
    parse: parseUniversal,
    load: (source) => loadUniversal(host, source),
    open: (target, given, options = {}) => {
      if ("sections" in given) return openPage(target, given, options, universal.open);
      const view = given;
      const element = document.createElement("desk-universal-view") as UniversalViewElement;
      const { source, ...shown } = view;
      element.view = shown;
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
          const made = options.onBehalfOf;
          const loaded = made
            ? await loadUniversal(host, input, { onBehalfOf: made })
            : await universal.load(input);
          if (!open || mine !== loads) return;
          data = loaded;
          element.data = loaded;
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
      element.addEventListener("desk-select", (event) => {
        const { entry } = (event as CustomEvent<{ entry: UniversalEntry }>).detail;
        const first = view.actions?.[0];
        if (first) run(first, { ...entry }, options.onBehalfOf).catch(fail);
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
        run(view.move, { ...entry, move: { from, to } }, options.onBehalfOf).catch((error) => {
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
        run(view.send, { send: { text } }, options.onBehalfOf)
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
        host
          .subscribe?.((filled() as { items: typeof source.items }).items, () => void reload())
          .then((off) => {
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
        close: () => {
          open = false;
          if (timer !== undefined) clearInterval(timer);
          unsubscribe?.();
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
    // The page's title over its sections, across every column.
    const heading = document.createElement("h2");
    heading.setAttribute("class", "desk-universal-page-title");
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
