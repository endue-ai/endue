import { confirmDialog, showError } from "@endue-ai/ui";
import { createBrush } from "./brush.js";
import { createClient } from "./client.js";
import { createControls } from "./controls.js";
import { createFiles, nameOf } from "./files.js";
import { createLayerPanel } from "./layer-panel.js";
import { createSession } from "./session.js";
import { bindWords, Coded, fillWords, number, onChange, t } from "./words.js";

/**
 * @param {import("@endue-ai/app-sdk").AppContext} ctx
 * @param {{ byteSource: typeof import("@endue-ai/app-sdk").byteSource,
 *   startWorker: typeof import("@endue-ai/app-sdk").startWorker }} sdk the SDK's file and worker
 *   helpers, handed in so a test can stand in for them
 */
export async function mountStudio(ctx, { byteSource, startWorker }) {
  await ctx.messages.ready;
  bindWords(ctx.messages);
  fillWords(document);
  const byId = (/** @type {string} */ id) =>
    /** @type {HTMLElement} */ (document.getElementById(id));
  const open = /** @type {HTMLButtonElement} */ (byId("open"));
  const undo = /** @type {HTMLButtonElement} */ (byId("undo"));
  const redo = /** @type {HTMLButtonElement} */ (byId("redo"));
  const discard = /** @type {HTMLButtonElement} */ (byId("discard"));
  const exportPng = /** @type {HTMLButtonElement} */ (byId("export"));
  const preview = /** @type {HTMLCanvasElement} */ (byId("preview"));
  const bitmap = byId("bitmap");
  const guide = /** @type {HTMLCanvasElement} */ (byId("stroke-preview"));
  const empty = byId("empty");
  const edit = /** @type {HTMLFormElement} */ (byId("edit"));
  const operation = byId("operation");
  const controls = createControls(operation, byId("values"));
  const status = byId("status");
  const error = byId("error");
  const progress = /** @type {import("@endue-ai/ui").DeskProgress} */ (
    document.querySelector("desk-progress")
  );
  let busy = false;
  /** The failure the panel shows, said again in a new language when the desk changes it. */
  let failure;
  /** @param {unknown} reason @param {string} [title] The words' id for what did not happen. */
  const fail = (reason, title) => {
    failure = { reason, title };
    const own = reason instanceof Coded;
    if (title)
      showError(error, { title: t(title), ...(own ? { fix: `${reason}` } : { error: reason }) });
    else showError(error, own ? { text: `${reason}` } : { error: reason });
  };
  progress.label = t("progress.processing");

  const paint = (frame) => {
    bitmap.hidden = !frame;
    empty.hidden = Boolean(frame);
    if (frame) {
      const { width, height } = frame.preview;
      preview.width = width;
      preview.height = height;
      guide.width = width;
      guide.height = height;
      /** @type {CanvasRenderingContext2D} */ (preview.getContext("2d")).putImageData(
        new ImageData(new Uint8ClampedArray(frame.data.buffer), width, height),
        0,
        0,
      );
    } else {
      preview.width = 0;
      preview.height = 0;
    }
  };
  const restored = /** @type {any} */ (ctx.state.get())?.draft ?? ctx.surface.restored;
  const session = createSession(
    createFiles(ctx, byteSource),
    createClient(startWorker),
    paint,
    (draft) => {
      ctx.state.set(draft ? { draft } : {});
    },
  );
  const apply = (operation, target = session.inspect()) =>
    act(() => session.edit("apply", { ...target, operations: [operation] }));
  const layers = createLayerPanel(byId("layers"), apply);
  const brush = createBrush(byId("brush"), preview, guide, session.inspect, layers.selected, apply);
  const update = () => {
    const info = session.inspect();
    open.disabled = busy;
    undo.disabled = busy || !info.canUndo;
    redo.disabled = busy || !info.canRedo;
    discard.hidden = !info.dirty;
    discard.disabled = busy;
    exportPng.disabled = busy || !info.document;
    byId("tools").hidden = !info.document;
    for (const control of /** @type {Iterable<HTMLButtonElement>} */ (edit.elements))
      control.disabled = busy;
    layers.busy(busy);
    brush.busy(busy);
    status.textContent = info.document
      ? [
          nameOf(info.path),
          `${number(info.width, { useGrouping: false })} × ${number(info.height, { useGrouping: false })} px`,
          ...(info.dirty ? [t("status.unexported")] : []),
        ].join(" · ")
      : "";
  };
  const run = async (operation, title) => {
    if (busy) throw new Coded("Wait for the current image operation to finish.", "error.busy");
    busy = true;
    failure = undefined;
    showError(error, null);
    progress.hidden = false;
    update();
    try {
      const result = await operation();
      const info = session.inspect();
      controls.render(info);
      layers.render(info);
      return result;
    } catch (/** @type {any} */ reason) {
      fail(reason, title);
      throw reason;
    } finally {
      busy = false;
      progress.hidden = true;
      update();
    }
  };
  const act = (operation, title) => {
    void run(operation, title).catch(() => {});
  };
  const pick = () => act(() => session.open(), "error.open");
  open.addEventListener("click", pick);
  // The empty state's next action is the header's Open image.
  byId("empty-open").addEventListener("click", pick);
  undo.addEventListener("click", () => act(() => session.edit("undo", session.inspect())));
  redo.addEventListener("click", () => act(() => session.edit("redo", session.inspect())));
  exportPng.addEventListener("click", () => act(() => session.export(), "error.export"));
  discard.addEventListener("click", async () => {
    const target = session.inspect();
    const gone = await confirmDialog({
      title: t("confirm.title"),
      body: t("confirm.body"),
      action: t("confirm.discard"),
      cancel: t("confirm.keep"),
      danger: true,
    });
    if (gone) act(() => session.discard(target));
  });
  operation.addEventListener("change", () => controls.render(session.inspect()));
  edit.addEventListener("submit", (event) => {
    event.preventDefault();
    const operation = controls.read();
    if (["adjust", "invert", "blur", "sharpen"].includes(operation.op)) {
      operation.layer = layers.selected().id;
    }
    apply(operation);
  });

  const on = (name, handler) => ctx.commands.on(`endue.image-studio.${name}`, handler);
  on("inspect", () => session.inspect());
  on("open", ({ path }) => run(() => session.open(path), "error.open"));
  for (const name of ["apply", "undo", "redo"]) {
    on(name, (args) => run(() => session.edit(name, args)));
  }
  on("export", (_args, invocation) => {
    if (invocation?.caller !== "desk")
      throw new Error("Choose the export destination in Image Studio.");
    return run(() => session.export(), "error.export");
  });
  update();
  // The desk's language changed: the fixed words, the field labels, the layer names' marks, the
  // status line and the banner are said again; what was typed stays where it is.
  onChange(() => {
    fillWords(document);
    progress.label = t("progress.processing");
    controls.relabel();
    layers.render(session.inspect());
    update();
    if (failure) fail(failure.reason, failure.title);
  });
  if (restored) await run(() => session.restore(restored)).catch(() => {});
}
