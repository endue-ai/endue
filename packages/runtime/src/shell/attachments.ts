/**
 * What the person hands Eris with the next line (ED-12, ADR 0485): files dropped on the bottom
 * zone, pictures pasted into the talk line and files picked with the Attach command
 * (`desk.shell.attach`, which the talk line's list offers; ADR 0729). Each shows as a chip
 * above the talk line until Send, and a chip's × takes it back. Send hands them all to brain.say
 * with the line; a send that fails gives them back. A file the host names goes by its path, so
 * the core grants Eris a read of exactly it for the turn; one a page holds goes as its bytes.
 */
import type { BrainAttachment } from "@endue-ai/bridge";
import type { ShellBridge } from "../bridge/types";
import { pickFileChoice } from "../policies/files-choices";
import type { SweepContext } from "../sweep/model";
import type { ShellCtx } from "./context";
import { h, listen, render } from "./dom";
import { icon } from "./icons";

/** The command that picks a file to go with the next line. */
export const ATTACH = "desk.shell.attach";
/** A line takes at most this many, as brain.say does. */
export const MOST = 10;
/** The most bytes one attachment without a path carries, as brain.say takes it. */
export const MOST_BYTES = 5 * 1024 * 1024;

export interface Attachment {
  id: string;
  name: string;
  /** A file the host names: it goes by its path. */
  path?: string;
  /** Bytes without a path: their media type and base64. */
  mediaType?: string;
  data?: string;
}

/** An attachment as brain.say takes it. */
export const wire = (a: Attachment): BrainAttachment =>
  a.path !== undefined
    ? { path: a.path }
    : { name: a.name, mediaType: a.mediaType ?? "application/octet-stream", data: a.data ?? "" };

/** The last part of a path. */
const nameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

let next = 0;
const newId = () => `attached-${++next}`;

export function fromPath(path: string): Attachment {
  return { id: newId(), name: nameOf(path), path };
}

/** A page's file (a drop, a paste) as bytes; nothing for one past `MOST_BYTES`. */
export async function fromFile(file: File): Promise<Attachment | undefined> {
  if (file.size > MOST_BYTES) return undefined;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  const mediaType = file.type || "application/octet-stream";
  return { id: newId(), name: file.name || "pasted", mediaType, data: btoa(binary) };
}

/** A sweep's snapshot (ADR 0296) as a picture, beside the words that say what it shows. */
export function fromSnapshot(context: SweepContext): Attachment | undefined {
  const data = context.image?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
  if (!data) return undefined;
  const name = context.path ? nameOf(context.path) : "snapshot.png";
  return { id: newId(), name, mediaType: data[1], data: data[2] };
}

type Say = ShellBridge["brain"]["say"];

/**
 * brain.say for a line and what went with it: the person's attachments, then a sweep's snapshot
 * as a picture. A line with none is the call it always was.
 */
export function sayWith(
  brain: { say: Say },
  [line, step, desk, hooks]: [string, Parameters<Say>[1], Parameters<Say>[2], Parameters<Say>[3]],
  sent: { context: SweepContext | null; files: readonly Attachment[] },
): ReturnType<Say> {
  const snapshot = sent.context ? fromSnapshot(sent.context) : undefined;
  const files = [...sent.files, ...(snapshot ? [snapshot] : [])].map(wire);
  if (files.length) return brain.say(line, step, desk, hooks, files);
  return hooks ? brain.say(line, step, desk, hooks) : brain.say(line, step, desk);
}

/** The attachments waiting for the next line, and who listens to them. */
export class Attachments {
  #items: Attachment[] = [];
  #listeners = new Set<() => void>();

  list(): readonly Attachment[] {
    return this.#items;
  }

  /** Add `items`, up to `MOST` in all: how many were added. */
  add(items: readonly Attachment[]): number {
    const room = Math.max(0, MOST - this.#items.length);
    const added = items.slice(0, room);
    if (added.length) this.#set([...this.#items, ...added]);
    return added.length;
  }

  remove(id: string): void {
    this.#set(this.#items.filter((a) => a.id !== id));
  }

  /** All of them, for a line on its way; none wait any more. */
  take(): Attachment[] {
    const taken = this.#items;
    if (taken.length) this.#set([]);
    return taken;
  }

  /** A send that failed gives `items` back, ahead of any added since. */
  restore(items: readonly Attachment[]): void {
    if (items.length) this.#set([...items, ...this.#items].slice(0, MOST));
  }

  watch(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #set(items: Attachment[]) {
    this.#items = items;
    for (const listener of this.#listeners) listener();
  }
}

/** Read `files` and add them; how many went in. */
export async function addFiles(model: Attachments, files: readonly File[]): Promise<number> {
  const read = await Promise.all(files.map((f) => fromFile(f).catch(() => undefined)));
  return model.add(read.filter((a): a is Attachment => a !== undefined));
}

/**
 * The chips above the talk line, the Attach command, and pasting a picture or file into the
 * field. Attach asks the host's picker for a file, else the palette for its path, and leaves the
 * caret in the line.
 */
export function mountAttachments(
  composer: HTMLElement,
  input: HTMLInputElement,
  ctx: Pick<ShellCtx, "tr" | "pickFile" | "store"> & {
    runtime: Pick<ShellCtx["runtime"], "commands">;
  },
  model: Attachments,
): () => void {
  const pick = () =>
    ctx.pickFile
      ? ctx.pickFile()
      : pickFileChoice(ctx.runtime.commands, ctx.tr("attach"), [], true).then((p) => p ?? null);
  const attach = async () => {
    const path = await pick();
    if (path) model.add([fromPath(path)]);
    input.focus();
  };
  const chips = h("ul", { class: "attach-chips" });
  chips.hidden = true;
  composer.prepend(chips);
  const draw = () => {
    const items = model.list();
    chips.hidden = items.length === 0;
    chips.setAttribute("aria-label", ctx.tr("attachedLabel"));
    render(chips, () =>
      items.map((a) =>
        h(
          "li",
          { class: "desk-chip attach-chip", "data-attachment": a.id, title: a.path ?? a.name },
          icon(a.mediaType?.startsWith("image/") ? "image" : "file", 14),
          h("span", { class: "attach-name" }, a.name),
          h(
            "button",
            {
              type: "button",
              class: "icon-button attach-remove",
              "aria-label": ctx.tr("attachRemove", { x: a.name }),
              onClick: () => model.remove(a.id),
            },
            icon("close", 12),
          ),
        ),
      ),
    );
  };
  const offs = [
    model.watch(draw),
    // Their words follow the desk's language, which may come after the line was made (issue 1680).
    ctx.store.watch((s) => s.lang, draw),
    ctx.runtime.commands.define(ATTACH, {
      title: () => ctx.tr("attach"),
      owner: "desk.shell",
      keywords: ["attach", "file", "첨부", "파일"],
      run: attach,
    }),
    // A picture or file pasted into the talk line goes with it; pasted words stay words.
    listen(input, "paste", (e) => {
      const files = [...((e as ClipboardEvent).clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      void addFiles(model, files);
    }),
  ];
  draw();
  return () => {
    for (const off of offs) off();
    chips.remove();
  };
}
