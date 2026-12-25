/**
 * What the person is told of a build (ADR 0952), as notices with the buttons that act on it: it
 * started (Stop, Open folder), it is ready (Install, Discard, Open folder) with the picture of its
 * first screen as the desk's trial opened it (ADR 0958), it ended without an app
 * (Try again from here, Discard), it was installed (Undo) or discarded. Plain words, in the desk's
 * language; a reason the program or the check gave is one short sentence.
 */
import type { NoticeInput } from "../notify";
import type { Lang } from "../shell/copy";
import { AGENT_NAMES } from "./build-agent";
import type { Building } from "./build-store";
import type { Check } from "./check";
import { type ErisMakeCopyKey, makeText } from "./copy";
import type { MakeArgs } from "./model";
import { BUILD_AGAIN, BUILD_DISCARD, BUILD_INSTALL, REMOVE } from "./specs";
import type { Tried } from "./trial";

/** How long the core lets a build run (`core_app_build.rs`), as the person hears it. */
const LIMIT_MINUTES = 30;

type Notify = (notice: NoticeInput) => unknown;
export type Ended = "buildRefused" | "buildFailed" | "buildStopped" | "buildTimedOut";

/** A reason as one sentence the card shows, short, with a space after it; empty for none. */
export function sentence(text: string | undefined): string {
  const line =
    (text ?? "")
      .split("\n")
      .find((l) => l.trim())
      ?.trim() ?? "";
  if (!line) return "";
  const cut = line.length > 200 ? `${line.slice(0, 199)}…` : line;
  return /[.!?…。]$/.test(cut) ? `${cut} ` : `${cut}. `;
}

export function buildNotices(notify: Notify, lang: () => Lang) {
  const say = (key: ErisMakeCopyKey, vars: Record<string, string> = {}) =>
    makeText(lang(), key, vars);
  const tell = (notice: Omit<NoticeInput, "caller">) => notify({ caller: "desk", ...notice });
  const action = (key: ErisMakeCopyKey, command: string, args: unknown) => ({
    label: say(key),
    command,
    args,
  });
  const vars = (b: Building) => ({ name: b.name, agent: AGENT_NAMES[b.agent], folder: b.folder });
  const undo = (b: Building, changed: boolean, previous?: string) =>
    action("undo", REMOVE, {
      app: b.app,
      undo: true,
      changed,
      ...(previous ? { version: previous } : {}),
    });
  const folder = (b: Building) => action("actFolder", "desk.files.reveal", { path: b.folder });

  const reachOf = (made: MakeArgs): string => {
    const p = made.permissions ?? {};
    const calendar = p.calendar === "read" ? "reachCalendarRead" : "reachCalendarChange";
    const files = p.files === "read" ? "reachFilesRead" : "reachFilesChange";
    const list = [
      ...(p.calendar ? [say(calendar)] : []),
      ...(p.files ? [say(files)] : []),
      ...(p.hosts ?? []),
    ];
    const reach = list.length
      ? say("buildReach", { list: list.join(", ") })
      : say("buildReachNone");
    const count = made.commands?.length ?? 0;
    return count ? `${reach} ${say("buildCommands", { count: String(count) })}` : reach;
  };

  return {
    started: (b: Building) =>
      tell({
        title: say("buildStarted", vars(b)),
        body: say("buildStartedBody", vars(b)),
        level: "info",
        actions: [action("actStop", "desk.agents.stop", { runId: b.runId }), folder(b)],
      }),
    ready: (b: Building, made: MakeArgs, bytes: number, tried?: Tried) =>
      tell({
        title: say("buildReady", vars(b)),
        body: say("buildReadyBody", {
          ...vars(b),
          size: `${Math.max(1, Math.round(bytes / 1024))} KB`,
          reach: reachOf(made),
          tried: tried?.opened === false ? say("buildNotTried") : "",
        }),
        ...(tried?.picture
          ? {
              picture: {
                src: tried.picture.src,
                width: tried.picture.width,
                height: tried.picture.height,
                alt: say("buildPicture", vars(b)),
              },
            }
          : {}),
        level: "success",
        actions: [
          action("actInstall", BUILD_INSTALL, { app: b.app }),
          action("actDiscard", BUILD_DISCARD, { app: b.app }),
          folder(b),
        ],
      }),
    ended: (b: Building, title: Ended, reason?: string) =>
      tell({
        title: say(title, vars(b)),
        body: say("buildEndedBody", {
          reason:
            title === "buildTimedOut"
              ? say("buildTimedOutWhy", { minutes: String(LIMIT_MINUTES) })
              : sentence(reason),
        }),
        level: title === "buildStopped" ? "info" : "warning",
        actions: [
          action("actAgain", BUILD_AGAIN, { app: b.app }),
          action("actDiscard", BUILD_DISCARD, { app: b.app }),
        ],
      }),
    installed: (b: Building, changed: boolean, previous?: string) =>
      tell({
        title: say(changed ? "changed" : "made", { name: b.name }),
        level: "success",
        actions: [undo(b, changed, previous)],
      }),
    problem: (
      b: Building,
      check: Extract<Check, { ok: false }>,
      changed: boolean,
      previous?: string,
    ) =>
      tell({
        title: say("buildOpenedBad", vars(b)),
        body: say("buildOpenedBody", {
          reason: check.blank ? say("buildOpenedBlank") : sentence(check.problems[0]?.message),
        }),
        level: "warning",
        actions: [undo(b, changed, previous)],
      }),
    discarded: (b: Building) => tell({ title: say("buildDiscarded", vars(b)), level: "info" }),
  };
}
