/**
 * Design systems in and out of the studio as `.desk-design` files (DS-04): Import from a file or by
 * dropping one on the studio, Export the selected one, Remove the person's own or a market one. All go
 * through the core's theme.* methods (ADR 0091).
 */
import { fileDrop } from "@endue-ai/ui";
import { showStatus } from "../failure";
import type { RuntimeDesigns } from "../policies/design";
import { h } from "../shell/dom";
import { trouble } from "../theme-studio/trouble";
import type { DesignCopy, DesignWords } from "./copy";

export interface DesignTransferDeps {
  designs: RuntimeDesigns;
  selected(): string;
  tr: DesignWords;
  /** A design system came in or went: select it (or the endue one). */
  changed(id: string): void;
}

async function importFile(file: File, deps: DesignTransferDeps, note: HTMLElement): Promise<void> {
  try {
    const id = await deps.designs.io().importBundle(JSON.parse(await file.text()) as unknown);
    showStatus(note, `${deps.tr("imported")}: ${id}`);
    deps.changed(id);
  } catch (error) {
    const title = deps.tr("notImported", { name: file.name });
    showStatus(note, trouble(title, error, deps.tr("notDesign")));
  }
}

/** The Import, Export and Remove controls; `note` reports them (kept across redraws). */
export function designTransfer(deps: DesignTransferDeps, note: HTMLElement): HTMLElement[] {
  const selected = deps.selected();
  const user = /^(local|market)\./.test(selected);
  const picker = h("input", {
    type: "file",
    accept: ".desk-design,application/json",
    class: "sr-only",
    tabindex: "-1",
    "aria-hidden": "true",
    onChange: () => {
      const file = picker.files?.[0];
      picker.value = "";
      if (file) void importFile(file, deps, note);
    },
  });
  const button = (key: DesignCopy, disabled: boolean, onClick: () => void) =>
    h(
      "button",
      { type: "button", class: "btn btn-outline", "data-key": `design-${key}`, disabled, onClick },
      deps.tr(key),
    );
  return [
    button("import", false, () => picker.click()),
    button("export", selected === "", async () => {
      try {
        const path = await deps.designs.io().exportDesign(selected);
        showStatus(note, `${deps.tr("exported")}: ${path}`);
      } catch (error) {
        showStatus(note, trouble(deps.tr("notExported"), error));
      }
    }),
    button("remove", !user, async () => {
      try {
        if (deps.designs.active() === selected) deps.designs.apply("");
        await deps.designs.io().remove(selected);
        showStatus(note, `${deps.tr("removed")}: ${selected}`);
        deps.changed("");
      } catch (error) {
        showStatus(note, trouble(deps.tr("notRemoved"), error));
      }
    }),
    picker,
  ];
}

/** Accept `.desk-design` files dropped anywhere on `target`; returns a function that stops it. */
export function acceptDesignDrops(
  target: HTMLElement,
  deps: DesignTransferDeps,
  note: HTMLElement,
): () => void {
  return fileDrop(target, (files) => {
    const file = files.find((f) => /\.desk-design$/i.test(f.name));
    if (file) void importFile(file, deps, note);
  });
}
