/**
 * The commands an app Eris makes declares (#1999, ADR 0947), checked with a reason a brain can act
 * on, and the manifest's `contributes.commands` they become: each `<app id>.<name>`, offered to
 * agents with its description, answered by the app's page (`desk.on`) and by nothing else. They
 * carry no alias or undo; the core refuses those in app.save. One of an app that may reach outside
 * is marked readOnly or irreversible (`made-permissions`, ADR 0949), and none of another. Pure.
 */
import type { AppManifest, CommandContribution } from "@endue-ai/bridge";

/** The most commands one app declares, and the most each part of one takes. */
export const COMMANDS = { most: 12, name: 40, title: 60, description: 400, args: 4000 };

/** A command as she declares it: the app's id goes before its name. */
export interface MadeCommand {
  name: string;
  title: string;
  description?: string;
  args?: Record<string, unknown>;
  /** It only reads (ADR 0949). */
  readOnly?: true;
  /** It cannot be taken back, so an agent's run of it waits for the person (ADR 0949). */
  irreversible?: true;
}

const NAME = /^[a-z][a-z0-9-]*$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function mark(value: unknown, what: string): true | undefined {
  if (value === undefined || value === null || value === false) return undefined;
  if (value !== true) throw new Error(`${what} is true or left out.`);
  return true;
}

function words(value: unknown, what: string, most: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error(`${what} must be text.`);
  if (value.length > most) throw new Error(`${what} is longer than ${most} characters.`);
  return value.trim() || undefined;
}

/** The commands `value` declares, none when it is absent, or an Error that says what to change. */
export function readCommands(value: unknown): MadeCommand[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value))
    throw new Error("commands is a list of { name, title, description, args }.");
  if (value.length > COMMANDS.most)
    throw new Error(`Give at most ${COMMANDS.most} commands; the page answers each one.`);
  const seen = new Set<string>();
  return value.map((item, n) => {
    const at = `Command ${n + 1}`;
    if (!isObject(item)) throw new Error(`${at}: give { name, title }.`);
    const name = words(item.name, `${at}'s name`, COMMANDS.name);
    if (!name || !NAME.test(name))
      throw new Error(
        `${at}: name is lowercase English words joined by hyphens, such as add-task.`,
      );
    if (seen.has(name)) throw new Error(`${at}: ${name} is declared twice.`);
    seen.add(name);
    const title = words(item.title, `${at}'s title`, COMMANDS.title);
    if (!title)
      throw new Error(`${at}: title is what the palette shows, in the person's language.`);
    const description = words(item.description, `${at}'s description`, COMMANDS.description);
    const args = item.args;
    if (args !== undefined && (!isObject(args) || args.type !== "object"))
      throw new Error(`${at}: args is a JSON Schema object, { type: "object", properties }.`);
    if (args !== undefined && JSON.stringify(args).length > COMMANDS.args)
      throw new Error(`${at}: args is longer than ${COMMANDS.args} characters as JSON.`);
    const readOnly = mark(item.readOnly, `${at}: readOnly`);
    const irreversible = mark(item.irreversible, `${at}: irreversible`);
    if (readOnly && irreversible)
      throw new Error(`${at}: give readOnly or irreversible, not both.`);
    return {
      name,
      title,
      ...(description ? { description } : {}),
      ...(args ? { args } : {}),
      ...(readOnly ? { readOnly } : {}),
      ...(irreversible ? { irreversible } : {}),
    };
  });
}

/** The manifest's commands for `commands` of app `id`: agent tools, described, nothing more. */
export function contributionsOf(
  id: string,
  commands: readonly MadeCommand[],
): CommandContribution[] {
  return commands.map((command) => ({
    id: `${id}.${command.name}`,
    title: command.title,
    agent: true,
    description: command.description ?? command.title,
    ...(command.args ? { args: command.args } : {}),
    ...(command.readOnly ? { readOnly: true } : {}),
    ...(command.irreversible ? { irreversible: true, risk: "send" as const } : {}),
  }));
}

/** `manifest` declaring `commands` from now on: none takes the ones it had away. */
export function withCommands(
  manifest: AppManifest,
  commands: readonly CommandContribution[],
): AppManifest {
  const { contributes: _, ...rest } = manifest;
  return commands.length ? { ...rest, contributes: { commands: [...commands] } } : rest;
}
