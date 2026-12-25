/**
 * `desk.apps.export` (ADR 0961): the person packs an app made on the desk into a `.desk-app` that a
 * market can review, from the command line (`endue app export <app> <id> <file>`). It reads the
 * app's current files with their digest (app.source), tries its page as a build is tried before
 * Install (`tryPage`, ADR 0958), and only when the trial passes asks the core for the bundle
 * (app.export) with that digest, so that what is packed is what was tried and the core refuses
 * files that changed in between. A key in the app stops it in the core; what else looks private
 * comes back in the answer with the bundle, for the person to look at before the caller writes
 * the file. The command is the person's alone: no agent or app runs it. The file is for a market's
 * review or the developer's own folder; no desk installs it directly.
 */
import type { AppExportResult, AppSourceResult, BridgeClient } from "@endue-ai/bridge";
import { CommandError, type Commands } from "../commands";
import type { Lang } from "../shell/copy";
import { makeText } from "./copy";
import { type FrameTheme, tryPage } from "./trial";

export const EXPORT_APP = "desk.apps.export";
const MANAGE = { permission: "app:manage" } as const;
/** The desk, the palette and the command line: the person's own callers. */
export const PERSON: ReadonlySet<string> = new Set(["desk", "desk.palette", "palette", "cli"]);
const USAGE = "Name the app and its publishing id: endue app export <app> <id> <file>.";

export interface ExportDeps {
  core: Pick<BridgeClient, "call">;
  lang: () => Lang;
  /** The theme the person uses, for the trial's picture. */
  theme?: () => FrameTheme | undefined;
}

/** The core's answer, with the trial's picture as the person sees it and the digest tried. */
export interface Exported extends AppExportResult {
  image?: { src: string; width: number; height: number };
  /** The digest of the files the trial opened, which app.submit carries (ADR 0967). */
  tried: string;
}

/** Pack `app` under `id` after the trial of its current files; throws why when it is not packed. */
export async function exportApp(deps: ExportDeps, app: string, id: string): Promise<Exported> {
  const { core } = deps;
  const source: AppSourceResult = await core.call("app.source", { app, scope: MANAGE });
  const theme = deps.theme?.();
  const { manifest, files, digest } = source;
  const setup = { language: deps.lang(), ...(theme ? { theme } : {}) };
  const tried = await tryPage(core, { manifest, files, digest }, setup);
  if (!tried.opened) {
    const why = tried.why ?? "its page could not be opened";
    throw new CommandError("failed", `${app} was not exported: ${why}. An export tries it first.`);
  }
  if (!tried.ok) {
    const head = `${app} was not exported: its page did not pass the trial.`;
    throw new CommandError("failed", [head, ...tried.reasons].join("\n"));
  }
  const exported = await core.call("app.export", { app, id, tried: digest, scope: MANAGE });
  const picture = tried.picture;
  return {
    ...exported,
    tried: digest,
    ...(picture
      ? { image: { src: picture.src, width: picture.width, height: picture.height } }
      : {}),
  };
}

export function mountAppExport(commands: Pick<Commands, "define">, deps: ExportDeps): () => void {
  return commands.define(EXPORT_APP, {
    title: () => makeText(deps.lang(), "cmdExport"),
    owner: "desk",
    keywords: ["export", "bundle", "market", "app"],
    run: async (args, { caller }) => {
      if (caller !== undefined && !PERSON.has(caller))
        throw new CommandError("failed", "Exporting an app is the person's to do, not an agent's.");
      const { app, id } = (args ?? {}) as { app?: unknown; id?: unknown };
      if (typeof app !== "string" || !app || typeof id !== "string" || !id)
        throw new CommandError("failed", USAGE);
      // The picture's bytes stay out: the core's answer names where the desk keeps it.
      const { image: _, tried: __, ...answer } = await exportApp(deps, app, id);
      return answer;
    },
  });
}
