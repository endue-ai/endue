import type { LocalAgentId, LocalAgentSession, LocalAgentSource } from "@endue-ai/bridge";
import {
  appendSessionRun,
  defineElements,
  nativeSessionRow,
  nativeSessionTurns,
  SessionHistory,
  type SessionRow,
  type SessionTurn,
  sessionKey,
  sessionTool,
  workspacePath,
} from "@endue-ai/ui/elements";
import { showError } from "../../failure";
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { localName } from "../../system/local-ids";
import type { Mounted } from "../views";
import { mountComposer } from "./composer";
import { localText } from "./copy";
import { drawSessionHeader } from "./header";
import { importLine, type Notice } from "./model";
import { runsStrip } from "./runs";
import { sessionControls } from "./session-controls";

const PAGE = 30;
export function localAgentBody(ctx: ShellCtx, agent: LocalAgentId): Mounted {
  defineElements();
  const v = {
    tab: "local" as LocalAgentSource,
    query: "",
    sessions: [] as LocalAgentSession[],
    total: 0,
    projects: [] as { root: string; count: number }[],
    offset: 0,
    loading: false,
    failure: undefined as unknown,
    selected: undefined as SessionRow | undefined,
    source: "local" as LocalAgentSource,
    importing: null as "local" | "archive" | null,
  };
  const reader = document.createElement("desk-agent-session");
  const lang = () => ctx.store.get().lang;
  const tr = (key: Parameters<typeof localText>[1], vars?: Record<string, string | number>) =>
    localText(lang(), key, vars);
  const local = () => ctx.bridge.localAgents;
  const head = h("div", { class: "local-head" });
  const tabs = h("div", { class: "segmented local-tabs", role: "tablist", slot: "navigation" });
  const noticeEl = h("p", { class: "local-notice", role: "status" });
  const troubleEl = h("div", { hidden: true });
  // In the reader, where the list and the conversation would be.
  const unlisted = h("div", { slot: "list-trouble", hidden: true });
  const unread = h("div", { slot: "trouble", hidden: true });
  const runs = h("div", { class: "local-runs" });
  const notice: Notice = (said) => {
    noticeEl.textContent = typeof said === "string" ? said : "";
    noticeEl.hidden = !noticeEl.textContent;
    showError(troubleEl, typeof said === "string" ? null : { look: "compact", ...said });
  };
  const history = new SessionHistory(draw);
  let token = 0,
    selection = 0,
    disposed = false;
  let following: string | undefined;
  let typing: ReturnType<typeof setTimeout> | undefined;
  const live = new Map<string, SessionTurn[]>();
  const target = () => v.selected?.key ?? sessionKey(agent, "new", String(selection));
  const fresh = () => {
    selection++;
    following = undefined;
    v.selected = undefined;
    currentSession = undefined;
    history.clear();
    composer.update();
    draw();
  };
  const composer = mountComposer(
    ctx,
    agent,
    () => v.selected,
    notice,
    fresh,
    target,
    (run) => {
      if (disposed) return;
      const key = target();
      selection++;
      following = run.runId;
      currentSession = undefined;
      v.source = "local";
      v.selected = {
        key,
        title: run.prompt,
        agent,
        agentName: localName(ctx.store.get().localAgents, agent),
        workspace: workspacePath(run.cwd),
        sources: ["local"],
      };
      history.clear();
      if (!live.has(run.runId)) live.set(run.runId, []);
      draw();
      if (run.state !== "running") void load();
    },
  );
  composer.el.slot = "composer";
  let currentSession: LocalAgentSession | undefined;
  const controls = sessionControls(ctx, agent, {
    selected: () => currentSession,
    open: (id) => void openSession(id),
    draw,
    reload: () => void load(),
    notice,
    changed: (session) => {
      if (currentSession?.id === session.id) currentSession = session;
      void load();
    },
  });
  reader.append(tabs, controls.el, unlisted, unread, composer.el);
  const el = h(
    "div",
    { class: "local-view", "data-local-view": agent },
    head,
    noticeEl,
    troubleEl,
    reader,
    runs,
  );
  function sessionRow(s: LocalAgentSession, source: LocalAgentSource): SessionRow {
    const state = ctx.store.get(),
      info = state.localAgents.find((a) => a.id === agent);
    const row = nativeSessionRow(s, localName(state.localAgents, agent), source);
    row.workspace = workspacePath((agent === "claude" ? s.originCwd : s.projectRoot) ?? s.cwd);
    if (s.parentSessionId) row.parent = s.parentSessionId;
    const run = state.localRuns.find((r) => r.agent === agent && r.sessionId === s.id);
    if (!info?.program) row.status = "missing";
    else if (run) row.status = run.state === "running" ? "working" : run.state;
    return row;
  }
  /** The line in place of an empty list; one that could not be read says so in its own panel. */
  function listed(): { listNotice?: string } {
    if (v.failure !== undefined) return { listNotice: "" };
    if (v.sessions.length) return {};
    if (v.loading) return { listNotice: tr("reading") };
    return v.query ? {} : { listNotice: tr(v.tab === "desk" ? "emptyDesk" : "empty") };
  }
  function drawFailures() {
    const retry = () => void load();
    showError(
      unlisted,
      v.failure === undefined
        ? null
        : { title: tr("listFailed"), error: v.failure, retry, look: "compact" },
    );
    const again = () => void history.refresh();
    showError(
      unread,
      history.error
        ? { title: tr("readFailed"), error: history.error, retry: again, look: "compact" }
        : null,
    );
  }
  function draw() {
    if (disposed) return;
    drawFailures();
    const bridge = local(),
      state = ctx.store.get(),
      current = following && state.localRuns.find((r) => r.runId === following);
    const shown = v.selected;
    if (current && current.sessionId && shown && !shown.nativeId) {
      shown.nativeId = current.sessionId;
      shown.key = sessionKey(agent, "local", current.sessionId);
      composer.update(true);
    }
    const row = history.result
      ? sessionRow(history.result.session, v.source)
      : shown && { ...shown };
    if (row && current) row.status = current.state === "running" ? "working" : current.state;
    const turns = nativeSessionTurns(history.result?.messages ?? []);
    for (const r of [...state.localRuns].reverse()) {
      if (
        r.agent !== agent ||
        !(r.runId === following || (shown?.nativeId && r.sessionId === shown.nativeId))
      )
        continue;
      if (r.state === "running" || r.state === "failed" || live.has(r.runId))
        appendSessionRun(turns, r, live.get(r.runId) ?? []);
    }
    controls.draw();
    const layout = controls.layout?.();
    reader.view = {
      lang: lang(),
      now: ctx.wall(),
      rows: v.sessions.map((s) => sessionRow(s, v.tab)),
      selected: row,
      ordered: Boolean(layout),
      groupByFolder: layout?.groupBy !== "none",
      ...(agent === "codex"
        ? {
            projects: v.projects,
            newInProject(root: string) {
              composer.setFolder(root);
            },
            projectAction: (root: string) =>
              tr("newProjectChat", { project: root.split(/[\\/]/).filter(Boolean).at(-1) ?? root }),
            moreInProject(root: string) {
              if (!v.loading) void load(true, root);
            },
            moreLabel: (count: number) => tr("more", { n: count }),
          }
        : {}),
      turns,
      onNew: fresh,
      ...listed(),
      ...(history.error
        ? { notice: "" }
        : history.loading && !history.result
          ? { notice: tr("reading") }
          : {}),
      empty: shown ? undefined : tr("pick"),
      older: history.older,
      onOlder: () => void history.more(),
      pages:
        v.total > v.sessions.length
          ? [{ id: v.tab, label: tr("more", { n: v.total - v.sessions.length }) }]
          : [],
      onPage: () => {
        if (!v.loading) void load(true);
      },
      onSelect: (r) => {
        const s = v.sessions.find((s) => s.id === r.nativeId);
        if (s) pick(s);
      },
      onQuery: (q) => {
        clearTimeout(typing);
        v.query = q;
        typing = setTimeout(() => void load(), 200);
      },
      onPreview: async (r) =>
        r.nativeId && bridge
          ? nativeSessionTurns((await bridge.transcript(agent, r.nativeId, 200)).messages)
          : [],
    };
  }
  async function load(more = false, project?: string) {
    const bridge = local();
    if (!bridge) return;
    const mine = ++token;
    v.loading = true;
    v.failure = undefined;
    draw();
    try {
      const layout = controls.layout?.();
      const page = await bridge.sessions(agent, {
        ...(layout ? { sortBy: layout.sortBy, direction: layout.direction } : {}),
        ...(controls.activity
          ? {
              hideReviews: !controls.activity.get().showReviews,
              ...(project ? { project } : {}),
            }
          : {}),
        from: v.tab,
        ...(v.query ? { query: v.query } : {}),
        offset: project
          ? v.sessions.filter((s) => (s.projectRoot ?? s.cwd) === project).length
          : more
            ? v.offset
            : 0,
        limit: PAGE,
      });
      if (mine !== token) return;
      const sessions = more ? [...v.sessions, ...page.sessions] : page.sessions;
      v.sessions = [...new Map(sessions.map((session) => [session.id, session])).values()];
      if (!project) {
        v.offset = (more ? v.offset : 0) + page.sessions.length;
        v.total = page.total;
        v.projects = page.projects ?? [];
      }
      const id = v.selected?.nativeId;
      if (following && id) currentSession = v.sessions.find((s) => s.id === id) ?? currentSession;
      if (
        following &&
        id &&
        !history.result &&
        !history.loading &&
        v.sessions.some((s) => s.id === id)
      )
        void history.open((limit) => bridge.transcript(agent, id, limit));
    } catch (err) {
      if (mine !== token) return;
      v.failure = err;
    }
    v.loading = false;
    draw();
  }
  function pick(session: LocalAgentSession, source = v.tab) {
    const bridge = local();
    if (!bridge) return;
    selection++;
    following = undefined;
    currentSession = session;
    controls.activity?.markSession(session.id);
    controls.activity?.updatePin(session);
    v.selected = sessionRow(session, source);
    v.source = source;
    composer.update();
    void history.open((limit) => bridge.transcript(agent, session.id, limit));
  }
  async function openSession(id: string) {
    const found = v.sessions.find((s) => s.id === id);
    if (found) {
      pick(found);
      return;
    }
    const mine = ++selection;
    try {
      const result = await local()?.transcript(agent, id, 200);
      if (mine === selection && result)
        pick(result.session, result.session.archived ? "archive" : "local");
    } catch (err) {
      if (mine === selection) notice({ title: tr("readFailed"), error: err });
    }
  }
  async function importFrom(from: "local" | "archive"): Promise<void> {
    const bridge = local();
    if (!bridge || v.importing) return;
    v.importing = from;
    notice(tr("importing"));
    drawHead();
    try {
      const result = await bridge.import(agent, from);
      notice(importLine(lang(), result));
    } catch (error) {
      notice({ title: tr("importFailed"), error, retry: () => void importFrom(from) });
    }
    v.importing = null;
    drawHead();
    void load();
  }

  function drawHead() {
    drawSessionHeader(ctx, agent, head, tabs, v.tab, v.importing, importFrom, (tab) => {
      if (v.tab === tab) return;
      v.tab = tab;
      v.offset = 0;
      v.sessions = [];
      v.total = 0;
      drawHead();
      void load();
    });
  }
  function drawRuns() {
    render(runs, () => runsStrip(ctx, agent, (id) => void openSession(id), notice, composer.retry));
  }
  let due = false;
  /** Once for all an event changed: a run's step is heard here and changes the store too. */
  const drawSoon = () => {
    if (due) return;
    due = true;
    queueMicrotask(() => {
      due = false;
      draw();
    });
  };
  const counts = ctx.store.watch(
    (s) => [s.lang, s.localAgents.find((a) => a.id === agent)],
    () => {
      drawHead();
      composer.update();
      drawSoon();
    },
  );
  const watchRuns = ctx.store.watch(
    (s) => [s.lang, s.erisRuns, s.localRuns.filter((r) => r.agent === agent)],
    () => {
      drawRuns();
      composer.update();
      drawSoon();
    },
  );
  const off = local()?.onEvent((event) => {
    if (event.kind !== "run" || event.data.agent !== agent) return;
    const e = event.data;
    if (e.kind === "tool" || e.kind === "text") {
      const parts = live.get(e.runId) ?? [];
      parts.push({
        id: `${e.runId}:${parts.length}`,
        ...(e.kind === "tool"
          ? sessionTool(e.tool ?? "Tool", e.detail ?? "")
          : { role: "assistant", text: e.text ?? "" }),
      });
      live.set(e.runId, parts);
      drawSoon();
    } else if (["done", "failed", "stopped"].includes(e.kind)) {
      if (v.selected?.nativeId && e.run?.sessionId === v.selected.nativeId) void history.refresh();
      if (live.size > 50) {
        const retained = new Set(ctx.store.get().localRuns.map((r) => r.runId));
        for (const id of live.keys()) if (!retained.has(id)) live.delete(id);
      }
      void load();
    }
  });
  drawHead();
  notice("");
  drawRuns();
  draw();
  void load();
  return {
    el,
    off: () => {
      disposed = true;
      token++;
      selection++;
      history.clear();
      clearTimeout(typing);
      controls.off();
      composer.off();
      counts();
      watchRuns();
      off?.();
    },
  };
}
