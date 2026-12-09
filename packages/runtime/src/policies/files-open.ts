/**
 * Which app opens a file, and under which name (desk.files, #162 findings 10 and 12). The rules
 * (`contributes.files`, auto-mode-alist) name the opener; a file no rule names opens in the desk's
 * fallbacks, as Emacs's fundamental-mode: a name without an extension (README, Makefile, .zshrc) as
 * text first, then `desk.files.fallback`, whose view reads the format from the first bytes and shows
 * the file's details when it cannot show the file. One file is one buffer: its path is made one
 * spelling before the buffer is named.
 */
import { baseName } from "../buffers";
import type { AgentSpec, CommandCaller } from "../commands";
import { globMatch, type PolicySet } from "../policy";

/**
 * The opener for `path`: the first rule whose pattern matches the file name (or the whole path) as
 * written; when none does, the first that matches it in any case, as Emacs's auto-mode-case-fold
 * (`IMG_0001.JPG` opens with a `*.jpg` rule, while `*.Z` still wins for `x.Z` over an earlier `*.z`).
 */
export function opener(rules: PolicySet["files"], path: string): string | undefined {
  const name = baseName(path);
  const subject = (pattern: string) => (pattern.includes("/") ? path : name);
  const exact = rules.find((rule) => globMatch(rule.pattern, subject(rule.pattern)));
  const folded = (pattern: string) =>
    globMatch(pattern.toLowerCase(), subject(pattern).toLowerCase());
  return (exact ?? rules.find((rule) => folded(rule.pattern)))?.app;
}

/** Whether a file name has an extension: a dot after its first character (`.zshrc` has none). */
export const hasExtension = (name: string) => name.lastIndexOf(".") > 0;

/**
 * The apps that may open `path`, to try in turn: the one its rule names; for a file no rule
 * names, the text opener (the app `.txt` files open with) when the name has no extension, then
 * `fallback`. Only installed apps; none when nothing may open it.
 */
export function openers(
  rules: PolicySet["files"],
  path: string,
  fallback: string,
  installed: (app: string) => boolean,
): string[] {
  const ruled = opener(rules, path);
  if (ruled) return [ruled];
  const text = hasExtension(baseName(path)) ? undefined : opener(rules, `${path}.txt`);
  const tried = [text, fallback].filter((p): p is string => !!p && installed(p));
  return [...new Set(tried)];
}

/**
 * `path` in one spelling, as desk-core normalizes a bridge path: `${home}` as `~`, empty and `.`
 * segments dropped, `..` taken back, no trailing slash. A path with no root, or whose `..` would
 * leave it, stays as it was given.
 */
export function onePath(path: string): string {
  const given = path.replace(/^\$\{home\}(?=\/|$)/, "~");
  const root = /^(\/|~(?=\/|$)|[A-Za-z]:(?=\/|$)|\$\{[a-z]+\}(?=\/|$))/.exec(given)?.[1];
  if (root === undefined) return path;
  const segments: string[] = [];
  for (const segment of given.slice(root.length).split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment !== "..") segments.push(segment);
    else if (segments.pop() === undefined) return path;
  }
  if (segments.length === 0) return root;
  return `${root === "/" ? "" : root}/${segments.join("/")}`;
}

/** What the host's file picker lets the person choose: the files with one of `extensions`. */
export interface FileFilter {
  name: string;
  extensions: string[];
}

/**
 * The files `app` opens, for a picker it asks for. Undefined, so any file, when it opens none or a
 * rule of it (`.env.*`) names more than a file name's ending.
 */
export function filterFor(
  rules: PolicySet["files"],
  app: { id: string; manifest?: { name?: string } } | undefined,
): FileFilter | undefined {
  const own = rules.filter((rule) => rule.app === app?.id);
  const extensions = own.flatMap((rule) => /^\*[^*?/]*\.([^.*?/]+)$/.exec(rule.pattern)?.[1] ?? []);
  if (!app || own.length === 0 || extensions.length < own.length) return undefined;
  return { name: app.manifest?.name ?? app.id, extensions: [...new Set(extensions)] };
}

/**
 * Whether an open is the person's own choice, which answers the opener's ask for the file: the desk's
 * own (keys, the palette, the file picker, a restored session), a file the person picked in the
 * picker an app asked for (`picked`), or an open the core authenticated on the person's behalf. The
 * last two always use the desk's rule-selected opener.
 */
export function personChose(
  from: CommandCaller,
  named: string | undefined,
  picked = false,
): boolean {
  const { caller } = from;
  if (caller === undefined) return true;
  if (named !== undefined) return false;
  return from.fileOpenGranted === true || (picked && !/^(agent|mcp):/.test(caller));
}

/**
 * The read scope an opener carries for a file: its whole folder, as the openers ask; the file alone
 * when that folder is a root or the home folder (ADR 0437), so opening a file there never lends a
 * app every file under it.
 */
export const folderRead = (path: string) => {
  const folder = path.slice(0, path.lastIndexOf("/"));
  const wide = /^(~|\$\{home\}|[A-Za-z]:)?$/.test(folder) || folder === "/";
  return {
    permission: "fs:read" as const,
    paths: [wide ? path : `${folder}/**`],
  };
};

/** What agents read of desk.files.open (ADR 0088). */
export const OPEN_FOR_AGENTS: AgentSpec = {
  description:
    "Open a file on the desk for the person, in the app that opens its kind (app names another); answers its buffer id.",
  args: {
    type: "object",
    properties: {
      path: { type: "string", minLength: 1, description: "A bridge path, such as ~/Notes/a.md" },
      app: { type: "string", minLength: 1 },
    },
  },
};
