/**
 * Eris's brain commands (ADR 0712), for her, the palette and the avatar's popover: list the
 * brains and connections, set a role (talk or work) by a brain's name, keep turns on this
 * computer, and put the previous setting back. They reach the core as Settings › Brain does; a
 * connection off this computer chosen here says what goes there in what the command answers.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import { brainValueOf } from "../eris/brains";
import type { SettingsCopy } from "./copy";

const SCOPE = { permission: "brain:converse" } as const;

export const BRAIN_OPEN = "desk.brain.open";
export const BRAIN_LIST = "desk.brain.list";
export const BRAIN_ROLE = "desk.brain.role";
export const BRAIN_LOCAL_ONLY = "desk.brain.local-only";
export const BRAIN_BACK = "desk.brain.back";

/** Eris's brain commands, and Settings › Brain opened by `open` (desk.brain.open); `tr` names them. */
export function defineBrainCommands(
  bridge: BridgeClient,
  commands: Pick<Commands, "define">,
  open: () => void,
  tr: (key: SettingsCopy) => string,
): () => void {
  const list = async () => {
    const listed = await bridge.call("brain.connections.list", { scope: SCOPE });
    const setting = async (key: string) =>
      (await bridge.call("settings.get", { key }).catch(() => ({ value: undefined }))).value;
    const [talk, work, fallback, only] = await Promise.all(
      ["brain.use", "brain.work", "brain.fallback", "brain.local-only"].map(setting),
    );
    return {
      connections: listed.connections.map((c) => ({
        id: c.id,
        name: c.name,
        model: c.model,
        onThisComputer: c.onThisComputer,
      })),
      talk: typeof talk === "string" && talk ? talk : "endue",
      work: typeof work === "string" ? work : "",
      fallback: Array.isArray(fallback) ? fallback : [],
      localOnly: only === true,
    };
  };
  const offs = [
    commands.define(BRAIN_OPEN, {
      title: () => tr("brainCommand.open"),
      keywords: ["brain", "model", "key", "connection", "settings", "두뇌", "설정"],
      owner: "desk",
      run: () => open(),
    }),
    commands.define(BRAIN_LIST, {
      title: () => tr("brainCommand.list"),
      keywords: ["brain", "model", "connection", "두뇌", "연결"],
      owner: "desk",
      run: list,
      agent: {
        description:
          "Your (Eris's) brains: the talk brain, the work brain (runs the turns with the desk's tools when the talk brain cannot), the fallback order, whether only brains on this computer answer, and the connections the person added (id, name, model, on this computer or not).",
        readOnly: true,
      },
    }),
    commands.define(BRAIN_ROLE, {
      title: () => tr("brainCommand.role"),
      keywords: ["brain", "work", "talk", "connection", "두뇌", "작업"],
      owner: "desk",
      run: async (args) => {
        const { role, brain } = (args ?? {}) as { role?: unknown; brain?: unknown };
        if (role !== "talk" && role !== "work") throw new Error("Name the role: talk or work.");
        const named = typeof brain === "string" ? brain.trim() : "";
        const { connections } = await list();
        const value = named === "" && role === "work" ? "" : brainValueOf(named, connections);
        if (value === undefined)
          throw new Error(
            `No brain is called ${named}: name endue, codex, claude, local or a connection.`,
          );
        await bridge.call("settings.set", {
          key: role === "talk" ? "brain.use" : "brain.work",
          value,
        });
        const connection = connections.find((c) => value === `connection:${c.id}`);
        const away = connection && !connection.onThisComputer;
        return {
          role,
          brain: value,
          said: away
            ? `From now on ${connection.name} gets what you (Eris) see for this role, under the person's key. Tell them.`
            : `The ${role} brain is now ${connection?.name ?? (value || "the next brain in order")}.`,
        };
      },
      agent: {
        description:
          "Set one of your (Eris's) roles when the person asks: role talk (the brain you answer with) or work (the brain that runs turns with the desk's tools when the talk brain cannot). brain: endue, codex, claude, local, a connection's name or id from desk.brain.list, or empty for work to clear it. Never pass a key.",
        args: {
          type: "object",
          properties: {
            role: { type: "string", enum: ["talk", "work"] },
            brain: { type: "string" },
          },
          required: ["role", "brain"],
          additionalProperties: false,
        },
      },
    }),
    commands.define(BRAIN_LOCAL_ONLY, {
      title: () => tr("brainCommand.localOnly"),
      keywords: ["local", "only", "offline", "private", "로컬", "이 컴퓨터"],
      owner: "desk",
      run: async (args) => {
        const on = (args as { on?: unknown } | undefined)?.on !== false;
        await bridge.call("settings.set", { key: "brain.local-only", value: on });
        return { on };
      },
      agent: {
        description:
          "Keep every turn on this computer (on: true), so only brains on it answer, or let brains off it answer again (on: false), when the person asks.",
        args: {
          type: "object",
          properties: { on: { type: "boolean" } },
          additionalProperties: false,
        },
      },
    }),
    commands.define(BRAIN_BACK, {
      title: () => tr("brainCommand.back"),
      keywords: ["brain", "undo", "revert", "back", "되돌리기", "이전"],
      owner: "desk",
      run: () => bridge.call("brain.revert", { scope: SCOPE }),
      agent: {
        description:
          "Put your (Eris's) brain settings back as they were before their last change, when the person asks to go back or a new brain does not work.",
      },
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
