// A replay of an errand of Eris's (ADR 0831): its steps and frames from computer.replays.get, each
// frame's picture from computer.replays.frame as it is about to show, played on the time line of
// `player.js` at 1×, 2× or 4×; a step pressed in the list jumps there; the act's mark is outlined
// and, while hiding is on, the addresses and amounts are covered; "Save a video to share" asks the
// core for an MP4. The view is handed in, so the tests drive it without a DOM.
import { caught, failureKind, worded } from "@endue-ai/ui";
import {
  lengthOf,
  playhead,
  SPEEDS,
  secondsOf,
  slotAt,
  stepStart,
  ticks,
  timeline,
} from "./player.js";

/** @typedef {{ call(method: string, params: unknown): Promise<any> }} Bridge */
/** @typedef {(id: string, params?: Record<string, string | number>) => string} Say */
/** @typedef {{ show(model: Model): void }} View */
/**
 * @typedef {{ x: number, y: number, width: number, height: number }} Box a box in percent of the
 *   picture
 * @typedef {{ state: "empty" | "loading" | "gone" | "failed" | "ready", title: string, meta: string,
 *   failure: import("@endue-ai/ui").ErrorPanel | null,
 *   speed: number, playing: boolean, mask: boolean, picture: string | null, alt: string,
 *   mark: Box | null, masks: Box[], steps: Array<{ n: number, action: string, app: string,
 *   current: boolean, failed: string | null }>, ticks: Array<{ step: number, at: number }>,
 *   played: number, time: string, saving: boolean, status: import("@endue-ai/ui").Status }} Model
 */

const SEE = { permission: "computer:see" };
/** How often the page looks again while it plays. */
export const TICK_MS = 100;

/** `box` (pixels of a frame `width` × `height`) in percent of it. */
const percent = (
  /** @type {{ x: number, y: number, width: number, height: number }} */ box,
  /** @type {number} */ width,
  /** @type {number} */ height,
) => ({
  x: (box.x / width) * 100,
  y: (box.y / height) * 100,
  width: (box.width / width) * 100,
  height: (box.height / height) * 100,
});

/** A clock time of an RFC 3339 instant, `HH:MM:SS`. */
const clockOf = (/** @type {string} */ at) => at.slice(11, 19);

/**
 * @param {Bridge} bridge
 * @param {View} view
 * @param {Say} t
 * @param {{ now(): number, every(ms: number, run: () => void): () => void }} clock
 */
