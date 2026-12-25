// Why llama-server stopped, from the last lines it wrote: in words for the person (a catalog id with
// its parameters, worded where it is shown) and in English for the log and for agents.

/**
 * What went wrong: `english` for logs and agents, and `id` (a catalog id, with `params`) for the
 * window to word in the person's language, with the system's own error as `cause` when that says why;
 * no `id` is what the program itself said.
 * @typedef {{ english: string, id?: string, params?: Record<string, string | number>, cause?: unknown }} Fault
 */

/** Why llama-server stopped, from its last lines. @param {string[]} log @param {number | undefined} code @returns {Fault} */
export function faultOf(log, code) {
  const text = log.slice(-40).join("\n");
  if (/address already in use|bind.*failed/i.test(text))
    return { id: "engine.error.port", english: "The port was taken; try again." };
  if (
    /failed to (allocate|create).*buffer|out of memory|ggml_metal.*error|insufficient memory/i.test(
      text,
    )
  )
    return {
      id: "engine.error.memory",
      english:
        "Not enough memory for this model with these settings: lower the context or the GPU layers.",
    };
  if (/(invalid|unknown|unsupported) model architecture|unknown model architecture/i.test(text))
    return {
      id: "engine.error.architecture",
      english: "This engine does not know the model's architecture: update llama.cpp.",
    };
  if (/failed to (open|read|load).*(model|gguf)|gguf_init_from_file/i.test(text))
    return { id: "engine.error.file", english: "The model file could not be read." };
  const last = log.findLast((l) => /error|failed/i.test(l));
  if (last) return { english: last.replace(/^.*?(error|failed)/i, "$1").slice(0, 200) };
  return code === undefined
    ? { id: "engine.error.ended", english: "llama-server ended." }
    : {
        id: "engine.error.ended",
        english: `llama-server ended (${code}).`,
        cause: { code, message: "" },
      };
}

/** Words for why llama-server stopped, from its last lines. @param {string[]} log @param {number | undefined} code */
export const failureOf = (log, code) => faultOf(log, code).english;
