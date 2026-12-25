// Universal view sources (specs/view/v0/universal.schema.json, ADR 0087): every source answers the
// same document, read here from YAML or JSON. Inline data as written; an asset from the app's own
// folder (the frame's fetch, no permission); a URL through net.fetch and a desk file through fs.read
// under the narrowest grant for them; another app's command through cmd.invoke; the item index
// through data.query, each item turned into an entry.
import type {
  BridgeMethod,
  Item,
  ItemPage,
  ItemQuery,
  ParamsOf,
  ResultOf,
  UniversalData,
  UniversalEntry,
  UniversalSource,
  ViewFor,
} from "@endue-ai/bridge";
import { parseYaml } from "./yaml";

/** A document that is not the universal data format, with where it breaks. */
export class UniversalError extends Error {
  readonly problems: string[];
  constructor(message: string, problems: string[] = []) {
    super(problems.length > 0 ? `${message}: ${problems.join("; ")}` : message);
    this.name = "UniversalError";
    this.problems = problems;
  }
}

/** The most text a source may answer: 8 MiB. */
export const MAX_TEXT = 8 * 1024 * 1024;
const MAX_ENTRIES = 10_000;
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * The universal data a value holds: a document with `entries`, or a bare list of entries. Checks the
 * shape the views rely on; the fields of an entry are the source's own.
 */
export function universalData(value: unknown): UniversalData {
  const doc = Array.isArray(value) ? { entries: value } : value;
  if (!isObject(doc)) throw new UniversalError("Not a universal data document", ["not an object"]);
  const problems: string[] = [];
  const entries = doc.entries;
  if (!Array.isArray(entries)) problems.push("entries: missing, or not a list");
  else {
    if (entries.length > MAX_ENTRIES) problems.push(`entries: more than ${MAX_ENTRIES}`);
    entries.forEach((entry, i) => {
      if (!isObject(entry)) problems.push(`entries/${i}: not an object`);
    });
  }
  if (doc.universal !== undefined && doc.universal !== "v0")
    problems.push(`universal: ${JSON.stringify(doc.universal)} is not v0`);
  if (doc.map !== undefined) {
    if (!isObject(doc.map)) problems.push("map: not an object");
    else
      for (const [role, path] of Object.entries(doc.map))
        if (typeof path !== "string") problems.push(`map/${role}: not a field path`);
  }
  if (problems.length > 0) throw new UniversalError("Not a universal data document", problems);
  return doc as unknown as UniversalData;
}

/** Parse universal data from YAML or JSON text (JSON is YAML). */
export function parseUniversal(text: string): UniversalData {
  if (text.length > MAX_TEXT) throw new UniversalError("The document is larger than 8 MiB");
  let value: unknown;
  try {
    value = parseYaml(text);
  } catch (error) {
    throw new UniversalError(`Not YAML: ${error instanceof Error ? error.message : String(error)}`);
  }
  return universalData(value);
}

const person = (who: { name?: string; email?: string } | undefined) =>
  who?.name ?? who?.email ?? "";

/**
 * The entries of items: the envelope (id, source, kind, title, url, the text in body) plus each
 * kind's fields in the roles they play. An event's start and end; a task's due as its start and its
 * status as its group and status; a message's sender as its author and its time as its start; a
 * file's, note's or record's last change as its start; a run's state as its group and status, its
 * agent as its author, its start and end, its result as its detail and the approval it waits for
 * (ADR 0100), and the rest of its fields as they are: where it works, what it waits for, when it was
 * last active, the runs it shares its folder with and where it is shown (ADR 0542).
 */
export function entriesFromItems(items: readonly Item[]): UniversalEntry[] {
  return items.map((item) => {
    const base: UniversalEntry = {
      id: item.id,
      source: { ...item.source },
      kind: item.kind,
      title: item.title,
      updatedAt: item.updatedAt,
      ...(item.body ? { text: item.body } : {}),
      ...(item.deepLink ? { url: item.deepLink } : {}),
      ...(item.raw ? { raw: item.raw } : {}),
    };
    switch (item.kind) {
      case "event":
        return {
          ...base,
          // A whole day starts on its date; its end stays the instant it ends (the next midnight).
          start: item.allDay ? item.start.slice(0, 10) : item.start,
          end: item.end,
          ...(item.location ? { detail: item.location } : {}),
        };
      case "task":
        return {
          ...base,
          group: item.status,
          status: item.status,
          ...(item.due ? { start: item.due } : {}),
          ...(item.project ? { detail: item.project, tags: [item.project] } : {}),
        };
      case "message":
        return {
          ...base,
          author: person(item.from),
          start: item.receivedAt,
          ...(item.unread ? { status: "unread" } : {}),
          ...(item.body || item.snippet ? { text: item.body ?? item.snippet } : {}),
          ...(item.snippet ? { detail: item.snippet } : {}),
        };
      case "entry":
        return {
          ...base,
          start: item.publishedAt,
          url: item.url,
          detail: item.feed,
          ...(item.summary && !item.body ? { text: item.summary } : {}),
        };
      case "file":
        return { ...base, start: item.modifiedAt, detail: item.path };
      case "metric": {
        const last = item.points[item.points.length - 1];
        const value = last ? `${last.v}${item.unit ? ` ${item.unit}` : ""}` : "";
        return { ...base, ...(last ? { start: last.t } : {}), detail: value };
      }
      case "person":
        return { ...base, detail: item.org ?? item.emails?.[0] ?? "" };
      case "run":
        return {
          ...base,
          group: item.state,
          status: item.state,
          author: item.agent,
          agent: item.agent,
          start: item.startedAt,
          ...(item.endedAt ? { end: item.endedAt } : {}),
          ...(item.result ? { detail: item.result } : {}),
          ...(item.command ? { command: item.command, tags: [item.command] } : {}),
          ...(item.approval ? { approval: item.approval } : {}),
          ...runFields(item),
        };
      default:
        return { ...base, start: item.updatedAt };
    }
  });
}

