/**
 * `desk.apps.submit` (ADR 0967): the person sends an app made on the desk to a market for its
 * review, from the command line (`endue app submit <app> <id> [--market <url>] [--yes]`) or from
 * Settings › Apps in a development build. It reads, tries and packs the app as `desk.apps.export`
 * does (`exportApp`), from one reading, and asks the core to send that bundle with the digest
 * tried and the bundle's sha256: what is sent is what the person looked at, and what the trial
 * opened. While anything in it looks private, nothing is sent until the caller says `yes`, after
 * the person saw the list. The market is the one named, or else the setting `desk.market.submit`;
 * the core sends only to a market on this computer for now. The command is the person's alone.
 */
import type { AppPrivateFinding, AppSubmitResult } from "@endue-ai/bridge";
import { CommandError, type Commands } from "../commands";
import { makeText } from "./copy";
import { type ExportDeps, exportApp, PERSON } from "./export";

export const SUBMIT_APP = "desk.apps.submit";
/** Where Submit… sends, when the caller names no market. */
export const SUBMIT_SETTING = "desk.market.submit";
const MANAGE = { permission: "app:manage" } as const;
const USAGE = "Name the app and its publishing id: endue app submit <app> <id> [--market <url>].";
const NO_MARKET =
  "Name a market on this computer: endue app submit <app> <id> --market http://127.0.0.1:<port>/, or set desk.market.submit.";

export interface SubmitDeps extends ExportDeps {
  /** The market the setting names, if it names one. */
  market: () => string | undefined;
}

/** Sent, with the market's answer; or held, for the person to look at what looks private first. */
export type Submitted =
  | ({ sent: true } & AppSubmitResult)
  | { sent: false; id: string; sha256: string; private: AppPrivateFinding[] };

/** Submit `app` as `id` to `market`; throws why when it is not sent. */
export async function submitApp(
  deps: ExportDeps,
  app: string,
  id: string,
  market: string,
  yes: boolean,
): Promise<Submitted> {
  const exported = await exportApp(deps, app, id);
  if (exported.private.length > 0 && !yes)
    return { sent: false, id: exported.id, sha256: exported.sha256, private: exported.private };
  const params = { app, id, tried: exported.tried, sha256: exported.sha256, market, scope: MANAGE };
  const answer = await deps.core.call("app.submit", params);
  return { sent: true, ...answer };
}

/** The market the setting's value names, if it is words. */
export function marketOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

export function mountAppSubmit(commands: Pick<Commands, "define">, deps: SubmitDeps): () => void {
  return commands.define(SUBMIT_APP, {
    title: () => makeText(deps.lang(), "cmdSubmit"),
    owner: "desk",
    keywords: ["submit", "publish", "market", "app"],
    run: async (args, { caller }) => {
      if (caller !== undefined && !PERSON.has(caller))
        throw new CommandError(
          "failed",
          "Submitting an app is the person's to do, not an agent's.",
        );
      const given = (args ?? {}) as Record<string, unknown>;
      const { app, id, market, yes } = given;
      if (typeof app !== "string" || !app || typeof id !== "string" || !id)
        throw new CommandError("failed", USAGE);
      if (market !== undefined && typeof market !== "string")
        throw new CommandError("failed", USAGE);
      const where = marketOf(market) ?? deps.market();
      if (!where) throw new CommandError("failed", NO_MARKET);
      return submitApp(deps, app, id, where, yes === true);
    },
  });
}
