/**
 * How Eris is doing, on the desk (ADR 0665): the tally read once at start and pruned to 90 days,
 * `desk.eris.metrics.read` answering each measure over the last 7 and 30 days against its target
 * (Settings › Eris voice draws it), and `desk.eris.metrics.erase` forgetting every count. Neither
 * is offered to agents yet: one needs the desk's command words first (`keywords/`, ADR 0495). The
 * tally is written once more when the desk goes.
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
