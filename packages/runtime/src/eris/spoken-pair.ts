import type { BrainReply, BrainStep } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import type { Assignment } from "./delegation-tasks";
import { pairText } from "./spoken-pair/copy";

const target = /(코덱스|클로드|codex|claude)\s*(?:한테|에게)(?:는)?\s*/giu;
const ending = /[,.，。\s]*동시에\s*맡겨(?:\s*(?:줘|주세요))?[.!。！]*$/u;
const independent = /(?:만들|정리하|요약하|번역하|계산하|비교하|검토하|설명하|소개하|나열하)기$/u;
const contextual =
  /코덱스|클로드|codex|claude|결과|이전|먼저|다음|이어서|끝나면|한다면|경우|순서대로|하고\s|거나|그걸|그것|아니|잠깐|정지|둘\s*다|각각|마지막|앞에서|대신|말고|하지\s*마|취소|중단|승인|세션|파일|저장|삭제|수정|전송|보내|메일|실행|[;:?!,.。，\n]/iu;

/** Only an explicit pair of independent, read-only assignments. A shared instruction,
 * dependency, ambiguous target or change of mind needs the normal conversation. */
export function spokenPair(text: string): Assignment[] | undefined {
  const line = text.trim();
  if (line.length > 500 || !ending.test(line)) return;
  const body = line.replace(ending, "");
  const names = [...body.matchAll(target)];
  if (names.length !== 2 || names[0]?.index !== 0) return;
  const tasks: Assignment[] = [];
  for (const [i, name] of names.entries()) {
    const agent = /^(코덱스|codex)$/iu.test(name[1] ?? "") ? "codex" : "claude";
    const task = body
      .slice(name.index + name[0].length, names[i + 1]?.index)
      .replace(/[,，。.\s]+$/u, "")
      .replace(/기를$/u, "기");
    if (!independent.test(task) || contextual.test(task)) return;
    if (tasks.some((t) => t.agent === agent || t.task === task)) return;
    tasks.push({ agent, task, source: "local" });
  }
  return tasks;
}

let next = 0;

/** Send the same registered command as a model's tool call, with the same caller, grants
 * and turn tracking. Never retry through the brain once a delegation has been attempted. */
export async function delegatePair(
  ctx: ShellCtx,
  tasks: Assignment[],
  step: (s: BrainStep) => void,
): Promise<BrainReply | undefined> {
  const { localAgents, lang } = ctx.store.get();
  if (!tasks.every((t) => localAgents.some((a) => a.id === t.agent && a.program))) return;
  const { commands } = ctx.runtime;
  const policy = await commands.run("desk.brain.list").catch(() => undefined);
  if (
    !policy ||
    typeof policy !== "object" ||
    !("localOnly" in policy) ||
    policy.localOnly !== false
  )
    return;
  const call = { command: "desk.eris.delegate", provider: "desk", callId: `spoken-pair-${++next}` };
  step({ ...call, kind: "tool", title: erisText(lang, "helpers.delegate") });
  try {
    // A request to make a table can otherwise produce a file-edit plan in read-only mode.
    const jobs = tasks.map((job) => ({
      ...job,
      task: `${job.task}. ${pairText(lang, "inChat")}`,
    }));
    await commands.run(call.command, { tasks: jobs }, "agent:eris");
  } catch {
    step({ ...call, kind: "tool-result", ok: false });
    return { text: pairText(lang, "failed"), reason: "failed" };
  }
  step({ ...call, kind: "tool-result", ok: true });
  return { text: pairText(lang, "sent") };
}
