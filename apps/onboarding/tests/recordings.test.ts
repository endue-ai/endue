import { readdirSync, readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { recordedVoice, recordings } from "../ui/recordings.js";
import { SAY } from "../ui/script.js";

test("each spoken script entry names a shipped mono 24 kHz WAV", () => {
  const dir = new URL("../ui/recordings/", import.meta.url);
  const keys = [...recordings.values()].map((key) => `${key}.wav`).sort();
  expect(
    readdirSync(dir)
      .filter((key) => key.endsWith(".wav"))
      .sort(),
  ).toEqual(keys);
  for (const file of keys) {
    const bytes = readFileSync(new URL(file, dir));
    expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
    expect(bytes.toString("ascii", 8, 12)).toBe("WAVE");
    const format = bytes.indexOf(Buffer.from("fmt ")) + 8;
    expect(bytes.readUInt16LE(format + 2)).toBe(1);
    expect(bytes.readUInt32LE(format + 4)).toBe(24000);
    expect(bytes.length).toBeGreaterThan(24000);
  }
});

test("queues consecutive lines and skips the active and pending lines together", async () => {
  const clips: Array<{
    onended?: () => void;
    play: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
  }> = [];
  const make = () => {
    const clip = { play: vi.fn().mockResolvedValue(undefined), pause: vi.fn() };
    clips.push(clip);
    return clip;
  };
  const voice = recordedVoice(undefined, make);
  voice.speak(SAY.talk);
  voice.speak(SAY.microphone);
  expect(clips).toHaveLength(1);
  clips[0]?.onended?.();
  expect(clips).toHaveLength(2);
  voice.speak(SAY.work);
  voice.cancel();
  expect(clips[1]?.pause).toHaveBeenCalledOnce();
  clips[1]?.onended?.();
  expect(clips).toHaveLength(2);
});

test("a blocked autoplay uses the packaged clip through the host and is interruptible", async () => {
  const commands = { run: vi.fn().mockImplementation(() => new Promise(() => {})) };
  const voice = recordedVoice(commands, () => ({
    play: () => Promise.reject(new DOMException("gesture required", "NotAllowedError")),
    pause: vi.fn(),
  }));
  voice.speak(SAY.talk);
  await Promise.resolve();
  const id = commands.run.mock.calls[0]?.[1].id;
  expect(commands.run).toHaveBeenCalledWith("desk.eris.play-recording", { id, key: "talk" });
  voice.cancel();
  expect(commands.run).toHaveBeenLastCalledWith("desk.eris.play-recording", { id });
});

test("a browser without a native player can start the first blocked line with a gesture", async () => {
  const play = vi
    .fn()
    .mockRejectedValueOnce(new DOMException("gesture", "NotAllowedError"))
    .mockResolvedValue(undefined);
  const dismiss = vi.fn();
  let resume = () => {};
  const voice = recordedVoice(
    undefined,
    () => ({ play, pause: vi.fn() }),
    (action: () => void) => {
      resume = action;
      return dismiss;
    },
  );
  voice.speak(SAY.talk);
  await Promise.resolve();
  resume();
  expect(play).toHaveBeenCalledTimes(2);
  expect(dismiss).toHaveBeenCalled();
});
