import {
  type StudioProjectRecord as Project,
  type StudioProjectQueue as Queue,
  StubError,
  type StudioProjectTicket as Ticket,
} from "@endue-ai/bridge";
import type { ProjectClient } from "../surface/space-projects/types";

/** In-memory development gateway for the native project screens. The CEF shell uses Core. */
export function fixtureProjects(authorize: (space: string) => Promise<void>): ProjectClient {
  type Group = { project: Project; tickets: Ticket[]; queue: Queue; keys: Map<string, string> };
  const spaces = new Map<string, Map<string, Group>>();
  async function table(s: string) {
    await authorize(s);
    let map = spaces.get(s);
    if (!map) {
      map = new Map();
      spaces.set(s, map);
    }
    return map;
  }
  async function group(s: string, code: string) {
    const g = (await table(s)).get(code);
    if (!g) throw new StubError("not_found", "Project unavailable");
    return g;
  }
  async function item(s: string, key: string) {
    const g = await group(s, key.split("-")[0] ?? "");
    const t = g.tickets.find((t) => t.summary.key === key);
    if (!t?.content) throw new StubError("not_found", "Ticket unavailable");
    return { g, t, c: t.content };
  }
  const copy = <T>(x: T): T => structuredClone(x);
  const now = () => new Date().toISOString();
  function check(actual: number | undefined, expected: number) {
    if (actual !== expected) throw new StubError("already_exists", "The revision changed.");
  }
  return {
    async list(s) {
      return {
        projects: [...(await table(s)).values()].map((g) => copy(g.project)),
        can_create: true,
      };
    },
    async get(s, { code }) {
      return copy((await group(s, code)).project);
    },
    async create(s, { draft: d }) {
      const all = await table(s);
      if (all.has(d.code)) throw new StubError("already_exists", "Project code already exists.");
      const p: Project = {
        id: "pj_" + d.code,
        space_id: s,
        code: d.code,
        name: d.name,
        description: d.description,
        starts_on: d.starts_on,
        ends_on: d.ends_on,
        status: d.status ?? "planned",
        revision: 1,
        code_provisional: false,
        is_default: false,
        created_at: now(),
        updated_at: now(),
        viewer: { can_manage: true, can_close: true, can_create_ticket: true },
      };
      all.set(p.code, {
        project: p,
        tickets: [],
        keys: new Map(),
        queue: {
          waiting: [],
          running: [],
          revision: 1,
          viewer: { can_create: true, can_reorder: true },
        },
      });
      return copy(p);
    },
    async update(s, { code, edit: d }) {
      const all = await table(s),
        g = await group(s, code),
        p = g.project;
      check(p.revision, d.expected_revision);
      if (d.name !== undefined) p.name = d.name;
      if (d.status) p.status = d.status;
      if (d.clearDescription) delete p.description;
      else if (d.description !== undefined) p.description = d.description;
      if (d.clearStart) delete p.starts_on;
      else if (d.starts_on) p.starts_on = d.starts_on;
      if (d.clearEnd) delete p.ends_on;
      else if (d.ends_on) p.ends_on = d.ends_on;
      if (d.code && p.code_provisional) {
        all.delete(code);
        p.code = d.code;
        p.code_provisional = false;
        all.set(p.code, g);
      }
      p.revision++;
      p.updated_at = now();
      return copy(p);
    },
    async close(s, { code, revision }) {
      const g = await group(s, code);
      check(g.project.revision, revision);
      if (g.tickets.some((t) => !t.summary.closed_at))
        throw new StubError("already_exists", "Close the open tickets first.");
      g.project.status = "closed";
      g.project.revision++;
      return copy(g.project);
    },
    async tickets(s, { code, state, kind, cursor, limit = 20 }) {
      const matching = (await group(s, code)).tickets.filter(
        (t) =>
          Boolean(t.summary.closed_at) === (state === "closed") &&
          (!kind || (t.summary.kind ?? "thread") === kind),
      );
      const start = cursor ? matching.findIndex((t) => t.summary.id === cursor) + 1 : 0,
        items = matching.slice(start, start + limit);
      return {
        items: copy(items),
        next_cursor: start + items.length < matching.length ? items.at(-1)?.summary.id : null,
      };
    },
    async ticket(s, { key }) {
      return copy((await item(s, key)).t);
    },
    async createTicket(s, { code, draft: d }) {
      const g = await group(s, code),
        seen = g.keys.get(d.client_request_id);
      if (seen) return copy((await item(s, seen)).t);
      const number = g.tickets.length + 1,
        key = code + "-" + number;
      const t: Ticket = {
        summary: {
          id: "tk_" + key,
          key,
          number,
          project: { id: g.project.id, code },
          column: d.start ? "in_progress" : "todo",
          kind: d.workflow ? "ticket" : undefined,
        },
        content: {
          title: d.title,
          description: d.description,
          revision: 1,
          assignee: d.assignee,
          acceptance: d.acceptance,
          viewer: {
            can_start: !d.start,
            can_close: true,
            can_assign: true,
            can_amend: true,
            can_reorder: true,
          },
        },
      };
      g.tickets.push(t);
      g.keys.set(d.client_request_id, key);
      if (d.workflow) g.queue.waiting.push(key);
      return copy(t);
    },
    async startTicket(s, { key, revision }) {
      const { t, c } = await item(s, key);
      check(c.revision, revision);
      t.summary.column = "in_progress";
      c.revision = revision + 1;
      if (c.viewer) c.viewer.can_start = false;
      return { updated: true };
    },
    async closeTicket(s, { key, revision }) {
      const { t, c } = await item(s, key);
      check(c.revision, revision);
      t.summary.closed_at = now();
      t.summary.column = "done";
      c.revision = revision + 1;
      if (c.viewer) {
        c.viewer.can_start = false;
        c.viewer.can_close = false;
      }
      return { updated: true };
    },
    async assignTicket(s, { key, revision, assignee }) {
      const { c } = await item(s, key);
      check(c.revision, revision);
      c.assignee = assignee;
      c.revision = revision + 1;
      return { updated: true };
    },
    async events(s, { after }) {
      await table(s);
      return { events: [], next_cursor: after ?? "s0", has_more: false };
    },
    async queue(s, { code }) {
      return copy((await group(s, code)).queue);
    },
    async setQueue(s, { code, revision, waiting }) {
      const { queue } = await group(s, code);
      check(queue.revision, revision);
      queue.waiting = [...waiting];
      queue.revision++;
      return copy(queue);
    },
    async setPlan(s, { key, plan }) {
      const { t, c } = await item(s, key);
      check(c.plan?.revision, plan.expected_plan_revision);
      c.plan = {
        revision: plan.expected_plan_revision + 1,
        order: plan.order,
        deps: plan.deps ?? {},
      };
      return copy(t);
    },
    async dispute(s, { key, assumption_id }) {
      const { t, c } = await item(s, key);
      const a = c.assumptions?.find((a) => a.id === assumption_id);
      if (a) a.disputed_at = now();
      return copy(t);
    },
  };
}
