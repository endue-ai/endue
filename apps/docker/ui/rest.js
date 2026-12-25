// What the app's own streams do while nobody sees the page, and what a page that goes leaves: the core
// keeps an app's processes when its window sleeps or closes (ADR 0070, ADR 0179). Out of sight, the
// resource use and a followed log stop and nothing is read again; the event stream goes on for the
// alerts. Asked what to keep before it is put to sleep, the page stops that one too. A window that
// closes is not asked, so the streams' process ids are saved, and the next page ends those (docker.js).

/** How long after a page was asked what to keep it takes itself as staying: the desk waits 2 s. */
export const STAYED_MS = 5_000;

/**
 * @param {object} deps
 * @param {import("./reach.js").Page} deps.page
 * @param {import("./watch.js").Clock} deps.clock
 * @param {Pick<import("@endue-ai/app-sdk").AppSurface, "onUnload">} deps.surface
 * @param {Pick<ReturnType<typeof import("./logs.js").createLogs>, "rest" | "wake">} deps.logs
 * @param {Pick<ReturnType<typeof import("./live.js").createLive>, "shown" | "everything">} deps.live
 * @param {Pick<ReturnType<typeof import("./follow.js").createFollow>, "start" | "stop" | "away">} deps.watch
 * @param {Pick<ReturnType<typeof import("./stats.js").createStatsStream>, "stop">} deps.stream
 * @param {Pick<ReturnType<typeof import("./engine.js").createEngine>, "up">} deps.engine
 * @param {() => void} deps.wantStats Stream resource use, or stop, as what is on screen says.
 */
export function createRest({ page, clock, surface, logs, live, watch, stream, engine, wantStats }) {
  /** The page was asked what to keep, and stopped following the engine. */
  let hushed = false;

  const wake = () => {
    if (hushed && engine.up()) {
      watch.start();
      live.everything();
    } else if (hushed) watch.away();
    hushed = false;
    wantStats();
    live.shown();
    // A container that is gone says so under its lines.
    void logs.wake().catch(() => {});
  };

  page.onHidden(() => {
    wantStats();
    void logs.rest();
  });
  page.onShown(wake);
  surface.onUnload(async () => {
    hushed = true;
    await Promise.all([watch.stop(), stream.stop(), logs.rest()]);
    // Shown again meanwhile, it stays; a page that went runs no timers.
    clock.setTimeout(() => {
      if (hushed && !page.hidden()) wake();
    }, STAYED_MS);
  });
}
