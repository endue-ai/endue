// The counters of the made-up llama.cpp server, over every request whoever sends it: /slots shows the
// answer being written as it grows, and /metrics counts a generation when it ends, its two speeds
// averaged over what ended since they were last read.

export function createCounters({ ctx = 16384 } = {}) {
  /** @type {{ id: number, busy: boolean, task?: number, prompt: number, decoded: number }[]} */
  const slots = [{ id: 0, busy: false, prompt: 0, decoded: 0 }];
  const total = { prompt: 0, promptMs: 0, predicted: 0, predictedMs: 0, most: 0 };
  const recent = { prompt: 0, promptMs: 0, predicted: 0, predictedMs: 0 };
  let tasks = 0;

  /** @param {"prompt" | "predicted"} what @param {number} tokens @param {number} ms */
  function count(what, tokens, ms) {
    for (const sum of [total, recent]) {
      sum[what] += tokens;
      sum[`${what}Ms`] += ms;
    }
  }

  return {
    /** A request starts with its prompt read. @param {number} prompt @param {number} promptMs */
    begin(prompt, promptMs) {
      let slot = slots.find((s) => !s.busy);
      if (!slot) {
        slot = { id: slots.length, busy: false, prompt: 0, decoded: 0 };
        slots.push(slot);
      }
      const mine = Object.assign(slot, { busy: true, task: ++tasks, prompt, decoded: 0 });
      const started = performance.now();
      count("prompt", prompt, promptMs);
      return {
        token() {
          mine.decoded++;
          total.most = Math.max(total.most, mine.prompt + mine.decoded);
        },
        end() {
          if (!mine.busy) return;
          mine.busy = false;
          count("predicted", mine.decoded, performance.now() - started);
        },
      };
    },

    slots: () =>
      slots.map((s) => ({
        id: s.id,
        n_ctx: ctx,
        speculative: false,
        is_processing: s.busy,
        ...(s.task === undefined
          ? {}
          : {
              id_task: s.task,
              n_prompt_tokens: s.prompt + s.decoded,
              n_prompt_tokens_processed: s.prompt,
              n_prompt_tokens_cache: 0,
              next_token: [
                {
                  has_next_token: s.busy,
                  has_new_line: false,
                  n_remain: -1,
                  n_decoded: s.decoded,
                },
              ],
            }),
      })),

    metrics() {
      const speed = (/** @type {number} */ tokens, /** @type {number} */ ms) =>
        ms > 0 ? (tokens / ms) * 1000 : 0;
      /** @type {[string, "counter" | "gauge", number][]} */
      const rows = [
        ["prompt_tokens_total", "counter", total.prompt],
        ["prompt_seconds_total", "counter", total.promptMs / 1000],
        ["tokens_predicted_total", "counter", total.predicted],
        ["tokens_predicted_seconds_total", "counter", total.predictedMs / 1000],
        ["n_tokens_max", "counter", total.most],
        ["prompt_tokens_seconds", "gauge", speed(recent.prompt, recent.promptMs)],
        ["predicted_tokens_seconds", "gauge", speed(recent.predicted, recent.predictedMs)],
        ["requests_processing", "gauge", slots.filter((s) => s.busy).length],
        ["requests_deferred", "gauge", 0],
      ];
      Object.assign(recent, { prompt: 0, promptMs: 0, predicted: 0, predictedMs: 0 });
      return rows
        .map(([name, type, value]) => {
          const full = `llamacpp:${name}`;
          return `# HELP ${full} Made up.\n# TYPE ${full} ${type}\n${full} ${Number(value.toPrecision(6))}\n`;
        })
        .join("");
    },
  };
}
