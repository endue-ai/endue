// @vitest-environment jsdom
// The file panel beside a local agent's chat: its controls speak the desk's language as it is.
import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../../shell/context";
import type { Lang } from "../../shell/copy";
import { mountProjectFiles } from "./project-files";

describe("the project's files beside a chat", () => {
  it("names its controls in the desk's language, and again after a change of it", () => {
    let lang: Lang = "ko";
    const ctx = {
      store: { get: () => ({ lang }) },
      bridge: { localAgents: { projectFiles: vi.fn(async () => ({ entries: [] })) } },
      runtime: { commands: { run: vi.fn() } },
    } as unknown as ShellCtx;
    const files = mountProjectFiles(
      ctx,
      () => "/work/desk",
      () => {},
    );
    files.update();
    files.toggle.click();
    expect(files.panel.hidden).toBe(false);
    const names = () => [
      files.toggle.textContent,
      files.panel.querySelector("button")?.getAttribute("aria-label"),
      files.panel.querySelector("input")?.getAttribute("aria-label"),
    ];
    expect(names()).toEqual(["프로젝트 파일", "닫기", "파일 필터링…"]);
    lang = "en";
    files.update();
    expect(names()).toEqual(["Project files", "Close", "Filter files…"]);
    files.off();
  });

  it("finds a file whose Korean name Finder wrote in its parts by the word as it is typed", async () => {
    const path = "보고서.md".normalize("NFD");
    const entry = (path: string) => ({ path, name: path, kind: "file" as const });
    const projectFiles = vi.fn(async () => ({ entries: [entry(path), entry("other.md")] }));
    const ctx = {
      store: { get: () => ({ lang: "ko" }) },
      bridge: { localAgents: { projectFiles } },
      runtime: { commands: { run: vi.fn() } },
    } as unknown as ShellCtx;
    const files = mountProjectFiles(
      ctx,
      () => "/work/desk",
      () => {},
    );
    files.update();
    files.toggle.click();
    const names = () => files.panel.querySelectorAll(".local-file-entry").length;
    await vi.waitFor(() => expect(names()).toBe(2));
    const filter = files.panel.querySelector("input") as HTMLInputElement;
    filter.value = "보고서";
    filter.dispatchEvent(new Event("input"));
    expect(names()).toBe(1);
    files.off();
  });
});
