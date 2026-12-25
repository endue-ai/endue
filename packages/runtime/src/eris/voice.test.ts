import { describe, expect, test } from "vitest";
import { sampleEnvelope } from "../bridge/browser";
import erisReply from "../bridge/envelopes/eris-reply.json";
import userHello from "../bridge/envelopes/user-hello.json";
import {
  BAND_EDGES,
  bandsFromSpectrum,
  CLOUD_SHEETS,
  CUE_FADE_MS,
  type Cue,
  follow,
  INWARD_STEP_MS,
  LISTEN_WAIT_MS,
  MAX_DISPLACEMENT,
  OUTWARD_STEP_MS,
  PULSE_TO_RIM_MS,
  type RingFrame,
  Voice,
} from "./voice";

const silent = new Array(9).fill(0);
/** Innermost and outermost ring with a visible displacement. */
const front = (disp: number[]) => {
  const moving = disp.map((d, k) => (Math.abs(d) > 0.003 ? k : -1)).filter((k) => k >= 0);
  return { inner: Math.min(...moving), outer: Math.max(...moving) };
};

function run(source: "user" | "eris", until: number, speak?: number[]) {
  const voice = new Voice();
  if (speak) voice.speak(speak);
  const frames = new Map<number, number[]>();
  const env = source === "user" ? userHello : erisReply;
  for (let t = 0; t <= until; t += 10) {
    const bands = sampleEnvelope(env, t);
    const frame = voice.update(t, {
      user: source === "user" ? bands : silent,
      eris: source === "eris" ? bands : silent,
    });
    frames.set(t, frame.disp);
  }
  return frames;
}

describe("sound enters through the rings", () => {
  test("nine bands: 80–250 Hz, 250 Hz–2 kHz, 2–8 kHz split 3, 4, 2", () => {
    expect(BAND_EDGES).toHaveLength(10);
    expect(BAND_EDGES[0]).toBe(80);
    expect(BAND_EDGES[3]).toBeCloseTo(250);
    expect(BAND_EDGES[7]).toBeCloseTo(2000);
    expect(BAND_EDGES[9]).toBe(8000);
    const bins = new Array(128).fill(0).map((_, i) => (i < 3 ? 255 : 0));
    expect(bandsFromSpectrum(bins, 48000)[0]).toBeGreaterThan(0);
  });

  test("attack is faster than release", () => {
    expect(follow(0, 1, 30)).toBeCloseTo(1 - Math.exp(-1));
    expect(follow(1, 0, 30)).toBeGreaterThan(0.8);
  });

  test("the user's voice travels from the rim inwards, pulling the mesh in", () => {
    // It passes the cloud's sheets first: the rim hears it that much later.
    const lead = CLOUD_SHEETS * INWARD_STEP_MS;
    const frames = run("user", 600 + lead);
    expect((frames.get(60) ?? [1]).every((d) => Math.abs(d) < 0.003)).toBe(true);
    const early = frames.get(60 + lead) ?? silent;
    const late = frames.get(500 + lead) ?? silent;
    expect(front(early).outer).toBe(8);
    expect(front(early).inner).toBeGreaterThan(front(late).inner);
    expect(Math.min(...late)).toBeLessThan(0);
    expect(Math.min(...late)).toBeGreaterThanOrEqual(-MAX_DISPLACEMENT);
  });

  test("it settles within 1.5 s after the user stops", () => {
    const frames = run("user", 1400 + 1500);
    expect(Math.max(...(frames.get(2900) ?? []).map(Math.abs))).toBeLessThan(
      0.3 * MAX_DISPLACEMENT,
    );
  });

  test("Eris's pulse leaves the core and reaches the rim 220 ms later", () => {
    const frames = run("eris", 400, [0]);
    expect(front(frames.get(40) ?? silent).outer).toBeLessThan(3);
    expect(Math.abs(frames.get(20)?.[8] ?? 1)).toBeLessThan(0.003);
    expect(frames.get(260)?.[8]).toBeGreaterThan(0.5 * MAX_DISPLACEMENT);
  });

  test("both voices at once cancel near ring 4 and read as an interruption", () => {
    const voice = new Voice();
    voice.speak([0, 100, 200, 300]);
    let interrupted = false;
    let disp: number[] = [];
    for (let t = 0; t <= 400; t += 10) {
      const f = voice.update(t, {
        user: sampleEnvelope(userHello, t),
        eris: sampleEnvelope(erisReply, t),
      });
      interrupted ||= f.interrupted;
      disp = f.disp;
    }
    expect(interrupted).toBe(true);
    expect(Math.abs(disp[4] ?? 1)).toBeLessThan(0.002);
  });

  test("reduced motion keeps brightness but moves nothing", () => {
    const voice = new Voice();
    voice.speak([0]);
    const f = voice.update(100, { user: silent, eris: silent }, true);
    expect(f.disp.every((d) => d === 0)).toBe(true);
    expect(Math.max(...f.glow)).toBeGreaterThan(0);
  });
});

