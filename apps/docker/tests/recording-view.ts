// A view that writes down what the controller asks of it, for the tests that mount the app.
import type { Status } from "../../../packages/ui/src/index";
import type { Item } from "../ui/actions.js";
import type { Header, LogsView, View } from "../ui/docker.js";
import type { Detail } from "../ui/inspect.js";
import type {
  ComposeModel,
  ContainersModel,
  ImagesModel,
  NetworksModel,
  SystemModel,
  VolumesModel,
} from "../ui/lists.js";
import type { Overview } from "../ui/overview.js";
import type { Prefs } from "../ui/query.js";
import type { Snapshot } from "../ui/stats.js";

export interface RecordingView extends View {
  /** How many times the view was asked to word everything again. */
  relabels: number;
  headers: Header[];
  shown: string[];
  hints: string[];
  lists: Array<{ name: string; model: unknown }>;
  logViews: LogsView[];
  details: Array<Detail | null>;
  said: Status[];
  /** The lists the view was told could not be read. */
  unreads: string[];
  busy_: number[];
  selected: Item | undefined;
  /** What the person marked, as the view would hand it over. */
  marks: Item[];
  /** Every pane the view was asked to show (null: closed). */
  panes: unknown[];
  /** Each resource-use update: what the view reads a container's sparklines from. */
  statsViews: Array<(id: string) => Snapshot | undefined>;
  /** The latest query and sort the view was given for a list. */
  prefsOf(name: string): Prefs | undefined;
  /** The surface's stand-in as the drop target; a spot on it carries what it is in `target`. */
  dropTarget: object;
  landing(element: unknown): unknown;
  targetOf(element: unknown): unknown;
  /** The latest model drawn for a list. */
  latest<K extends keyof Models>(name: K): Models[K];
}

/** The model each list draws. */
interface Models {
  overview: Overview;
  containers: ContainersModel;
  compose: ComposeModel;
  images: ImagesModel;
  volumes: VolumesModel;
  networks: NetworksModel;
  system: SystemModel;
}

export function recordingView(): RecordingView {
  const prefs = new Map<string, Prefs>();
  const view: RecordingView = {
    relabels: 0,
    headers: [],
    shown: [],
    hints: [],
    lists: [],
    logViews: [],
    details: [],
    said: [],
    unreads: [],
    busy_: [],
    selected: undefined,
    marks: [],
    panes: [],
    statsViews: [],
    prefsOf: (name) => prefs.get(name),
    dropTarget: {},
    landing: (element) => element,
    targetOf: (element) => (element as { target?: unknown } | null)?.target,
    latest: <K extends keyof Models>(name: K) =>
      [...view.lists].reverse().find((l) => l.name === name)?.model as Models[K],
    relabel: () => {
      view.relabels++;
    },
    header: (h) => view.headers.push(h),
    show: (name, hints) => {
      view.shown.push(name);
      view.hints.push(hints);
    },
    list: (name, model) => view.lists.push({ name, model }),
    logs: (model) => view.logViews.push({ ...model, lines: [...model.lines] }),
    detail: (model) => view.details.push(model),
    say: (said) => view.said.push(said),
    unread: (name) => view.unreads.push(name),
    busy: (n) => view.busy_.push(n),
    focus: () => {},
    selection: () => view.selected,
    marked: () => [...view.marks],
    setMarks: (items) => {
      view.marks = [...items];
    },
    pane: (model) => view.panes.push(model),
    stats: (read) => view.statsViews.push(read),
    prefs: (name, value) => prefs.set(name, value),
  };
  return view;
}
