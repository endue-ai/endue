/**
 * An agent's documents in the window's Studio inspector (ADR 0746), without a DOM: the list read,
 * the document being added, edited (its latest text read first), opened or asked about before it is
 * deleted, and each change sent with the version read. A change on a document that moved on says
 * so and reads the list again; any other failure says why and keeps what the person wrote.
 */
import type { StudioDocument } from "@endue-ai/bridge";
import type { StudioDocumentChange, StudioKnowledgeBridge } from "../../../bridge/types";

/** endue AI's limit on one document's text, in bytes. */
export const MAX_TEXT = 512 * 1024;

export interface DocumentDraft {
  title: string;
  content: string;
}

export interface KnowledgeState {
  list: { state: "reading" | "read" | "failed"; items: StudioDocument[]; failure: string };
  adding?: DocumentDraft;
  /** The document being edited: its draft once its text is read. */
  editing?: { id: string; version: number; draft?: DocumentDraft };
  /** The document opened read only: its text once read. */
  viewing?: { id: string; title: string; content?: string };
  deleting?: string;
  busy: boolean;
  failure: string;
  /** The last change met a document that moved on. */
  conflict: boolean;
}

export interface KnowledgeControl {
  state(): KnowledgeState;
  read(): Promise<void>;
  adding(on: boolean): void;
  /** The draft as the person types it; nothing is drawn again. */
  type(field: keyof DocumentDraft, value: string): void;
  add(): Promise<void>;
  edit(doc: StudioDocument | undefined): Promise<void>;
  save(): Promise<void>;
  open(doc: StudioDocument | undefined): Promise<void>;
  change(doc: StudioDocument, change: StudioDocumentChange): Promise<void>;
  askDelete(id: string | undefined): void;
  remove(doc: StudioDocument): Promise<void>;
}

const why = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));
const conflicted = (reason: unknown) =>
  (reason as { code?: unknown } | null)?.code === "already_exists";

/** How many bytes the text takes, as endue AI counts it. */
export const bytesOf = (text: string) => new TextEncoder().encode(text).length;

export function knowledgeControl(
  knowledge: StudioKnowledgeBridge,
  agentId: string,
  changed: () => void,
): KnowledgeControl {
  let s: KnowledgeState = {
    list: { state: "reading", items: [], failure: "" },
    busy: false,
    failure: "",
    conflict: false,
  };
  const set = (next: Partial<KnowledgeState>) => {
    s = { ...s, ...next };
    changed();
  };

  async function read() {
    set({ list: { ...s.list, state: "reading", failure: "" } });
    try {
      set({ list: { state: "read", items: await knowledge.list(agentId), failure: "" } });
    } catch (reason) {
      set({ list: { state: "failed", items: [], failure: why(reason) } });
    }
  }

  async function run(send: () => Promise<unknown>, after: Partial<KnowledgeState> = {}) {
    if (s.busy) return;
    set({ busy: true, failure: "", conflict: false });
    try {
      await send();
    } catch (reason) {
      set({
        busy: false,
        failure: conflicted(reason) ? "" : why(reason),
        conflict: conflicted(reason),
      });
      if (conflicted(reason)) await read();
      return;
    }
    set({ busy: false, ...after });
    await read();
  }

  const text = async (doc: StudioDocument) => {
    if (!doc.latestVersionId) return { title: doc.title, content: "" };
    return knowledge.read(agentId, doc.id, doc.latestVersionId);
  };

  return {
    state: () => s,
    read,
    adding: (on) =>
      set(
        on
          ? { adding: { title: "", content: "" }, failure: "" }
          : { adding: undefined, failure: "" },
      ),
    type(field, value) {
      if (s.adding) s = { ...s, adding: { ...s.adding, [field]: value } };
      else if (s.editing?.draft)
        s = { ...s, editing: { ...s.editing, draft: { ...s.editing.draft, [field]: value } } };
    },
    async add() {
      const draft = s.adding;
      if (!draft?.title.trim() || !draft.content.trim() || bytesOf(draft.content) > MAX_TEXT)
        return;
      await run(() => knowledge.add(agentId, draft.title.trim(), draft.content), {
        adding: undefined,
      });
    },
    async edit(doc) {
      if (!doc) {
        set({ editing: undefined, failure: "" });
        return;
      }
      set({ editing: { id: doc.id, version: doc.version }, viewing: undefined, failure: "" });
      try {
        const read = await text(doc);
        if (s.editing?.id === doc.id)
          set({
            editing: {
              ...s.editing,
              draft: { title: read.title || doc.title, content: read.content },
            },
          });
      } catch (reason) {
        set({ editing: undefined, failure: why(reason) });
      }
    },
    async save() {
      const editing = s.editing;
      const draft = editing?.draft;
      if (
        !editing ||
        !draft?.title.trim() ||
        !draft.content.trim() ||
        bytesOf(draft.content) > MAX_TEXT
      )
        return;
      await run(
        () =>
          knowledge.save(agentId, editing.id, draft.title.trim(), draft.content, editing.version),
        { editing: undefined },
      );
    },
    async open(doc) {
      if (!doc) {
        set({ viewing: undefined });
        return;
      }
      set({ viewing: { id: doc.id, title: doc.title }, editing: undefined, failure: "" });
      try {
        const read = await text(doc);
        if (s.viewing?.id === doc.id) set({ viewing: { ...s.viewing, content: read.content } });
      } catch (reason) {
        set({ viewing: undefined, failure: why(reason) });
      }
    },
    change: (doc, change) => run(() => knowledge.update(agentId, doc.id, change, doc.version)),
    askDelete: (id) => set({ deleting: id, failure: "" }),
    remove: (doc) =>
      run(() => knowledge.remove(agentId, doc.id, doc.version), { deleting: undefined }),
  };
}
