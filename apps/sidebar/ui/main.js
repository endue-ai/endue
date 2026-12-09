// The built-in app list. It uses only the public bridge API (app.list, app.setEnabled,
// app.changed), exactly as a community app with app:manage would. The rows are rows.js's.
import { defineUiApp } from "@endue-ai/app-sdk";
import { row, status as statusText, toggleFailure } from "./rows.js";
import { label } from "./words.js";

const scope = /** @type {const} */ ({ permission: "app:manage" });
const platform = (navigator.platform ?? "").toLowerCase().startsWith("mac") ? "mac" : "other";

defineUiApp({
  async mount({ appId, bridge, messages }) {
    await messages.ready;
    const { t, onChange } = messages;
    const list = /** @type {Element} */ (document.querySelector("[data-testid=apps]"));
    const status = /** @type {Element} */ (document.querySelector("[data-testid=status]"));

    /** What app.list last answered, and the failure on the status line (if any), drawn by `draw`. */
    let apps = /** @type {Array<any>} */ ([]);
    /** @type {{ app: string, enabled: boolean, error: unknown } | null} */
    let failure = null;
    const names = () => new Map(apps.map((p) => [p.id, p.manifest?.name ?? p.id]));

    const toggle = async (/** @type {string} */ app, /** @type {boolean} */ enabled) => {
      try {
        await bridge.call("app.setEnabled", { app, enabled, scope });
      } catch (error) {
        // What failed, why, and Try again (SH-17).
        failure = { app, enabled, error };
        say();
        throw error;
      }
    };

    const retry = (/** @type {string} */ app, /** @type {boolean} */ enabled) =>
      void toggle(app, enabled).then(refresh, () => {});

    /** The status line: how many are installed, or the failure of the last toggle and Try again. */
    const say = () => {
      if (!failure) {
        status.textContent = statusText(apps.length, platform, t);
        return;
      }
      const { app, enabled, error } = failure;
      const again = document.createElement("button");
      again.type = "button";
      again.className = "desk-btn desk-btn-quiet";
      again.textContent = t("retry");
      again.addEventListener("click", () => retry(app, enabled));
      status.replaceChildren(toggleFailure(names().get(app) ?? app, enabled, error, t), " ", again);
    };

    const draw = () => {
      label(document, t);
      const inputs = () => [...list.querySelectorAll("input")];
      const focused = inputs().indexOf(/** @type {HTMLInputElement} */ (document.activeElement));
      list.replaceChildren(...apps.map((p) => row(document, p, { self: appId, toggle, t })));
      if (focused >= 0) inputs()[focused]?.focus();
      say();
    };

    const refresh = async () => {
      ({ apps } = await bridge.call("app.list", { scope }));
      failure = null;
      draw();
    };

    bridge.onEvent((event) => {
      if (event.event === "app.changed") void refresh();
    });
    onChange(draw);
    await refresh();
  },
});
