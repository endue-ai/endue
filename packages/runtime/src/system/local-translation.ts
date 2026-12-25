import type { LocalAsk } from "../bridge/types";

// A single supplied word and an explicit target language. Leave references to documents,
// ongoing work and compound instructions to the worker with its usual reasoning settings.
const korean =
  /^([\p{L}]{1,32}?)\s+(?:영어|한국어|일본어|중국어|프랑스어|독일어|스페인어)로\s*번역(?:하기|해(?:\s*줘|\s*주세요)?)?[.!?]?$/u;
const english =
  /^translate +([\p{L}]{1,32}) +(?:in)?to +(?:English|Korean|Japanese|Chinese|French|German|Spanish)[.!?]?$/iu;
const reference =
  /^(?:파일|내용|문서|본문|자료|코드|이거|이것|그거|그것|결과|답변|이전|선택영역|위|아래)(?:을|를)?$|^(?:it|this|that|these|those|file|document|readme|code|selection|above|below)$/iu;

/** The request Eris sends and looks for in the core's started event. Keep the original
 * task on its card and change neither the user's configuration nor a resumed session. */
export function translationAsk(task: LocalAsk): LocalAsk {
  if (
    task.agent !== "codex" ||
    task.access !== "read-only" ||
    task.sessionId ||
    task.fork ||
    task.model ||
    task.effort ||
    task.images?.length ||
    /[\r\n]/u.test(task.prompt)
  )
    return task;
  const word = (korean.exec(task.prompt) ?? english.exec(task.prompt))?.[1];
  if (!word || reference.test(word)) return task;
  return {
    ...task,
    effort: "low",
    prompt: `${task.prompt}\n\nAnswer the request above with just the translated word in the requested language. Do not translate the instruction itself. Do not use tools or inspect files.`,
  };
}
