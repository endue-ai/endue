// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joinSheets } from "../sheets";
import * as catalogs from "./catalogs";
import { type ErrorPanel, errorPanel, showError } from "./panel";

const coded = (code: string, message: string) => Object.assign(new Error(message), { code });
const said = (host: Element, name: string) =>
  host.querySelector(`.desk-error-${name}`)?.textContent ?? "";
const full = (more: Partial<ErrorPanel> = {}): ErrorPanel => ({
  title: "The file was not saved",
  error: coded("io_error", "write ENOSPC: no space left on device"),
  ...more,
});

beforeEach(() => {
  document.documentElement.lang = "en";
  document.body.replaceChildren();
});
afterEach(() => vi.unstubAllGlobals());

describe("the error panel", () => {
  it("says what happened, why and what to do, and keeps the error's own text behind Details", () => {
    const panel = errorPanel(document, full({ retry: () => {} }));
    expect(panel.className).toBe("desk-error-panel");
    expect(panel.getAttribute("role")).toBe("alert");
    expect(said(panel, "title")).toBe("The file was not saved");
    expect(said(panel, "cause")).toBe("The disk is full.");
    expect(said(panel, "fix")).toBe("Free some space, then try again.");
    expect(said(panel, "actions")).toBe("Try again");
    const details = panel.querySelector("details");
    expect(details?.open).toBe(false);
    expect(details?.querySelector("pre")?.textContent).toMatch(/^write ENOSPC/);
    expect([...(details?.querySelectorAll("dt") ?? [])].map((dt) => dt.textContent)).toEqual([
      "Code",
      "Time",
    ]);
    const order = [...panel.children].map((el) => el.getAttribute("class"));
    expect(order).toEqual([
      "desk-error-icon",
      "desk-error-title",
      "desk-error-cause",
      "desk-error-fix",
      "desk-error-actions",
      "desk-error-details",
    ]);
  });

  it("says after what to do how far the work went, without losing the kind's own words", () => {
    const also = "Stopped after 3 of 10 files.";
    const panel = errorPanel(document, full({ also }));
    expect([...panel.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "The file was not saved",
      "The disk is full.",
      "Free some space, then try again.",
      also,
    ]);
    const compact = errorPanel(document, full({ also, look: "compact" }));
    expect(said(compact, "title")).toBe(
      `The file was not saved. The disk is full. Free some space, then try again. ${also}`,
    );
  });

  it("a title over a panel has no full stop, and a sentence in one line keeps it", () => {
    const title = "3 of 40 photos could not be read.";
    const titled = (look: ErrorPanel["look"], words = title) =>
      said(errorPanel(document, { title: words, look }), "title");
    expect(titled("panel")).toBe("3 of 40 photos could not be read");
    expect(titled("page", "사진을 읽지 못했습니다.")).toBe("사진을 읽지 못했습니다");
    expect(titled("page", "写真を読み込めませんでした。")).toBe("写真を読み込めませんでした");
    expect(titled("compact")).toBe(title);
    // A text that is one sentence keeps its full stop there too.
    for (const text of ["Eight phones are paired.", "전화가 여덟 대입니다。", "Not yet"])
      expect(errorPanel(document, { text, look: "compact" }).textContent).toBe(text);
  });

  it("in a row it is one text: what happened, why, what to do", () => {
    const row = (more: Partial<ErrorPanel>) => {
      const panel = errorPanel(document, full({ look: "compact", ...more }));
      expect(panel.querySelectorAll("p")).toHaveLength(1);
      return said(panel, "title");
    };
    const why = "The disk is full. Free some space, then try again.";
    expect(row({})).toBe(`The file was not saved. ${why}`);
    expect(row({ title: "The file was not saved." })).toBe(`The file was not saved. ${why}`);
    expect(row({ title: document.createTextNode("Not saved") })).toBe(`Not saved. ${why}`);
    expect(row({ cause: "", fix: "Save it somewhere else." })).toBe(
      "The file was not saved. Save it somewhere else.",
    );
    expect(row({ error: undefined })).toBe("The file was not saved");
    document.documentElement.lang = "ja";
    expect(row({ title: "ファイルを保存できませんでした" })).toMatch(
      /^ファイルを保存できませんでした。 .+。$/,
    );
  });

  it("has only classes the sheet knows", () => {
    const css = joinSheets((name) => readFileSync(join(import.meta.dirname, "..", name), "utf8"));
    for (const look of ["panel", "compact", "page"] as const) {
      const panel = errorPanel(document, full({ look, retry: () => {} }));
      const names = [panel, ...panel.querySelectorAll("[class]")].flatMap((el) => [
        ...el.classList,
      ]);
      expect([look, names.filter((name) => !css.includes(`.${name}`))]).toEqual([look, []]);
    }
  });

  it("in one line, all there is to press stays together where the line is narrow", () => {
    const press = { retry: () => {}, dismiss: () => {} };
    const at = (panel: Element) =>
      panel.querySelector(".desk-error-close")?.parentElement?.className;
    const line = errorPanel(document, full({ ...press, look: "compact" }));
    expect(at(line)).toBe("desk-error-actions");
    expect(line.querySelector(".desk-error-actions")?.lastElementChild?.ariaLabel).toBe("Close");
    const alone = errorPanel(document, full({ dismiss: press.dismiss, look: "compact" }));
    expect(at(alone)).toBe("desk-error-panel is-compact");
    expect(at(errorPanel(document, full(press)))).toBe("desk-error-panel");
    expect(at(errorPanel(document, full({ ...press, look: "page" })))).toBeUndefined();
  });

  it("the page's own reason and fix win, and nothing is added to them", () => {
    const panel = errorPanel(document, full({ cause: "The disk has 120 MB left." }));
    expect(said(panel, "cause")).toBe("The disk has 120 MB left.");
    expect(said(panel, "fix")).toBe("");
    const bare = errorPanel(document, full({ cause: null }));
    expect(said(bare, "cause")).toBe("");
  });

  it("a failure the page has in one text is its title and what to do", () => {
    const text = "Docker is not reachable: start Docker Desktop, then try again.";
    const panel = errorPanel(document, { text, error: new Error(text) });
    expect(said(panel, "title")).toBe("Docker is not reachable");
    expect(said(panel, "cause")).toBe("");
    expect(said(panel, "fix")).toBe("Start Docker Desktop, then try again.");
    expect(panel.querySelector("details")).toBeNull();
  });

  it("the error's own words in the page's text go to Details, and its kind says the rest", () => {
    const error = coded("offline", "getaddrinfo ENOTFOUND example.com");
    const text = "The mail could not be read: getaddrinfo ENOTFOUND example.com";
    const panel = errorPanel(document, { text, error });
    expect(said(panel, "title")).toBe("The mail could not be read");
    expect(said(panel, "cause")).toBe("The service could not be reached.");
    expect(panel.querySelector("pre")?.textContent).toBe("getaddrinfo ENOTFOUND example.com");
    const kept = errorPanel(document, { text: `${text}. Older mail is still here.`, error });
    expect(said(kept, "cause")).toBe("");
    expect(said(kept, "fix")).toBe("Older mail is still here.");
  });

  it("what waits on the person has a lock and its own tone, and is no alarm", () => {
    const panel = errorPanel(document, {
      title: "The network was not read",
      error: coded("permission_denied", "net:scan"),
    });
    expect(panel.getAttribute("data-tone")).toBe("attention");
    expect(panel.getAttribute("role")).toBe("status");
    expect(said(panel, "fix")).toBe("Allow it in Permissions, then try again.");
  });

  it("has no Details with nothing to put there, nor the same words twice", () => {
    expect(errorPanel(document, { title: "Choose a file" }).querySelector("details")).toBeNull();
    const panel = errorPanel(document, {
      title: "The query did not run",
      cause: "Line 3 has no comma",
      error: new Error("Line 3 has no comma"),
    });
    expect(panel.querySelector("details")).toBeNull();
  });

  it("speaks the page's language", () => {
    document.documentElement.lang = "ko";
    const panel = errorPanel(document, full({ retry: () => {} }));
    expect(said(panel, "cause")).toBe(catalogs.ko["full.cause"]);
    expect(said(panel, "actions")).toBe(catalogs.ko.retry);
    expect(panel.querySelector("summary")?.textContent).toBe(catalogs.ko.details);
  });

  it("copies what a report needs, without the person's folder", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const path = ["", "home", "someone", "a.md"].join("/");
    const panel = errorPanel(
      document,
      full({ error: coded("not_found", `open ${path}`), facts: [["App", "Notes 1.4.0"]] }),
    );
    const copy = panel.querySelector<HTMLButtonElement>(".desk-error-details-foot button");
    copy?.click();
    await vi.waitFor(() => expect(copy?.textContent).toBe("Copied"));
    const report = writeText.mock.calls[0]?.[0] ?? "";
    expect(report).toMatch(/^Code: not_found\nTime: .+\nApp: Notes 1\.4\.0\nopen ~\/a\.md$/);
  });
});

