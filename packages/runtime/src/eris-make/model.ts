/**
 * What Eris's app and sketch tools take (ADR 0807), checked with a reason a brain can act on, and
 * the app.save request they become: the manifest of a UI app inside `local.` and its one page.
 * Pure.
 */
import type { AppManifest, AppSaveFile, CommandContribution, Permission } from "@endue-ai/bridge";
import { contributionsOf, type MadeCommand, readCommands } from "./made-commands";
import {
  checkMarks,
  type MadePermissions,
  permissionsOf,
  readPermissions,
} from "./made-permissions";
import { type PageRefusals, pageOf } from "./page";
import { fill, TEMPLATES, type TemplateName } from "./templates";

/**
 * The most a page holds, in characters, for an app Eris writes and one a coding agent builds alike
 * (ADR 0952): room for a real larger app (Calendar's script is 241 KB). app.save still keeps an
 * app's files under 2 MiB in all.
 */
export const LIMITS = { name: 60, description: 200, html: 400_000, css: 200_000, js: 600_000 };
export const SIZE = { least: 240, most: 1600 };

/** An app to make, or to change when `app` names one she made. */
export interface MakeArgs {
  name: string;
  description?: string;
  /** A few English words for the id: `todo-list` makes `local.todo-list`. */
  id?: string;
  app?: string;
  template?: TemplateName;
  data: Record<string, unknown>;
  html?: string;
  css?: string;
  js?: string;
  icon?: string;
  width?: number;
  height?: number;
  /** The commands its page answers (#1999); when absent, an app she changes keeps its own. */
  commands?: MadeCommand[];
  /** What it may reach (#2016); when absent, an app she changes keeps what it had. */
  permissions?: MadePermissions;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function words(value: unknown, name: string, most: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error(`${name} must be text.`);
  if (value.length > most) throw new Error(`${name} is longer than ${most} characters.`);
  return value.trim() || undefined;
}

function size(value: unknown, name: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Error(`${name} must be a number of pixels.`);
  return Math.round(Math.min(SIZE.most, Math.max(SIZE.least, value)));
}

/** The app `args` describe, or an Error that says what to change. */
export function readMake(args: unknown, need: "name" | "title" = "name"): MakeArgs {
  if (!isObject(args))
    throw new Error(`Give at least ${need} and a template, html or js for the page.`);
  const name = words(args[need], need, LIMITS.name);
  if (!name) throw new Error(`${need} is missing: a few words people see in the launcher.`);
  const template = args.template;
  if (template !== undefined && !TEMPLATES.includes(template as TemplateName))
    throw new Error(`template is one of ${TEMPLATES.join(", ")}.`);
  const html = words(args.html, "html", LIMITS.html);
  const js = words(args.js, "js", LIMITS.js);
  // A script alone is a page too: it can draw the whole body.
  if (!template && !html && !js)
    throw new Error(`Give the page: a template (${TEMPLATES.join(", ")}), html or js.`);
  if (args.data !== undefined && !isObject(args.data))
    throw new Error("data is an object, as the template reads it.");
  const icon = words(args.icon, "icon", 32);
  if (icon !== undefined && !/^[a-z][a-z0-9-]*$/.test(icon))
    throw new Error("icon is an icon name of the desk's set, such as tasks, note or bars.");
  const out: MakeArgs = { name, data: (args.data as Record<string, unknown>) ?? {} };
  const optional = {
    description: words(args.description, "description", LIMITS.description),
    id: words(args.id, "id", 60),
    app: words(args.app ?? args.sketch, "app", 128),
    template: template as TemplateName | undefined,
    html,
    css: words(args.css, "css", LIMITS.css),
    js,
    icon,
    width: size(args.width, "width"),
    height: size(args.height, "height"),
    commands: readCommands(args.commands),
    // A sketch reaches nothing: only an app takes permissions.
    permissions: need === "name" ? readPermissions(args.permissions) : undefined,
  };
  for (const [key, value] of Object.entries(optional))
    if (value !== undefined) (out as unknown as Record<string, unknown>)[key] = value;
  return out;
}

/** Lowercase ASCII words joined by hyphens, as an id part: empty when there are none. */
export function slug(text: string, most = 40): string {
  const parts = text
    .normalize("NFKD")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const joined = parts.join("-").slice(0, most).replace(/-+$/, "");
  return /^[a-z]/.test(joined) ? joined : joined ? `app-${joined}` : "";
}

/** A short stable tag for words with no ASCII letters (a Korean name). */
export function tag(text: string): string {
  let hash = 2166136261;
  for (const c of text) hash = Math.imul(hash ^ (c.codePointAt(0) ?? 0), 16777619) >>> 0;
  return hash.toString(36).slice(0, 6);
}

/** The id an app named so takes, before it is made free: `local.<id or name as a slug>`. */
export function idFor(made: Pick<MakeArgs, "id" | "name" | "template">): string {
  const words = slug(made.id ?? "") || slug(made.name);
  return `local.${words || `${made.template ?? "app"}-${tag(made.name)}`}`;
}

/** A sketch's id: its words when it has some, and when it was shown, so each is its own. */
export function sketchIdFor(made: Pick<MakeArgs, "id" | "name">, when: number): string {
  const words = slug(made.id ?? "", 30) || slug(made.name, 30);
  return `local.sketch-${words ? `${words}-` : ""}${tag(String(when))}`;
}

/** `id`, or `id-2`, `id-3` …: the first the desk does not hold. */
export function freeOf(id: string, taken: ReadonlySet<string>): string {
  if (!taken.has(id)) return id;
  for (let n = 2; ; n += 1) if (!taken.has(`${id}-${n}`)) return `${id}-${n}`;
}

/**
 * The app.save request's manifest and files for `made`, as app `id`, in the desk's language. The
 * commands and permissions it declares, or when it names none, `kept` and `keptPermissions`: those
 * of the app it changes. Its commands carry the marks what it reaches asks (`checkMarks`). Its page
 * throws `refusals` when a reach is refused (the caller's, in `lang`: this module reads no catalog).
 */
export function appOf(
  made: MakeArgs,
  id: string,
  lang: string,
  usual: { width: number; height: number; icon: string },
  kept: readonly CommandContribution[] = [],
  keptPermissions: readonly Permission[] = [],
  refusals?: PageRefusals,
): { manifest: AppManifest; files: AppSaveFile[] } {
  const filled = made.template ? fill(made.template, made.data, made.name, lang) : undefined;
  const html = made.html ?? filled?.html ?? "";
  const css = [filled?.css, made.css].filter(Boolean).join("\n");
  const js = [filled?.js, made.js].filter(Boolean).join("\n");
  const page = pageOf({
    title: made.name,
    lang,
    html,
    ...(css ? { css } : {}),
    ...(js ? { js } : {}),
    ...(refusals ? { refusals } : {}),
  });
  const commands = made.commands ? contributionsOf(id, made.commands) : [...kept];
  const permissions = made.permissions ? permissionsOf(made.permissions) : [...keptPermissions];
  checkMarks(commands, permissions);
  const width = made.width ?? filled?.size.width ?? usual.width;
  const height = made.height ?? filled?.size.height ?? usual.height;
  const manifest: AppManifest = {
    id,
    name: made.name,
    version: "0.1.0",
    kind: "ui",
    entry: "index.html",
    ...(made.description ? { description: made.description } : {}),
    icon: made.icon ?? filled?.icon ?? usual.icon,
    surfaces: [
      {
        id: "main",
        title: made.name,
        placement: "center",
        window: { size: { width, height }, opens: "canvas" },
      },
    ],
    ...(permissions.length ? { permissions } : {}),
    ...(commands.length ? { contributes: { commands } } : {}),
  };
  return { manifest, files: [{ path: "index.html", text: page }] };
}
