// The note's preview: a <desk-markdown> in the text's place, with the pictures pictures.js finds. It is
// drawn again only for another note or another text, so what is on screen stays where it was. Over it,
// one line says which pictures notes may not read yet, with the button that asks for them.

/**
 * @param {Document} doc
 * @param {{ path(): string, text(): string, editor: HTMLElement }} note the note on screen, and the text the preview stands in for
 * @param {Pick<ReturnType<typeof import("./pictures.js").createPictures>, "begin" | "find" | "refused" | "onChange" | "allow">} pictures
 * @param {import("@endue-ai/app-sdk").AppMessages} messages
 */
export function createPreview(doc, note, pictures, messages) {
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const toggle = byId("note-preview");
  const shown =
    /** @type {HTMLElement & Pick<import("@endue-ai/ui").DeskMarkdown, "source" | "images">} */ (
      byId("note-rendered")
    );
  const refused = byId("note-refused");
  const words = byId("note-refused-words");
  const allow = /** @type {HTMLButtonElement} */ (byId("note-allow"));
  let on = false;
  let open = false;
  /** What is drawn. @type {{ path: string, text: string } | undefined} */
  let drawn;

  const say = () => {
    const count = pictures.refused();
    refused.hidden = shown.hidden || count === 0;
    words.textContent = messages.t("picture.refused", { count });
  };
  const draw = (/** @type {boolean} */ again) => {
    const now = { path: note.path(), text: note.text() };
    const other = now.path !== drawn?.path;
    if (!again && !other && now.text === drawn?.text) return;
    drawn = now;
    pictures.begin(now.path, again);
    shown.source = now.text;
    if (other) shown.scrollTop = 0;
  };
  const show = (again = false) => {
    toggle.setAttribute("aria-pressed", String(on));
    shown.hidden = !on || !open;
    note.editor.hidden = on || !open;
    if (!shown.hidden) draw(again);
    say();
  };

  shown.images = (address) => pictures.find(address);
  pictures.onChange(say);
  messages.onChange(say);
  toggle.addEventListener("click", () => {
    on = !on;
    show(true);
  });
  allow.addEventListener("click", async () => {
    allow.disabled = true;
    const allowed = await pictures.allow();
    allow.disabled = false;
    if (allowed) show(true);
  });

  return {
    /** The note on screen came, went or changed. */
    note(/** @type {boolean} */ there) {
      open = there;
      show();
    },
    /** Back to the text. */
    close() {
      on = false;
      show();
    },
  };
}
