// The picture page: one Mac window's live picture filling this window, a press on it lifts the real
// window into its place, and a strip under it names the window and opens the list of every window.
import { showStatus } from "@endue-ai/ui";

/**
 * @typedef {import("./pictures.js").Picture} Picture
 * @typedef {import("./windows.js").MacWindow} MacWindow
 * @typedef {import("./view.js").Say} Say
 * @typedef {{ lift(): void, list(): void }} PictureActions
 */

/**
 * @param {Document} doc
 * @param {PictureActions} actions
 * @param {Say} t
 */
export function createPictureView(doc, actions, t) {
  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const button = /** @type {HTMLButtonElement} */ ($("picture"));
  const img = /** @type {HTMLImageElement} */ ($("picture-img"));
  const blank = $("picture-blank");
  const strip = $("picture-strip");
  doc.body.dataset.mode = "picture";
  button.addEventListener("click", () => actions.lift());
  $("picture-list").addEventListener("click", () => actions.list());
  /** @type {Picture | undefined} */
  let shown;
  /** @type {MacWindow | undefined} */
  let shownWindow;

  const nameOf = (/** @type {Picture} */ picture) =>
    picture.title ? t("picture.name", { app: picture.app, title: picture.title }) : picture.app;

  return {
    /** The window the picture shows: its name in the strip and on the button. */
    show(/** @type {Picture} */ picture, /** @type {MacWindow | undefined} */ window) {
      shown = picture;
      shownWindow = window;
      $("picture-name").textContent = nameOf(picture);
      blank.textContent = picture.app;
      button.setAttribute("aria-label", t("picture.press", { name: nameOf(picture) }));
      button.dataset.away = String(window !== undefined && !window.onScreen);
      doc.title = nameOf(picture);
    },
    /** A new picture of the window. */
    shot(/** @type {string} */ url) {
      if (img.getAttribute("src") !== url) img.src = url;
      img.hidden = false;
      blank.hidden = true;
    },
    /** The window closed: the last picture stays, quieter, and the strip says so. */
    gone(/** @type {boolean} */ on) {
      button.dataset.gone = String(on);
      button.disabled = on;
      $("picture-hint").textContent = t(on ? "picture.gone" : "picture.hint");
    },
    /** What a press did; a failure has a line of its own under the name. */
    status(/** @type {import("./live.js").Status} */ said) {
      showStatus($("picture-status"), said);
    },
    /** Where the picture is on this page, in CSS pixels, and its size once it is known. */
    box() {
      const rect = (img.hidden ? button : img).getBoundingClientRect();
      const box = { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
      if (img.hidden || !img.naturalWidth) return box;
      return { ...box, natural: { w: img.naturalWidth, h: img.naturalHeight } };
    },
    /** The page's height under the picture: the strip. */
    strip: () => strip.getBoundingClientRect().height,
    /** Words again after the language changes. */
    relabel() {
      if (shown) this.show(shown, shownWindow);
      $("picture-hint").textContent = t(
        button.dataset.gone === "true" ? "picture.gone" : "picture.hint",
      );
    },
  };
}
