// Apps behind a glass, for the tests of several steps in one call: windows as trees of things, what a
// press on one or keys lead to, the core's answers and refusals, the decision model, and a clock that
// moves only when somebody waits or acts.

import { createTools } from "../ui/tools.js";
import type { Invocation } from "../ui/views.js";
import { StubError } from "./harness";

// biome-ignore lint/suspicious/noExplicitAny: what a call carries and an answer holds, read field by field
export type Loose = any;
type Box = [x: number, y: number, width: number, height: number];

/** A thing in a window; `on` is what a press on it does, `text` a field's. */
export interface Thing {
  role: string;
  title?: string;
  description?: string;
  placeholder?: string;
  help?: string;
  value?: string;
  subrole?: string;
  checked?: "on" | "off" | "mixed";
  selected?: boolean;
  enabled?: boolean;
  focused?: boolean;
  at?: Box;
  actions?: string[];
  of?: Thing[];
  on?: () => void;
  /** A field that takes no text from outside, and says so or (`deaf`) not: it is typed in. */
  closed?: boolean;
  deaf?: boolean;
}
export interface App {
  pid: number;
  name: string;
  window: Thing;
  /** What its menu bar holds. */
  bar?: Thing[];
  running?: boolean;
  /** What chords do in it, beside what keys do in a field. */
  keys?: Record<string, () => void>;
  /** What a scroll of so many lines does in it. */
  scrolls?: (lines: number) => void;
  /** The window a browser shows for an address, once it has the page. */
  pages?: (url: string) => Thing;
}

/** A window over the apps' own; `through` lets what comes to it through, which nobody is told. */
export interface Over {
  pid: number;
  layer: number;
  at: Box;
  through?: boolean;
}

const FIELDS = /^(TextField|TextArea|SearchField|ComboBox)$/;
const PRESSED =
  /^(Button|Link|CheckBox|RadioButton|PopUpButton|MenuButton|Tab|MenuItem|MenuBarItem|TextField|TextArea|SearchField|ComboBox)$/;

export const button = (title: string, at?: Box, on?: () => void, more: Partial<Thing> = {}) =>
  ({ role: "Button", title, actions: ["AXPress"], at, on, ...more }) as Thing;
export const words = (value: string, at?: Box): Thing => ({ role: "StaticText", value, at });
export const field = (title: string | undefined, at?: Box, more: Partial<Thing> = {}): Thing =>
  ({ role: "TextField", title, value: "", at, ...more }) as Thing;
export const window = (title: string, of: Thing[], at: Box = [100, 100, 800, 600]): Thing => ({
  role: "Window",
  title,
  at,
  of,
});

/** A place for each of a window's things that names none: one under the other. */
function laid(things: Thing[], [x, y]: Box): Thing[] {
  things.forEach((thing, i) => {
    thing.at ??= [x + 40, y + 40 + i * 30, 200, 20];
    if (thing.of) laid(thing.of, thing.at);
  });
  return things;
}

/** A window's things as computer.ax.tree tells them. */
export const nodesOf = (shown: Thing): Loose[] =>
  fakeDesk([{ pid: 1, name: "App", window: shown }]).tree({}).nodes;

export const bundleOf = (app: App) => `com.example.${app.name}`;

/** How long a read of a window, an act and the decision model take, how long the core watches for a change
 *  after an act that shows none and how often, and how long an app takes to start and a page to come, in
 *  milliseconds. */
const [READS, ACTS, ASKS, WATCHES, EVERY, STARTS, COMES] = [20, 100, 450, 1000, 80, 900, 400];
/** What the core sends to an app itself: it does not watch what comes of it. */
const OF_APPS = /^computer\.(apps|pages)\./;

/**
 * @param apps the first is in front
 * @param more `choose` the decision model's answer, `refuse` why the core refuses an act, `laid` puts
 *   the things in their places before each is read, `over` windows that stand over the apps' own
 */
