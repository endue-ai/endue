import "./work.css";
import { type ErrorPanel, failureLine, failureWords } from "../../failure";
import { type Child, h, render } from "../../shell/dom";
import { unchanged } from "../endue/failures";
import { type Words, workText } from "./controls";
import { details } from "./details";
import { lists } from "./lists";
import { type Data, type Filters, type Lang, type Route, readView, type View } from "./state";
import type { WorkClient } from "./types";

/** The panel's places, each with the views under it. */
const PLACES = {
  list: ["list", "new", "item", "run", "history"],
  results: ["results", "result"],
  attention: ["attention"],
  insights: ["insights", "blocked", "audit"],
} satisfies Record<string, View[]>;
export interface Controls {
  api: WorkClient;
  space: string;
  rooms: () => readonly { id: string; name: string }[];
  w: Words;
  /** The desk's language, for how a time is written. */
  lang: Lang;
  f: Filters;
  draft: Record<string, string>;
  go: (view: Route, retain?: boolean) => void;
  draw: () => void;
  reload: () => void;
  key: (fields: unknown) => string;
  write: (send: () => Promise<Route | undefined>) => void;
}
export function spaceWork(
  space: string,
  api: WorkClient,
  lang: Lang,
  rooms: Controls["rooms"] = () => [],
) {
  const el = h("section", { class: "space-workspace-panel", "data-space-work": space });
  let route: Route = { view: "list" };
  let data: Data | undefined,
    live = true,
    turn = 0,
    busy = false,
    trouble: ErrorPanel | undefined,
    // A change that was lost on its way: the state it left is read again before the next one.
    lost: ErrorPanel | undefined,
    refreshRequired = false;
  let keyFor = "",
    requestId = "";
  const f: Filters = {
    page: 1,
    status: "all",
    rooms: "all",
    roomId: "",
    attention: "open",
    days: 7,
  };
  const w: Words = (k, vars) => workText(lang(), k, vars);
  const c: Controls = {
    api,
    space,
    rooms,
    w,
    lang,
    f,
    draft: {},
    go,
    draw,
    reload: () => void read(),
    write: (send) => void write(send),
    key(fields) {
      const signature = JSON.stringify(fields);
      if (signature !== keyFor) {
        keyFor = signature;
        requestId = crypto.randomUUID();
      }
      return requestId;
    },
  };
  function go(next: Route, retain = false) {
    if (!live || busy) return;
    route = next;
    if (!retain) {
      f.page = 1;
      delete f.cursor;
      c.draft = {};
      keyFor = "";
    }
    lost = undefined;
    void read();
  }
  async function read() {
    const generation = ++turn;
    busy = true;
    trouble = undefined;
    data = undefined;
    draw();
    try {
      const found = await readView(api, space, route, { ...f }, lost !== undefined);
      if (live && generation === turn) {
        data = found;
        refreshRequired = false;
      }
    } catch (e) {
      if (live && generation === turn) {
        trouble = { title: w("readError"), error: e, retry: () => void read() };
        refreshRequired = true;
      }
    } finally {
      if (live && generation === turn) {
        busy = false;
        draw();
      }
    }
  }
  async function write(send: () => Promise<Route | undefined>) {
    if (!live || busy || refreshRequired) return;
    const generation = ++turn;
    busy = true;
    trouble = undefined;
    lost = undefined;
    draw();
    try {
      const next = await send();
      if (!live || generation !== turn) return;
      if (next) route = next;
      c.draft = {};
      keyFor = "";
    } catch (e) {
      if (!live || generation !== turn) return;
      const { cause } = failureWords(e, lang());
      lost = { ...unchanged(lang(), e), cause, fix: w("recovery") };
      refreshRequired = true;
    }
    if (live && generation === turn) await read();
  }
  function draw() {
    if (!live) return;
    render(el, () => {
      const nav = (k: keyof typeof PLACES, word: Parameters<Words>[0]) => {
        const here = (PLACES[k] as View[]).includes(route.view);
        return h(
          "button",
          {
            class: `segment${here ? " is-selected" : ""}`,
            type: "button",
            "data-work": k,
            "aria-current": here ? "page" : undefined,
            disabled: busy,
            onClick: () => go({ view: k }),
          },
          w(word),
        );
      };
      const nodes: Child[] = [
        h(
          "nav",
          { class: "segmented", "aria-label": w("work") },
          nav("list", "work"),
          nav("results", "results"),
          nav("attention", "attention"),
          data?.access.audit && nav("insights", "insights"),
        ),
      ];
      if (lost) nodes.push(failureLine(lost));
      if (trouble) nodes.push(failureLine(trouble));
      if (busy) nodes.push(h("span", { role: "status", class: "desk-muted" }, w("loading")));
      if (data && !busy) nodes.push(...lists(c, route, data), ...details(c, route, data));
      return nodes;
    });
  }
  void read();
  return {
    el,
    draw,
    leave: (done: () => void) => done(),
    off() {
      live = false;
      turn++;
      data = undefined;
      el.replaceChildren();
    },
  };
}
