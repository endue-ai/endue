// The Today card's behaviour (ADR 0813): it reads the day when it starts, again when the index
// changes for one of its kinds (a sync, a reminder ticked off), when its window is looked at again,
// and when the day turns over. Its buttons open a source's connection, the desk's full Today view,
// and switch whether the card opens by itself each morning (desk.day.morning, the desk's policy).
import { caught } from "@endue-ai/ui";
import { readDay } from "./day.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {ReturnType<typeof import("./view.js").createView>} View
 * @typedef {import("./day.js").Day} Day
 */

const MORNING = "desk.day.morning";
/** How soon after a change of the index the card reads again, so a sync's burst is one read. */
const CALM_MS = 300;
/** How often the card looks whether the day turned over. */
const TICK_MS = 60_000;

export function createDay(
  /** @type {AppContext} */ ctx,
  /** @type {View} */ view,
  /** @type {{ win?: Window, now?: () => number }} */ options = {},
) {
  const { data, commands, messages } = ctx;
  const now = options.now ?? Date.now;
  /** @type {Day | undefined} */
  let day;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let calm;
  let reading = Promise.resolve();

  const read = () => {
    reading = reading
      .then(async () => {
        const at = now();
        day = await readDay(data, at);
        view.draw(day, at);
        view.status("");
      })
      .catch((error) => {
        view.status({ ...caught(error, messages.t("failed")), retry: () => void read() });
      });
    return reading;
  };
  const soon = () => {
    clearTimeout(calm);
    calm = setTimeout(() => void read(), CALM_MS);
  };
  const morning = async (/** @type {boolean | undefined} */ on) => {
    try {
      const answer = /** @type {{ on?: unknown }} */ (
        await commands.run(MORNING, on === undefined ? {} : { on })
      );
      view.morning(typeof answer?.on === "boolean" ? answer.on : undefined);
    } catch (error) {
      if (on === undefined) view.morning(undefined);
      else view.status(caught(error, messages.t("morning.failed")));
    }
  };
  /** Open something of the desk's; what is in the way is said under the card. */
  const open = (/** @type {string} */ id, /** @type {Record<string, unknown>} */ args) =>
    void commands.run(id, args).then(
      () => view.status(""),
      (error) => view.status(caught(error, messages.t("open.failed"))),
    );

  return {
    async start() {
      await Promise.all([read(), morning(undefined)]);
      for (const kind of ["event", "task", "message"]) {
        await data.subscribe({ kinds: [kind] }, soon).catch(() => undefined);
      }
      options.win?.addEventListener("focus", () => void read());
      options.win?.setInterval(() => {
        if (day && now() >= day.to) void read();
      }, TICK_MS);
    },
    /** Draw again in the desk's language now. */
    redraw() {
      if (day) view.draw(day, now());
    },
    connect: (/** @type {string} */ kind) => open("desk.connectors.open", { kinds: [kind] }),
    all: () => open("desk.today.open", {}),
    morning,
    again: () => void read(),
    /** Resolves once the reads started so far are drawn. */
    settled: () => reading,
  };
}
