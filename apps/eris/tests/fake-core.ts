// A fake core that keeps conversations as the core does (ADR 0506): newest first, a search over
// titles and lines, the current one, resume, new, delete and export, and the calls the Eris app makes
// around them (settings.get, dialog.save, fs.write, search.replace).
export interface Line {
  kind: "person" | "eris" | "step" | "error";
  text?: string;
  title?: string;
  ok?: boolean;
}
export interface Kept {
  id: string;
  title?: string;
  updatedAt: string;
  lines?: Line[];
}
export interface CoreOptions {
  conversations?: Kept[];
  current?: string;
  /** What settings.get answers for conversations.keep-days; undefined: never set. */
  keepDays?: number;
  /** The path dialog.save answers; null: the person cancels. */
  save?: string | null;
  /** The calls that fail, by method, and with which code. A test may change it between presses. */
  fails?: Record<string, string>;
}
type Call = { method: string; params: Record<string, unknown> };

/** The window's clock: 11 December 2026, noon. */
export const NOW = Date.parse("2026-12-11T12:00:00Z");

export function fakeCore(options: CoreOptions = {}) {
  const calls: Call[] = [];
  let kept = (options.conversations ?? []).map((c) => ({ ...c, lines: [...(c.lines ?? [])] }));
  let current = options.current;
  let made = 0;
  const find = (id: unknown) => {
    const found = kept.find((c) => c.id === id);
    if (!found)
      throw Object.assign(new Error(`no conversation ${String(id)}`), { code: "not_found" });
    return found;
  };
  const described = (c: Kept, match?: string) => ({
    conversationId: c.id,
    title: c.title ?? "",
    startedAt: c.updatedAt,
    updatedAt: c.updatedAt,
    lines: c.lines?.length ?? 0,
    ...(c.id === current ? { current: true } : {}),
    ...(match ? { match } : {}),
  });
  const call = async (method: string, params: Record<string, unknown> = {}) => {
    calls.push({ method, params });
    const code = options.fails?.[method];
    if (code) throw Object.assign(new Error(`${method}: ${code}: refused`), { code });
    switch (method) {
      case "brain.conversations.list": {
        const query = typeof params.query === "string" ? params.query.toLowerCase() : undefined;
        const newest = [...kept].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const found = newest.flatMap((c) => {
          if (!query) return [described(c)];
          if (c.title?.toLowerCase().includes(query)) return [described(c, c.title)];
          const line = c.lines?.find((l) => l.text?.toLowerCase().includes(query));
          return line?.text ? [described(c, line.text)] : [];
        });
        const offset = Number(params.offset ?? 0);
        const limit = Number(params.limit ?? 50);
        const next = offset + limit < found.length ? offset + limit : undefined;
        return {
          conversations: found.slice(offset, offset + limit),
          ...(next ? { next } : {}),
        };
      }
      case "brain.conversations.get": {
        const c = find(params.conversationId);
        return {
          conversation: described(c),
          lines: c.lines?.map((l) => ({ at: c.updatedAt, ...l })),
        };
      }
      case "brain.conversations.resume":
        current = find(params.conversationId).id;
        return { conversation: described(find(current)), continued: false };
      case "brain.conversations.new": {
        const c = { id: `c-new-${++made}`, updatedAt: new Date(NOW).toISOString(), lines: [] };
        kept.push(c);
        current = c.id;
        return { conversation: described(c) };
      }
      case "brain.conversations.delete":
        find(params.conversationId);
        kept = kept.filter((c) => c.id !== params.conversationId);
        if (current === params.conversationId) current = undefined;
        return {};
      case "brain.conversations.export": {
        const c = find(params.conversationId);
        const json = params.format === "json";
        const text = json ? JSON.stringify({ conversation: described(c) }) : `# ${c.title}\n`;
        return { text, fileName: `${c.id}.${json ? "json" : "md"}` };
      }
      case "settings.get":
        return options.keepDays === undefined ? {} : { value: options.keepDays };
      case "dialog.save":
        return options.save === null
          ? { cancelled: true }
          : { cancelled: false, path: options.save ?? "~/Documents/conversation.md" };
      case "fs.write":
        return { bytesWritten: String(params.content).length };
      case "search.replace":
        return {};
      default:
        throw new Error(`Unexpected call ${method}`);
    }
  };
  const bridge = { call, onEvent: () => () => {} };
  return {
    bridge,
    calls,
    called: (method: string) => calls.filter((c) => c.method === method).map((c) => c.params),
    kept: () => kept,
    current: () => current,
  };
}
