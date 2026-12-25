/**
 * desk.windows.open-agents and desk.windows.close-agents (ADR 1001): the windows of the agents on the
 * agent bar open in one act, every one of them, so many, or those it names, and those on the
 * desktop in front close in one. The names are in the command's own schema: whoever calls it needs
 * no list first, and the core finds there the agent a line names, with no model.
 */
import { edit, windowsOf } from "../shell/actions";
import {
  type AgentRef,
  agentLabel,
  agentOfView,
  talkableAgents,
  windowShowing,
} from "../shell/agent-ref";
import type { ShellCtx } from "../shell/context";
import type { DeskState } from "../shell/state";
import { closeWindow, openView } from "../shell/windows";
import { tabsOf } from "../surface/tree";
import { listGist } from "../system/endue-copy";
import { argsOf, failed, sayOf } from "./target";

export const OPEN_AGENTS = "desk.windows.open-agents";
export const CLOSE_AGENTS = "desk.windows.close-agents";

/** The most windows one call opens. */
export const MOST = 24;
/** The most agents the schema names: every tool she is offered goes out with each of her answers. */
export const NAMED = 100;

/** An agent on the bar, by what it is called here. */
interface Called {
  ref: AgentRef;
  name: string;
}

/** The agents on the bar, in its order. Where two go by one name, each has its address besides. */
function called(s: DeskState): Called[] {
  const all = talkableAgents(s).map((ref) => ({ ref, name: agentLabel(s, ref).trim() || ref.id }));
  const times = new Map<string, number>();
  for (const { name } of all) times.set(name, (times.get(name) ?? 0) + 1);
  const address = (ref: AgentRef) =>
    (ref.kind === "endue" && s.endue.agents.find((a) => a.id === ref.id)?.slug) || ref.id;
  return all.map(({ ref, name }) => ({
    ref,
    name: times.get(name) === 1 ? name : `${name} (${address(ref)})`,
  }));
}

const takes = (names: string[]) => ({
  type: "object",
  properties: {
    agents: {
      type: "array",
      minItems: 1,
      items: { type: "string", ...(names.length ? { enum: names } : {}) },
      description: "Only these, by name.",
    },
    count: {
      type: "integer",
      minimum: 1,
      description: "So many that are not open yet, the first on the agent bar.",
    },
  },
  additionalProperties: false,
});

const OPENED = {
  type: "object",
  properties: {
    opened: {
      type: "array",
      items: { type: "string" },
      description: "The agents whose windows opened, by name.",
    },
    open: {
      type: "array",
      items: { type: "string" },
      description: "Those whose windows were open already, on any desktop.",
    },
    left: {
      type: "integer",
      description: "How many more were asked for: run it again to open them.",
    },
  },
  required: ["opened", "open", "left"],
};

const CLOSED = {
  type: "object",
  properties: { closed: { type: "integer", description: "How many windows closed." } },
  required: ["closed"],
};

const namesOf = (agents: Called[]) => agents.map(({ name }) => name);

export function defineAgentWindows(ctx: ShellCtx): () => void {
  const { commands } = ctx.runtime;
  const say = sayOf(ctx);
  const shown = ({ ref }: Called) => windowShowing(ctx.store.get(), ref.view);

  /** Those of `all` that `names` names, by name or by id. */
  const named = (all: Called[], names: unknown): Called[] => {
    if (!Array.isArray(names) || !names.length) throw failed("agents is a list of names");
    const one = (name: unknown) => {
      const its = all.find((agent) => agent.name === name || agent.ref.id === name);
      if (!its) throw failed(say("noSuchAgent", { name: String(name) }));
      return its;
    };
    return [...new Set(names.map(one))];
  };

  const open = async (args: unknown) => {
    const { agents, count } = argsOf(args);
    if (count !== undefined && !(Number.isInteger(count) && Number(count) > 0))
      throw failed("count is a whole number from 1");
    const all = called(ctx.store.get());
    if (!all.length) throw failed(say("noAgentToOpen"));
    const asked = agents === undefined ? all : named(all, agents);
    const before = asked.filter(shown);
    const closed = asked.filter((agent) => !shown(agent));
    const some = agents === undefined && typeof count === "number";
    const wanted = some ? closed.slice(0, count) : closed;
    // One that is open comes forward where it is named, wherever it is; of all of them, those here do.
    const here = new Set(windowsOf(ctx.store.get()).map((p) => p.id));
    const forward = before.filter(
      (agent) => agents !== undefined || (!some && here.has(shown(agent) ?? "")),
    );
    const front = [...forward, ...wanted.slice(0, MOST)];
    // All are open and none is here: the desk goes to one.
    if (!front.length) front.push(...before.slice(0, 1));
    await openView(ctx, ...front.map(({ ref }) => ref.view));
    // One that opens is in sight; one that was open may lie off the screen.
    const last = front.at(-1);
    const id = !wanted.length && last && shown(last);
    if (id) await edit(ctx, { op: "reveal", id });
    const opened = wanted.filter(shown);
    return {
      opened: namesOf(opened),
      open: namesOf(before),
      left: wanted.length - opened.length,
    };
  };

  const close = async () => {
    const theirs = windowsOf(ctx.store.get()).filter((p) =>
      tabsOf(p).every(({ view }) => agentOfView(view)),
    );
    if (!theirs.length) throw failed(say("noAgentToClose"));
    for (const { id } of theirs) await closeWindow(ctx, id);
    const left = new Set(windowsOf(ctx.store.get()).map((p) => p.id));
    return { closed: theirs.filter(({ id }) => !left.has(id)).length };
  };

  const define = () => {
    const names = [...new Set(namesOf(called(ctx.store.get())))].sort();
    return commands.define(OPEN_AGENTS, {
      title: () => say("openAgents"),
      owner: "desk",
      run: open,
      gist: (result) => {
        const { opened } = result as { opened: string[] };
        return opened.length
          ? listGist(ctx.store.get().lang, opened, "agentsGist", "noAgents")
          : undefined;
      },
      agent: {
        description: `Open the windows of the person's agents in one call, their cloud agents and the agent programs on this computer alike: every one on the agent bar ("open all my agents"), so many of them (count, "open three agents"), or those it names (agents). No list of them is needed first. One that is open already comes forward instead (open). A call opens at most ${MOST} windows: left says how many more were asked for. It hands no agent any work and sends none a message: the agent tools do that.`,
        args: takes(names.length > NAMED ? [] : names),
        result: OPENED,
      },
    });
  };

  let offOpen = define();
  const offs = [
    // The schema names the agents there are; a desk whose agents did not change registers nothing.
    ctx.store.watch(
      (s) => [s.localAgents, s.endue.state, s.endue.agents, s.agents, s.spaceAgents],
      () => {
        offOpen = define();
      },
    ),
    commands.define(CLOSE_AGENTS, {
      title: () => say("closeAgents"),
      owner: "desk",
      run: close,
      agent: {
        description:
          'Close the windows of every agent on the current desktop at once ("close all the agents"); the other windows stay, and so does what the agents are working on. One agent\'s window closes with desk.windows.close.',
        args: { type: "object", properties: {}, additionalProperties: false },
        result: CLOSED,
      },
    }),
  ];
  return () => {
    for (const off of offs) off();
    offOpen();
  };
}
