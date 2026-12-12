/**
 * How Eris is doing, on the desk (ADR 0666): the tally read once at start and pruned to 90 days,
 * `desk.eris.metrics.read` answering each measure over the last 7 and 30 days against its target
 * (Settings › Eris voice draws it; agents may read it too), and `desk.eris.metrics.erase`
 * forgetting every count, for the person alone. The tally is written once more when the desk goes.
 */
import type { Language } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import { metricsText } from "./copy";
import { countingOn, eraseMetrics, loadMetrics, type MetricsCtx, saveMetrics } from "./count";
import { MONTH, type ReportRow, report } from "./report";
import { lastDays } from "./tally";

export const READ = "desk.eris.metrics.read";
export const ERASE = "desk.eris.metrics.erase";

export interface MetricsRead {
  /** Whether counting is on. */
  on: boolean;
  rows: ReportRow[];
}

/** Each measure now, for the last 7 and 30 days. */
export async function readMetrics(ctx: MetricsCtx): Promise<MetricsRead> {
  const tally = await loadMetrics(ctx);
  return {
    on: countingOn(ctx.runtime.settings),
    rows: report(tally, lastDays(ctx.wall(), MONTH)),
  };
}

export function mountMetrics(
  ctx: MetricsCtx & {
    store: { get(): { lang: Language } };
    runtime: MetricsCtx["runtime"] & { commands: Pick<Commands, "define"> };
  },
): () => void {
  const lang = () => ctx.store.get().lang;
  void loadMetrics(ctx);
  const offs = [
    ctx.runtime.commands.define(READ, {
      title: () => metricsText(lang(), "command.read"),
      keywords: ["eris", "metrics", "quality", "how", "품질", "지표", "어땠어"],
      owner: "desk",
      run: () => readMetrics(ctx),
      agent: {
        description:
          "How well Eris has worked on this computer, counted locally: each measure (missed calls, false wakes a day, first sound p50 and p90 in ms, requests done and undone, items she brought up taken and dismissed, timing notes a week, approvals answered in words, final checks that found a gap) over the last 7 and 30 days, with its value (a share 0..1, a rate or ms), what it was measured from, its target (most or least) and whether it is met. Read it when the person asks how she has been doing.",
        readOnly: true,
      },
    }),
    ctx.runtime.commands.define(ERASE, {
      title: () => metricsText(lang(), "command.erase"),
      keywords: ["eris", "metrics", "erase", "품질", "기록", "지우기"],
      owner: "desk",
      run: () => eraseMetrics(ctx).then(() => ({ erased: true })),
    }),
  ];
  return () => {
    for (const off of offs) off();
    void saveMetrics(ctx);
  };
}
