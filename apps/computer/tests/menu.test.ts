// An app's menus by the words on them (ADR 0900), and its apps by the name a person says (ADR 0899).
import { describe, expect, it } from "vitest";
import { type Call, mount, partly, StubError } from "./harness";

type Node = { name: string; role?: string; enabled?: boolean; below?: Node[] };
const item = (name: string, below?: Node[], enabled = true): Node => ({ name, below, enabled });
const BAR: Node[] = [
  item("Apple", [item("이 Mac에 관하여")]),
  item("파일", [
    item("새로운 창"),
    item("PDF로 내보내기…"),
    item("공유", [item("메일"), item("메시지")]),
    item("저장", undefined, false),
    item(""),
  ]),
  item("편집", [item("찾기", [item("찾기..."), item("다음 찾기")])]),
];

/** The tree of an app whose menu bar is its last child, as macOS has it: item, menu, items. */
function menus(bar: Node[] | undefined) {
  const flat: Array<Record<string, unknown>> = [];
  const add = (role: string, path: number[], title?: string, enabled = true) =>
    flat.push({ role, path, title, enabled, focused: false, actions: ["AXPress"] });
  const walk = (nodes: Node[], path: number[], role: string) => {
    nodes.forEach((node, i) => {
      const at = [...path, i];
      add(role, at, node.name, node.enabled);
      if (node.below) {
        add("AXMenu", [...at, 0]);
        walk(node.below, [...at, 0], "AXMenuItem");
      }
    });
  };
  add("AXWindow", [0], "Document");
  if (bar) {
    add("AXMenuBar", [1]);
    walk(bar, [1], "AXMenuBarItem");
  }
  return (params: Record<string, unknown>) => {
    const root = params.root as { pid: number; path: number[] };
    const depth = params.depth as number;
    const nodes = flat.filter((e) => {
      const path = e.path as number[];
      return (
        path.length <= root.path.length + depth && root.path.every((step, i) => path[i] === step)
      );
    });
    return { pid: root.pid, nodes, truncated: false };
  };
}

async function safari(bar: Node[] | "none" = BAR) {
  const tree = menus(bar === "none" ? undefined : bar);
  const { host, computer } = await mount({ handlers: partly({ "computer.ax.tree": tree }) });
  const run = (args: Record<string, unknown>) => host.invoke("endue.computer.menu", args);
  return { run, pressed: () => computer("computer.ax.perform").map((c: Call) => c.params) };
}

describe("menu", () => {
  it("presses an item by the names down to it, opening nothing on the way", async () => {
    const { run, pressed } = await safari();
    await expect(run({ path: ["파일", "공유", "메시지"] })).resolves.toMatchObject({ done: true });
    expect(pressed()).toEqual([
      {
        action: "press",
        element: { pid: 412, path: [1, 1, 0, 2, 0, 1], role: "AXMenuItem", title: "메시지" },
        scope: { permission: "computer:control" },
      },
    ]);
  });

  it("takes a name as a person says it: no dots, other letters, or its only part", async () => {
    const { run, pressed } = await safari();
    // The word as a Mac's file names spell it, in parts, is the same word.
    const said = "PDF로 내보내기".normalize("NFD");
    await run({ path: ["파일", said] });
    await run({ path: ["편집", "찾기", "찾기"] });
    await run({ path: ["파일", "새로운"] });
    expect(pressed().map((p) => (p.element as { title: string }).title)).toEqual([
      "PDF로 내보내기…",
      "찾기...",
      "새로운 창",
    ]);
  });

  it("answers what is there for no path, a menu, a missing name and a greyed out one", async () => {
    const { run, pressed } = await safari();
    await expect(run({})).resolves.toEqual({ app: "Safari", items: ["Apple", "파일", "편집"] });
    await expect(run({ path: ["파일"] })).resolves.toEqual({
      done: false,
      under: "파일",
      items: ["새로운 창", "PDF로 내보내기…", "공유", "저장 (greyed out)"],
    });
    await expect(run({ path: ["파일", "Print"] })).resolves.toMatchObject({
      done: false,
      missing: "Print",
      under: "파일",
    });
    await expect(run({ path: ["View"] })).resolves.toMatchObject({ under: "the menu bar" });
    await expect(run({ path: ["파일", "저장"] })).resolves.toMatchObject({
      done: false,
      why: "It is greyed out now.",
    });
    // Two items hold the word: none is guessed.
    await expect(run({ path: ["편집", "찾기", "기"] })).resolves.toMatchObject({ missing: "기" });
    await expect(run({ path: [" "] })).resolves.toMatchObject({ done: false });
    expect(pressed()).toEqual([]);
  });

  it("says when an app has no menu bar or is not running", async () => {
    const { run, pressed } = await safari("none");
    await expect(run({ path: ["File"] })).rejects.toThrow(/Safari has no menu bar/);
    await expect(run({ app: "Hancom" })).rejects.toThrow(/not running/);
    expect(pressed()).toEqual([]);
  });
});

describe("open by the name a person says", () => {
  const app = (name: string, bundleId: string) => ({ name, bundleId, path: `/Apps/${name}.app` });
  const opening = async (apps: unknown[] | StubError) => {
    const { host, computer } = await mount({
      handlers: partly({
        "computer.apps.installed": () => {
          if (apps instanceof StubError) throw apps;
          return { apps };
        },
      }),
    });
    return {
      open: (name: string) => host.invoke("endue.computer.open", { app: name }),
      host,
      launched: () => computer("computer.apps.launch").map((c) => c.params.bundleId),
    };
  };

  it("opens the one app called that, among others that only hold the word", async () => {
    const { open, launched } = await opening([
      app("카카오톡", "com.kakao.KakaoTalkMac"),
      app("카카오톡 도우미", "com.kakao.helper"),
    ]);
    await open("카카오톡".normalize("NFD"));
    expect(launched()).toEqual(["com.kakao.KakaoTalkMac"]);
  });

  it("opens the only one that comes near, and asks which of several", async () => {
    const one = await opening([app("Visual Studio Code", "com.microsoft.VSCode")]);
    await one.open("Studio Code");
    expect(one.launched()).toEqual(["com.microsoft.VSCode"]);
    const several = await opening([app("Pages", "com.apple.Pages"), app("Pager", "org.pager")]);
    await expect(several.open("Page")).rejects.toThrow(/Which one.*com.apple.Pages.*org.pager/);
    expect(several.launched()).toEqual([]);
  });

  it("says when there is none, and where names cannot be looked up", async () => {
    const none = await opening([]);
    await expect(none.open("Notability")).rejects.toThrow(/No app called Notability/);
    const unsupported = await opening(new StubError("unsupported", "no app list"));
    await expect(unsupported.open("Notability")).rejects.toThrow(/bundle id/);
    const broken = await opening(new StubError("internal", "the list broke"));
    await expect(broken.open("Notability")).rejects.toThrow(/the list broke/);
  });

  it("lists the installed apps of a name", async () => {
    const { host } = await opening([app("Pages", "com.apple.Pages")]);
    await expect(host.invoke("endue.computer.apps", { installed: "page" })).resolves.toEqual({
      apps: [app("Pages", "com.apple.Pages")],
    });
  });
});
