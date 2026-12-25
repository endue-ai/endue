// @vitest-environment jsdom
// A file that does not open as a sheet says so in the kit's panel: why in the desk's words, and the
// reader's own words behind Details.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { failure } from "../ui/errors.js";
import { createView } from "../ui/view.js";
import { words } from "./harness";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const show = (error: Error, language: "en" | "ko" = "en") => {
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  const view = createView(document, undefined, words(language));
  const book = failure(new Uint8Array([0x50, 0x4b, 3, 4]), "plan.xlsx", error);
  view.show({ buffer: "b", path: "~/plan.xlsx", name: "plan.xlsx", size: 4, book });
  return byId("details-reason");
};

it("says why over what the reader said of it", () => {
  const panel = show(new Error("Corrupted zip: can't find end of central directory"));
  expect(byId("details").hidden).toBe(false);
  expect(panel.dataset.tone).toBe("warning");
  expect(panel.querySelector(".desk-error-title")?.textContent).toBe(
    "This file does not open as a sheet",
  );
  expect(panel.textContent).toContain("This file is damaged or is not an Excel workbook.");
  expect(panel.querySelector("details pre")?.textContent).toContain("Corrupted zip");
  expect(byId("details-name").textContent).toBe("plan.xlsx");
});

it("has no Details when there is nothing more to say, and speaks the desk's language", () => {
  const panel = show(new Error("The file is password-protected"), "ko");
  expect(panel.querySelector("details")).toBeNull();
  expect(panel.textContent).toContain("암호");
});
