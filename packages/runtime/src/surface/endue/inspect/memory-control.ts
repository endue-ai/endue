/**
 * An agent's memory in the window's Studio inspector (ADR 0743), without a DOM: the page read
 * (matching the search when there is one), the memory being added, edited or asked about before
 * it is deleted, the folded groups, and each change sent to endue AI, after which the page and the
 * board's count are read again. A failure says why and keeps what the person wrote.
 */
import type { StudioMemoryCategory, StudioMemoryItem } from "@endue-ai/bridge";
import type { StudioMemoryBridge, StudioMemoryChange } from "../../../bridge/types";

/** How long the search waits after the last key before it reads. */
export const SEARCH_WAIT = 250;

export interface MemoryDraft {
  category: StudioMemoryCategory;
  key: string;
  text: string;
  pinned: boolean;
}

export interface MemoryState {
  list: {
    state: "reading" | "read" | "failed";
    items: StudioMemoryItem[];
    total: number;
    failure: string;
  };
  query: string;
  adding?: MemoryDraft;
  editing?: { id: string; text: string };
  /** The memory whose Delete was pressed: it asks before it goes. */
  deleting?: string;
  logOpen: boolean;
  archivedOpen: boolean;
  /** A change is on its way. */
  busy: boolean;
  /** Why the last change did not go through; empty when it did. */
  failure: string;
}

export interface MemoryControl {
  state(): MemoryState;
  read(): Promise<void>;
  /** The search as the person types it; it reads once they stop. */
  search(query: string): void;
  adding(on: boolean): void;
  /** The kind of the memory being added: a fact's or a rule's key comes and goes with it. */
  kind(category: StudioMemoryCategory): void;
  /** A field of the memory being added, as typed; nothing is drawn again. */
  type(field: "key" | "text" | "pinned", value: string | boolean): void;
  add(): Promise<void>;
  edit(memory: StudioMemoryItem | undefined): void;
  /** The words being edited, as typed; nothing is drawn again. */
  typeEdit(text: string): void;
  saveEdit(): Promise<void>;
  change(memory: StudioMemoryItem, change: StudioMemoryChange): Promise<void>;
  askDelete(id: string | undefined): void;
  remove(id: string): Promise<void>;
  /** A promise moves on: open to in progress, or to done. */
  advance(memory: StudioMemoryItem, to: "waiting" | "done"): Promise<void>;
  fold(group: "log" | "archived"): void;
  dispose(): void;
}

const why = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

export function memoryControl(
  memories: StudioMemoryBridge,
  agentId: string,
  host: {
    /** A memory changed: the board's count is read again. */
    kept(): Promise<void>;
    changed(): void;
  },
): MemoryControl {
  let s: MemoryState = {
    list: { state: "reading", items: [], total: 0, failure: "" },
    query: "",
    logOpen: false,
    archivedOpen: false,
    busy: false,
    failure: "",
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let disposed = false;
  const set = (next: Partial<MemoryState>) => {
    s = { ...s, ...next };
    if (!disposed) host.changed();
  };

  async function read() {
    const mine = ++generation;
    set({ list: { ...s.list, state: "reading", failure: "" } });
    const query = s.query.trim();
    try {
      const page = await memories.list(agentId, query || undefined);
      if (mine === generation)
        set({ list: { state: "read", items: page.memories, total: page.total, failure: "" } });
    } catch (reason) {
      if (mine === generation)
        set({ list: { state: "failed", items: [], total: 0, failure: why(reason) } });
    }
  }

  /** Send a change; on success read the page and the board's count again. */
  async function run(send: () => Promise<unknown>, after: Partial<MemoryState> = {}) {
    if (s.busy) return;
    set({ busy: true, failure: "" });
    try {
      await send();
    } catch (reason) {
      set({ busy: false, failure: why(reason) });
      return;
    }
    set({ busy: false, ...after });
    await read();
    await host.kept();
  }

  return {
    state: () => s,
    read,
    search(query) {
      s = { ...s, query };
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void read(), SEARCH_WAIT);
    },
    adding: (on) =>
      set(
        on
          ? { adding: { category: "semantic", key: "", text: "", pinned: false }, failure: "" }
          : { adding: undefined, failure: "" },
      ),
    kind(category) {
      if (s.adding) set({ adding: { ...s.adding, category } });
    },
    type(field, value) {
      if (s.adding) s = { ...s, adding: { ...s.adding, [field]: value } };
    },
    async add() {
      const draft = s.adding;
      if (!draft?.text.trim()) return;
      const keyed = draft.category === "semantic" || draft.category === "procedural";
      await run(
        () =>
          memories.create(agentId, {
            category: draft.category,
            text: draft.text.trim(),
            ...(keyed && draft.key.trim() ? { key: draft.key.trim() } : {}),
            ...(draft.pinned ? { pinned: true } : {}),
          }),
        { adding: undefined },
      );
    },
    edit: (memory) =>
      set(
        memory
          ? { editing: { id: memory.id, text: memory.text }, failure: "" }
          : { editing: undefined },
      ),
    typeEdit(text) {
      if (s.editing) s = { ...s, editing: { ...s.editing, text } };
    },
    async saveEdit() {
      const editing = s.editing;
      if (!editing?.text.trim()) return;
      const was = s.list.items.find((m) => m.id === editing.id)?.text;
      if (was === editing.text.trim()) {
        set({ editing: undefined });
        return;
      }
      await run(() => memories.update(agentId, editing.id, { text: editing.text.trim() }), {
        editing: undefined,
      });
    },
    change: (memory, change) => run(() => memories.update(agentId, memory.id, change)),
    askDelete: (id) => set({ deleting: id, failure: "" }),
    remove: (id) => run(() => memories.remove(agentId, id), { deleting: undefined }),
    advance: (memory, to) => run(() => memories.transition(agentId, memory.id, to)),
    fold: (group) =>
      set(group === "log" ? { logOpen: !s.logOpen } : { archivedOpen: !s.archivedOpen }),
    dispose() {
      disposed = true;
      if (timer) clearTimeout(timer);
    },
  };
}
