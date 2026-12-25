// Open… and Save as…: the OS's own dialogs (dialog.open, dialog.save). What the person chose is
// granted to notes alone, so notes then works on that file under a scope of the file itself.

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {ReturnType<typeof import("./grants.js").createGrants>} Grants
 * @typedef {{ path: string, name: string, text: string }} Shown
 */

/** The dialog's file kinds, named in the desk's language. */
const filters = (/** @type {AppContext["messages"]["t"]} */ t) => [
  { name: "Markdown", extensions: ["md"] },
  { name: t("dialog.text"), extensions: ["txt"] },
];

/**
 * @param {Pick<AppContext, "bridge" | "commands" | "messages">} ctx
 * @param {Grants} grants
 * @param {{ answer(name: string, handler: (args: unknown) => unknown): unknown, shown(): Shown | undefined }} notes
 */
export function createDialogs({ bridge, commands, messages }, grants, { answer, shown }) {
  const { t } = messages;
  answer("endue.notes.open", async () => {
    const { cancelled, paths } = await bridge.call("dialog.open", {
      title: t("dialog.open"),
      filters: filters(t),
    });
    if (cancelled) return;
    for (const path of paths) {
      grants.chose("fs:read", path);
      await commands.run("desk.files.open", { path });
    }
  });

  answer("endue.notes.save-as", async () => {
    const note = shown();
    if (!note) throw new Error(t("error.noNote"));
    const { cancelled, path } = await bridge.call("dialog.save", {
      title: t("dialog.save"),
      suggestedName: note.name,
      filters: filters(t),
    });
    if (cancelled || !path) return;
    grants.chose("fs:write", path);
    grants.chose("fs:read", path);
    const content = note.text;
    await grants.withGrant("fs:write", path, (scope) =>
      bridge.call("fs.write", { path, content, encoding: "utf8", scope }),
    );
    await commands.run("desk.files.open", { path });
  });
}
