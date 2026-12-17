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
  const confirmation = /** @type {HTMLDialogElement} */ (byId("confirm-discard"));
  let busy = false;
  let discardTarget;
  /** The failure the banner shows, said again in a new language when the desk changes it. */
  let failure;
  const showError = (reason) => {
    failure = reason;
    error.textContent = String(reason instanceof Coded ? reason : reason.message);
    error.hidden = false;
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
  const run = async (operation) => {
    if (busy) throw new Coded("Wait for the current image operation to finish.", "error.busy");
    busy = true;
    failure = undefined;
    error.hidden = true;
    progress.hidden = false;
    update();
    try {
      const result = await operation();
      const info = session.inspect();
      controls.render(info);
      layers.render(info);
      return result;
    } catch (/** @type {any} */ reason) {
      showError(reason);
      throw reason;
    } finally {
      busy = false;
      progress.hidden = true;
      update();
    }
  };
  const act = (operation) => {
    void run(operation).catch(() => {});
  };
  open.addEventListener("click", () => act(() => session.open()));
  // The empty state's next action is the header's Open image.
  byId("empty-open").addEventListener("click", () => act(() => session.open()));
  undo.addEventListener("click", () => act(() => session.edit("undo", session.inspect())));
  redo.addEventListener("click", () => act(() => session.edit("redo", session.inspect())));
  exportPng.addEventListener("click", () => act(() => session.export()));
  discard.addEventListener("click", () => {
    discardTarget = session.inspect();
    confirmation.returnValue = "";
    confirmation.showModal();
  });
  confirmation.addEventListener("close", () => {
    if (confirmation.returnValue === "discard") act(() => session.discard(discardTarget));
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
  on("open", ({ path }) => run(() => session.open(path)));
  for (const name of ["apply", "undo", "redo"]) {
    on(name, (args) => run(() => session.edit(name, args)));
  }
  on("export", (_args, invocation) => {
    if (invocation?.caller !== "desk")
      throw new Error("Choose the export destination in Image Studio.");
    return run(() => session.export());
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
    if (failure) showError(failure);
  });
  if (restored) await run(() => session.restore(restored)).catch(() => {});
}
