// Which files a note's pictures are, and what of them the preview may show.
import { describe, expect, it, vi } from "vitest";
import { AT_ONCE, createPictures, filesOf, MOST } from "../ui/pictures.js";
import { words } from "./harness";

const NOTE = "~/Notes/work/plan.md";
/** A name with each letter of its syllables apart, as a Mac's Finder writes it. */
const parts = (name: string) => name.normalize("NFD");

describe("the file an address names", () => {
  it.each([
    ["a.png", ["~/Notes/work/a.png"]],
    ["./img/a.PNG", ["~/Notes/work/img/a.PNG"]],
    ["../a.jpg", ["~/Notes/a.jpg"]],
    ["../../Pictures/a.webp", ["~/Pictures/a.webp"]],
    ["~/Pictures/a.gif", ["~/Pictures/a.gif"]],
    ["/tmp/a.svg", ["/tmp/a.svg"]],
    ["file:///tmp/a%20b.png", ["/tmp/a b.png", "/tmp/a%20b.png"]],
    ["file://localhost/tmp/a.png", ["/tmp/a.png"]],
    ["file:///C:/Users/me/a.png", ["C:/Users/me/a.png"]],
    ["C:/Users/me/a.png", ["C:/Users/me/a.png"]],
    // Typed whole, and as a Mac's Finder writes it.
    ["사진 1.png", ["~/Notes/work/사진 1.png", `~/Notes/work/${parts("사진 1.png")}`]],
    [parts("사진 1.png"), [`~/Notes/work/${parts("사진 1.png")}`, "~/Notes/work/사진 1.png"]],
    // As a URL writes it first, then as it stands.
    [
      "%EC%82%AC%EC%A7%84.png",
      [
        "~/Notes/work/사진.png",
        `~/Notes/work/${parts("사진.png")}`,
        "~/Notes/work/%EC%82%AC%EC%A7%84.png",
      ],
    ],
    ["100%.png", ["~/Notes/work/100%.png"]],
    ["a.png?raw=1#top", ["~/Notes/work/a.png"]],
    ["C# notes.png", ["~/Notes/work/C# notes.png"]],
    ["a#1.png", ["~/Notes/work/a#1.png"]],
    // Decoded, it is nothing the disk takes as a name.
    ["a%00.png", ["~/Notes/work/a%00.png"]],
  ])("%s is %j", (address, files) => {
    expect(filesOf(address, NOTE)).toEqual(files);
  });

  it.each([
    "https://endue.ai/a.png",
    "HTTP://endue.ai/a.png",
    "//endue.ai/a.png",
    "data:image/png;base64,AAAA.png",
    "blob:a.png",
    "javascript:a.png",
    "file://server/a.png",
    // Not a picture, or nothing.
    "a.pdf",
    "a",
    "",
    "#a",
    "../a",
    // Past the top of the disk or of the home folder.
    "../../../a.png",
    "/../a.png",
    "a\\b.png",
  ])("%j is none", (address) => {
    expect(filesOf(address, NOTE)).toEqual([]);
  });

  it("stands beside a note at the top of the disk or on a Windows drive", () => {
    expect(filesOf("a.png", "/plan.md")).toEqual(["/a.png"]);
    expect(filesOf("../a.png", "C:/Notes/plan.md")).toEqual(["C:/a.png"]);
    expect(filesOf("../../a.png", "C:/Notes/plan.md")).toEqual([]);
  });
});

const refusal = () => Object.assign(new Error("fs:read"), { code: "permission_denied" });
const missing = () => Object.assign(new Error("no such file"), { code: "not_found" });

/** Pictures over a disk: a size in bytes, "refused", or no file. */
function pictures(disk: Record<string, number | "refused">, granted = true) {
  const call = vi.fn(async (method: string, params: { path: string }) => {
    if (method === "perm.request") return { granted };
    const size = disk[params.path];
    if (size === undefined) throw missing();
    if (size === "refused") throw refusal();
    return { url: `/_desk/file/${params.path}`, size, type: "image/png" };
  });
  const made = createPictures({ call } as never, words().t);
  const changed = vi.fn();
  made.onChange(changed);
  made.begin(NOTE, false);
  return { made, call, changed, disk, asked: () => call.mock.calls.map(([, p]) => p.path) };
}

