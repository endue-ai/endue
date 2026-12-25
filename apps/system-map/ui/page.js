// The page: one snapshot, shown as a map or as a list, with the same item chosen in both. Stable IDs
// keep the choice and the open branches across a refresh.
import { caught, showError, treeKeys } from "@endue-ai/ui";
import { h } from "./dom.js";
import { fields, hierarchy, way } from "./hierarchy.js";
import { mountMap } from "./map.js";
import { itemDetails, pathList } from "./panel.js";
import { mountScene } from "./scene.js";

// What the largest map needs to be seen whole, under the header. Below this the list comes first.
const ROOMY = "(min-width: 1140px) and (min-height: 660px)";
const ALL = "";
// The least height of the panel: enough to read what is known of an item.
const PANEL = 240;

/**
 * @param {Document} doc
 * @param {{collect: (signal: AbortSignal, askAgain: boolean, early: (root: any) => void) =>
 *   Promise<any>, supported: boolean, t: (key: string, params?: Record<string, unknown>) => string,
 *   allowed?: () => Promise<boolean>}} desk
 */
export function mountPage(doc, { collect, supported, t, allowed = async () => false }) {
  const get = (id) => doc.getElementById(id);
  const win = doc.defaultView;
  const say = (label) =>
    typeof label === "object"
      ? t(label.message, label.params && spoken(label.params))
      : String(label);
  const spoken = (params) =>
    Object.fromEntries(Object.entries(params).map(([key, value]) => [key, say(value)]));
  const roomy = win.matchMedia?.(ROOMY);
  const expanded = new Set(["computer"]);
  const index = new Map();
  const controller = new AbortController();
  const refresh = get("refresh");
  let root;
  let selected = "computer";
  let spot;
  let path = ALL;
  let view;
  let updated;
  let state = supported ? "ready" : "unsupported";
  /** What the last read failed with. */
  let problem;

  // While an item is chosen the panel keeps the room its paths took, so the map stands still.
  let room = { width: 0, height: PANEL };
  function panelSize() {
    if (spot) return room;
    const [board, panel] = ["board", "panel"].map((id) => get(id).getBoundingClientRect());
    const height = Math.max(board.bottom - panel.top, PANEL);
    room = { width: board.right - panel.left, height };
    return room;
  }

  const map = mountMap(doc, get("stage"), {
    say,
    panelSize,
    choose(node, id) {
      selected = node;
      spot = id;
      for (const parent of index.get(node)?.parents ?? []) expanded.add(parent.id);
      draw();
    },
  });

  /** An item chosen outside the list, where its branch opens too. */
  function select(id) {
    selected = id;
    spot = undefined;
    for (const parent of index.get(id)?.parents ?? []) expanded.add(parent.id);
    expanded.add(id);
    draw();
  }
  const scene = mountScene(doc, { local: say, t, select });
  treeKeys(get("hierarchy"));

  function take(next) {
    root = next;
    index.clear();
    const add = (item, parents) => {
      index.set(item.id, { item, parents });
      for (const child of item.children) add(child, [...parents, item]);
    };
    add(root, []);
    for (const id of expanded) if (!index.has(id)) expanded.delete(id);
    if (!root.map.paths.some(({ id }) => id === path)) path = ALL;
    map.show(root.map);
  }

  function chooseInList(id) {
    selected = id;
    spot = undefined;
    if (expanded.has(id)) expanded.delete(id);
    else expanded.add(id);
    draw();
  }

  function status() {
    const words = [];
    if (root && state !== "loading") {
      const { paths } = root.map;
      const out = paths.filter((it) => it.leaves).length;
      if (paths.length) words.push(t("status.paths", { count: paths.length, out }));
      else words.push(t("path.none"));
      if (state === "scanning") words.push(t("status.scanning"));
      else
        words.push(
          t("status.updated", {
            time: updated.toLocaleTimeString(doc.documentElement.lang || undefined),
          }),
        );
    } else if (!trouble()) words.push(t(`status.${state}`));
    get("status").textContent = words.join(" ");
  }

  /** Why the last read did not go through. @returns {import("@endue-ai/ui").ErrorPanel | null} */
  function trouble() {
    if (state === "denied")
      return { title: t("denied"), fix: t("denied.do"), tone: "attention", icon: "lock" };
    if (state !== "failed") return null;
    // Every program ran and none of them had anything to say.
    if (!problem) return { title: t("failed"), cause: t("failed.none"), retry: read };
    return { ...caught(problem, t("failed")), retry: read };
  }

  function drawList() {
    const record = index.get(selected) ?? index.get("computer");
    const { item, parents } = record;
    selected = item.id;
    get("hierarchy").setAttribute("aria-label", t("hierarchy"));
    get("hierarchy").replaceChildren(
      ...hierarchy(doc, root, { selected, expanded, say, choose: chooseInList }),
    );
    const choose = (id) => {
      select(id);
      get("detail-title").focus();
    };
    get("details").replaceChildren(
      ...(parents.length ? [way(doc, parents, { t, say, choose })] : []),
      h(doc, "h2", { id: "detail-title", tabindex: "-1" }, say(item.label)),
      fields(doc, item, { t, say }),
    );
  }

  function drawPanel() {
    const { item } = index.get(selected);
    const back = () => {
      const last = spot;
      spot = undefined;
      draw();
      map.focus(last);
    };
    // A path chosen in the panel is let go by choosing it again.
    const pick = (id) => choosePath("panel", id, id === path ? ALL : id);
    const words = { t, say, back, path, pick };
    const panel = get("panel");
    panel.setAttribute("aria-label", t(spot ? "details" : "path.title"));
    panel.style.setProperty("--room", spot ? `${room.height}px` : "100%");
    panel.replaceChildren(
      ...(spot ? itemDetails(doc, root.map, item, spot, words) : pathList(doc, root.map, words)),
    );
  }

  function choosePath(place, id, next = id) {
    path = next;
    draw();
    [...get(place).querySelectorAll("button")]
      .find((button) => button.dataset.pathId === id)
      ?.focus({ preventScroll: true });
  }

  function drawChips() {
    const choices = [ALL, ...root.map.paths.map(({ id }) => id)];
    const chips = choices.map((id) => {
      const pressed = String(id === path);
      const attrs = { type: "button", class: "desk-chip", "data-path-id": id };
      const chip = h(
        doc,
        "button",
        { ...attrs, "aria-pressed": pressed },
        t(`path.${id || "all"}`),
      );
      chip.onclick = () => choosePath("paths", id);
      return chip;
    });
    get("paths").setAttribute("aria-label", t("path.title"));
    get("paths").replaceChildren(...chips);
  }

  function draw() {
    const shown = view ?? (roomy && !roomy.matches ? "list" : "map");
    doc.title = t("title");
    get("title").textContent = root ? say(root.map.mac.label) : t("title");
    refresh.textContent = t(state === "denied" ? "allow" : root ? "refresh" : "collect");
    refresh.disabled = !supported || state === "loading" || state === "scanning";
    status();
    const panel = trouble();
    // With nothing read yet it has the page to itself, else it stands over the last reading.
    const look = root ? "panel" : "page";
    showError(/** @type {HTMLElement} */ (get("trouble")), panel && { ...panel, look });
    get("views").hidden = !root;
    get("map").hidden = !root || shown !== "map";
    get("list").hidden = !root || shown === "map";
    get("spatial").hidden = shown !== "spatial";
    get("hierarchy").hidden = shown !== "list";
    if (!root) return;
    get("views").setAttribute("aria-label", t("views"));
    for (const tab of get("views").children) {
      tab.textContent = t(`view.${tab.dataset.view}`);
      tab.setAttribute("aria-pressed", String(tab.dataset.view === shown));
    }
    for (const key of get("legend").children)
      key.lastElementChild.textContent = t(`legend.${key.dataset.key}`);
    drawList();
    if (shown === "spatial") scene.draw(root, selected);
    if (spot && !root.map.branches.some(({ cells, id }) => holds(spot, id, cells)))
      spot = undefined;
    drawChips();
    drawPanel();
    map.mark({ spot, path });
  }

  const holds = (id, branch, cells) =>
    id === root.map.mac.id ||
    id === `hub.${branch}` ||
    [...cells, ...root.map.outside].some((it) => it.id === id);

  async function read() {
    if (!supported || state === "loading" || state === "scanning") return;
    const askAgain = state === "denied";
    state = "loading";
    draw();
    const early = (next) => {
      if (controller.signal.aborted) return;
      state = "scanning";
      // The last scan's networks stay until this one is done, and so does the one that is chosen.
      const { children = [] } = index.get("wifi")?.item ?? {};
      const network = next.children.find((item) => item.id === "network");
      network?.children.find((item) => item.id === "wifi")?.children.push(...children);
      take(next);
      redraw();
    };
    try {
      take(await collect(controller.signal, askAgain, early));
      updated = new Date();
      state = "updated";
    } catch (/** @type {any} */ error) {
      state = error.message === "denied" ? "denied" : "failed";
      problem = error.message === "failed" ? error.cause : error;
      updated ??= root && new Date();
    }
    if (!controller.signal.aborted) redraw();
  }

  /** The map is drawn for the room it has, and has none while it is hidden. */
  function redraw() {
    draw();
    map.draw();
  }

  let due;
  const resized = () => {
    if (due) return;
    due = win.requestAnimationFrame(() => {
      due = undefined;
      map.draw();
    });
  };
  // With the panel below it the stage keeps its height, so it does not tell the window's.
  const observer = win.ResizeObserver && new win.ResizeObserver(resized);
  observer?.observe(get("stage"));
  win.addEventListener("resize", resized);
  roomy?.addEventListener("change", redraw);
  for (const tab of get("views").children)
    tab.onclick = () => {
      view = tab.dataset.view;
      redraw();
    };
  const onKey = (event) => {
    if (event.key !== "Escape" || !spot || get("map").hidden) return;
    const last = spot;
    spot = undefined;
    draw();
    map.focus(last);
  };
  doc.addEventListener("keydown", onKey);
  refresh.onclick = read;
  draw();
  if (supported)
    allowed().then(
      (may) => may && !controller.signal.aborted && state === "ready" && read(),
      () => {},
    );
  return {
    draw: redraw,
    dispose() {
      controller.abort();
      scene.dispose();
      observer?.disconnect();
      win.removeEventListener("resize", resized);
      roomy?.removeEventListener("change", redraw);
      doc.removeEventListener("keydown", onKey);
      if (due) win.cancelAnimationFrame(due);
      refresh.onclick = null;
    },
  };
}