export function createReplay(bridge, view, t, clock) {
  /** @type {any} */
  let got = null;
  /** @type {ReturnType<typeof timeline>} */
  let line = [];
  /** @type {Model["state"]} */
  let state = "loading";
  /** Which replay was asked for, and why it did not open. @type {{ id?: string, error?: unknown }} */
  let wanted = {};
  let mask = true;
  let saving = false;
  /** @type {Model["status"]} */
  let status = "";
  /** @type {Map<number, string>} */
  const pictures = new Map();
  /** @type {Set<number>} */
  const asked = new Set();
  const head = playhead(() => clock.now());
  /** @type {(() => void) | null} */
  let ticking = null;

  /** Ask for frame `n`'s picture once; show again once it came. */
  const want = (/** @type {number} */ n) => {
    if (!got || asked.has(n)) return;
    asked.add(n);
    const id = got.replay.id;
    bridge.call("computer.replays.frame", { id, frame: n, scope: SEE }).then(
      (/** @type {any} */ frame) => {
        if (got?.replay.id !== id) return;
        pictures.set(n, `data:${frame.mediaType};base64,${frame.image}`);
        show();
      },
      () => {},
    );
  };

  const model = () => {
    const length = lengthOf(line);
    const at = Math.min(head.at(), length);
    const slot = slotAt(line, at);
    const frame = slot?.frame;
    if (frame) {
      want(frame.n);
      const next = line[line.indexOf(slot) + 1];
      if (next) want(next.frame.n);
    }
    const step = frame ? got.steps.find((/** @type {any} */ s) => s.n === frame.step) : null;
    const box = (/** @type {any} */ b) => percent(b, frame.width, frame.height);
    return /** @type {Model} */ ({
      state,
      failure:
        state === "failed"
          ? { ...caught(wanted.error, t("openFailed")), retry: () => void open(wanted.id) }
          : null,
      title: got?.steps[0]?.action ?? "",
      meta: got
        ? `${clockOf(got.replay.started)}–${clockOf(got.replay.ended)} · ${got.replay.apps.join(", ")}`
        : "",
      speed: head.rate,
      playing: head.playing(),
      mask,
      picture: frame ? (pictures.get(frame.n) ?? null) : null,
      alt: step ? t("picture", { n: step.n, action: step.action }) : "",
      mark: frame?.mark ? box(frame.mark) : null,
      masks: frame && mask ? frame.masks.map(box) : [],
      steps: (got?.steps ?? []).map((/** @type {any} */ s) => ({
        n: s.n,
        action: s.action,
        app: s.app ?? "",
        current: s.n === frame?.step,
        failed: s.ok ? null : worded(t("step.failed"), s.error).message,
      })),
      ticks: got
        ? ticks(
            line,
            got.steps.map((/** @type {any} */ s) => s.n),
          )
        : [],
      played: length ? at / length : 0,
      time: got
        ? t("time", {
            at: secondsOf(at),
            length: secondsOf(length),
            took: secondsOf(got.replay.seconds * 1000),
          })
        : "",
      saving,
      status,
    });
  };

  const show = () => view.show(model());

  const stopTicking = () => {
    ticking?.();
    ticking = null;
  };
  const tick = () => {
    if (head.at() >= lengthOf(line)) {
      head.pause();
      head.seek(lengthOf(line));
      stopTicking();
    }
    show();
  };

  /** Open replay `id`, or the newest without one. */
  async function open(/** @type {string | undefined} */ id) {
    stopTicking();
    head.pause();
    head.seek(0);
    state = "loading";
    status = "";
    wanted = { id };
    show();
    try {
      const found =
        id ?? (await bridge.call("computer.replays.list", { scope: SEE })).replays[0]?.id;
      if (!found) {
        got = null;
        line = [];
        state = "empty";
        return show();
      }
      got = await bridge.call("computer.replays.get", { id: found, scope: SEE });
      line = timeline(got.frames);
      pictures.clear();
      asked.clear();
      state = "ready";
    } catch (error) {
      got = null;
      line = [];
      wanted.error = error;
      state = failureKind(error) === "notFound" ? "gone" : "failed";
    }
    show();
  }

  return {
    open,
    play() {
      if (!got) return;
      if (head.at() >= lengthOf(line)) head.seek(0);
      head.play();
      stopTicking();
      ticking = clock.every(TICK_MS, tick);
      show();
    },
    pause() {
      head.pause();
      stopTicking();
      show();
    },
    /** @param {number} speed */
    speed(speed) {
      if (SPEEDS.includes(speed)) head.speed(speed);
      show();
    },
    /** Jump to step `n`. @param {number} n */
    step(n) {
      head.seek(stepStart(line, n));
      show();
    },
    /** @param {boolean} on */
    mask(on) {
      mask = on;
      show();
    },
    /** Save the replay as a video to share, hidden as the page shows it. */
    async save() {
      if (!got || saving) return;
      saving = true;
      status = t("saving");
      show();
      try {
        const id = got.replay.id;
        const saved = await bridge.call("computer.replays.export", { id, mask, scope: SEE });
        const name = String(saved.path).split("/").pop() ?? saved.path;
        const seconds = secondsOf(saved.seconds * 1000);
        status = t(mask ? "saved" : "saved.plain", { name, seconds });
      } catch (error) {
        status = caught(error, t("saveFailed"));
      }
      saving = false;
      show();
    },
    show,
    model,
    dispose: stopTicking,
  };
}
