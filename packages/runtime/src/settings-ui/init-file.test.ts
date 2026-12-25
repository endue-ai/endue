// @vitest-environment jsdom
// Advanced's "Open init.yaml": the file init.get names, shown in the file manager through shell.open.
import { StubError } from "@endue-ai/bridge";
import { expect, it, vi } from "vitest";
import { browserCore } from "../bridge/core";
import { initFileRow } from "./init-file";
import { findSections } from "./panels";

function advanced(core: ReturnType<typeof browserCore>) {
  const el = initFileRow(core.client, "en");
  const button = [...el.querySelectorAll("button")].find((b) => b.textContent === "Open init.yaml");
  if (!button) throw new Error("Advanced has no Open init.yaml row");
  return { el, button };
}

it("is found in Advanced, not General (ADR 0945)", () => {
  expect(findSections("init.yaml")).toEqual(["advanced"]);
});

it("the Advanced row reveals init.yaml", async () => {
  const named = browserCore({ manifests: [], init: { file: "~/work/init.yaml" } });
  advanced(named).button.click();
  await vi.waitFor(() =>
    expect(named.opened()).toEqual([
      expect.objectContaining({ target: "~/work/init.yaml", reveal: true }),
    ]),
  );

  // No file named: the app's own place for it.
  const unnamed = browserCore({ manifests: [] });
  advanced(unnamed).button.click();
  await vi.waitFor(() =>
    expect(unnamed.opened()).toEqual([
      expect.objectContaining({ target: "~/.desk/init.yaml", reveal: true }),
    ]),
  );

  const failing = browserCore({
    manifests: [],
    handlers: {
      "shell.open": () => {
        throw new StubError("not_found", "~/.desk/init.yaml does not exist");
      },
    },
  });
  const { el, button } = advanced(failing);
  button.click();
  await vi.waitFor(() =>
    expect(el.querySelector('[role="alert"] pre')?.textContent).toContain("does not exist"),
  );
  expect(el.querySelector('[role="alert"] .desk-error-title')?.textContent).not.toContain("exist");
});
