/** The helper panel combines assigned tasks with local work Eris started directly. */
import type { DeskState } from "../shell/state";
import { localName } from "../system/local-ids";
import type { Helper } from "./delegation-tasks";

export function helperRows(s: DeskState): Helper[] {
  const local = s.localRuns.filter(
    (run) => run.caller === "agent:eris" || s.erisRuns.includes(run.runId),
  );
  return [
    ...s.helpers,
    ...local.map(
      (run): Helper => ({
        id: run.runId,
        batch: "",
        agent: run.agent,
        name: localName(s.localAgents, run.agent),
        task: run.prompt,
        source: "local",
        state: run.state,
        text: run.error || run.text,
      }),
    ),
  ];
}
