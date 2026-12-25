// The texts of the actions, the errors and the detail in the desk's languages: what the person
// reads follows the language, what an agent reads stays English.
import { afterEach, describe, expect, it } from "vitest";
import { StubError } from "../../../packages/bridge/src/index";
import { names, reclaimedSaid } from "../ui/actions.js";
import { DockerError, diagnose, errorText, failed, faulty } from "../ui/errors.js";
import { containerPath, copyInCommand, lsProblem } from "../ui/files.js";
import { imageRef, objectRef } from "../ui/refs.js";
import { useMessages } from "../ui/words.js";
import { say, useEnglish, words } from "./words";

useEnglish();
afterEach(useEnglish);

const failure = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error("it did not throw");
};

describe("errorText", () => {
  it("words the app's own failures in the desk's language and keeps English for agents", async () => {
    const error = failure(() => objectRef("-bad", "The container"));
    expect(error.message).toMatch(/^The container "-bad" is not a name docker allows/);
    expect(errorText(error)).toBe(error.message);
    for (const [language, part] of [
      ["de", "Container"],
      ["ja", "コンテナ"],
      ["ko", "컨테이너"],
    ] as const) {
      useMessages(await words(language));
      const text = errorText(error);
      expect(text).toContain(part);
      expect(text).toContain('"-bad"');
      expect(text).not.toBe(error.message);
    }
  });

  it("words the failures of the files, the images and the copies", async () => {
    const path = failure(() => containerPath("etc"));
    const image = failure(() => imageRef("A B"));
    const source = failure(() => copyInCommand("rel", "abc", "/tmp"));
    expect(errorText(path)).toBe(path.message);
    expect(errorText(source)).toBe(source.message);
    useMessages(await words("fr"));
    expect(errorText(path)).toContain("n’est pas un chemin absolu");
    expect(errorText(image)).not.toBe(image.message);
    expect(errorText(source)).toContain("La source");
    const exit = diagnose(["ps"], { code: 2, signal: null, stdout: "", stderr: "" });
    expect(errorText(faulty(exit.text, exit.fault ?? "", exit.params))).toContain("docker ps");
  });

  it("shows what docker said as it came, in every language", async () => {
    const said = new Error("No such container: ghost");
    useMessages(await words("zh"));
    expect(errorText(said)).toBe("No such container: ghost");
    expect(errorText(faulty("x", "cancelled"))).toBe("已取消。");
  });
});

describe("failed", () => {
  it("says what docker said as the reason, under what did not happen when the page knows it", () => {
    const said = new Error("No such container: ghost.");
    expect(failed(said)).toEqual({ text: "No such container: ghost." });
    expect(failed(said, "The files could not be read.")).toEqual({
      title: "The files could not be read.",
      cause: "No such container: ghost.",
    });
  });

  it("keeps the error one of the app's own was made of, in the desk's language", async () => {
    const ko = await words("ko");
    useMessages(ko);
    expect(failed(faulty("x", "cancelled"))).toEqual({ text: ko.t("error.cancelled") });
    const cause = new StubError("io_error", "docker: input/output error");
    const spawn = new DockerError("Could not run docker.", { fault: "spawnFailed", cause });
    expect(failed(spawn)).toEqual({ title: ko.t("error.spawnFailed"), error: cause });
    expect(errorText(spawn)).toContain(ko.t("error.spawnFailed"));
    expect(spawn.message).toBe("Could not run docker. The system reported a read or write error.");
  });

  it("shows an action on many as the panel it was given, not the English error", () => {
    const said = { title: "Nichts gestoppt.", cause: "a: No such container." };
    expect(failed(Object.assign(new Error("Could not stop any."), { said }))).toBe(said);
  });
});

describe("what the actions say", () => {
  it("lists names with the desk's conjunction and counts the rest", async () => {
    const list = ["a", "b", "c"];
    expect(names(list)).toBe("a, b and c");
    expect(names([...list, "d", "e", "f", "g"])).toBe(
      say("act.names.more", { list: "a, b, c, d, e", count: 2 }),
    );
    useMessages(await words("de"));
    expect(names(list)).toBe("a, b und c");
    expect(names([...list, "d", "e", "f", "g"])).toBe("a, b, c, d, e und 2 weitere");
    useMessages(await words("ja"));
    expect(names([...list, "d", "e", "f", "g"])).toBe("a、b、c、d、e ほか2件");
  });

  it("says what a prune freed in the desk's language", async () => {
    expect(reclaimedSaid("Total reclaimed space: 1.2GB", "act.pruneImages.none")).toBe(
      "Freed 1.2GB.",
    );
    expect(reclaimedSaid("Total reclaimed space: 0B", "act.pruneImages.none")).toBe(
      "No image was removed.",
    );
    useMessages(await words("ko"));
    expect(reclaimedSaid("Total reclaimed space: 1.2GB", "act.pruneImages.none")).toBe(
      "1.2GB 확보됨",
    );
    expect(reclaimedSaid("", "act.pruneImages.none")).toBe("지운 이미지가 없습니다.");
  });

  it("words why a container's files cannot be listed", async () => {
    useMessages(await words("de"));
    expect(lsProblem("Container 3f77 is not running")).toContain("Starten Sie den Container");
    expect(lsProblem("permission denied")).toBe("permission denied");
  });
});
