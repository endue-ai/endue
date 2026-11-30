/** Space documents in the in-process browser fixture. The installed shell uses the Rust client. */
import { StubError } from "@endue-ai/bridge";
import type {
  Access,
  DocumentClient,
  RevisionBody,
  SpaceDocument,
} from "../surface/space-documents/types";

export function fixtureDocuments(
  authorize: (space: string) => void,
  now: () => string,
): DocumentClient {
  const spaces = new Map<string, Map<string, SpaceDocument>>(),
    past = new Map<string, RevisionBody[]>();
  let next = 0;
  const rows = (space: string) => {
    authorize(space);
    let table = spaces.get(space);
    if (!table) {
      table = new Map();
      spaces.set(space, table);
    }
    return table;
  };
  const get = (s: string, id: string) => {
    const doc = rows(s).get(id);
    if (!doc) throw new StubError("not_found", "Document not found");
    return doc;
  };
  const check = (d: SpaceDocument, n: number) => {
    if (d.revision !== n)
      throw new StubError("already_exists", "The document revision has changed.");
  };
  const copy = <T>(v: T): T => structuredClone(v);
  const apply = (d: SpaceDocument, a: Access) => {
    if (a.visibility) d.visibility = a.visibility;
    if (a.post_policy) d.post_policy = a.post_policy;
    if (a.people) d.people = a.people.map((user_id) => ({ user_id, display_name: user_id }));
    if (d.visibility === "public") delete d.people;
  };
  const remember = (d: SpaceDocument) => {
    const revisions = past.get(d.id) ?? [];
    revisions.unshift({
      document_id: d.id,
      revision: d.revision,
      title: d.title,
      body: d.body,
      created_at: d.updated_at,
    });
    past.set(d.id, revisions);
    return copy(d);
  };
  const revision = (s: string, id: string, n: number) => {
    get(s, id);
    const row = past.get(id)?.find((r) => r.revision === n);
    if (!row) throw new StubError("not_found", "Revision not found");
    return copy(row);
  };
  return {
    async people(s) {
      authorize(s);
      return {
        viewerId: "usr_fixture",
        people: [
          { user_id: "usr_fixture", display_name: "Desk member" },
          { user_id: "usr_teammate", display_name: "Space teammate" },
        ],
      };
    },
    async list(s, q) {
      const needle = q.q?.toLowerCase();
      const matching = [...rows(s).values()]
        .filter(
          (d) =>
            d.status === q.status &&
            (!needle ||
              d.title.toLowerCase().includes(needle) ||
              d.body.toLowerCase().includes(needle)),
        )
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return {
        items: matching
          .slice(q.offset, q.offset + q.limit)
          .map((d) => ({ ...copy(d), excerpt: d.body.slice(0, 120) })),
        total: matching.length,
        can_create: true,
        can_manage: true,
      };
    },
    async get(s, id) {
      return copy(get(s, id));
    },
    async create(s, fields) {
      const table = rows(s);
      const doc: SpaceDocument = {
        id: `doc_desk_${++next}`,
        space_id: s,
        title: fields.title,
        body: fields.body ?? "",
        icon: fields.icon ?? null,
        status: "active",
        visibility: "public",
        post_policy: "members",
        updated_at: now(),
        can_edit: true,
        can_manage: true,
        created_by: { kind: "user", user_id: "usr_fixture" },
        revision: 1,
      };
      apply(doc, fields);
      table.set(doc.id, doc);
      return remember(doc);
    },
    async edit(s, id, edit) {
      const d = get(s, id);
      check(d, edit.base_revision);
      if (edit.title !== undefined) d.title = edit.title;
      if (edit.body !== undefined) d.body = edit.body;
      if (edit.icon !== undefined) d.icon = edit.icon;
      d.revision++;
      d.updated_at = now();
      return remember(d);
    },
    async settings(s, id, access) {
      const d = get(s, id);
      apply(d, access);
      return copy(d);
    },
    async history(s, id) {
      const d = get(s, id);
      return { current_revision: d.revision, items: copy(past.get(id) ?? []) };
    },
    async revision(s, id, n) {
      return revision(s, id, n);
    },
    async restoreRevision(s, id, n, base) {
      const d = get(s, id);
      check(d, base);
      const v = revision(s, id, n);
      d.title = v.title;
      d.body = v.body;
      d.revision++;
      d.updated_at = now();
      return remember(d);
    },
    async archive(s, id) {
      const d = get(s, id);
      d.status = "archived";
      d.can_edit = false;
      return copy(d);
    },
    async restore(s, id) {
      const d = get(s, id);
      d.status = "active";
      d.can_edit = true;
      return copy(d);
    },
    async remove(s, id) {
      get(s, id);
      rows(s).delete(id);
      past.delete(id);
    },
  };
}
