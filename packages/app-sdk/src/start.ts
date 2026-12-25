// A window with no file open, started for the person (ADR 0809): the files this app opened lately
// (desk.files.recent-here), each opening on a press, then how else to begin, in the app's words.
// The app keeps its own title and "Open a file…" button; this fills in under them.
import type { AppCommands } from "./commands";
import type { AppMessages } from "./messages";

/** A file the desk offers: its path, its name, and the folder it is in. */
export interface FileHere {
  path: string;
  name: string;
  folder: string;
}

/** The app's words for its start, from its catalog: they change with the desk's language. */
export interface StartWords {
  /** Over the list, e.g. "Recent documents". */
  recent: string;
  /** Lines under it on how else to begin, e.g. dropping a file or asking Eris. */
  hints: string[];
}

export interface StartHere {
  /** Ask the desk again for the files (when the window turns empty). */
  refresh(): Promise<void>;
  /** Say the words again (after a change of language). */
  speak(): void;
  /** The files on offer now. */
  files(): readonly FileHere[];
}

const isFile = (value: unknown): value is FileHere => {
  const f = value as Partial<FileHere> | null;
  return typeof f?.path === "string" && typeof f.name === "string" && typeof f.folder === "string";
};

/** The files the desk says this app opened lately; none when it cannot say. */
export async function filesHere(commands: Pick<AppCommands, "run">): Promise<FileHere[]> {
  try {
    const answer = await commands.run<{ files?: unknown }>("desk.files.recent-here", {});
    return Array.isArray(answer?.files) ? answer.files.filter(isFile) : [];
  } catch {
    return [];
  }
}

/**
 * Fill `into` (inside the app's empty state) with its recent files and hints. A press on a file
 * opens it as the desk does (`desk.files.open`); `failed` hears a path that did not open, and why.
 */
export function startHere(
  into: HTMLElement,
  commands: Pick<AppCommands, "run">,
  words: () => StartWords,
  failed: (path: string, error: unknown) => void = () => {},
): StartHere {
  const doc = into.ownerDocument;
  const box = doc.createElement("div");
  box.className = "desk-start";
  into.append(box);
  let files: FileHere[] = [];

  const row = (file: FileHere) => {
    const item = doc.createElement("li");
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "desk-btn desk-btn-quiet desk-start-file";
    button.dataset.path = file.path;
    button.title = file.path;
    const name = doc.createElement("span");
    name.className = "desk-start-name";
    name.textContent = file.name;
    const folder = doc.createElement("span");
    folder.className = "desk-start-folder";
    folder.textContent = file.folder;
    button.append(name, folder);
    button.addEventListener("click", () => {
      commands
        .run("desk.files.open", { path: file.path })
        .catch((error) => failed(file.path, error));
    });
    item.append(button);
    return item;
  };

  const speak = () => {
    const said = words();
    const parts: HTMLElement[] = [];
    if (files.length > 0) {
      const title = doc.createElement("p");
      title.className = "desk-start-title";
      title.id = "desk-start-title";
      title.textContent = said.recent;
      const list = doc.createElement("ul");
      list.className = "desk-start-list";
      list.setAttribute("aria-labelledby", title.id);
      list.append(...files.map(row));
      parts.push(title, list);
    }
    for (const hint of said.hints) {
      const line = doc.createElement("p");
      line.className = "desk-start-hint";
      line.textContent = hint;
      parts.push(line);
    }
    box.replaceChildren(...parts);
  };

  speak();
  return {
    async refresh() {
      files = await filesHere(commands);
      speak();
    },
    speak,
    files: () => files,
  };
}

/** Which catalog messages an app's start says: the title over its files, then the hint lines. */
export interface StartKeys {
  recent: string;
  hints: string[];
}

/**
 * startHere for an app's empty section, kept current: it asks for the files now and each time the
 * section shows again, and says its words again when the desk's language changes.
 */
export function offerStart(
  section: HTMLElement | null,
  ctx: { commands: Pick<AppCommands, "run">; messages: Pick<AppMessages, "t" | "onChange"> },
  keys: StartKeys,
  failed?: (path: string, error: unknown) => void,
): StartHere | undefined {
  if (!section) return undefined;
  const { t } = ctx.messages;
  const start = startHere(
    section,
    ctx.commands,
    () => ({ recent: t(keys.recent), hints: keys.hints.map((key) => t(key)) }),
    failed,
  );
  void start.refresh();
  ctx.messages.onChange(() => start.speak());
  const View = section.ownerDocument.defaultView?.MutationObserver;
  if (View) {
    let hidden = section.hidden;
    new View(() => {
      if (hidden && !section.hidden) void start.refresh();
      hidden = section.hidden;
    }).observe(section, { attributes: true, attributeFilter: ["hidden"] });
  }
  return start;
}