describe("the voice cloud outside the rim", () => {
  /** One frame every 10 ms up to `until`; `at(t)` is the cloud then. */
  const clouds = (source: "user" | "eris", until: number, speak?: number[]) => {
    const voice = new Voice();
    if (speak) voice.speak(speak);
    const frames = new Map<number, RingFrame>();
    for (let t = 0; t <= until; t += 10) {
      // Her own voice shows as the pulses she schedules: the bands the host plays move nothing.
      const bands = sampleEnvelope(source === "user" ? userHello : erisReply, t);
      frames.set(
        t,
        voice.update(t, {
          user: source === "user" ? bands : silent,
          eris: source === "eris" ? bands : silent,
        }),
      );
    }
    return (t: number) => frames.get(t) as RingFrame;
  };
  const loud = (bands: number[] | undefined) => Math.max(0, ...(bands ?? []));

  test("has three sheets, each with the user's nine bands and the strength of her voice", () => {
    const { cloud } = new Voice().update(0, { user: silent, eris: silent });
    expect(cloud.user).toHaveLength(CLOUD_SHEETS);
    expect(cloud.eris).toHaveLength(CLOUD_SHEETS);
    expect(cloud.user.every((bands) => bands.length === 9)).toBe(true);
    expect(cloud.eris).toEqual([0, 0, 0]);
  });

  test("the user's voice reaches the outermost sheet at once, a sheet nearer every 70 ms, then the rim", () => {
    const at = clouds("user", 400);
    const outermost = CLOUD_SHEETS - 1;
    expect(loud(at(40).cloud.user[outermost])).toBeGreaterThan(0.05);
    expect(loud(at(40).cloud.user[0])).toBe(0);
    expect(loud(at(40 + INWARD_STEP_MS * outermost).cloud.user[0])).toBeGreaterThan(0.05);
    // The nearest sheet has it one step before the rim moves.
    const rim = (t: number) => Math.abs(at(t).disp[8] ?? 0);
    expect(rim(40 + INWARD_STEP_MS * outermost)).toBeLessThan(0.003);
    expect(rim(40 + INWARD_STEP_MS * CLOUD_SHEETS + 20)).toBeGreaterThan(0.003);
  });

  test("her voice reaches the nearest sheet after the rim, and the outermost last", () => {
    const at = clouds("eris", 500, [0]);
    expect(at(PULSE_TO_RIM_MS - 20).cloud.eris).toEqual([0, 0, 0]);
    const first = PULSE_TO_RIM_MS + OUTWARD_STEP_MS;
    const near = Math.ceil((first + 10) / 10) * 10;
    expect(at(near).cloud.eris[0]).toBeGreaterThan(0);
    expect(at(near).cloud.eris[CLOUD_SHEETS - 1]).toBe(0);
    expect(at(near + 60).cloud.eris[CLOUD_SHEETS - 1]).toBeGreaterThan(0.3);
    expect(Math.max(...at(near + 60).cloud.eris)).toBeLessThanOrEqual(1);
  });
});

describe("cues shape the quiet rings", () => {
  const quiet = (cue: Cue, until: number) => {
    const voice = new Voice();
    let frame = voice.update(0, { user: silent, eris: silent }, false, cue);
    for (let t = 10; t <= until; t += 10) {
      frame = voice.update(t, { user: silent, eris: silent }, false, cue);
    }
    return frame;
  };

  test("listening: the breath at first, then ripples pulled in from the rim once it stays quiet", () => {
    const early = quiet("listen", LISTEN_WAIT_MS - 100);
    expect(Math.min(...early.disp)).toBeGreaterThanOrEqual(0);
    let inward = 0;
    const voice = new Voice();
    for (let t = 0; t <= LISTEN_WAIT_MS + CUE_FADE_MS + 1500; t += 10) {
      const f = voice.update(t, { user: silent, eris: silent }, false, "listen");
      if (t > LISTEN_WAIT_MS + CUE_FADE_MS) inward = Math.min(inward, ...f.disp);
    }
    expect(inward).toBeLessThan(-0.3 * MAX_DISPLACEMENT);
    expect(inward).toBeGreaterThanOrEqual(-MAX_DISPLACEMENT);
  });

  test("thinking: a wave rolls out from the core, inner rings moving most", () => {
    const voice = new Voice();
    const peak = new Array<number>(9).fill(0);
    let mode = "";
    for (let t = 0; t <= 4000; t += 10) {
      const f = voice.update(t, { user: silent, eris: silent }, false, "think");
      if (t > CUE_FADE_MS) {
        f.disp.forEach((d, k) => {
          peak[k] = Math.max(peak[k] ?? 0, Math.abs(d));
        });
      }
      mode = f.mode;
    }
    expect(mode).toBe("thinking");
    expect(peak[0]).toBeGreaterThan(peak[8] ?? 1);
    expect(peak[0]).toBeLessThanOrEqual(0.5 * MAX_DISPLACEMENT + 1e-9);
  });

  test("sound wins over a cue: the user's voice still flows inward while she thinks", () => {
    const voice = new Voice();
    let frame = voice.update(0, { user: silent, eris: silent }, false, "think");
    for (let t = 10; t <= 500; t += 10) {
      frame = voice.update(t, { user: sampleEnvelope(userHello, t), eris: silent }, false, "think");
    }
    expect(frame.mode).toBe("listening");
    expect(Math.max(...frame.disp)).toBeLessThanOrEqual(0);
  });
});
