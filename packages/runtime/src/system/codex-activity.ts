/** Codex pins and notifications follow the Desk user across windows and restarts. */
import type { LocalAgentRun, LocalAgentSession } from "@endue-ai/bridge";
import type { Ctx } from "../shell/actions";
import { localText } from "../surface/local-agent/copy";

const KEY = "codex.activity";
const KEEP = 80;

export interface CodexNotice {
  id: string;
  session?: string;
  title: string;
  preview: string;
  state: "done" | "failed" | "stopped";
  at: string;
  read: boolean;
}

interface Activity {
  pins: LocalAgentSession[];
  notices: CodexNotice[];
  showReviews: boolean;
}

const stores = new WeakMap<Ctx["store"], ReturnType<typeof make>>();
type Change = (activity: Activity) => Activity;

function make(ctx: Ctx) {
  let state: Activity = { pins: [], notices: [], showReviews: false };
  let loaded = false;
  let pending: Change[] = [];
  let writes = Promise.resolve();
  const listeners = new Set<() => void>();
  const storage = ctx.bridge.storage;
  function redraw(): void {
    for (const listen of listeners) listen();
  }
  function persist(): void {
    const snapshot = state;
    writes = writes.then(() => storage?.set(KEY, snapshot)).catch(() => undefined);
  }
  function change(apply: Change): void {
    const next = apply(state);
    if (!loaded) pending.push(apply);
    if (next === state) return;
    state = next;
    if (loaded) persist();
    redraw();
  }

  void Promise.resolve(storage?.get<Activity>(KEY))
    .then(
      (saved) => {
        if (saved) {
          state = pending.reduce((data, apply) => apply(data), {
            pins: Array.isArray(saved.pins) ? saved.pins.slice(0, KEEP) : [],
            notices: Array.isArray(saved.notices) ? saved.notices.slice(0, KEEP) : [],
            showReviews: saved.showReviews === true,
          });
        }
      },
      () => undefined,
    )
    .then(() => {
      loaded = true;
      if (pending.length) persist();
      pending = [];
      redraw();
    });

  function mark(test: (notice: CodexNotice) => boolean): void {
    change((data) =>
      data.notices.some((row) => !row.read && test(row))
        ? {
            ...data,
            notices: data.notices.map((row) => (test(row) ? { ...row, read: true } : row)),
          }
        : data,
    );
  }

  return {
    get: () => state,
    subscribe: (listen: () => void) => {
      listeners.add(listen);
      return () => {
        listeners.delete(listen);
      };
    },
    pin: (session: LocalAgentSession) =>
      change((data) => {
        const other = data.pins.filter((pin) => pin.id !== session.id);
        return {
          ...data,
          pins: other.length < data.pins.length ? other : [session, ...other].slice(0, KEEP),
        };
      }),
    updatePin: (session: LocalAgentSession) =>
      change((data) =>
        data.pins.some((pin) => pin.id === session.id)
          ? { ...data, pins: data.pins.map((pin) => (pin.id === session.id ? session : pin)) }
          : data,
      ),
    showReviews: () => change((data) => ({ ...data, showReviews: !data.showReviews })),
    // If a session was read before storage finished, apply that read to the saved notices too.
    mark: (id: string) => mark((row) => row.id === id),
    markSession: (id: string) => mark((row) => row.session === id),
    markAll: () => mark(() => true),
    record(run: LocalAgentRun) {
      if (run.agent !== "codex" || run.state === "running") return;
      const at = run.endedAt ?? run.startedAt;
      const row: CodexNotice = {
        id: `${run.runId}:${run.startedAt}`,
        ...(run.sessionId ? { session: run.sessionId } : {}),
        at,
        state: run.state,
        read: false,
        title: run.prompt.split("\n")[0]?.slice(0, 160) || "Codex",
        preview: (run.text || (run.sessionBusy ? "" : run.error) || "").trim().slice(0, 260),
      };
      if (state.notices.some((notice) => notice.id === row.id)) return;
      if (run.state !== "stopped")
        ctx.runtime?.notify({
          caller: "desk",
          title: localText(ctx.store.get().lang, run.state === "done" ? "runDone" : "runFailed"),
          level: run.state === "failed" ? "error" : "info",
        });
      change((data) =>
        data.notices.some((notice) => notice.id === row.id)
          ? data
          : {
              ...data,
              notices: [row, ...data.notices].slice(0, KEEP),
            },
      );
    },
  };
}

export function codexActivity(ctx: Ctx): ReturnType<typeof make> {
  const saved = stores.get(ctx.store);
  if (saved) return saved;
  const activity = make(ctx);
  stores.set(ctx.store, activity);
  return activity;
}
