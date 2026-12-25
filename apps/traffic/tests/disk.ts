// A folder in memory that answers the bridge's file calls as the desk does, and writes down what was
// asked of it: the app's own folder (the journal's text, the databases' bytes, read a range at a time)
// and files outside it that the open dialog granted one by one.

export const HOME = "~/.endue/traffic";
export const JOURNAL = `${HOME}/journal`;
export const PLACES = `${HOME}/places`;

export const failure = (code: string) => Object.assign(new Error(code), { code });

export type Call = {
  method: string;
  path: string;
  append: boolean;
  there: boolean;
  offset?: number;
  length?: number;
  encoding?: string;
  /** What a copy copies. */
  from?: string;
};

export function createDisk() {
  /** Text files, by path: the journal's. */
  const files = new Map<string, string>();
  /** Files of bytes, by path: the databases in the app's folder, and those outside it. */
  const bytes = new Map<string, Uint8Array>();
  /** Files outside the app's folder that the dialog granted. */
  const granted = new Set<string>();
  const calls: Call[] = [];
  const trash = new Map<string, string>();
  const trashedBytes = new Map<string, Uint8Array>();
  const fails: Record<string, string> = {};
  const size = (text: string) => Buffer.byteLength(text);
  const under = (path: string) =>
    [...files].filter(([name]) => name === path || name.startsWith(`${path}/`));
  const underBytes = (path: string) =>
    [...bytes].filter(([name]) => name === path || name.startsWith(`${path}/`));
  const ours = (scope: { permission?: string; paths?: string[] } | undefined, wanted: string) =>
    scope?.permission === wanted && scope.paths?.join() === `${HOME}/**`;

  /** Whether a scope covers a path: the app's folder, or one granted file outside it. */
  function covers(
    scope: { permission?: string; paths?: string[] } | undefined,
    path: string,
    wanted: string,
  ) {
    if (ours(scope, wanted)) return path.startsWith(`${HOME}/`);
    return wanted === "fs:read" && granted.has(path) && scope?.paths?.join() === path;
  }

  // biome-ignore lint/suspicious/noExplicitAny: the bridge's parameters, one shape per method.
  async function call(method: string, params: any): Promise<any> {
    const { path = params.to, content, append = false, scope, offset, length, encoding } = params;
    const wanted = method === "fs.list" || method === "fs.read" ? "fs:read" : "fs:write";
    if (!covers(scope, path, wanted)) throw failure("permission_denied");
    if (method === "fs.copy" && !covers(params.fromScope, params.from, "fs:read"))
      throw failure("permission_denied");
    const there = files.has(path) || bytes.has(path);
    calls.push({ method, path, append, there, offset, length, encoding, from: params.from });
    if (fails[method]) throw failure(fails[method]);
    if (method === "fs.mkdir") return {};
    if (method === "fs.copy") {
      const from = bytes.get(params.from);
      if (!from) throw failure("not_found");
      if (bytes.has(path)) throw failure("already_exists");
      bytes.set(path, from.slice());
      return {};
    }
    if (method === "fs.write" && encoding === "base64") {
      const part = Uint8Array.from(Buffer.from(content, "base64"));
      const had = bytes.get(path);
      if (append && !had) throw failure("not_found");
      bytes.set(path, had && append ? Uint8Array.from([...had, ...part]) : part);
      return {};
    }
    const found = under(path);
    if (method === "fs.write") {
      if (append && !files.has(path)) throw failure("not_found");
      files.set(path, append ? files.get(path) + content : content);
      return {};
    }
    if (method === "fs.read" && bytes.has(path)) {
      const all = bytes.get(path) ?? new Uint8Array();
      const from = offset ?? 0;
      const part = all.subarray(from, length === undefined ? all.length : from + length);
      return {
        content: Buffer.from(part).toString("base64"),
        encoding: "base64",
        size: all.length,
      };
    }
    const kept = underBytes(path);
    if (found.length === 0 && kept.length === 0) throw failure("not_found");
    if (method === "fs.list")
      return {
        entries: [
          ...found.map(([name, text]) => ({
            name: name.slice(path.length + 1),
            kind: "file",
            size: size(text),
          })),
          ...kept.map(([name, all]) => ({
            name: name.slice(path.length + 1),
            kind: "file",
            size: all.length,
          })),
        ],
      };
    if (method === "fs.read") return { content: files.get(path) };
    if (method !== "fs.trash") throw new Error(`the test's bridge has no ${method}`);
    for (const [name, text] of found) {
      files.delete(name);
      trash.set(name, text);
    }
    for (const [name, all] of kept) {
      bytes.delete(name);
      trashedBytes.set(name, all);
    }
    return {};
  }

  const journal = () => [...files.keys()].filter((name) => name.startsWith(`${JOURNAL}/`)).sort();
  return {
    ...{ call, files, bytes, granted, calls, trash, trashedBytes, fails },
    /** The hours there is a file of, the oldest first. */
    hours: () => journal().map((name) => name.slice(JOURNAL.length + 1, -6)),
    size: () => journal().reduce((sum, name) => sum + size(files.get(name) ?? ""), 0),
    /** Every line of every file, the oldest hour first. */
    lines: () =>
      journal()
        .flatMap((name) => (files.get(name) ?? "").split("\n"))
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line)),
    /** The databases in the app's folder, by name. */
    places: () =>
      [...bytes.keys()]
        .filter((name) => name.startsWith(`${PLACES}/`))
        .map((name) => name.slice(PLACES.length + 1))
        .sort(),
  };
}

export type Disk = ReturnType<typeof createDisk>;