export function fakeDesk(
  apps: App[],
  more: {
    choose?: (asked: Loose) => object;
    refuse?: (method: string, params: Loose) => StubError | undefined;
    laid?: () => void;
    over?: Over[];
  } = {},
) {
  let clock = 1_000_000;
  let front = apps[0] as App;
  const calls: { method: string; params: Loose; at: number }[] = [];
  const later: { at: number; does: () => void }[] = [];
  const tick = (ms: number) => {
    clock += ms;
    for (const due of later.splice(0)) due.at <= clock ? due.does() : later.push(due);
  };
  const told = (app: App) => ({
    pid: app.pid,
    name: app.name,
    bundleId: bundleOf(app),
    active: app === front,
    hidden: false,
    regular: true,
  });
  const running = () => apps.filter((app) => app.running !== false);
  const of = (pid: number) => running().find((app) => app.pid === pid) as App;
  /** The windows, front to back, and the app whose window takes what comes to a place. */
  const stacked = (): Over[] => {
    const behind = running().filter((app) => app !== front);
    const own = [front, ...behind].map(({ pid, window: { at } }) => ({
      pid,
      layer: 0,
      at: at as Box,
    }));
    return [...(more.over ?? []), ...own];
  };
  const under = ({ x, y }: { x: number; y: number }) => {
    const has = ([left, top, width, height]: Box) =>
      x >= left && x < left + width && y >= top && y < top + height;
    const window = stacked().find(({ at, through }) => !through && has(at));
    return window && (of(window.pid) ?? { ...told(front), pid: window.pid, name: "Over" });
  };

  /** The things of `app`: itself, its menu bar, its window and all in that. */
  const all = (app: App) => {
    more.laid?.();
    laid([app.window], [0, 0, 0, 0]);
    const nodes: { path: number[]; thing: Thing }[] = [
      { path: [], thing: { role: "Application", title: app.name, of: [app.window] } },
    ];
    const add = (thing: Thing, path: number[]) => {
      nodes.push({ path, thing });
      (thing.of ?? []).forEach((child, i) => {
        add(child, [...path, i]);
      });
    };
    add({ role: "MenuBar", of: app.bar }, [0]);
    add(app.window, [1]);
    return nodes;
  };
  const element = ({ path, thing }: { path: number[]; thing: Thing }, number?: number) => {
    const [x, y, width, height] = thing.at ?? [0, 0, 0, 0];
    const { title, description, placeholder, help, value, checked, selected } = thing;
    const says = { title, description, placeholder, help, value, checked, selected };
    return {
      path,
      role: `AX${thing.role}`,
      ...Object.fromEntries(Object.entries(says).filter(([, said]) => said !== undefined)),
      ...(thing.at ? { frame: { x, y, width, height } } : {}),
      ...(thing.subrole ? { subrole: `AX${thing.subrole}` } : {}),
      enabled: thing.enabled !== false,
      focused: thing.focused === true,
      actions: thing.actions ?? [],
      ...(FIELDS.test(thing.role) ? { field: true } : {}),
      ...(number ? { number } : {}),
      childCount: thing.of?.length ?? 0,
    };
  };

  const tree = ({ root, depth = 10, nodes = 500 }: Loose) => {
    tick(READS);
    const app = root ? of(root.pid) : front;
    const from: number[] = root ? root.path : [1];
    const below = all(app).filter(({ path }) => from.every((i, at) => path[at] === i));
    const within = below.filter(({ path }) => path.length - from.length <= depth);
    // The nearest first, as the walk goes; answered with what holds a thing before it.
    const near = [...within].sort((a, b) => a.path.length - b.path.length).slice(0, nodes);
    const kept = within.filter((node) => near.includes(node));
    const pressed = kept.filter(
      ({ thing }) => thing.enabled !== false && thing.at && PRESSED.test(thing.role),
    );
    pressed.sort((a, b) => (a.thing.at as Box)[1] - (b.thing.at as Box)[1]);
    return {
      pid: app.pid,
      app: told(app),
      nodes: kept.map((node) => element(node, pressed.indexOf(node) + 1)),
      truncated: kept.length < below.length,
    };
  };

  /** The one `element` names, held to what it was as the core holds it. */
  const held = ({ pid, path, role, title }: Loose) => {
    const found = all(of(pid)).find((node) => String(node.path) === String(path));
    const now: Partial<Thing> = found?.thing ?? {};
    const name = now.title ?? now.description ?? now.placeholder;
    if (!found || (role && `AX${now.role}` !== role) || (title && name !== title))
      throw new StubError("not_found", "another control is there now: nothing was sent");
    return found;
  };
  const focusOn = (app: App, thing?: Thing) => {
    for (const one of all(app)) one.thing.focused = one.thing === thing;
  };
  const focused = () => all(front).find(({ thing }) => thing.focused)?.thing;
  const pressed = (app: App, thing: Thing) => {
    if (FIELDS.test(thing.role)) focusOn(app, thing);
    thing.on?.();
  };

  /** Has `app` running and in front, `ms` from now. */
  const starts = (app: App, ms = STARTS) =>
    later.push({
      at: clock + ms,
      does: () => {
        app.running = true;
        front = app;
      },
    });

  let whole = false;
  const acts: Record<string, (params: Loose) => object | undefined> = {
    "computer.ax.perform": ({ element: named }) => {
      const found = held(named);
      pressed(of(named.pid), found.thing);
      return { app: told(of(named.pid)), element: element(found) };
    },
    "computer.ax.set": ({ element: named, value }) => {
      const found = held(named);
      if (found.thing.closed) throw new StubError("invalid_params", "its value cannot be set");
      if (!found.thing.deaf) found.thing.value = value;
      return { app: told(of(named.pid)), element: element(found) };
    },
    "computer.input.click": ({ x, y }) => {
      const under = all(front).filter(({ thing: { at } }) => {
        const [left, top, width, height] = at ?? [0, 0, 0, 0];
        return x >= left && x < left + width && y >= top && y < top + height;
      });
      const hit = under.findLast(({ thing }) => thing.on) ?? under.at(-1);
      if (hit) pressed(front, hit.thing);
      return undefined;
    },
    "computer.input.type": ({ text }) => {
      const into = focused();
      if (into) into.value = (whole ? "" : (into.value ?? "")) + text.replace(/\n$/, "");
      whole = false;
      if (text.endsWith("\n")) front.keys?.return?.();
      return undefined;
    },
    "computer.input.keys": ({ keys }) => {
      for (const chord of keys) {
        whole = chord === "cmd+a";
        front.keys?.[chord]?.();
      }
      return undefined;
    },
    "computer.input.scroll": ({ at, seen, dy }) => {
      const app = at ? under(at) : front;
      if (seen && app?.pid !== seen.window / 10)
        throw new StubError("not_found", `another window of ${app?.name} covers that place`);
      app?.scrolls?.(dy);
      return app ? { app: told(app) } : undefined;
    },
    "computer.apps.activate": ({ pid }) => {
      front = of(pid);
      return undefined;
    },
    "computer.apps.launch": ({ bundleId }) => {
      const app = apps.find((one) => bundleOf(one) === bundleId) as App;
      starts(app);
      return { app: { ...told(app), active: false } };
    },
    "computer.pages.open": ({ url, app: wanted }) => {
      const app = apps.find((one) => one.pages && (!wanted || bundleOf(one) === wanted));
      if (!app?.pages) throw new StubError("not_found", `${wanted} opens no web pages`);
      const page = app.pages(url);
      const ready = app.running === false ? STARTS : 0;
      starts(app, ready);
      later.push({
        at: clock + ready + COMES,
        does: () => {
          app.window = page;
        },
      });
      return { app: told(app) };
    },
  };
  const reads: Record<string, (params: Loose) => object> = {
    "computer.permissions.status": () => ({ accessibility: true }),
    "computer.apps.list": () => ({ apps: running().map(told) }),
    "computer.apps.installed": ({ name }) => ({
      apps: apps.filter((app) => app.name === name).map((app) => told(app)),
    }),
    "computer.windows": () => ({
      displays: [{ id: 1, bounds: { x: 0, y: 0, width: 1440, height: 900 }, main: true }],
      windows: stacked().map(({ pid, layer, at: [x, y, width, height] }) => {
        const bounds = { x, y, width, height };
        return { id: pid * 10, pid, app: of(pid)?.name ?? "Over", bounds, layer, onScreen: true };
      }),
    }),
    "computer.ax.tree": tree,
    "computer.screenshot": () => ({
      image: "iVBORw0KGgo=",
      mediaType: "image/png",
      width: 1280,
      height: 800,
      bounds: { x: 0, y: 0, width: 1440, height: 900 },
    }),
    "computer.choose": (asked) => {
      if (!more.choose) return { why: "off" };
      tick(ASKS);
      return more.choose(asked);
    },
  };
  const call = async (method: string, params: Loose): Promise<Loose> => {
    calls.push({ method, params, at: clock });
    const reading = reads[method];
    if (reading) return reading(params);
    const act = acts[method];
    if (!act) throw new StubError("unsupported", method);
    const refused = more.refuse?.(method, params);
    if (refused) throw refused;
    const looks = () => JSON.stringify(running().map((app) => [app === front, all(app)]));
    const before = looks();
    const did = act(params);
    tick(ACTS);
    if (OF_APPS.test(method)) return { summary: method, events: 1, ...did };
    for (let watched = 0; looks() === before && watched < WATCHES; watched += EVERY) tick(EVERY);
    const outcome = looks() === before ? "same" : "changed";
    return { summary: method, events: 1, app: told(front), outcome, ...did };
  };
  const scopes = () => ({ see: {}, control: {} });
  const run = createTools({ call }, scopes, {
    settings: { get: async () => undefined, set: async () => {} },
    t: (key) => key,
    call: async () => ({}),
    now: () => clock,
    pause: async (ms) => tick(ms),
  });
  const ERIS: Invocation = { invocationId: "i1", caller: "agent:eris", turn: "t1" };
  const tool = async (name: string, args: object): Promise<Loose> => {
    const answer = (await run(`endue.computer.${name}`, args, ERIS)) as Loose;
    return answer?.shown ? { ...answer.result, shown: answer.shown } : answer;
  };

  return {
    calls,
    tool,
    tree,
    /** Several steps, in one call. */
    steps: (steps: object[], app?: string) => tool("steps", app ? { app, steps } : { steps }),
    /** What was sent, by its method without `computer.`, with what it was sent. */
    acts: () =>
      calls
        .filter(({ method }) => acts[method])
        .map(({ method, params }) => [method.replace(/^computer\./, ""), params]),
    of: (method: string) => calls.filter((one) => one.method === `computer.${method}`),
    clock: () => clock,
    front: () => front.name,
    /** `does` happens `ms` from now. */
    in: (ms: number, does: () => void) => later.push({ at: clock + ms, does }),
  };
}
