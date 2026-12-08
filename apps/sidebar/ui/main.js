// The built-in app list. It uses only the public bridge API (app.list, app.setEnabled,
// app.changed), exactly as a community app with app:manage would. The rows are rows.js's.
import { defineUiApp } from "@endue-ai/app-sdk";
import { row, status as statusText, toggleFailure } from "./rows.js";

const scope = /** @type {const} */ ({ permission: "app:manage" });
const platform = (navigator.platform ?? "").toLowerCase().startsWith("mac") ? "mac" : "other";

defineUiApp({
  async mount({ appId, bridge }) {
    const list = /** @type {Element} */ (document.querySelector("[data-testid=apps]"));
    const status = /** @type {Element} */ (document.querySelector("[data-testid=status]"));

    let names = new Map();
    const toggle = async (/** @type {string} */ app, /** @type {boolean} */ enabled) => {
      try {
        await bridge.call("app.setEnabled", { app, enabled, scope });
      } catch (error) {
        // What failed, why, and Try again (SH-17).
        const again = document.createElement("button");
        again.type = "button";
        again.className = "desk-btn desk-btn-quiet";
        again.textContent = "Try again";
        again.addEventListener("click", () => void toggle(app, enabled).then(refresh, () => {}));
        status.replaceChildren(toggleFailure(names.get(app) ?? app, enabled, error), " ", again);
        throw error;
      }
    };

    const refresh = async () => {
      const { apps } = await bridge.call("app.list", { scope });
      names = new Map(apps.map((p) => [p.id, p.manifest?.name ?? p.id]));
      list.replaceChildren(...apps.map((p) => row(document, p, { self: appId, toggle })));
      status.textContent = statusText(apps.length, platform);
    };

    bridge.onEvent((event) => {
      if (event.event === "app.changed") void refresh();
    });
    await refresh();
  },
});
