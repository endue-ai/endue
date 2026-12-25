/**
 * desk.frames.wait, stop and reload (#39): what the Not responding window offers, as the desk's own
 * commands, so an agent that sees a window not responding (desk.windows.list) can act on it, and the
 * palette and keys reach it too. Each names the app whose frame it is for.
 */
import { CommandError, type Commands } from "../commands";
import type { Lang } from "../shell/copy";
import { type FramesCopyKey, framesText } from "./copy";
import type { FrameResponses } from "./watch";

const APP = {
  type: "object",
  properties: {
    app: { type: "string", description: "The app whose window it is, by id." },
  },
  required: ["app"],
  additionalProperties: false,
};

type Act = "wait" | "stop" | "reload";

const ACTS: Record<Act, { title: FramesCopyKey; words: string[]; does: string; refused: string }> =
  {
    wait: {
      title: "cmdWait",
      words: ["not responding", "hang", "wait", "응답 없음", "기다리기"],
      does: "Wait on an app window that is not responding: its Not responding question goes away for 10 seconds and comes back if the app still does not answer.",
      refused: "is not waiting for an answer to Not responding",
    },
    stop: {
      title: "cmdStop",
      words: ["not responding", "hang", "stop", "kill", "응답 없음", "멈추기"],
      does: "Stop an app window that is not responding: its frame is unloaded and the window offers Reload. Its last saved state is kept.",
      refused: "is not a window that is not responding",
    },
    reload: {
      title: "cmdReload",
      words: ["stopped", "asleep", "reload", "restart", "멈춘 창", "잠든 창", "다시 불러오기"],
      does: "Load a stopped or sleeping app window again: the app starts with its last saved state.",
      refused: "is neither stopped nor asleep",
    },
  };

export function defineFrameCommands(
  commands: Commands,
  responses: FrameResponses,
  /** The desk's language now, read at each registration (ADR 0250). */
  lang: Lang | (() => Lang),
): () => void {
  const now = () => (typeof lang === "function" ? lang() : lang);
  const offs = (Object.keys(ACTS) as Act[]).map((act) => {
    const spec = ACTS[act];
    return commands.define(`desk.frames.${act}`, {
      title: () => framesText(now(), spec.title),
      keywords: spec.words,
      owner: "desk",
      run: (args) => {
        const app = (args as { app?: unknown } | undefined)?.app;
        if (typeof app !== "string") throw new CommandError("failed", "say which: { app }");
        if (responses.state(app) === undefined)
          throw new CommandError("failed", `${app} has no window the desk watches`);
        if (!responses[act](app)) throw new CommandError("failed", `${app} ${spec.refused}`);
        return responses.state(app);
      },
      agent: {
        description: spec.does,
        args: APP,
        result: { type: "string", enum: ["responding", "late", "stopped"] },
      },
    });
  });
  return () => {
    for (const off of offs) off();
  };
}
