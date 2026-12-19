/**
 * "Stop everything" (JV-10, ADR 0620). `desk.eris.stop-all` (the palette, a typed "전부 멈춰",
 * and the shell's ⌃⌥⎋ through the core) asks the core to halt: her turns, routine runs, the local
 * agent runs she started and the computer stop there, and routine starts wait. Whoever halted, the
 * core says so with `brain.halted`, and here her voice ends, every delegated task still queued or
 * running on this desk stops, and she says one line of what stopped and that nothing was undone,
 * with a notice that offers Resume; what of her stopped requests can be undone she names too
 * (brain.acts, JV-19). `desk.eris.resume-all` lets it all go on again.
 */
import type { BrainHalted, BridgeClient, Language } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { STOP_TASK } from "./delegation";
import { RESUME_ALL, STOP_ALL } from "./halt-intent";
import { herVoice } from "./her-voice";
import { mannerOf } from "./manner";
import { voiceIf } from "./mouth";
import { STOP } from "./stop";
import { stopHeld } from "./task-split";
import { haltUndoLine } from "./undo";

export { RESUME_ALL, STOP_ALL } from "./halt-intent";

type Ctx = Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime">;

export interface HaltOptions {
  /** Say a line aloud (her voice on this desk by default, ADR 0773); called only while it is on. */
  speak?: Parameters<typeof voiceIf>[1];
}

/** What stopped, in her words: her answer, tasks, routines, agents' runs, the computer, shortcuts. */
export function haltLine(
  lang: Language,
  stopped: BrainHalted,
  local: { spoke: boolean; tasks: number; endue: number },
): string {
  const t = (key: Parameters<typeof erisText>[1], params?: Record<string, string | number>) =>
    erisText(lang, key, params);
  const parts: string[] = [];
  if (stopped.turns > 0 || local.spoke) parts.push(t("halt.turn"));
  if (local.tasks > 0) parts.push(t("halt.tasks", { count: local.tasks }));
  if (stopped.routines.length > 0)
    parts.push(t("halt.routines", { names: [...new Set(stopped.routines)].join(", ") }));
  if (stopped.agents.length > 0)
    parts.push(t("halt.agents", { names: [...new Set(stopped.agents)].join(", ") }));
  if (stopped.computer) parts.push(t("halt.computer"));
  if (stopped.shortcuts?.length)
    parts.push(t("halt.shortcuts", { names: [...new Set(stopped.shortcuts)].join(", ") }));
  const line = parts.length > 0 ? t("halt.done", { what: parts.join(", ") }) : t("halt.nothing");
  return local.endue > 0 ? `${line} ${t("halt.endue", { count: local.endue })}` : line;
}

export function mountHalt(
  ctx: Ctx,
  core: Pick<BridgeClient, "onEvent" | "call">,
  options: HaltOptions = {},
): () => void {
  const { store, runtime } = ctx;
  const commands = runtime.commands;
  const lang = (): Language => store.get().lang;
  const speak = options.speak ?? herVoice(ctx);
  const aloud = voiceIf(() => mannerOf(store.get()).voice, speak);
  let on = false;
  const say = (line: string) => {
    ctx.eris.say(line);
    aloud(line, lang());
  };

  /** Stop every delegated task still queued or running here; those given to endue AI go on. */
  const stopTasks = async () => {
    let tasks = 0;
    let endue = 0;
    const busy = store.get().helpers.filter((h) => h.state === "queued" || h.state === "running");
    for (const task of busy) {
      try {
        await commands.run(STOP_TASK, { id: task.id });
        tasks += 1;
      } catch {
        if (task.source === "endue") endue += 1;
        else tasks += 1;
      }
    }
    return { tasks, endue };
  };

  const halted = async (stopped: BrainHalted) => {
    on = true;
    // A delayed sum or follow-up has no core turn to halt yet.
    for (const task of [...store.get().erisTasks].reverse())
      if (!task.turnId) stopHeld(store, task.key);
    // Her voice and her card's turn end where they are; the core already stopped the turn.
    const spoke = commands.has(STOP) && (await commands.run(STOP).catch(() => null)) === undefined;
    const { tasks, endue } = await stopTasks();
    const stoppedLine = haltLine(lang(), stopped, { spoke, tasks, endue });
    // What she already did stays; she names what of it "undo that" takes back (ADR 0655).
    const acts = await core.call("brain.acts", {}).catch(() => null);
    const undoable = acts && Array.isArray(acts.requests) ? haltUndoLine(lang(), acts) : null;
    const line = undoable ? `${stoppedLine} ${undoable}` : stoppedLine;
    say(line);
    runtime.notify({
      caller: "desk",
      title: erisText(lang(), "halt.notice"),
      body: line,
      level: "warning",
      actions: [{ label: erisText(lang(), "halt.resumeAction"), command: RESUME_ALL }],
    });
  };

  const offEvents = core.onEvent((event) => {
    if (event.event !== "brain.halted") return;
    if (event.data.halted && event.data.stopped) void halted(event.data.stopped);
    else if (!event.data.halted) {
      on = false;
      say(erisText(lang(), "halt.resumed"));
    }
  });

  const offStop =
    commands?.define(STOP_ALL, {
      title: () => erisText(lang(), "halt.title"),
      owner: "desk",
      keywords: ["stop everything", "halt", "emergency", "전부 멈춰", "다 멈춰", "모두 멈춰"],
      run: async () => {
        await core.call("brain.halt", {});
      },
    }) ?? (() => {});
  const offResume =
    commands?.define(RESUME_ALL, {
      title: () => erisText(lang(), "halt.resumeTitle"),
      owner: "desk",
      keywords: ["resume", "resume everything", "재개", "계속해"],
      run: async () => {
        const was = on;
        await core.call("brain.halt", { resume: true });
        return was ? undefined : { said: erisText(lang(), "halt.notStopped") };
      },
    }) ?? (() => {});

  return () => {
    offEvents();
    offStop();
    offResume();
  };
}