/** The fields of a run an entry carries as they are, for a view's conditions, lines and actions. */
const RUN_FIELDS = [
  "result",
  "awake",
  "cwd",
  "project",
  "branch",
  "session",
  "access",
  "waitingFor",
  "resumesAt",
  "activeAt",
  "question",
  "shares",
  "open",
] as const;

function runFields(item: Extract<Item, { kind: "run" }>): UniversalEntry {
  return Object.fromEntries(
    RUN_FIELDS.flatMap((field) => (item[field] === undefined ? [] : [[field, item[field]]])),
  );
}

/**
 * Who a load or a run is made for: the caller that opened the view (`onBehalfOf`), and the view
 * itself when a view engine draws it (ADR 0948), which the core checks against its supplier.
 */
export interface UniversalMade {
  onBehalfOf?: string;
  view?: ViewFor;
}

/** What loading a source needs: bridge calls, a command runner, the item index, the frame's fetch. */
export interface UniversalHost {
  appId: string;
  call<M extends BridgeMethod>(method: M, params: ParamsOf<M>): Promise<ResultOf<M>>;
  run(command: string, args?: Record<string, unknown>, options?: UniversalMade): Promise<unknown>;
  query(query: ItemQuery, options?: { view?: ViewFor }): Promise<ItemPage>;
  /** Hear changes to what a query selects; resolves the function that stops. */
  subscribe?(
    query: ItemQuery,
    listener: () => void,
    options?: { view?: ViewFor },
  ): Promise<() => void>;
  fetch?: (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
  /** The frame's address, for assets; location.href by default. */
  base?: string;
  /**
   * Message `id` of the app's catalog in the desk's language, its plural form picked by
   * `params.count` and filled with `params`; undefined when it has none.
   */
  message?(id: string, params?: Record<string, string | number>): string | undefined;
  /** Hear the bridge's events, for facets that follow one (ADR 0544); resolves nothing. */
  events?(listener: (event: { event: string; data: unknown }) => void): () => void;
}

/** An asset's path as the view spec gives it: relative, forward slashes, no `..` segment, no `:`. */
const ASSET = /^(?![/~])(?!.*(^|\/)\.\.(\/|$))[^\\:]+$/;

/**
 * Where an asset of the app lives: under the app's folder, which is the first segment of the
 * frame's path on the desk's scheme (/<app id>/ui/index.html), else next to the frame. An asset
 * is read from there only (ADR 0948): a path that is not in the spec's shape, as written or
 * percent-decoded, or whose address leaves the frame's host or that folder, is a UniversalError.
 */
export function assetUrl(appId: string, asset: string, base: string): string {
  const url = new URL(base);
  const root = `/${encodeURIComponent(appId)}/`;
  const folder = url.pathname.startsWith(root) ? new URL(root, url) : new URL(".", url);
  let decoded: string | undefined;
  try {
    decoded = decodeURIComponent(asset);
  } catch {
    decoded = undefined;
  }
  const outside = new UniversalError(`Not an asset of the app's own folder: ${asset}`);
  if (decoded === undefined || !ASSET.test(asset) || !ASSET.test(decoded)) throw outside;
  const found = new URL(asset, folder);
  if (
    found.protocol !== folder.protocol ||
    found.host !== folder.host ||
    !found.pathname.startsWith(folder.pathname)
  )
    throw outside;
  return found.href;
}

function decode(body: string, encoding: string | undefined): string {
  if (encoding !== "base64") return body;
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Load the document a source answers. A source that cannot be read rejects (UniversalError, or a
 * BridgeCallError for a refused call). */
export async function loadUniversal(
  host: UniversalHost,
  source: UniversalSource,
  /** Who it is made for: the one that opened the view (`onBehalfOf`) and the view drawn. */
  made: UniversalMade = {},
): Promise<UniversalData> {
  const view = made.view ? { view: made.view } : {};
  if ("data" in source) return universalData(source.data);
  if ("items" in source) {
    const page = made.view ? await host.query(source.items, view) : await host.query(source.items);
    return { entries: entriesFromItems(page.items) };
  }
  if ("command" in source) {
    const answer =
      made.onBehalfOf || made.view
        ? await host.run(source.command, source.args, made)
        : await host.run(source.command, source.args);
    return typeof answer === "string" ? parseUniversal(answer) : universalData(answer);
  }
  if ("file" in source) {
    const scope = { permission: "fs:read" as const, paths: [source.file] };
    const params = { path: source.file, encoding: "utf8" as const, scope, ...view };
    const read = await host.call("fs.read", params);
    return parseUniversal(decode(read.content, read.encoding));
  }
  if ("url" in source) {
    const scope = { permission: "net:fetch" as const, hosts: [new URL(source.url).host] };
    const answer = await host.call("net.fetch", { url: source.url, scope, ...view });
    if (answer.status < 200 || answer.status > 299)
      throw new UniversalError(`${answer.status} from ${new URL(source.url).host}`);
    return parseUniversal(decode(answer.body, answer.bodyEncoding));
  }
  const fetcher = host.fetch ?? globalThis.fetch?.bind(globalThis);
  if (!fetcher) throw new UniversalError("This frame cannot fetch its assets");
  const base = host.base ?? globalThis.location?.href ?? "desk-app-surface://localhost/";
  const answer = await fetcher(assetUrl(host.appId, source.asset, base));
  if (!answer.ok) throw new UniversalError(`${answer.status} for ${source.asset}`);
  return parseUniversal(await answer.text());
}
