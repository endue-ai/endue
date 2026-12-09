// The shell's own words: the English an agent reads is what en.json says, every language has the
// shell's messages, and a failure the studio words itself is worded where it is shown.
import { describe, expect, it } from "vitest";
import { diagnose, errorText, faulty } from "../ui/errors.js";
import { ago, duration } from "../ui/format.js";
import { problemOf, problemText, since, stateLabel } from "../ui/model.js";
import { envSpecs, imageRef, objectRef, portSpec, restartPolicy, volumeSpec } from "../ui/refs.js";
import { useMessages } from "../ui/words.js";
import { en, say, words } from "./words";

const fails = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error as Error & { fault?: string; params?: Record<string, string> };
  }
  throw new Error("did not fail");
};

describe("a check that fails", () => {
  const cases: Array<() => unknown> = [
    ...["container", "volume", "network", "driver", "service", "container name"].flatMap((what) => [
      () => objectRef("-x", `The ${what}`),
      () => objectRef("", `The ${what}`),
    ]),
    () => imageRef("Bad Image"),
    () => portSpec("80:x"),
    () => portSpec("99999"),
    () => portSpec("1.2.3.999:80:80"),
    () => envSpecs(["NOEQ"]),
    () => volumeSpec("data:/x:wrong"),
    () => volumeSpec("relative"),
    () => restartPolicy("sometimes"),
  ];

  it("keeps its English for the agents, and en.json says the same", () => {
    useMessages(en);
    for (const run of cases) {
      const error = fails(run);
      expect(error.fault, error.message).toBeTypeOf("string");
      expect(errorText(error), error.message).toBe(error.message);
    }
  });

  it("is worded in the desk's language where it is shown", async () => {
    const error = fails(() => objectRef("-x", "The volume"));
    useMessages(await words("de"));
    expect(errorText(error)).toBe((await words("de")).t("error.badName.volume", { value: '"-x"' }));
    expect(errorText(error)).toContain("Volume");
    expect(errorText(error)).not.toBe(error.message);
    const { text, fault, params } = diagnose(["ps"], {
      code: 2,
      signal: null,
      stdout: "",
      stderr: "",
    });
    expect(errorText(faulty(text, fault ?? "", params))).toBe(
      (await words("de")).t("error.exited", { what: "ps", code: "2" }),
    );
  });
});

describe("how long a thing takes", () => {
  it("is said in the desk's language", async () => {
    const spans = [850, 12_000, 200_000, 7_440_000, 273_600_000];
    useMessages(en);
    expect(spans.map(duration)).toEqual(["850 ms", "12s", "3m 20s", "2h 4m", "3d 4h"]);
    useMessages(await words("ja"));
    expect(spans.map(duration)).toEqual(["850 ms", "12秒", "3分20秒", "2時間4分", "3日4時間"]);
  });
});

describe("a container's state and trouble", () => {
  const container = { state: "restarting", restarts: 4, health: "", exitCode: 0 } as never;

  it("keeps the English text of a problem for the agents and draws it in the desk's language", async () => {
    useMessages(en);
    const problem = problemOf(container);
    expect(problem?.text).toBe("Restarting again and again (4 restarts)");
    expect(problem && problemText(problem)).toBe(problem?.text);
    useMessages(await words("ko"));
    expect(problem && problemText(problem)).toBe(
      (await words("ko")).t("state.problem.loop", { count: 4 }),
    );
    expect(stateLabel(container)).toBe((await words("ko")).t("state.restarting"));
    expect(since({ state: "created" } as never)).toBe((await words("ko")).t("state.neverStarted"));
  });

  it("tells a time in the desk's language", async () => {
    const now = Date.now();
    useMessages(en);
    expect(ago(now - 4 * 60_000, now)).toBe("4 minutes ago");
    expect(ago(now - 1000, now)).toBe(say("format.justNow"));
    useMessages(await words("fr"));
    expect(ago(now - 4 * 60_000, now)).toBe("il y a 4 minutes");
  });
});
