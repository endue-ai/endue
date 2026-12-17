// @vitest-environment jsdom
// LK-10 (#1474): the editor edits a theme's paper and the attention status; Describe names both.
import type { ThemePackage } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { RuntimeThemes } from "../policies/theme";
import type { InstalledTheme, ThemeState } from "../theme";
import { createEditor } from "./editor";
import { describePrompt } from "./prompt";
import { cleanProposal } from "./proposal";

const INK = {
  paper: "#ffffff",
  paperText: "#18171a",
  paperTextMuted: "#6a6668",
  paperBorder: "#e8e6e5",
};

const warm: InstalledTheme = {
  id: "endue.theme-paper",
  name: "Paper & Ink",
  url: (path) => `/endue.theme-paper/${path}`,
  theme: {
    light: { colors: { background: "#f3ede1" } },
    dark: {
      colors: { background: "#1b1814" },
      paper: { surface: "#fdfaf3", text: "#1f1a14", textMuted: "#5c5346", border: "#e2d8c4" },
    },
  },
};

function setup() {
  const drafts: Array<ThemePackage | undefined> = [];
  const state = {
    tokens: {
      background: "#1b1814",
      card: "#23201b",
      danger: "#f08c7f",
      statusAttention: "#e0738a",
      statusAttentionSoft: "rgba(224, 115, 138, 0.14)",
      statusAttentionText: "#fa8aa1",
      ...INK,
    },
    fixes: [],
  } as unknown as ThemeState;
  const themes = {
    state: () => state,
    installed: () => [warm],
    previewDraft: (theme: ThemePackage | undefined) => drafts.push(theme && structuredClone(theme)),
    apply: vi.fn(),
  } as unknown as RuntimeThemes;
  const editor = createEditor({ themes, lang: () => "en", io: () => undefined, back: vi.fn() });
  document.body.replaceChildren(editor.element);
  return { editor, drafts };
}

const section = () => document.querySelector<HTMLElement>('[data-section="paper"]');
const input = (key: string) => document.querySelector<HTMLInputElement>(`[data-key="${key}"]`);

describe("the editor's paper", () => {
  it("shows a page in the paper's colours with its text on it", () => {
    const { editor } = setup();
    editor.start(undefined, "light");
    const paper = section();
    expect(paper?.querySelector("summary")?.textContent).toBe("Paper");
    const sample = paper?.querySelector(".theme-paper-sample");
    expect(sample?.querySelector(".theme-paper-sample-title")?.textContent).toBe(
      "A page of a document",
    );
    expect(sample?.querySelector(".theme-paper-sample-muted")?.textContent).toContain("4.5:1");
    // A control per value of the layer, showing what the desk draws now: Ink's, as none is set.
    const labels = [...(paper?.querySelectorAll(".theme-field-label") ?? [])].map(
      (l) => l.textContent,
    );
    expect(labels).toEqual(["surface", "text", "textMuted", "border"]);
    expect(input("paper-surface-text")?.value).toBe(INK.paper);
    expect(input("paper-text-text")?.value).toBe(INK.paperText);
    expect(input("paper-text-muted-text")?.value).toBe(INK.paperTextMuted);
    expect(input("paper-border-text")?.value).toBe(INK.paperBorder);
    // Nothing to put back while the layer is Ink's.
    expect(input("paper-ink")?.hidden).toBe(true);
  });

  it("writes the scheme's paper layer and previews it", () => {
    const { editor, drafts } = setup();
    editor.start(undefined, "dark");
    const picker = input("paper-surface");
    if (!picker) throw new Error("no paper surface");
    picker.value = "#fbf6ea";
    picker.dispatchEvent(new Event("input"));
    const text = input("paper-text-muted-text");
    if (!text) throw new Error("no paper muted text");
    text.value = "#6b604c";
    text.dispatchEvent(new Event("change"));
    expect(drafts.at(-1)?.dark?.paper).toEqual({ surface: "#fbf6ea", textMuted: "#6b604c" });
    expect(drafts.at(-1)?.light?.paper).toBeUndefined();
    expect(input("paper-ink")?.hidden).toBe(false);
  });

  it("puts back Ink's paper by taking the layer out", () => {
    const { editor, drafts } = setup();
    editor.start("endue.theme-paper", "dark");
    expect(input("paper-surface-text")?.value).toBe("#fdfaf3");
    expect(input("paper-ink")?.hidden).toBe(false);
    input("paper-ink")?.click();
    expect(drafts.at(-1)?.dark?.paper).toBeUndefined();
    // The section stays open, with Ink's values and nothing left to put back.
    expect(section()?.hasAttribute("open")).toBe(true);
    expect(input("paper-ink")?.hidden).toBe(true);
    expect(input("paper-surface-text")?.value).toBe(INK.paper);
  });

  it("lists the attention status with the other statuses, its companions following", () => {
    const { editor, drafts } = setup();
    editor.start(undefined, "dark");
    const status = input("color-statusAttention")?.closest("fieldset");
    expect(status?.querySelector("legend")?.textContent).toBe("Status");
    const picker = input("color-statusAttention");
    if (!picker) throw new Error("no attention field");
    picker.value = "#d88094";
    picker.dispatchEvent(new Event("input"));
    expect(drafts.at(-1)?.dark?.colors).toMatchObject({
      statusAttention: "#d88094",
      statusAttentionText: "#d88094",
      statusAttentionSoft: "rgba(216, 128, 148, 0.16)",
    });
  });
});

describe("Describe and paper", () => {
  it("names the paper layer with its contrast pairs, and the attention status, in the prompt", () => {
    const prompt = describePrompt({
      sentence: "a sepia study",
      current: { name: "endue", scheme: "dark", tokens: { background: "#1d1c19", ...INK } },
    });
    const rules = prompt.split("## Schema")[0] ?? "";
    expect(rules).toContain("<scheme>.paper");
    expect(rules).toMatch(/surface, text, textMuted, border/);
    expect(rules).toContain("paperText/paper");
    expect(rules).toContain("paperTextMuted/paper");
    expect(rules).toContain("statusAttention");
    expect(prompt).toContain(`"paper":"${INK.paper}"`);
    expect(prompt).toContain(`"paperTextMuted":"${INK.paperTextMuted}"`);
  });

  it("keeps a proposal's paper layer, colours only, and gives attention its companions", () => {
    const proposal = cleanProposal({
      name: "Sepia",
      description: "Brown ink.",
      theme: {
        light: {
          colors: { background: "#f4ecd8", statusAttention: "#b0506a" },
          paper: { surface: "#fbf6ea", text: "url(x.png)", textMuted: "#6b604c", glow: "#fff" },
        },
      },
    });
    expect(proposal?.theme.light?.paper).toEqual({ surface: "#fbf6ea", textMuted: "#6b604c" });
    expect(proposal?.theme.light?.colors).toMatchObject({
      statusAttention: "#b0506a",
      statusAttentionText: "#b0506a",
      statusAttentionSoft: "rgba(176, 80, 106, 0.16)",
    });
  });
});
