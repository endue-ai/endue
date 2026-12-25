/**
 * What an app Eris makes may reach (#2016, ADR 0949), as her tools take it, and the manifest's
 * permissions it becomes: the person's calendar (read, or read and change), files the person picks
 * (read, or read and change) and up to eight hosts by name. app.save takes nothing else, and the
 * person allows all of it at once, in the app's review, before the app reaches any of it. Once an
 * app may reach hosts or change the calendar or files, each of its commands only reads or cannot be
 * taken back (`checkMarks`); one that reaches none of those marks none. Pure.
 */
import type { AppManifest, CommandContribution, Permission } from "@endue-ai/bridge";

/** The most hosts one app names. */
export const HOSTS_MOST = 8;

/**
 * The rule on readOnly and irreversible, in the words the check refuses with and a coding agent's
 * brief and her tool give: one source, so what they are told is what the check holds (ADR 0952).
 */
export const MARKS =
  "readOnly and irreversible are only for an app that may reach hosts or change the calendar or files: then mark each command readOnly (it only reads) or irreversible (it cannot be taken back). Any other app leaves both out of every command.";

/** What she gives an app: each part absent when it reaches none of it. */
export interface MadePermissions {
  calendar?: "read" | "change";
  files?: "read" | "change";
  hosts?: string[];
}

const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
/** A host by name, two labels at least, with an optional port: no address, no `*`. */
const HOST = new RegExp(`^${LABEL}(?:\\.${LABEL})+(?::[0-9]{1,5})?$`);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether `host` names a host an app Eris makes may reach. */
export function namedHost(host: string): boolean {
  const name = host.replace(/:[0-9]+$/, "");
  const last = name.slice(name.lastIndexOf(".") + 1);
  return HOST.test(host) && !/^[0-9]+$/.test(last) && !name.endsWith(".localhost");
}

function level(value: unknown, part: string): "read" | "change" | undefined {
  if (value === undefined || value === null) return undefined;
  if (value !== "read" && value !== "change")
    throw new Error(`permissions.${part} is read, or change to read and change it.`);
  return value;
}

function hostsOf(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new Error("permissions.hosts is a list of host names.");
  if (value.length > HOSTS_MOST)
    throw new Error(`Name at most ${HOSTS_MOST} hosts; the person reviews each one.`);
  const hosts = value.map((host, n) => {
    const at = `Host ${n + 1}`;
    if (typeof host !== "string") throw new Error(`${at} must be text, such as api.example.com.`);
    const lower = host.trim().toLowerCase();
    if (!namedHost(lower))
      throw new Error(
        `${at}: name the host as api.example.com, with :port when it is not the usual one; no https://, path, *, address or localhost.`,
      );
    return lower;
  });
  const twice = hosts.find((host, n) => hosts.indexOf(host) !== n);
  if (twice) throw new Error(`${twice} is named twice.`);
  return hosts.length ? hosts : undefined;
}

/** What `value` gives an app, none when it is absent, or an Error that says what to change. */
export function readPermissions(value: unknown): MadePermissions | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isObject(value)) throw new Error("permissions is { calendar, files, hosts }.");
  const other = Object.keys(value).filter((key) => !["calendar", "files", "hosts"].includes(key));
  if (other.length)
    throw new Error(
      `permissions takes calendar, files and hosts, not ${other.join(", ")}: an app Eris makes reaches nothing else.`,
    );
  const out: MadePermissions = {};
  const calendar = level(value.calendar, "calendar");
  const files = level(value.files, "files");
  const hosts = hostsOf(value.hosts);
  if (calendar) out.calendar = calendar;
  if (files) out.files = files;
  if (hosts) out.hosts = hosts;
  return out;
}

/** The manifest's permissions for `made`. */
export function permissionsOf(made: MadePermissions): Permission[] {
  const out: Permission[] = [];
  if (made.calendar)
    out.push({ permission: "data:read", kinds: ["event"], sources: ["desk.calendar"] });
  if (made.calendar === "change")
    out.push({ permission: "cmd:invoke", ids: ["desk.calendar.save"] });
  if (made.files) out.push({ permission: "fs:read", paths: ["/**"] });
  if (made.files === "change") out.push({ permission: "fs:write", paths: ["/**"] });
  if (made.hosts?.length) out.push({ permission: "net:fetch", hosts: [...made.hosts] });
  return out;
}

/** Whether `permissions` let an app reach outside what it keeps: hosts, or a change it makes. */
export function reachesOut(permissions: readonly Permission[]): boolean {
  return permissions.some((p) => ["net:fetch", "fs:write", "cmd:invoke"].includes(p.permission));
}

/** Throw what to change when `commands` are not marked as `permissions` ask. */
export function checkMarks(
  commands: readonly CommandContribution[],
  permissions: readonly Permission[],
): void {
  const outward = reachesOut(permissions);
  for (const command of commands) {
    const reads = command.readOnly === true;
    const final = command.irreversible === true;
    const name = command.id.slice(command.id.lastIndexOf(".") + 1);
    if (outward && reads === final)
      throw new Error(
        `Command ${name}: this app may reach hosts or change the calendar or files, so mark each command readOnly (it only reads) or irreversible (it cannot be taken back, so it waits for the person when an agent runs it).`,
      );
    if (!outward && (reads || final))
      throw new Error(`Command ${name}: leave readOnly and irreversible out. ${MARKS}`);
  }
}

/**
 * `manifest` declaring `made` from now on when it is given (an empty one takes all away), else what
 * it declared, with its commands checked against what it reaches.
 */
export function withPermissions(
  manifest: AppManifest,
  made: MadePermissions | undefined,
): AppManifest {
  const { permissions: before, ...rest } = manifest;
  const permissions = made ? permissionsOf(made) : (before ?? []);
  checkMarks(manifest.contributes?.commands ?? [], permissions);
  return permissions.length ? { ...rest, permissions } : rest;
}