describe("an error in a place the page has", () => {
  const host = () => {
    const el = document.createElement("section");
    document.body.append(el);
    return el;
  };

  it("shows, changes and goes", () => {
    const el = host();
    showError(el, full());
    expect(el.hidden).toBe(false);
    showError(el, { title: "Sign in again", tone: "attention", look: "page" });
    expect(el.className).toBe("desk-error-page");
    expect(el.dataset.tone).toBe("attention");
    showError(el, { title: "3 of 40 photos could not be read", look: "compact" });
    expect(el.className).toBe("desk-error-panel is-compact");
    expect(el.dataset.tone).toBeUndefined();
    showError(el, undefined);
    expect(el.hidden).toBe(true);
    expect(el.childElementCount).toBe(0);
  });

  it("the same failure again keeps open Details and the button in use", () => {
    const el = host();
    let runs = 0;
    showError(el, full({ retry: () => (runs = 1) }));
    const details = el.querySelector("details") as HTMLDetailsElement;
    details.open = true;
    showError(el, full({ retry: () => (runs = 2) }));
    expect(el.querySelector("details")).toBe(details);
    expect(details.open).toBe(true);
    const retry = el.querySelector<HTMLButtonElement>(".desk-error-actions button");
    retry?.click();
    expect(runs).toBe(2);
    retry?.focus();
    showError(el, full({ retry: () => (runs = 3) }));
    expect(document.activeElement).toBe(retry);
    showError(el, full({ title: "The copy was not saved" }));
    expect(el.querySelector("details")).not.toBe(details);
  });

  it("the same failure with something to press at last shows it", () => {
    const el = host();
    showError(el, full());
    expect(said(el, "actions")).toBe("");
    showError(el, full({ retry: () => {} }));
    expect(said(el, "actions")).toBe("Try again");
    showError(el, full());
    expect(el.querySelector(".desk-error-actions")).toBeNull();
  });

  it("keeps the classes of the page's own", () => {
    const el = host();
    el.className = "problem";
    showError(el, full());
    expect(el.className).toBe("problem desk-error-panel");
  });
});