describe("a preview's pictures", () => {
  it("have the desk's URL, asked for the file alone", async () => {
    const { made, call } = pictures({ "~/Notes/work/a.png": 10 });
    expect(await made.find("a.png")).toBe("/_desk/file/~/Notes/work/a.png");
    expect(call).toHaveBeenCalledExactlyOnceWith("fs.url", {
      path: "~/Notes/work/a.png",
      scope: { permission: "fs:read", paths: ["~/Notes/work/a.png"] },
    });
  });

  it("are looked for as they are written when the URL's name is no file", async () => {
    const { made, asked } = pictures({ "~/Notes/work/a%20b.png": 10 });
    expect(await made.find("a%20b.png")).toBe("/_desk/file/~/Notes/work/a%20b.png");
    expect(asked()).toEqual(["~/Notes/work/a b.png", "~/Notes/work/a%20b.png"]);
  });

  it("are found by a Korean name typed whole when the file has it in its parts", async () => {
    const path = `~/Notes/work/${parts("바다.png")}`;
    const { made } = pictures({ [path]: 10 });
    expect(await made.find("바다.png")).toBe(`/_desk/file/${path}`);
    expect(await made.find(encodeURIComponent("바다.png"))).toBe(`/_desk/file/${path}`);
  });

  it("come at once the next time, and are looked for anew when asked", async () => {
    const { made, call, disk } = pictures({ "~/Notes/work/a.png": 10 });
    await Promise.all([made.find("a.png"), made.find("a.png")]);
    made.begin(NOTE, false);
    expect(made.find("a.png")).toBe("/_desk/file/~/Notes/work/a.png");
    expect(call).toHaveBeenCalledTimes(1);
    delete disk["~/Notes/work/a.png"];
    made.begin(NOTE, true);
    expect(await made.find("a.png")).toBeUndefined();
    made.begin("~/Notes/other.md", false);
    expect(await made.find("a.png")).toBeUndefined();
    expect(call).toHaveBeenLastCalledWith(
      "fs.url",
      expect.objectContaining({ path: "~/Notes/a.png" }),
    );
  });

  it("stay words when the file is missing, too big, or from the web", async () => {
    const limit = 8 * 1024 * 1024;
    const { made, call } = pictures({
      "~/Notes/work/most.png": limit,
      "~/Notes/work/over.png": limit + 1,
    });
    expect(await made.find("most.png")).toBeDefined();
    expect(await made.find("over.png")).toBeUndefined();
    expect(await made.find("none.png")).toBeUndefined();
    call.mockClear();
    expect(await made.find("https://endue.ai/a.png")).toBeUndefined();
    expect(call).not.toHaveBeenCalled();
    expect(made.refused()).toBe(0);
  });

  it("are counted where notes may not read them, once each, and asked for together", async () => {
    const { made, call, changed } = pictures({
      "~/Pictures/a.png": "refused",
      "~/Pictures/b.png": "refused",
      "~/Pictures/what?.png": "refused",
    });
    for (const address of ["~/Pictures/a.png", "~/Pictures/b.png", "~/Pictures/a.png"])
      expect(await made.find(address)).toBeUndefined();
    // A name that would read as a pattern is not asked for: it would grant more than itself.
    expect(await made.find("~/Pictures/what%3F.png")).toBeUndefined();
    expect(made.refused()).toBe(2);
    expect(changed).toHaveBeenCalled();
    expect(await made.allow()).toBe(true);
    expect(call).toHaveBeenLastCalledWith("perm.request", {
      permission: { permission: "fs:read", paths: ["~/Pictures/a.png", "~/Pictures/b.png"] },
      reason: "To show the pictures in plan.md",
      again: true,
    });
    // Drawn again with the text changed: the ones no longer in the note are not counted.
    made.begin(NOTE, false);
    expect(made.refused()).toBe(0);
    made.find("~/Pictures/b.png");
    expect(made.refused()).toBe(1);
  });

  it("are asked for a few at a time, and a refusal or a failure is a no", async () => {
    const paths = Array.from({ length: AT_ONCE + 5 }, (_, i) => `~/Pictures/${i}.png`);
    const disk = Object.fromEntries(paths.map((path) => [path, "refused" as const]));
    const { made, call } = pictures(disk, false);
    await Promise.all(paths.map((path) => made.find(path)));
    expect(made.refused()).toBe(AT_ONCE + 5);
    expect(await made.allow()).toBe(false);
    expect(call.mock.lastCall?.[1]).toMatchObject({
      permission: { paths: paths.slice(0, AT_ONCE) },
    });
    call.mockRejectedValueOnce(new Error("no prompt"));
    expect(await made.allow()).toBe(false);
  });

  it("answer the note they were looked for in, not the one on screen since", async () => {
    const { made } = pictures({ "~/Pictures/a.png": "refused" });
    const late = made.find("~/Pictures/a.png");
    made.begin("~/Notes/other.md", false);
    await late;
    expect(made.refused()).toBe(0);
  });

  it("are looked for up to a limit in one note", async () => {
    const { made, call } = pictures({});
    await Promise.all(Array.from({ length: MOST + 1 }, (_, i) => made.find(`${i}.png`)));
    expect(call).toHaveBeenCalledTimes(MOST);
  });
});
