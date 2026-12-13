/**
 * Files that go with a line to an endue AI agent (ADR 0740), in its window's composer: "Attach a
 * file" in the "+" menu picks one with the desk's picker (by its path, as Eris's Attach does, ADR
 * 0485); a file dropped on the composer or pasted into its field goes as its bytes (5 MiB at most).
 * Each shows as a chip with a × above the field, ten at most; Send takes them with the line and a
 * send that fails gives them back. The core uploads them to the person's endue AI media.
 */

import { pickFileChoice } from "../../../policies/files-choices";
import {
  type Attachment,
  Attachments,
  addFiles,
  fromPath,
  MOST_BYTES,
} from "../../../shell/attachments";
import type { ShellCtx } from "../../../shell/context";
import { h, listen, render } from "../../../shell/dom";
import { icon } from "../../../shell/icons";
import { text } from "../parts";
import "./attach.css";

export interface ComposerFiles {
  model: Attachments;
  /** The chips, above the field. */
  chips: HTMLElement;
  /** Why the last paste or drop left a file out, or "". */
  note(): string;
  /** Pick a file with the desk's picker and add it. */
  pick(): Promise<void>;
  dispose(): void;
}

/** The files of `list` that are too large to go as bytes. */
const tooLarge = (list: readonly File[]) => list.filter((f) => f.size > MOST_BYTES);

export function composerFiles(
  ctx: ShellCtx,
  field: HTMLTextAreaElement,
  drop: HTMLElement,
  changed: () => void,
): ComposerFiles {
  const model = new Attachments();
  let note = "";
  const chips = h("ul", {
    class: "thread-attached",
    "aria-label": text(ctx, "attachedLabel"),
    hidden: true,
  });
  const draw = () => {
    const items = model.list();
    chips.hidden = items.length === 0;
    render(chips, () =>
      items.map((a) =>
        h(
          "li",
          {
            class: "desk-chip thread-attached-chip",
            "data-attachment": a.id,
            title: a.path ?? a.name,
          },
          icon("file", 14),
          h("span", { class: "thread-attached-name" }, a.name),
          h(
            "button",
            {
              type: "button",
              class: "icon-button thread-attached-remove",
              "data-key": `remove-${a.id}`,
              "aria-label": text(ctx, "attachRemove", { x: a.name }),
              onClick: () => model.remove(a.id),
            },
            icon("close", 12),
          ),
        ),
      ),
    );
    changed();
  };
  const take = async (files: readonly File[]) => {
    const big = tooLarge(files);
    note = big.length ? text(ctx, "attachTooLarge", { x: big.map((f) => f.name).join(", ") }) : "";
    await addFiles(model, files);
    changed();
  };
  const offs = [
    model.watch(draw),
    listen(field, "paste", (e) => {
      const files = [...((e as ClipboardEvent).clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      void take(files);
    }),
    listen(drop, "dragover", (e) => {
      if ((e as DragEvent).dataTransfer?.types.includes("Files")) e.preventDefault();
    }),
    listen(drop, "drop", (e) => {
      const files = [...((e as DragEvent).dataTransfer?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      void take(files);
    }),
  ];
  return {
    model,
    chips,
    note: () => note,
    async pick() {
      const path = ctx.pickFile
        ? await ctx.pickFile()
        : ((await pickFileChoice(ctx.runtime.commands, text(ctx, "attachFile"), [], true)) ?? null);
      if (path) model.add([fromPath(path)]);
      field.focus();
    },
    dispose() {
      for (const off of offs) off();
    },
  };
}

export type { Attachment };
