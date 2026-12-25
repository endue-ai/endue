/**
 * The theme studio's commands: desk.theme.studio opens it, desk.theme.edit opens the editor on a copy
 * of a theme, and desk.theme.describe opens Describe with a sentence and runs it, which is how Eris
 * hands a request to change the look over (docs/ko/theme-requirements.md TS-07).
 */
import type { Commands } from "../commands";
import type { StudioCopy } from "./copy";

export interface StudioOpeners {
  open(): void;
  edit(from: string | undefined): void;
  describe(text?: string, from?: "eris"): void;
  /** The theme in force: what desk.theme.edit copies when it names none. */
  active(): string;
}

/** `tr` reads the studio's words in the desk's language. */
export function defineStudioCommands(
  commands: Commands,
  studio: StudioOpeners,
  tr: (key: StudioCopy) => string,
): () => void {
  const field = (args: unknown, name: string) => {
    const value = (args as Record<string, unknown> | undefined)?.[name];
    return typeof value === "string" ? value : undefined;
  };
  const offs = [
    commands.define("desk.theme.studio", {
      title: () => tr("commandStudio"),
      keywords: ["theme", "themes", "appearance", "gallery", "look", "테마"],
      owner: "desk",
      run: () => studio.open(),
    }),
    commands.define("desk.theme.edit", {
      title: () => tr("commandEdit"),
      keywords: ["theme", "edit", "tune", "customize", "테마", "편집"],
      owner: "desk",
      run: (args) => studio.edit(field(args, "id") ?? studio.active()),
    }),
    commands.define("desk.theme.describe", {
      title: () => tr("commandDescribe"),
      keywords: ["theme", "describe", "sentence", "brain", "테마", "말하기"],
      owner: "desk",
      run: (args) =>
        studio.describe(field(args, "text"), field(args, "from") === "eris" ? "eris" : undefined),
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
