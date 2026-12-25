// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildGraph, repositories } from "../ui/graph.js";
import { counts, panelFor, timeline } from "../ui/model.js";
import { useMessages } from "../ui/say.js";
import { createView } from "../ui/view.js";
import { catalog, words } from "./english";
import { sample } from "./fixtures";

const graph = buildGraph(sample(), { hub: 20 });
const filters = {
  agents: { claude: true, codex: true, hermes: true },
  kinds: {},
  subagents: true,
  orphans: false,
  shared: 2,
  repo: "",
};
const screen = (selected: string | null, query = "") => ({
  status: "ready",
  message: "",
  problem: "",
  counts: counts(graph),
  repos: repositories(graph),
  filters,
  mode: "graph",
  query,
  scene: undefined,
  only: undefined,
  selected: -1,
  selectedId: selected,
  marked: new Set<number>(),
  panel: panelFor(graph, selected),
  note: undefined,
  days: timeline(graph, new Set(graph.sessions.keys()), selected),
  fitKey: 0,
});

// The page drawn in Korean, then again in German when the desk changes its language: the search
// the person typed stays in its field.
describe("the Knowledge page in the desk's language", () => {
  it("shows Korean, follows a change to German and keeps the typed search", async () => {
    const korean = await words("ko");
    useMessages(korean);
    const root = document.createElement("div");
    document.body.replaceChildren(root);
    let asked = "";
    const noop = () => {};
    const view = createView(root, {
      connect: noop,
      sync: noop,
      select: noop,
      focus: noop,
      mode: noop,
      search: (text: string) => {
        asked = text;
      },
      filter: noop,
      writeNotes: async () => ({ folder: "", written: 0 }),
      openNote: async () => {},
    });
    view.render(screen("ticket:ACME-2001"));
    const ko = catalog("ko");
    expect(root.querySelector(".filters")?.textContent).toBe(ko["filters.title"]);
    expect(root.querySelector<HTMLInputElement>("#kb-search")?.placeholder).toBe(
      ko["search.placeholder"],
    );
    expect(root.querySelector(".panel .actions button")?.textContent).toBe(ko["mode.local"]);
    const search = root.querySelector<HTMLInputElement>("#kb-search") as HTMLInputElement;
    search.value = "ACME";
    search.dispatchEvent(new Event("input"));

    korean.set("de");
    await korean.ready;
    view.words();
    view.render(screen("ticket:ACME-2001", asked));
    const de = catalog("de");
    expect(root.querySelector(".filters")?.textContent).toBe(de["filters.title"]);
    expect(root.querySelector(".panel .actions button")?.textContent).toBe(de["mode.local"]);
    expect(root.querySelector(".panel .stat span")?.textContent).toBe(de["stat.sessions"]);
    expect(root.querySelector<HTMLInputElement>("#kb-search")?.value).toBe("ACME");
    expect(document.documentElement.lang).toBe("de");
    useMessages(await words("en"));
  });

  it("a refusal is said in the desk's language", async () => {
    useMessages(await words("ko"));
    const root = document.createElement("div");
    document.body.replaceChildren(root);
    const noop = () => {};
    const view = createView(root, {
      connect: noop,
      sync: noop,
      select: noop,
      focus: noop,
      mode: noop,
      search: noop,
      filter: noop,
      writeNotes: async () => ({ folder: "", written: 0 }),
      openNote: async () => {},
    });
    view.render({
      ...screen(null),
      status: "error",
      message: "connector.list: permission_denied: endue.knowledge holds no grant",
      problem: "error.denied",
    });
    const panel = root.querySelector(".desk-error-page");
    const said = (part: string) => panel?.querySelector(`.desk-error-${part}`)?.textContent;
    expect(`${said("title")}. ${said("fix")}`).toBe(catalog("ko")["error.denied"]);
    // What the bridge wrote is there for a report, behind Details.
    expect(panel?.querySelector("details:not([open]) pre")?.textContent).toContain(
      "permission_denied",
    );
    useMessages(await words("en"));
  });
});
