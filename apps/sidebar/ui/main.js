// The built-in app list. It uses only the public bridge API (app.list, app.setEnabled,
// app.changed), exactly as a community app with app:manage would. The rows are rows.js's.
import { defineUiApp } from "@endue-ai/app-sdk";
import { row, status as statusText } from "./rows.js";

const scope = { permission: "app:manage" };
const platform = (navigator.platform ?? "").toLowerCase().startsWith("mac") ? "mac" : "other";

defineUiApp({
  async mount({ appId, bridge }) {
    const list = document.querySelector("[data-testid=apps]");
    const status = document.querySelector("[data-testid=status]");

    const toggle = async (app, enabled) => {
      try {
        await bridge.call("app.setEnabled", { app, enabled, scope });
      } catch (error) {
        status.textContent = `${app}: ${error.code ?? "error"}`;
        throw error;
      }
    };

    const refresh = async () => {
      const { apps } = await bridge.call("app.list", { scope });
      list.replaceChildren(...apps.map((p) => row(document, p, { self: appId, toggle })));
      status.textContent = statusText(apps.length, platform);
    };

    bridge.onEvent((event) => {
      if (event.event === "app.changed") void refresh();
    });
    await refresh();
  },
});
