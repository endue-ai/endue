import "./work.css";
import { type Child, h, render } from "../../shell/dom";
import { action, type Words, workText } from "./controls";
import { details } from "./details";
import { lists } from "./lists";
import { type Data, type Filters, type Lang, type Route, readView } from "./state";
import type { WorkClient } from "./types";
export interface Controls {
  api: WorkClient;
  space: string;
  rooms: () => readonly { id: string; name: string }[];
  w: Words;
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
    error = "",
    note = "",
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
    note = "";
    void read();
  }
  async function read() {
    const generation = ++turn;
    busy = true;
    error = "";
    data = undefined;
    draw();
    try {
      const found = await readView(api, space, route, { ...f }, Boolean(note));
      if (live && generation === turn) {
        data = found;
        refreshRequired = false;
      }
    } catch (e) {
      if (live && generation === turn) {
        error = String(e instanceof Error ? e.message : e);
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
    error = "";
    note = "";
    draw();
    try {
      const next = await send();
      if (!live || generation !== turn) return;
      if (next) route = next;
      c.draft = {};
      keyFor = "";
    } catch (e) {
      if (!live || generation !== turn) return;
      note = `${String(e instanceof Error ? e.message : e)} ${w("recovery")}`;
      refreshRequired = true;
    }
    if (live && generation === turn) await read();
  }
  function draw() {
    if (!live) return;
    render(el, () => {
      const nav = (k: "list" | "results" | "attention" | "insights", word: Parameters<Words>[0]) =>
        action(w(word), k, () => go({ view: k }), busy);
      const nodes: Child[] = [
        h(
          "nav",
          { class: "endue-actions" },
          nav("list", "work"),
          nav("results", "results"),
          nav("attention", "attention"),
          data?.access.audit && nav("insights", "insights"),
        ),
      ];
      if (note || error)
        nodes.push(
          h(
            "div",
            { class: "desk-error", role: "alert" },
            note,
            error && h("p", {}, `${w("readError")} ${error}`),
            action(w("refresh"), "refresh", () => void read(), busy),
          ),
        );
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
